import { HttpStatus, Injectable } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { pinSignInOn } from '../../common/customer-auth/customer-signin-mode';
import { parseIndianMobile } from '../../common/phone/indian-mobile';
import { CustomerLinkingService } from './customer-linking.service';
import { CustomerOtpLimiter, OtpCaller } from './customer-otp-limiter.service';
import { CustomerSignInService, DeviceInput, RequestContext } from './customer-sign-in.service';

const MINUTE_MS = 60_000;
/** Wrong PINs in a row before the account locks. */
export const PIN_MAX_WRONG = 5;
/** Each lock is longer than the one before: 15 minutes, 1 hour, then 24 hours. */
export const PIN_LOCK_MINUTES = [15, 60, 24 * 60] as const;
/** How long a staff "let them set a new PIN" stays open. */
export const PIN_RESET_WINDOW_MINUTES = 30;
const BCRYPT_ROUNDS = 10;
/** PINs anyone would guess first: refused when setting. */
const WEAK_PINS = new Set(['0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999', '1234', '4321', '1212', '0123', '9876']);

export type PinStartState = 'create_pin' | 'enter_pin' | 'locked' | 'needs_help';

function err(code: (typeof CUSTOMER_ERROR_CODES)[keyof typeof CUSTOMER_ERROR_CODES], message: string, status: HttpStatus, extra: Record<string, unknown> = {}) {
  return new CustomerApiError(status, code, message, extra);
}

function requirePhone(value: unknown): string {
  const phone = parseIndianMobile(value);
  if (!phone) throw err(CUSTOMER_ERROR_CODES.PHONE_INVALID, 'Enter a 10-digit mobile number', HttpStatus.BAD_REQUEST, { field: 'phone' });
  return phone;
}

function requirePin(value: unknown, field = 'pin'): string {
  if (typeof value !== 'string' || !/^\d{4}$/.test(value)) {
    throw err(CUSTOMER_ERROR_CODES.VALIDATION, 'Enter 4 digits', HttpStatus.BAD_REQUEST, { field });
  }
  return value;
}

