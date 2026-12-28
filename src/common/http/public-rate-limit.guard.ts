import { CanActivate, ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { CUSTOMER_API_PREFIX } from '../customer-auth/customer-app.constants';
import { MinuteCounter } from './minute-counter';
import { PUBLIC_ROUTE_KEY } from '../rbac/public.decorator';

export const DEFAULT_PUBLIC_RATE_LIMIT_PER_MINUTE = 1000;
/**
 * The Laboura app (load test, 27 Dec 2026): on mobile data thousands of phones share one address (carrier NAT), so 300 a minute
 * for all of them together would lock real people out on a busy day. Here the address may ask ten times as much; each signed-in
 * person has an own limit in CustomerAuthGuard, and log-in codes and PINs have their own limits per number and phone.
 */
export const APP_RATE_LIMIT_PER_ADDRESS = 3000;

/**
 * M4: one limit per visitor address across every public route (token pages,
 * the payment page, login, bootstrap, set-up and console shells): at most
 * PUBLIC_RATE_LIMIT_PER_MINUTE requests a minute (default 1000, was 300 until 27 Dec 2026: phones on mobile data share addresses and the sign-up steps are such pages), then 429.
 *
 * Applied globally, but only to routes marked @Public(). Staff routes have
 * their own limits behind the login. Left out: health probes (the uptime
 * monitor and Render) and signed vendor webhooks, which come from a few
 * vendor addresses in bursts and prove themselves with a signature.
 *
 * The address is `req.ip`, which honours TRUST_PROXY_HOPS (common/http/trust-proxy.ts).
 * Counters live in memory, per process. Off in the automated tests
 * (NODE_ENV=test) unless PUBLIC_RATE_LIMIT=on; `PUBLIC_RATE_LIMIT=off` turns it off.
 */
@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  private readonly counter = new MinuteCounter();

  constructor(private readonly reflector: Reflector) {}

  /** The clock (tests move it). */
  protected currentTime(): number {
    return Date.now();
  }

  canActivate(context: ExecutionContext): boolean {
    if (context.getType() !== 'http') return true;
    if (!this.enabled()) return true;
    const reason = this.reflector.getAllAndOverride<string | undefined>(PUBLIC_ROUTE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (reason === undefined) return true;
    const request = context.switchToHttp().getRequest<Request>();
    if (PublicRateLimitGuard.exempt(request.path ?? '')) return true;

    const address = request.ip || request.socket?.remoteAddress || 'unknown';
    const app = (request.path ?? '').startsWith(`/${CUSTOMER_API_PREFIX}/`);
    const usual = Number(process.env.PUBLIC_RATE_LIMIT_PER_MINUTE) || DEFAULT_PUBLIC_RATE_LIMIT_PER_MINUTE;
    if (!this.counter.within(app ? `app:${address}` : address, app ? APP_RATE_LIMIT_PER_ADDRESS : usual, this.currentTime())) {
      throw new HttpException(
        { statusCode: HttpStatus.TOO_MANY_REQUESTS, message: 'Too many requests from this address. Wait a minute and try again.' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }

  /** Health probes and signed vendor webhooks are not counted. */
  static exempt(path: string): boolean {
    return /^\/health(\/|$)/.test(path) || /webhook/i.test(path) || /^\/telephony\//.test(path);
  }

  private enabled(): boolean {
    const setting = process.env.PUBLIC_RATE_LIMIT?.trim().toLowerCase();
    if (setting === 'off') return false;
    if (process.env.NODE_ENV === 'test') return setting === 'on';
    return true;
  }
}
