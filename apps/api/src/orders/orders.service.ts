import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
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
}

export interface Order {
  id: string;
  createdAt: string;
  status: OrderStatus;
  buyer?: string;
  lines: OrderLine[];
  totalEth: string;
  totalUsdCents: number;
  chainOrderId?: number;
  txHash?: string;
  stripeSessionId?: string;
}

/**
 * In-memory order book. Deliberately not backed by a database — the demo runs
 * entirely offline. Orders are the "off-chain" record; the source of truth for
 * money is the on-chain escrow, which each order links to via {chainOrderId}.
 */
@Injectable()
export class OrdersService {
  private readonly orders = new Map<string, Order>();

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
      lines,
      totalEth,
      totalUsdCents,
    };
    this.orders.set(order.id, order);
    return order;
  }

  findAll(): Order[] {
    return [...this.orders.values()].sort((a, b) =>
      b.createdAt.localeCompare(a.createdAt),
    );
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
    return order;
  }

  markPaidFiat(id: string, stripeSessionId: string): Order {
    const order = this.findOne(id);
    order.stripeSessionId = stripeSessionId;
    order.status = 'paid_fiat';
    return order;
  }

  cancel(id: string): Order {
    const order = this.findOne(id);
    order.status = 'cancelled';
    return order;
  }

  private toLine(product: Product, quantity: number): OrderLine {
    return {
      productId: product.id,
      title: product.title,
      quantity,
      priceEth: product.priceEth,
      priceUsdCents: product.priceUsdCents,
    };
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
