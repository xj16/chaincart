import { NotFoundException } from '@nestjs/common';
import { EscrowService } from './escrow.service';

/**
 * EscrowService is defensive by design: with no deployment manifest and no RPC
 * it must degrade gracefully rather than throw 500s. These specs pin that
 * contract without needing a live devnet.
 */
describe('EscrowService (no devnet)', () => {
  beforeEach(() => {
    // Force "no deployment" by pointing the loader at a path that cannot exist.
    process.env.ESCROW_DEPLOYMENT = '/nonexistent/deployment.json';
    process.env.RPC_URL = 'http://127.0.0.1:1'; // guaranteed-closed port
  });

  afterEach(() => {
    delete process.env.ESCROW_DEPLOYMENT;
    delete process.env.RPC_URL;
  });

  it('reports connected:false with reason no-deployment', async () => {
    const svc = new EscrowService();
    const status = await svc.status();
    expect(status.connected).toBe(false);
    expect(status).toHaveProperty('reason', 'no-deployment');
  });

  it('throws NotFound for contractInfo when undeployed', () => {
    const svc = new EscrowService();
    expect(() => svc.contractInfo()).toThrow(NotFoundException);
  });

  it('throws NotFound for getOrder when undeployed', async () => {
    const svc = new EscrowService();
    await expect(svc.getOrder(1)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('throws NotFound for listOrders when undeployed', async () => {
    const svc = new EscrowService();
    await expect(svc.listOrders()).rejects.toBeInstanceOf(NotFoundException);
  });
});
