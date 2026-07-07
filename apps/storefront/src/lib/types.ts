export interface Product {
  id: string;
  title: string;
  description: string;
  priceEth: string;
  priceUsdCents: number;
  image: string;
  tags: string[];
}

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
  status: 'pending' | 'onchain' | 'paid_fiat' | 'cancelled';
  buyer?: string;
  seller?: string;
  lines: OrderLine[];
  totalEth: string;
  totalUsdCents: number;
  chainOrderId?: number;
  txHash?: string;
}

export interface EscrowContractInfo {
  address: string;
  chainId: number;
  arbiter: string;
  feeBps: number;
  abi: any[];
}

export type EscrowState =
  | 'AWAITING_PAYMENT'
  | 'FUNDED'
  | 'COMPLETE'
  | 'REFUNDED'
  | 'DISPUTED'
  | 'UNKNOWN';

/** On-chain escrow order as returned by GET /escrow/orders/:id. */
export interface OnChainOrder {
  orderId: number;
  buyer: string;
  seller: string;
  amountWei: string;
  amountEth: string;
  createdAt: number;
  autoReleaseAt: number;
  state: EscrowState;
  feeWei: string;
  feeEth: string;
  payoutWei: string;
  payoutEth: string;
  autoReleaseReached: boolean;
}

export interface EscrowStatus {
  connected: boolean;
  reason?: string;
  chainId?: number;
  blockNumber?: number;
  address?: string;
  arbiter?: string;
  feeBps?: number;
  orderCount?: number;
  accruedFeesEth?: string;
  escrowBalanceEth?: string;
}

export interface CartLine {
  product: Product;
  quantity: number;
}
