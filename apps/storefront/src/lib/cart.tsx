'use client';

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  ReactNode,
} from 'react';
import type { CartLine, Product } from './types';

interface CartState {
  lines: CartLine[];
}

type Action =
  | { type: 'add'; product: Product }
  | { type: 'remove'; productId: string }
  | { type: 'setQty'; productId: string; quantity: number }
  | { type: 'clear' }
  | { type: 'hydrate'; lines: CartLine[] };

function reducer(state: CartState, action: Action): CartState {
  switch (action.type) {
    case 'add': {
      const existing = state.lines.find((l) => l.product.id === action.product.id);
      if (existing) {
        return {
          lines: state.lines.map((l) =>
            l.product.id === action.product.id
              ? { ...l, quantity: l.quantity + 1 }
              : l,
          ),
        };
      }
      return { lines: [...state.lines, { product: action.product, quantity: 1 }] };
    }
    case 'remove':
      return { lines: state.lines.filter((l) => l.product.id !== action.productId) };
    case 'setQty':
      return {
        lines: state.lines
          .map((l) =>
            l.product.id === action.productId
              ? { ...l, quantity: Math.max(0, action.quantity) }
              : l,
          )
          .filter((l) => l.quantity > 0),
      };
    case 'clear':
      return { lines: [] };
    case 'hydrate':
      return { lines: action.lines };
    default:
      return state;
  }
}

interface CartContextValue {
  lines: CartLine[];
  count: number;
  totalEthWei: bigint;
  totalEth: string;
  totalUsdCents: number;
  add: (product: Product) => void;
  remove: (productId: string) => void;
  setQty: (productId: string, quantity: number) => void;
  clear: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

const STORAGE_KEY = 'chaincart:cart';
const WEI = 10n ** 18n;

function ethToWei(eth: string): bigint {
  const [whole, frac = ''] = eth.split('.');
  const fracPadded = (frac + '0'.repeat(18)).slice(0, 18);
  return BigInt(whole || '0') * WEI + BigInt(fracPadded || '0');
}

function weiToEth(wei: bigint): string {
  const whole = wei / WEI;
  const frac = (wei % WEI).toString().padStart(18, '0').replace(/0+$/, '');
  return frac.length ? `${whole}.${frac}` : `${whole}`;
}

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, { lines: [] });

  // Hydrate from localStorage on mount.
  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const lines = JSON.parse(raw) as CartLine[];
        dispatch({ type: 'hydrate', lines });
      }
    } catch {
      // ignore corrupt storage
    }
  }, []);

  // Persist on change.
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.lines));
    } catch {
      // storage may be unavailable (private mode); ignore
    }
  }, [state.lines]);

  const value = useMemo<CartContextValue>(() => {
    const totalEthWei = state.lines.reduce(
      (acc, l) => acc + ethToWei(l.product.priceEth) * BigInt(l.quantity),
      0n,
    );
    const totalUsdCents = state.lines.reduce(
      (acc, l) => acc + l.product.priceUsdCents * l.quantity,
      0,
    );
    const count = state.lines.reduce((acc, l) => acc + l.quantity, 0);
    return {
      lines: state.lines,
      count,
      totalEthWei,
      totalEth: weiToEth(totalEthWei),
      totalUsdCents,
      add: (product) => dispatch({ type: 'add', product }),
      remove: (productId) => dispatch({ type: 'remove', productId }),
      setQty: (productId, quantity) => dispatch({ type: 'setQty', productId, quantity }),
      clear: () => dispatch({ type: 'clear' }),
    };
  }, [state.lines]);

  return <CartContext.Provider value={value}>{children}</CartContext.Provider>;
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) throw new Error('useCart must be used within a CartProvider');
  return ctx;
}
