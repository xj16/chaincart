import { BadRequestException } from '@nestjs/common';
import { OrdersService } from './orders.service';

describe('OrdersService', () => {
  let service: OrdersService;

  beforeEach(() => {
    service = new OrdersService();
  });

  it('creates an order and totals ETH without float drift', () => {
    const order = service.create({
      items: [
        { productId: 'chain-tee', quantity: 2 }, // 0.01 each => 0.02
        { productId: 'genesis-sticker', quantity: 1 }, // 0.002
      ],
    });
    // 0.02 + 0.002 = 0.022
    expect(order.totalEth).toBe('0.022');
    expect(order.totalUsdCents).toBe(2900 * 2 + 800);
    expect(order.status).toBe('pending');
    expect(order.lines).toHaveLength(2);
  });

  it('rejects an empty cart', () => {
    expect(() => service.create({ items: [] })).toThrow(BadRequestException);
  });

  it('rejects unknown products', () => {
    expect(() =>
      service.create({ items: [{ productId: 'nope', quantity: 1 }] }),
    ).toThrow(BadRequestException);
  });

  it('links a chain order and flips status to onchain', () => {
    const order = service.create({ items: [{ productId: 'node-mug', quantity: 1 }] });
    const linked = service.linkChainOrder(order.id, {
      chainOrderId: 7,
      txHash: '0xabc',
    });
    expect(linked.chainOrderId).toBe(7);
    expect(linked.status).toBe('onchain');
  });

  it('marks an order paid via fiat', () => {
    const order = service.create({ items: [{ productId: 'node-mug', quantity: 1 }] });
    const paid = service.markPaidFiat(order.id, 'sess_123');
    expect(paid.status).toBe('paid_fiat');
    expect(paid.stripeSessionId).toBe('sess_123');
  });

  it('sums a whole-ETH-crossing total correctly', () => {
    // 0.012 * 100 = 1.2 ETH -> exercises the whole/frac split.
    const order = service.create({
      items: [{ productId: 'hardhat-cap', quantity: 100 }],
    });
    expect(order.totalEth).toBe('1.2');
  });
});
