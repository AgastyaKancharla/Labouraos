import type { ExecutionContext } from '@nestjs/common';
import { CustomerAuthGuard, REQUESTS_PER_ACCOUNT_PER_MINUTE } from '../customer-auth/customer-auth.guard';
import { APP_RATE_LIMIT_PER_ADDRESS, PublicRateLimitGuard } from './public-rate-limit.guard';
import { MinuteCounter } from './minute-counter';

const http = (request: object) => ({ getType: () => 'http', getHandler: () => null, getClass: () => null, switchToHttp: () => ({ getRequest: () => request }) }) as unknown as ExecutionContext;

describe('limits per minute', () => {
  it('counts one minute and starts again', () => {
    const counter = new MinuteCounter();
    expect([counter.within('a', 2, 0), counter.within('a', 2, 1), counter.within('a', 2, 2), counter.within('b', 2, 2), counter.within('a', 2, 60_000)]).toEqual([true, true, false, true, true]);
  });

  it('many phones behind one mobile network address are not locked out of the app by the limit of the web pages', () => {
    const before = process.env.PUBLIC_RATE_LIMIT;
    process.env.PUBLIC_RATE_LIMIT = 'on';
    try {
      const guard = new PublicRateLimitGuard({ getAllAndOverride: () => 'why' } as never);
      const ask = (path: string) => guard.canActivate(http({ path, ip: '10.0.0.1' }));
      for (let i = 0; i < APP_RATE_LIMIT_PER_ADDRESS; i += 1) ask('/customer-api/v1/config');
      expect(() => ask('/customer-api/v1/config')).toThrow('Too many requests');
      expect(ask('/registration/x/status')).toBe(true);
    } finally {
      if (before === undefined) delete process.env.PUBLIC_RATE_LIMIT;
      else process.env.PUBLIC_RATE_LIMIT = before;
    }
  });

  it('one signed-in account is stopped before the database is asked', async () => {
    const findUnique = jest.fn(async () => null);
    const guard = new CustomerAuthGuard({ customerSession: { findUnique } } as never, { verifyAccess: () => ({ sub: 'acc-limit', sid: 's' }) } as never, { now: () => new Date() } as never);
    const ask = () => guard.canActivate(http({ headers: { authorization: 'Bearer x' } }));
    for (let i = 0; i < REQUESTS_PER_ACCOUNT_PER_MINUTE; i += 1) await expect(ask()).rejects.toThrow('signed out');
    await expect(ask()).rejects.toThrow('Too many requests');
    expect(findUnique).toHaveBeenCalledTimes(REQUESTS_PER_ACCOUNT_PER_MINUTE);
  });
});
