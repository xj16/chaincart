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

export interface CartLine {
  product: Product;
  quantity: number;
}
