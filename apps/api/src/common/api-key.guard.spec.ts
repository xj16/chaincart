import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ApiKeyGuard } from './api-key.guard';

function ctxWithHeaders(headers: Record<string, string>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ headers }),
    }),
  } as unknown as ExecutionContext;
}

describe('ApiKeyGuard', () => {
  afterEach(() => {
    delete process.env.API_KEY;
  });

  it('is open (allows everything) when API_KEY is unset', () => {
    delete process.env.API_KEY;
    const guard = new ApiKeyGuard();
    expect(guard.canActivate(ctxWithHeaders({}))).toBe(true);
  });

  it('accepts the correct key via x-api-key', () => {
    process.env.API_KEY = 'secret123';
    const guard = new ApiKeyGuard();
    expect(guard.canActivate(ctxWithHeaders({ 'x-api-key': 'secret123' }))).toBe(true);
  });

  it('accepts the correct key via Bearer authorization', () => {
    process.env.API_KEY = 'secret123';
    const guard = new ApiKeyGuard();
    expect(
      guard.canActivate(ctxWithHeaders({ authorization: 'Bearer secret123' })),
    ).toBe(true);
  });

  it('rejects a wrong key', () => {
    process.env.API_KEY = 'secret123';
    const guard = new ApiKeyGuard();
    expect(() => guard.canActivate(ctxWithHeaders({ 'x-api-key': 'nope' }))).toThrow(
      UnauthorizedException,
    );
  });

  it('rejects a missing key when one is required', () => {
    process.env.API_KEY = 'secret123';
    const guard = new ApiKeyGuard();
    expect(() => guard.canActivate(ctxWithHeaders({}))).toThrow(UnauthorizedException);
  });
});
