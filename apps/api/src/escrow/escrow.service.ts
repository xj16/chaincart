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

  constructor() {
    this.deployment = this.loadDeployment();
  }

  private loadDeployment(): Deployment | null {
    // Allow an explicit override, otherwise look in the contracts package.
    const explicit = process.env.ESCROW_DEPLOYMENT;
    const candidates = [
      explicit,
      join(__dirname, '..', '..', '..', '..', 'packages', 'contracts', 'deployments', 'localhost.json'),
      join(process.cwd(), '..', '..', 'packages', 'contracts', 'deployments', 'localhost.json'),
    ].filter(Boolean) as string[];

    for (const path of candidates) {
      if (existsSync(path)) {
        try {
          const parsed = JSON.parse(readFileSync(path, 'utf8')) as Deployment;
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
      const orderCount: bigint = await contract.orderCount();
      const feeBps: bigint = await contract.feeBps();
      return {
        connected: true,
        rpcUrl: this.rpcUrl,
        chainId: Number(net.chainId),
        blockNumber,
        address: this.deployment.address,
        arbiter: this.deployment.arbiter,
        feeBps: Number(feeBps),
        orderCount: Number(orderCount),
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

  async getOrder(orderId: number) {
    const contract = this.getContract();
    if (!contract) {
      throw new NotFoundException('Escrow is not deployed.');
    }
    try {
      const order = await contract.getOrder(orderId);
      return {
        orderId,
        buyer: order.buyer as string,
        seller: order.seller as string,
        amountWei: order.amount.toString(),
        amountEth: ethers.formatEther(order.amount),
        createdAt: Number(order.createdAt),
        autoReleaseAt: Number(order.autoReleaseAt),
        state: STATE_NAMES[Number(order.state)] ?? 'UNKNOWN',
      };
    } catch (err) {
      throw new NotFoundException(`On-chain order ${orderId} not found (${err}).`);
    }
  }
}
