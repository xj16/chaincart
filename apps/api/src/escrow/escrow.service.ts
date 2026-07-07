import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { ethers } from 'ethers';

interface Deployment {
  network: string;
  chainId: number;
  address: string;
  arbiter: string;
  feeBps: number;
  abi: any[];
}

const STATE_NAMES = ['AWAITING_PAYMENT', 'FUNDED', 'COMPLETE', 'REFUNDED', 'DISPUTED'];

export interface OnChainOrder {
  orderId: number;
  buyer: string;
  seller: string;
  amountWei: string;
  amountEth: string;
  createdAt: number;
  autoReleaseAt: number;
  state: string;
  /** Platform fee that would be taken on release, in wei/eth. */
  feeWei: string;
  feeEth: string;
  /** Seller payout after fee, in wei/eth. */
  payoutWei: string;
  payoutEth: string;
  /** True once the auto-release deadline has passed (seller may pull payment). */
  autoReleaseReached: boolean;
}

/**
 * Reads the local Hardhat deployment manifest and exposes read-only views of
 * the on-chain escrow. Every method is defensive: if the devnet is not running
 * or the contract was never deployed, it reports `connected: false` instead of
 * throwing, so the storefront stays usable in a pure-mock mode.
 */
@Injectable()
export class EscrowService {
  private readonly logger = new Logger(EscrowService.name);
  private readonly rpcUrl = process.env.RPC_URL ?? 'http://127.0.0.1:8545';

  private deployment: Deployment | null = null;
  private cachedFeeBps: number | null = null;

  constructor() {
    this.deployment = this.loadDeployment();
  }

  private loadDeployment(): Deployment | null {
    // An explicit override is authoritative: if `ESCROW_DEPLOYMENT` is set we
    // use only that path (and report disconnected if it is missing) rather than
    // silently falling back to the auto-discovered manifest.
    const explicit = process.env.ESCROW_DEPLOYMENT;
    const candidates = explicit
      ? [explicit]
      : [
          join(__dirname, '..', '..', '..', '..', 'packages', 'contracts', 'deployments', 'localhost.json'),
          join(process.cwd(), '..', '..', 'packages', 'contracts', 'deployments', 'localhost.json'),
        ];

    for (const path of candidates) {
      if (existsSync(path)) {
        try {
          const parsed = JSON.parse(readFileSync(path, 'utf8')) as Deployment;
          this.cachedFeeBps = parsed.feeBps;
          this.logger.log(`Loaded escrow deployment from ${path} (${parsed.address})`);
          return parsed;
        } catch (err) {
          this.logger.warn(`Failed to parse deployment at ${path}: ${err}`);
        }
      }
    }

    this.logger.warn(
      'No escrow deployment manifest found. Run `npm run deploy:local` in packages/contracts. ' +
        'API will report the escrow as disconnected until then.',
    );
    return null;
  }

  private getContract(): ethers.Contract | null {
    if (!this.deployment) return null;
    const provider = new ethers.JsonRpcProvider(this.rpcUrl);
    return new ethers.Contract(this.deployment.address, this.deployment.abi, provider);
  }

  async status() {
    if (!this.deployment) {
      return { connected: false, reason: 'no-deployment' as const };
    }
    try {
      const provider = new ethers.JsonRpcProvider(this.rpcUrl);
      const [net, blockNumber] = await Promise.all([
        provider.getNetwork(),
        provider.getBlockNumber(),
      ]);
      const contract = this.getContract()!;
      const [orderCount, feeBps, accruedFees, balance] = await Promise.all([
        contract.orderCount() as Promise<bigint>,
        contract.feeBps() as Promise<bigint>,
        contract.accruedFees() as Promise<bigint>,
        provider.getBalance(this.deployment.address),
      ]);
      this.cachedFeeBps = Number(feeBps);
      return {
        connected: true,
        rpcUrl: this.rpcUrl,
        chainId: Number(net.chainId),
        blockNumber,
        address: this.deployment.address,
        arbiter: this.deployment.arbiter,
        feeBps: Number(feeBps),
        orderCount: Number(orderCount),
        accruedFeesWei: accruedFees.toString(),
        accruedFeesEth: ethers.formatEther(accruedFees),
        escrowBalanceWei: balance.toString(),
        escrowBalanceEth: ethers.formatEther(balance),
      };
    } catch (err) {
      this.logger.warn(`Escrow RPC unreachable at ${this.rpcUrl}: ${err}`);
      return {
        connected: false,
        reason: 'rpc-unreachable' as const,
        rpcUrl: this.rpcUrl,
        address: this.deployment.address,
      };
    }
  }

