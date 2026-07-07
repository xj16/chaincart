'use client';

import { ethers } from 'ethers';
import type { EscrowContractInfo } from './types';

// Fallback demo seller (Hardhat account #2) used only when a product has no
// merchant address. Real orders carry a per-merchant seller from the catalog.
export const DEMO_SELLER = '0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC';

// The default seven-day auto-release window, in seconds.
export const AUTO_RELEASE_DELAY = 60 * 60 * 24 * 7;

declare global {
  interface Window {
    ethereum?: any;
  }
}

export function hasWallet(): boolean {
  return typeof window !== 'undefined' && Boolean(window.ethereum);
}

export async function connectWallet(): Promise<string> {
  if (!hasWallet()) {
    throw new Error('No injected wallet found. Install MetaMask or use the Stripe fallback.');
  }
  const provider = new ethers.BrowserProvider(window.ethereum);
  const accounts = await provider.send('eth_requestAccounts', []);
  return accounts[0];
}

/** The currently-selected account, or null if the wallet is locked/absent. */
export async function currentAccount(): Promise<string | null> {
  if (!hasWallet()) return null;
  try {
    const provider = new ethers.BrowserProvider(window.ethereum);
    const accounts: string[] = await provider.send('eth_accounts', []);
    return accounts[0] ?? null;
  } catch {
    return null;
  }
}

async function getWriteContract(info: EscrowContractInfo): Promise<ethers.Contract> {
  if (!hasWallet()) throw new Error('No injected wallet found.');
  const provider = new ethers.BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  return new ethers.Contract(info.address, info.abi, signer);
}

export interface FundResult {
  chainOrderId: number;
  txHash: string;
  /** Decoded OrderCreated args for an inspectable receipt. */
  receipt: {
    orderId: number;
    buyer: string;
    seller: string;
    amountEth: string;
    autoReleaseAt: number;
  };
}

/**
 * Submit a `createOrder` transaction that funds the escrow with `totalEth`,
 * then decode the `OrderCreated` event to recover the on-chain order id and a
 * rich, inspectable receipt.
 */
export async function fundEscrow(
  contractInfo: EscrowContractInfo,
  totalEth: string,
  seller: string = DEMO_SELLER,
): Promise<FundResult> {
  const contract = await getWriteContract(contractInfo);

  const tx = await contract.createOrder(seller, AUTO_RELEASE_DELAY, {
    value: ethers.parseEther(totalEth),
  });
  const receipt = await tx.wait();

  let chainOrderId = 0;
  let decoded: FundResult['receipt'] = {
    orderId: 0,
    buyer: '',
    seller,
    amountEth: totalEth,
    autoReleaseAt: 0,
  };
  for (const log of receipt.logs) {
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === 'OrderCreated') {
        chainOrderId = Number(parsed.args.orderId);
        decoded = {
          orderId: chainOrderId,
          buyer: parsed.args.buyer as string,
          seller: parsed.args.seller as string,
          amountEth: ethers.formatEther(parsed.args.amount as bigint),
          autoReleaseAt: Number(parsed.args.autoReleaseAt),
        };
        break;
      }
    } catch {
      // Not one of our events; ignore.
    }
  }

  return { chainOrderId, txHash: receipt.hash, receipt: decoded };
}

/** Buyer: confirm delivery, releasing escrowed funds to the seller minus fee. */
export async function confirmReceived(info: EscrowContractInfo, orderId: number): Promise<string> {
  const contract = await getWriteContract(info);
  const tx = await contract.confirmReceived(orderId);
  const r = await tx.wait();
  return r.hash;
}

/** Buyer or seller: escalate a funded order to the arbiter. */
export async function raiseDispute(info: EscrowContractInfo, orderId: number): Promise<string> {
  const contract = await getWriteContract(info);
  const tx = await contract.raiseDispute(orderId);
  const r = await tx.wait();
  return r.hash;
}

/** Seller: refund the buyer in full, cancelling the order. */
export async function refundOrder(info: EscrowContractInfo, orderId: number): Promise<string> {
  const contract = await getWriteContract(info);
  const tx = await contract.refund(orderId);
  const r = await tx.wait();
  return r.hash;
}

/** Seller: claim payment after the auto-release window has elapsed. */
export async function autoRelease(info: EscrowContractInfo, orderId: number): Promise<string> {
  const contract = await getWriteContract(info);
  const tx = await contract.autoRelease(orderId);
  const r = await tx.wait();
  return r.hash;
}

/** Arbiter: resolve a dispute, releasing to the seller or refunding the buyer. */
export async function resolveDispute(
  info: EscrowContractInfo,
  orderId: number,
  releaseToSeller: boolean,
): Promise<string> {
  const contract = await getWriteContract(info);
  const tx = await contract.resolveDispute(orderId, releaseToSeller);
  const r = await tx.wait();
  return r.hash;
}

export type Role = 'buyer' | 'seller' | 'arbiter' | 'observer';

/** Determine the connected account's role for a given on-chain order. */
export function roleFor(
  account: string | null,
  order: { buyer: string; seller: string },
  arbiter: string | undefined,
): Role {
  if (!account) return 'observer';
  const a = account.toLowerCase();
  if (a === order.buyer.toLowerCase()) return 'buyer';
  if (a === order.seller.toLowerCase()) return 'seller';
  if (arbiter && a === arbiter.toLowerCase()) return 'arbiter';
  return 'observer';
}
