import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { nationalMobileDigits } from '../../common/phone/indian-mobile';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import type { RequestContext } from './customer-sign-in.service';

/** How far a phone came before it had an account, in order. */
export const APP_INSTALL_STEPS = ['opened', 'number', 'code_sent', 'code_ok', 'signed_in'] as const;
export type AppInstallStep = (typeof APP_INSTALL_STEPS)[number];

/** The app's own id is a UUID (customer/src/auth/installation.ts). Anything else is not our app and is not counted. */
const INSTALLATION = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const HOUR_MS = 60 * 60 * 1000;
/** New phones counted for one internet address in an hour: many phones share one carrier address, a script makes far more. */
export const NEW_INSTALLS_PER_ADDRESS_PER_HOUR = 600;
const ADDRESSES_KEPT = 5000;

/**
 * Counts the phones that open the Laboura app and how far each one comes before it has an account (CEO page "Laboura
 * app", owner, 26 Dec 2026). It only listens to calls the app makes anyway, never answers anything, and a failure here
 * never touches a sign-in.
 */
@Injectable()
export class AppInstallService {
  private readonly logger = new Logger(AppInstallService.name);
  private readonly fresh = new Map<string, { count: number; since: number }>();

  constructor(private readonly prisma: PrismaService) {}

  async record(ctx: RequestContext, step: AppInstallStep, extra: { phone?: unknown; accountId?: string } = {}): Promise<void> {
    try {
      await this.save(ctx, step, extra);
    } catch (error) {
      this.logger.warn(`App step "${step}" was not counted: ${error instanceof Error ? error.name : 'error'}`);
    }
  }

  private async save(ctx: RequestContext, step: AppInstallStep, { phone, accountId }: { phone?: unknown; accountId?: string }): Promise<void> {
    const installationId = ctx.installationId;
    if (!installationId || !INSTALLATION.test(installationId)) return;
    const now = new Date();
    const digits = typeof phone === 'string' ? nationalMobileDigits(phone) : '';
    const typed = !accountId && /^[6-9]\d{9}$/.test(digits);
    // Once there is an account, the account holds the number: the typed one is wiped. `undefined` leaves a field as it is.
    const phoneEncrypted = accountId ? null : typed ? encryptCallRoutingPhone(digits) : undefined;
    const numberAt = typed ? now : undefined;
    const known = await this.prisma.appInstall.findUnique({ where: { installationId }, select: { step: true, accountId: true } });
    if (!known) {
      if (!this.mayAdd(ctx.ip, now.getTime())) return;
      try {
        await this.prisma.appInstall.create({ data: { installationId, step, stepAt: now, firstOpenAt: now, lastOpenAt: now, accountId, phoneEncrypted, numberAt } });
      } catch (error) {
        // Two first calls at once: the other one made the row.
        if (!(error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002')) throw error;
      }
      return;
    }
    const further = APP_INSTALL_STEPS.indexOf(step) > APP_INSTALL_STEPS.indexOf(known.step as AppInstallStep);
    const keepAccount = !!known.accountId && !accountId;
    await this.prisma.appInstall.update({
      where: { installationId },
      data: {
        lastOpenAt: now,
        step: further ? step : undefined,
        stepAt: further ? now : undefined,
        accountId,
        phoneEncrypted: keepAccount ? undefined : phoneEncrypted,
        numberAt: keepAccount ? undefined : numberAt,
      },
    });
  }

  private mayAdd(ip: string | null | undefined, now: number): boolean {
    const key = ip ?? 'unknown';
    const seen = this.fresh.get(key);
    if (!seen || now - seen.since > HOUR_MS) {
      if (this.fresh.size >= ADDRESSES_KEPT) this.fresh.clear();
      this.fresh.set(key, { count: 1, since: now });
      return true;
    }
    seen.count += 1;
    return seen.count <= NEW_INSTALLS_PER_ADDRESS_PER_HOUR;
  }
}