  /** Return the deployment info the frontend needs to build wallet transactions. */
  contractInfo() {
    if (!this.deployment) {
      throw new NotFoundException(
        'Escrow is not deployed. Run `npm run deploy:local` in packages/contracts.',
      );
    }
    return {
      address: this.deployment.address,
      chainId: this.deployment.chainId,
      arbiter: this.deployment.arbiter,
      feeBps: this.deployment.feeBps,
      abi: this.deployment.abi,
    };
  }

  private shapeOrder(orderId: number, order: any, feeBps: number, now: number): OnChainOrder {
    const amount: bigint = order.amount;
    const fee = (amount * BigInt(feeBps)) / 10_000n;
    const payout = amount - fee;
    const autoReleaseAt = Number(order.autoReleaseAt);
    return {
      orderId,
      buyer: order.buyer as string,
      seller: order.seller as string,
      amountWei: amount.toString(),
      amountEth: ethers.formatEther(amount),
      createdAt: Number(order.createdAt),
      autoReleaseAt,
      state: STATE_NAMES[Number(order.state)] ?? 'UNKNOWN',
      feeWei: fee.toString(),
      feeEth: ethers.formatEther(fee),
      payoutWei: payout.toString(),
      payoutEth: ethers.formatEther(payout),
      autoReleaseReached: autoReleaseAt !== 0 && now >= autoReleaseAt,
    };
  }

  async getOrder(orderId: number): Promise<OnChainOrder> {
    const contract = this.getContract();
    if (!contract) {
      throw new NotFoundException('Escrow is not deployed.');
    }
    try {
      const [order, feeBps] = await Promise.all([
        contract.getOrder(orderId),
        contract.feeBps() as Promise<bigint>,
      ]);
      return this.shapeOrder(orderId, order, Number(feeBps), Math.floor(Date.now() / 1000));
    } catch (err) {
      throw new NotFoundException(`On-chain order ${orderId} not found (${err}).`);
    }
  }

  /**
   * List every on-chain order by walking ids 1..orderCount. The escrow only
   * exposes point reads (getOrder), so this reconciles the full order book for
   * the storefront's Orders page. Optionally filter by buyer address.
   */
  async listOrders(filter?: { buyer?: string }): Promise<OnChainOrder[]> {
    const contract = this.getContract();
    if (!contract) {
      throw new NotFoundException('Escrow is not deployed.');
    }
    const [count, feeBpsRaw] = await Promise.all([
      contract.orderCount() as Promise<bigint>,
      contract.feeBps() as Promise<bigint>,
    ]);
    const feeBps = Number(feeBpsRaw);
    const now = Math.floor(Date.now() / 1000);
    const total = Number(count);
    const buyer = filter?.buyer?.toLowerCase();

    const reads: Promise<OnChainOrder | null>[] = [];
    for (let id = 1; id <= total; id++) {
      reads.push(
        contract
          .getOrder(id)
          .then((order: any) => this.shapeOrder(id, order, feeBps, now))
          .catch(() => null),
      );
    }
    const orders = (await Promise.all(reads)).filter((o): o is OnChainOrder => o !== null);
    const filtered = buyer ? orders.filter((o) => o.buyer.toLowerCase() === buyer) : orders;
    // Newest first.
    return filtered.sort((a, b) => b.orderId - a.orderId);
  }
}
