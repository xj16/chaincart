'use client';

import { ethers } from 'ethers';
import type { EscrowContractInfo } from './types';

// A demo seller address (Hardhat account #2). In a real store the seller would
// come from the product/merchant record.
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

export interface FundResult {
  chainOrderId: number;
  txHash: string;
}

/**
 * Submit a `createOrder` transaction that funds the escrow with `totalEth`,
 * then decode the `OrderCreated` event to recover the on-chain order id.
 */
export async function fundEscrow(
  contractInfo: EscrowContractInfo,
  totalEth: string,
  seller: string = DEMO_SELLER,
): Promise<FundResult> {
  if (!hasWallet()) {
    throw new Error('No injected wallet found.');
  }
  const provider = new ethers.BrowserProvider(window.ethereum);
  const signer = await provider.getSigner();
  const contract = new ethers.Contract(contractInfo.address, contractInfo.abi, signer);

  const tx = await contract.createOrder(seller, AUTO_RELEASE_DELAY, {
    value: ethers.parseEther(totalEth),
  });
  const receipt = await tx.wait();

  // Find the OrderCreated event to extract the assigned order id.
  let chainOrderId = 0;
  for (const log of receipt.logs) {
    try {
      const parsed = contract.interface.parseLog(log);
      if (parsed?.name === 'OrderCreated') {
        chainOrderId = Number(parsed.args.orderId);
        break;
      }
    } catch {
      // Not one of our events; ignore.
    }
  }

  return { chainOrderId, txHash: receipt.hash };
}
