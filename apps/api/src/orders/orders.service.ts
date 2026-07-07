import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { findProduct, Product } from '../catalog/products.data';
import { CreateOrderDto, LinkChainOrderDto } from './dto';

export type OrderStatus =
  | 'pending' // created, not yet paid
  | 'onchain' // funded via escrow on the devnet
  | 'paid_fiat' // paid via the Stripe test fallback
  | 'cancelled';

export interface OrderLine {
  productId: string;
  title: string;
  quantity: number;
  priceEth: string;
  priceUsdCents: number;
  /** Seller (merchant) that receives escrow funds for this line, if known. */
  sellerAddress?: string;
}

export interface Order {
  id: string;
  createdAt: string;
  status: OrderStatus;
  buyer?: string;
  seller?: string;
  lines: OrderLine[];
  totalEth: string;
  totalUsdCents: number;
  chainOrderId?: number;
  txHash?: string;
  stripeSessionId?: string;
}

/**
 * Order book with lightweight JSON-file persistence.
 *
 * The demo runs entirely offline with no database, but an in-memory Map lost
 * every order on restart. This service now snapshots the book to a JSON file
 * (path via `ORDERS_DB`, default `.data/orders.json`) so orders — and their
 * link to the on-chain escrow — survive a process restart. Persistence is
 * best-effort: if the file cannot be written the API keeps working from memory.
 *
 * The on-chain escrow remains the source of truth for money; each order links
 * to its `chainOrderId`.
 */
@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);
  private readonly orders = new Map<string, Order>();
  private readonly dbPath =
    process.env.ORDERS_DB ?? join(process.cwd(), '.data', 'orders.json');
  private readonly persist = process.env.ORDERS_PERSIST !== 'false';

  constructor() {
    this.load();
  }

  private load(): void {
    if (!this.persist || !existsSync(this.dbPath)) return;
    try {
      const raw = JSON.parse(readFileSync(this.dbPath, 'utf8')) as Order[];
      for (const order of raw) this.orders.set(order.id, order);
      this.logger.log(`Loaded ${this.orders.size} order(s) from ${this.dbPath}`);
    } catch (err) {
      this.logger.warn(`Could not read order store at ${this.dbPath}: ${err}`);
    }
  }

  private save(): void {
    if (!this.persist) return;
    try {
      mkdirSync(dirname(this.dbPath), { recursive: true });
      writeFileSync(this.dbPath, JSON.stringify([...this.orders.values()], null, 2));
    } catch (err) {
      this.logger.warn(`Could not persist order store to ${this.dbPath}: ${err}`);
    }
  }

  create(dto: CreateOrderDto): Order {
    if (!dto.items?.length) {
      throw new BadRequestException('An order must contain at least one item.');
    }

    const lines: OrderLine[] = dto.items.map((item) => {
      const product = findProduct(item.productId);
      if (!product) {
        throw new BadRequestException(`Unknown product "${item.productId}"`);
      }
      return this.toLine(product, item.quantity);
    });

    const totalEth = this.sumEth(lines);
    const totalUsdCents = lines.reduce(
      (acc, l) => acc + l.priceUsdCents * l.quantity,
      0,
    );

    const order: Order = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      status: 'pending',
      buyer: dto.buyer,
      seller: this.resolveSeller(lines),
      lines,
      totalEth,
      totalUsdCents,
    };
    this.orders.set(order.id, order);
    this.save();
    return order;
  }

  findAll(filter?: { buyer?: string }): Order[] {
    const buyer = filter?.buyer?.toLowerCase();
    return [...this.orders.values()]
      .filter((o) => !buyer || o.buyer?.toLowerCase() === buyer)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  findOne(id: string): Order {
    const order = this.orders.get(id);
    if (!order) throw new NotFoundException(`Order ${id} not found`);
    return order;
  }

  /** Link an off-chain order to its on-chain escrow order after wallet funding. */
  linkChainOrder(id: string, dto: LinkChainOrderDto): Order {
    const order = this.findOne(id);
    order.chainOrderId = dto.chainOrderId;
    order.txHash = dto.txHash;
    order.status = 'onchain';
    this.save();
    return order;
  }

  markPaidFiat(id: string, stripeSessionId: string): Order {
    const order = this.findOne(id);
    order.stripeSessionId = stripeSessionId;
    order.status = 'paid_fiat';
    this.save();
    return order;
  }

  cancel(id: string): Order {
    const order = this.findOne(id);
    order.status = 'cancelled';
    this.save();
    return order;
  }

  private toLine(product: Product, quantity: number): OrderLine {
    return {
      productId: product.id,
      title: product.title,
      quantity,
      priceEth: product.priceEth,
      priceUsdCents: product.priceUsdCents,
      sellerAddress: product.sellerAddress,
    };
  }

  /**
   * Pick the seller for the order. The escrow funds a single seller per order,
   * so we take the first line's merchant. (A future multi-seller flow would
   * group lines by seller and fund one escrow order per merchant.)
   */
  private resolveSeller(lines: OrderLine[]): string | undefined {
    return lines.find((l) => l.sellerAddress)?.sellerAddress;
  }

  /**
   * Sum ETH prices without floating point drift by working in wei-scale
   * integers (18 decimals) and formatting back to a decimal string.
   */
  private sumEth(lines: OrderLine[]): string {
    const WEI = 10n ** 18n;
    let totalWei = 0n;
    for (const line of lines) {
      totalWei += this.ethStringToWei(line.priceEth) * BigInt(line.quantity);
    }
    const whole = totalWei / WEI;
    const frac = (totalWei % WEI).toString().padStart(18, '0').replace(/0+$/, '');
    return frac.length ? `${whole}.${frac}` : `${whole}`;
  }

  private ethStringToWei(eth: string): bigint {
    const [whole, frac = ''] = eth.split('.');
    const fracPadded = (frac + '0'.repeat(18)).slice(0, 18);
    return BigInt(whole) * 10n ** 18n + BigInt(fracPadded || '0');
  }
}