function pinModeOnly(): void {
  if (!pinSignInOn()) {
    throw err(CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Sign in with the code sent to your mobile', HttpStatus.CONFLICT);
  }
}

type PinAccount = {
  id: string;
  status: string;
  pinHash: string | null;
  pinFailedAttempts: number;
  pinLockedUntil: Date | null;
  pinLockCount: number;
  pinSetupAllowedUntil: Date | null;
  _count: { profiles: number };
};

const PIN_SELECT = {
  id: true, status: true, pinHash: true, pinFailedAttempts: true, pinLockedUntil: true, pinLockCount: true, pinSetupAllowedUntil: true,
  _count: { select: { profiles: { where: { status: 'active' } } } },
} as const;

/**
 * PIN sign-in (owner, 10 Dec 2026; CUSTOMER_SIGNIN_MODE=pin): the person types
 * the mobile number and sets a 4-digit PIN; later sign-ins and sensitive actions
 * ask for the PIN. No code is sent, so the number is not proven:
 *  - a new number gets a new, empty account (nothing the office made is linked
 *    by typing a number; a staff check on a call links it, `connectOfficeRecords`);
 *  - an existing account WITH profiles but no PIN (made with a code before, or
 *    one an agent's records joined) cannot be claimed here: Laboura checks the
 *    person on a call and opens a short window to set a PIN (staff route);
 *  - wrong PINs lock the account (15 min, 1 hour, then 24 hours) and also count
 *    against the phone, address and installation limits used for codes;
 *  - one installation or address can make only so many new accounts an hour.
 */
@Injectable()
export class CustomerPinService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly signIn: CustomerSignInService,
    private readonly limiter: CustomerOtpLimiter,
    private readonly audit: AuditService,
    private readonly linking: CustomerLinkingService,
  ) {}

  private caller(phone: string, ctx: RequestContext): OtpCaller {
    return { phone, ip: ctx.ip, installationId: ctx.installationId };
  }

  private async byPhone(phone: string): Promise<PinAccount | null> {
    return this.prisma.customerAccount.findUnique({ where: { phone }, select: PIN_SELECT });
  }

  private resetOpen(account: PinAccount, now: Date): boolean {
    return Boolean(account.pinSetupAllowedUntil && account.pinSetupAllowedUntil.getTime() > now.getTime());
  }

  private state(account: PinAccount | null, now: Date): { state: PinStartState; lockedUntil?: Date } {
    if (!account) return { state: 'create_pin' };
    if (account.status === 'blocked' || account.status === 'deleted') return { state: 'needs_help' };
    if (account.pinLockedUntil && account.pinLockedUntil.getTime() > now.getTime()) return { state: 'locked', lockedUntil: account.pinLockedUntil };
    if (this.resetOpen(account, now)) return { state: 'create_pin' };
    if (account.pinHash) return { state: 'enter_pin' };
    return account._count.profiles > 0 ? { state: 'needs_help' } : { state: 'create_pin' };
  }

  /** POST auth/pin/start: what the app shows next for this number. */
  async start(body: { phone?: unknown }, ctx: RequestContext) {
    pinModeOnly();
    const phone = requirePhone(body?.phone);
    if (!ctx.installationId) throw err(CUSTOMER_ERROR_CODES.INSTALLATION_REQUIRED, 'The app must send its installation id (X-Laboura-Installation)', HttpStatus.BAD_REQUEST);
    const now = this.clock.now();
    await this.limiter.assertCanVerify(this.caller(phone, ctx), now);
    return this.state(await this.byPhone(phone), now);
  }

  /** POST auth/pin/set: a new number, an account with no profiles and no PIN, or an open staff window. */
  async setPin(body: { phone?: unknown; pin?: unknown; pinAgain?: unknown; device?: DeviceInput; language?: unknown }, ctx: RequestContext) {
    pinModeOnly();
    const phone = requirePhone(body?.phone);
    const pin = requirePin(body?.pin);
    if (body?.pinAgain !== undefined && body.pinAgain !== pin) {
      throw err(CUSTOMER_ERROR_CODES.VALIDATION, 'The two PINs are not the same', HttpStatus.BAD_REQUEST, { field: 'pinAgain' });
    }
    if (WEAK_PINS.has(pin)) {
      throw err(CUSTOMER_ERROR_CODES.VALIDATION, 'This PIN is too easy to guess. Choose another.', HttpStatus.BAD_REQUEST, { field: 'pin' });
    }
    if (!ctx.installationId) throw err(CUSTOMER_ERROR_CODES.INSTALLATION_REQUIRED, 'The app must send its installation id (X-Laboura-Installation)', HttpStatus.BAD_REQUEST);
    const now = this.clock.now();
    await this.limiter.assertCanVerify(this.caller(phone, ctx), now);
    const existing = await this.byPhone(phone);
    const { state } = this.state(existing, now);
    if (state === 'enter_pin') throw err(CUSTOMER_ERROR_CODES.PIN_ALREADY_SET, 'This number already has a PIN. Enter it.', HttpStatus.CONFLICT);
    if (state === 'locked') throw this.lockedError(existing!.pinLockedUntil!);
    if (state === 'needs_help') {
      throw err(CUSTOMER_ERROR_CODES.PIN_NEEDS_HELP, 'Call or WhatsApp Laboura. We will check it is you and help you set a PIN.', HttpStatus.FORBIDDEN);
    }
    const pinHash = await bcrypt.hash(pin, BCRYPT_ROUNDS);
    let accountId: string;
    let reset = false;
    if (existing) {
      reset = Boolean(existing.pinHash);
      // Claim the row only if nobody set a PIN in between (two phones at once).
      const updated = await this.prisma.customerAccount.updateMany({
        where: {
          id: existing.id,
          OR: [{ pinHash: null }, { pinSetupAllowedUntil: { gt: now } }],
        },
        data: { pinHash, pinSetAt: now, pinFailedAttempts: 0, pinLockedUntil: null, pinSetupAllowedUntil: null },
      });
      if (updated.count !== 1) throw err(CUSTOMER_ERROR_CODES.PIN_ALREADY_SET, 'This number already has a PIN. Enter it.', HttpStatus.CONFLICT);
      accountId = existing.id;
      if (reset) {
        // A new PIN after a staff check: every other phone signed in to this account is signed out.
        await this.prisma.customerSession.updateMany({ where: { accountId, revokedAt: null }, data: { revokedAt: now, endedReason: 'pin_reset' } });
      }
    } else {
      // Nothing proves the number, so one phone or connection may take only so many new ones an hour.
      await this.limiter.claimNewPin(this.caller(phone, ctx), now);
      try {
        const account = await this.prisma.customerAccount.create({
          data: {
            phone,
            createdVia: 'pin',
            language: 'en',
            pinHash,
            pinSetAt: now,
            pinFailedAttempts: 0,
          },
          select: { id: true },
        });
        accountId = account.id;
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
          throw err(CUSTOMER_ERROR_CODES.PIN_ALREADY_SET, 'This number already has a PIN. Enter it.', HttpStatus.CONFLICT);
        }
        throw error;
      }
    }
    await this.signIn.assertAccountUsable(accountId);
    await this.audit.log({
      actorId: `customer:${accountId}`, action: reset ? 'customer.pin_reset_done' : 'customer.pin_set',
      entityType: 'customer_account', entityCode: accountId, after: { newAccount: !existing },
    });
    return this.signIn.openSession(accountId, 'pin', body?.device, ctx);
  }

  /** POST auth/pin/verify: sign in with the number and PIN. */
  async signInWithPin(body: { phone?: unknown; pin?: unknown; device?: DeviceInput }, ctx: RequestContext) {
    pinModeOnly();
    const phone = requirePhone(body?.phone);
    const pin = requirePin(body?.pin);
    if (!ctx.installationId) throw err(CUSTOMER_ERROR_CODES.INSTALLATION_REQUIRED, 'The app must send its installation id (X-Laboura-Installation)', HttpStatus.BAD_REQUEST);
    const now = this.clock.now();
    const caller = this.caller(phone, ctx);
    await this.limiter.assertCanVerify(caller, now);
    const account = await this.byPhone(phone);
    if (!account || !account.pinHash) {
      // Same answer as a wrong PIN for a number we don't know (no list of numbers).
      await this.limiter.recordWrongCode(caller, now, false);
      throw err(CUSTOMER_ERROR_CODES.PIN_INVALID, 'Wrong number or PIN', HttpStatus.BAD_REQUEST);
    }
    await this.checkPin(account, pin, caller, now);
    await this.signIn.assertAccountUsable(account.id);
    await this.audit.log({ actorId: `customer:${account.id}`, action: 'customer.sign_in', entityType: 'customer_account', entityCode: account.id, after: { method: 'pin' } });
    return this.signIn.openSession(account.id, 'pin', body?.device, ctx);
  }

  /** POST auth/step-up/pin: a sensitive action confirmed with the PIN (in place of a fresh code). */
  async stepUpWithPin(accountId: string, sessionId: string, body: { purpose?: unknown; pin?: unknown }, ctx: RequestContext) {
    pinModeOnly();
    const purpose = this.signIn.stepUpPurpose(body?.purpose);
    const pin = requirePin(body?.pin);
    const now = this.clock.now();
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { ...PIN_SELECT, phone: true } });
    if (!account.pinHash || !account.phone) {
      throw err(CUSTOMER_ERROR_CODES.STEP_UP_REQUIRED, 'Set a PIN first', HttpStatus.FORBIDDEN, { purpose });
    }
    const caller = this.caller(account.phone, ctx);
    await this.limiter.assertCanVerify(caller, now);
    await this.checkPin(account, pin, caller, now);
    return this.signIn.markStepUp(sessionId, purpose);
  }

  private lockedError(until: Date): CustomerApiError {
    return err(CUSTOMER_ERROR_CODES.PIN_LOCKED, 'Too many wrong PINs. Try again later, or call Laboura.', HttpStatus.TOO_MANY_REQUESTS, { lockedUntil: until });
  }

  private async checkPin(account: PinAccount, pin: string, caller: OtpCaller, now: Date): Promise<void> {
    if (account.pinLockedUntil && account.pinLockedUntil.getTime() > now.getTime()) throw this.lockedError(account.pinLockedUntil);
    const ok = await bcrypt.compare(pin, account.pinHash!);
    if (ok) {
      if (account.pinFailedAttempts !== 0 || account.pinLockedUntil) {
        await this.prisma.customerAccount.update({ where: { id: account.id }, data: { pinFailedAttempts: 0, pinLockedUntil: null } });
      }
      return;
    }
    await this.limiter.recordWrongCode(caller, now, true);
    const failed = account.pinFailedAttempts + 1;
    if (failed >= PIN_MAX_WRONG) {
      const minutes = PIN_LOCK_MINUTES[Math.min(account.pinLockCount, PIN_LOCK_MINUTES.length - 1)];
      const until = new Date(now.getTime() + minutes * MINUTE_MS);
      await this.prisma.customerAccount.update({
        where: { id: account.id },
        data: { pinFailedAttempts: 0, pinLockedUntil: until, pinLockCount: { increment: 1 } },
      });
      await this.audit.log({ actorId: `customer:${account.id}`, action: 'customer.pin_locked', entityType: 'customer_account', entityCode: account.id, after: { minutes } });
      throw this.lockedError(until);
    }
    await this.prisma.customerAccount.update({ where: { id: account.id }, data: { pinFailedAttempts: failed } });
    throw err(CUSTOMER_ERROR_CODES.PIN_INVALID, 'Wrong PIN', HttpStatus.BAD_REQUEST, { attemptsLeft: PIN_MAX_WRONG - failed });
  }

  /**
   * Staff (Team Lead, Manager, CEO): after checking the person on a call, opens a
   * 30-minute window in which that number can set a new PIN, and clears a lock.
   * The full number is needed (the staff member has it from the call); audited.
   */
  async allowPinReset(actor: { id: string; role: string }, body: { phone?: unknown; reason?: unknown }) {
    const phone = requirePhone(body?.phone);
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    if (reason.length < 5) throw err(CUSTOMER_ERROR_CODES.VALIDATION, 'Write how you checked it is the person (at least 5 letters)', HttpStatus.BAD_REQUEST, { field: 'reason' });
    const account = await this.prisma.customerAccount.findUnique({ where: { phone }, select: { id: true, status: true } });
    if (!account || account.status === 'deleted') throw err(CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'No app account has this number', HttpStatus.NOT_FOUND);
    // A blocked account answers `needs_help` whatever the window says: never tell staff the person can set a PIN.
    if (account.status === 'blocked') throw err(CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This app account is blocked. No new PIN can be set.', HttpStatus.CONFLICT);
    const now = this.clock.now();
    const until = new Date(now.getTime() + PIN_RESET_WINDOW_MINUTES * MINUTE_MS);
    await this.prisma.customerAccount.update({
      where: { id: account.id },
      data: { pinSetupAllowedUntil: until, pinLockedUntil: null, pinFailedAttempts: 0 },
    });
    await this.audit.log({
      actorId: actor.id, action: 'customer.pin_reset_allowed', entityType: 'customer_account', entityCode: account.id,
      after: { until: until.toISOString(), role: actor.role, reason },
    });
    return { accountId: account.id, allowedUntil: until };
  }

  /**
   * Staff (Team Lead, Manager, CEO), owner's call of 25 Dec 2026: while sign-in is by PIN the number is not
   * proven, so the records the office made on a call join a person's app account only after a staff member
   * checked on a call that the number is theirs. This is that step. In one go it:
   *  - links the office's records with this number to the number's app account (making the account when the
   *    person has not opened the app yet), marked `staff_confirmed`;
   *  - clears the account's PIN and signs every phone out, because whoever set that PIN was never checked
   *    (a stranger may have set the first PIN on this number);
   *  - opens the same 30-minute window as "forgot PIN", in which the person on the call sets a new PIN.
   * After the window a number with records and no PIN answers `needs_help` again. Nothing changes when the
   * office has no unlinked record with this number. The full number is needed; audited with the reason.
   */
  async connectOfficeRecords(actor: { id: string; role: string }, body: { phone?: unknown; reason?: unknown }) {
    const phone = requirePhone(body?.phone);
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 300) : '';
    if (reason.length < 5) throw err(CUSTOMER_ERROR_CODES.VALIDATION, 'Write how you checked it is the person (at least 5 letters)', HttpStatus.BAD_REQUEST, { field: 'reason' });
    const now = this.clock.now();
    const until = new Date(now.getTime() + PIN_RESET_WINDOW_MINUTES * MINUTE_MS);
    const done = await this.prisma.$transaction(async (tx) => {
      const existing = await tx.customerAccount.findUnique({ where: { phone }, select: { id: true, status: true } });
      if (existing && existing.status !== 'active') {
        throw err(CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This app account is blocked or being deleted. Nothing was connected.', HttpStatus.CONFLICT);
      }
      const account = existing ?? await tx.customerAccount.create({ data: { phone, createdVia: 'staff', language: 'en' }, select: { id: true, status: true } });
      const linked = await this.linking.linkByVerifiedPhone(account.id, phone, tx, 'staff_confirmed');
      // Throwing here also undoes the account made just above.
      if (linked.length === 0) throw err(CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'The office has no record with this number that is not already in the app', HttpStatus.NOT_FOUND);
      await tx.customerAccount.update({
        where: { id: account.id },
        data: { pinHash: null, pinSetAt: null, pinFailedAttempts: 0, pinLockedUntil: null, pinSetupAllowedUntil: until },
      });
      await tx.customerSession.updateMany({ where: { accountId: account.id, revokedAt: null }, data: { revokedAt: now, endedReason: 'records_connected' } });
      return { accountId: account.id, newAccount: !existing, linked };
    });
    await this.audit.log({
      actorId: actor.id, action: 'customer.records_connected', entityType: 'customer_account', entityCode: done.accountId,
      after: { until: until.toISOString(), role: actor.role, reason, newAccount: done.newAccount, linked: done.linked.map(({ kind, code }) => ({ kind, code })) },
    });
    return { accountId: done.accountId, allowedUntil: until, linked: done.linked.map(({ kind, code }) => ({ kind, code })) };
  }
}
