import type {
  EscrowContractInfo,
  Order,
  Product,
} from './types';

const API_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
    cache: 'no-store',
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`API ${res.status} ${res.statusText}: ${text}`);
  }
  return res.json() as Promise<T>;
}

export const api = {
  baseUrl: API_URL,

  listProducts(): Promise<Product[]> {
    return request<Product[]>('/products');
  },

  createOrder(items: { productId: string; quantity: number }[], buyer?: string): Promise<Order> {
    return request<Order>('/orders', {
      method: 'POST',
      body: JSON.stringify({ items, buyer }),
    });
  },

  getOrder(id: string): Promise<Order> {
    return request<Order>(`/orders/${id}`);
  },

  linkChainOrder(id: string, chainOrderId: number, txHash: string): Promise<Order> {
    return request<Order>(`/orders/${id}/link-chain`, {
      method: 'POST',
      body: JSON.stringify({ chainOrderId, txHash }),
    });
  },

  escrowContract(): Promise<EscrowContractInfo> {
    return request<EscrowContractInfo>('/escrow/contract');
  },

  escrowStatus(): Promise<{ connected: boolean; [k: string]: unknown }> {
    return request('/escrow/status');
  },

  fiatCheckout(orderId: string): Promise<{ mode: string; url: string; message: string }> {
    return request('/payments/checkout', {
      method: 'POST',
      body: JSON.stringify({ orderId }),
    });
  },
};
