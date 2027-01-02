import { HttpStatus, Injectable, Logger, Optional } from '@nestjs/common';
import * as bcrypt from 'bcrypt';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { appCodeSignInOn, customerPhoneProven, customerPhoneStaffChecked, pinSignInOn, signupCodeOn, STAFF_CHECKED_IDENTITY, STAFF_CHECKED_SELECT } from '../../common/customer-auth/customer-signin-mode';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { parseIndianMobile } from '../../common/phone/indian-mobile';
import { CustomerLinkingService, LinkedProfile } from './customer-linking.service';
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

export interface PinStart {
  state: PinStartState;
  lockedUntil?: Date;
  /** Switch app_signup_code: this number is proven with a code first, then the PIN is set. */
  codeNeeded?: true;
  /** Switch app_signup_code: "Forgot PIN" works by a code, with no call to Laboura. */
  resetByCode?: true;
}

/** What says the number belongs to the person setting the PIN. */
type PinProof = 'code' | 'staff' | 'none';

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
  phone: string | null;
  phoneVerifiedAt: Date | null;
  identities: Array<{ subject: string }>;
  status: string;
  pinHash: string | null;
  pinFailedAttempts: number;
  pinLockedUntil: Date | null;
  pinLockCount: number;
  pinSetupAllowedUntil: Date | null;
  /** One active profile at most: only whether there is any. */
  profiles: Array<{ id: string }>;
};

const PIN_SELECT = {
  id: true, phone: true, phoneVerifiedAt: true, status: true, pinHash: true, pinFailedAttempts: true, pinLockedUntil: true, pinLockCount: true, pinSetupAllowedUntil: true,
  identities: STAFF_CHECKED_SELECT,
  // Not `_count`: Prisma counts the profiles of every account for it (load test, 28 Dec 2026).
  profiles: { where: { status: 'active' }, select: { id: true }, take: 1 },
} as const;

/**
 * PIN sign-in (owner, 10 Dec 2026; CUSTOMER_SIGNIN_MODE=pin): the person types
 * the mobile number and sets a 4-digit PIN; later sign-ins and sensitive actions
 * ask for the PIN.
 *
 * With the CEO's switch app_signup_code on (owner, 25 Dec 2026: a code once at
 * sign-up, the PIN after that), a WhatsApp code proves the number before the PIN is set:
 *  - a new number, an account whose number was never proven (also one that has a
 *    PIN: whoever set it was not checked) and an account with no PIN type a code first;
 *  - "Forgot PIN" is the same code. A new PIN signs every other phone out;
 *  - the records the office made with that number join the account by themselves;
 *  - a person with no WhatsApp calls Laboura: in the 30 minutes staff open, no code
 *    is asked for, and that number then counts as checked by staff.
 *
 * With the switch off no code is sent, so the number is not proven:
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
  private readonly logger = new Logger(CustomerPinService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly signIn: CustomerSignInService,
    private readonly limiter: CustomerOtpLimiter,
    private readonly audit: AuditService,
    private readonly linking: CustomerLinkingService,
    // Global in the app; absent in a test that builds only this service: codes then read as off.
    @Optional() private readonly switches?: RuntimeSwitchService,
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

  /** The number is this person's: proven by a code, or checked by staff on a call. */
  private known(account: PinAccount): boolean {
    return customerPhoneProven(account) || customerPhoneStaffChecked(account);
  }

  private state(account: PinAccount | null, now: Date, codesOn: boolean, codeAccounts = false): PinStart {
    if (!account) return codesOn ? { state: 'create_pin', codeNeeded: true } : { state: 'create_pin' };
    if (account.status === 'blocked' || account.status === 'deleted') return { state: 'needs_help' };
    const locked = Boolean(account.pinLockedUntil && account.pinLockedUntil.getTime() > now.getTime());
    if (codesOn) {
      if (!locked && this.resetOpen(account, now)) return { state: 'create_pin' };
      // No PIN yet, or a PIN set by someone who was never checked: the code comes first, then a new PIN.
      if (!account.pinHash || !this.known(account)) return { state: 'create_pin', codeNeeded: true };
      return locked ? { state: 'locked', lockedUntil: account.pinLockedUntil!, resetByCode: true } : { state: 'enter_pin', resetByCode: true };
    }
    if (locked) return { state: 'locked', lockedUntil: account.pinLockedUntil! };
    if (this.resetOpen(account, now)) return { state: 'create_pin' };
    if (account.pinHash) return { state: 'enter_pin' };
    // Switch app_code_sign_in: this number was proven by a code and its owner uses no PIN, so nobody may set a first one on it.
    if (codeAccounts && customerPhoneProven(account)) return { state: 'needs_help' };
    return account.profiles.length > 0 ? { state: 'needs_help' } : { state: 'create_pin' };
  }

  private requireInstallation(ctx: RequestContext): void {
    if (!ctx.installationId) throw err(CUSTOMER_ERROR_CODES.INSTALLATION_REQUIRED, 'The app must send its installation id (X-Laboura-Installation)', HttpStatus.BAD_REQUEST);
  }

  private needsHelp(): CustomerApiError {
    return err(CUSTOMER_ERROR_CODES.PIN_NEEDS_HELP, 'Call or WhatsApp Laboura. We will check it is you and help you set a PIN.', HttpStatus.FORBIDDEN);
  }

  /** POST auth/pin/start: what the app shows next for this number. */
  async start(body: { phone?: unknown }, ctx: RequestContext): Promise<PinStart> {
    pinModeOnly();
    const phone = requirePhone(body?.phone);
    this.requireInstallation(ctx);
    const now = this.clock.now();
    await this.limiter.assertCanVerify(this.caller(phone, ctx), now);
    return this.state(await this.byPhone(phone), now, await signupCodeOn(this.switches), await appCodeSignInOn(this.switches));
  }

  /** The code routes exist only while the switch is on, and never for a blocked account. */
  private async codeAllowed(phone: string): Promise<void> {
    pinModeOnly();
    if (!(await signupCodeOn(this.switches))) throw err(CUSTOMER_ERROR_CODES.SIGN_IN_BY_PIN, 'Codes are off for now. Use your PIN.', HttpStatus.CONFLICT);
    const account = await this.byPhone(phone);
    if (account && (account.status === 'blocked' || account.status === 'deleted')) throw this.needsHelp();
  }

  /** POST auth/pin/code/send: the code before a PIN is set (sign-up and "Forgot PIN"). `requestId` asks again for the same one. */
  async sendCode(body: { phone?: unknown; requestId?: unknown; humanCheckToken?: unknown; channel?: unknown }, ctx: RequestContext) {
    const phone = requirePhone(body?.phone);
    this.requireInstallation(ctx);
    await this.codeAllowed(phone);
    return this.signIn.sendPinSetupOtp(phone, body ?? {}, ctx);
  }

  /**
   * POST auth/pin/code/check: the right code opens no session, it only lets this phone set the PIN within its 5 minutes.
   * `found` says which profiles that number opens, so the person sees their own before the PIN, or that there is none
   * (owner, 26 Dec 2026). If it cannot be read, it is left out and the app goes on to the PIN as before.
   */
  async checkCode(body: { phone?: unknown; requestId?: unknown; code?: unknown }, ctx: RequestContext) {
    const phone = requirePhone(body?.phone);
    this.requireInstallation(ctx);
    await this.codeAllowed(phone);
    await this.signIn.checkPinSetupOtp(phone, body?.requestId, body?.code, ctx);
    const found = await this.linking.foundFor(phone).catch((error: unknown) => {
      this.logger.warn(`The profiles of a checked number could not be read: ${error instanceof Error ? error.name : 'error'}`);
      return undefined;
    });
    return found ? { checked: true, found } : { checked: true };
  }

  /**
   * POST auth/pin/set. Codes off: a new number, an account with no profiles and no PIN, or an open staff window.
   * Codes on: the number was just proven by a code (`otpRequestId`), or a staff window is open.
   */
  async setPin(
    body: { phone?: unknown; pin?: unknown; pinAgain?: unknown; otpRequestId?: unknown; device?: DeviceInput; language?: unknown },
    ctx: RequestContext,
  ) {
    pinModeOnly();
    const phone = requirePhone(body?.phone);
    const pin = requirePin(body?.pin);
    if (body?.pinAgain !== undefined && body.pinAgain !== pin) {
      throw err(CUSTOMER_ERROR_CODES.VALIDATION, 'The two PINs are not the same', HttpStatus.BAD_REQUEST, { field: 'pinAgain' });
    }
    if (WEAK_PINS.has(pin)) {
      throw err(CUSTOMER_ERROR_CODES.VALIDATION, 'This PIN is too easy to guess. Choose another.', HttpStatus.BAD_REQUEST, { field: 'pin' });
    }
    this.requireInstallation(ctx);
    const now = this.clock.now();
    await this.limiter.assertCanVerify(this.caller(phone, ctx), now);
    const existing = await this.byPhone(phone);
    const codesOn = await signupCodeOn(this.switches);
    const view = this.state(existing, now, codesOn, await appCodeSignInOn(this.switches));
    if (view.state === 'needs_help') throw this.needsHelp();
    let proof: PinProof;
    if (view.state === 'create_pin' && !view.codeNeeded) proof = existing && this.resetOpen(existing, now) ? 'staff' : 'none';
    else if (codesOn && body?.otpRequestId) proof = 'code';
    else if (view.state === 'enter_pin') throw err(CUSTOMER_ERROR_CODES.PIN_ALREADY_SET, 'This number already has a PIN. Enter it.', HttpStatus.CONFLICT);
    else if (view.state === 'locked') throw this.lockedError(existing!.pinLockedUntil!);
    else throw this.codeNeeded();

    // Used up here, so one code sets one PIN; before the slow hash, so junk requests cost nothing.
    if (proof === 'code') await this.signIn.usePinSetupOtp(phone, body.otpRequestId, ctx);
    const pinHash = await bcrypt.hash(pin, BCRYPT_ROUNDS);
    const reset = Boolean(existing?.pinHash);
    const accountId = existing ? existing.id : await this.newAccount(phone, pinHash, proof, now, ctx);
    if (existing) {
      const updated = await this.prisma.customerAccount.updateMany({
        where: {
          id: existing.id,
          phone,
          // With no code: claim the row only if nobody set a PIN in between (two phones at once).
          ...(proof === 'code' ? {} : { OR: [{ pinHash: null }, { pinSetupAllowedUntil: { gt: now } }] }),
        },
        data: {
          pinHash, pinSetAt: now, pinFailedAttempts: 0, pinLockedUntil: null, pinSetupAllowedUntil: null,
          pinLockCount: proof === 'code' ? 0 : undefined,
          // Nobody checked who sets a first PIN with no proof, so an older proof of the number does not speak for them.
          phoneVerifiedAt: proof === 'code' ? now : proof === 'none' ? null : undefined,
        },
      });
      if (updated.count !== 1) throw err(CUSTOMER_ERROR_CODES.PIN_ALREADY_SET, 'This number already has a PIN. Enter it.', HttpStatus.CONFLICT);
      if (reset || proof === 'code') {
        // A new PIN after a check: every other phone signed in to this account is signed out.
        await this.prisma.customerSession.updateMany({ where: { accountId, revokedAt: null }, data: { revokedAt: now, endedReason: 'pin_reset' } });
      }
    }
    await this.signIn.assertAccountUsable(accountId);
    let linked: LinkedProfile[] = [];
    if (proof !== 'none') await this.keepProof(accountId, phone, proof === 'code' ? 'phone' : STAFF_CHECKED_IDENTITY, now);
    // A code proved the number, or staff checked it on a call, so the records the office made with it are this person's.
    if (proof !== 'none' && (existing?.status ?? 'active') === 'active') {
      linked = await this.linking.linkByVerifiedPhone(accountId, phone, this.prisma, proof === 'code' ? 'phone_match' : 'staff_confirmed');
    }
    await this.audit.log({
      actorId: `customer:${accountId}`, action: reset ? 'customer.pin_reset_done' : 'customer.pin_set',
      entityType: 'customer_account', entityCode: accountId, after: { newAccount: !existing, proof, linked: linked.length },
    });
    return this.signIn.openSession(accountId, 'pin', body?.device, ctx, linked, proof === 'code');
  }

  private codeNeeded(): CustomerApiError {
    return err(CUSTOMER_ERROR_CODES.PIN_CODE_NEEDED, 'Confirm your number with the code we send on WhatsApp first. If the app does not ask for it, update the app.', HttpStatus.FORBIDDEN);
  }

  private async newAccount(phone: string, pinHash: string, proof: PinProof, now: Date, ctx: RequestContext): Promise<string> {
    // Nothing proves the number, so one phone or connection may take only so many new ones an hour (codes have their own limits).
    if (proof !== 'code') await this.limiter.claimNewPin(this.caller(phone, ctx), now);
    try {
      const account = await this.prisma.customerAccount.create({
        data: { phone, createdVia: 'pin', language: 'en', pinHash, pinSetAt: now, pinFailedAttempts: 0, phoneVerifiedAt: proof === 'code' ? now : null },
        select: { id: true },
      });
      return account.id;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw err(CUSTOMER_ERROR_CODES.PIN_ALREADY_SET, 'This number already has a PIN. Enter it.', HttpStatus.CONFLICT);
      }
      throw error;
    }
  }

  /** What proved the number, on the account that has it now. */
  private async keepProof(accountId: string, phone: string, provider: string, now: Date): Promise<void> {
    await this.prisma.customerIdentity.upsert({
      where: { provider_subject: { provider, subject: phone } },
      create: { accountId, provider, subject: phone, verifiedAt: now, lastUsedAt: now },
      update: { accountId, verifiedAt: now, lastUsedAt: now },
    });
  }

  /** POST auth/pin/verify: sign in with the number and PIN. */
  async signInWithPin(body: { phone?: unknown; pin?: unknown; device?: DeviceInput }, ctx: RequestContext) {
    pinModeOnly();
    const phone = requirePhone(body?.phone);
    const pin = requirePin(body?.pin);
    this.requireInstallation(ctx);
    const now = this.clock.now();
    const caller = this.caller(phone, ctx);
    await this.limiter.assertCanVerify(caller, now);
    const account = await this.byPhone(phone);
    if (!account || !account.pinHash) {
      // Same answer as a wrong PIN for a number we don't know (no list of numbers).
      await this.limiter.recordWrongCode(caller, now, false);
      throw err(CUSTOMER_ERROR_CODES.PIN_INVALID, 'Wrong number or PIN', HttpStatus.BAD_REQUEST);
    }
    // Codes on: a PIN set by someone who was never checked opens nothing. The person types a code and sets a new one.
    if (account.status === 'active' && (await signupCodeOn(this.switches)) && !this.known(account)) throw this.codeNeeded();
    await this.checkPin(account, pin, caller, now);
    await this.signIn.assertAccountUsable(account.id);
    // A record the team made after this account joins at the next sign-in; only for a number a code has proven.
    const linked = account.status === 'active' && customerPhoneProven(account) ? await this.linking.linkByVerifiedPhone(account.id, phone) : [];
    await this.audit.log({
      actorId: `customer:${account.id}`, action: 'customer.sign_in', entityType: 'customer_account', entityCode: account.id,
      after: { method: 'pin', linked: linked.length },
    });
    return this.signIn.openSession(account.id, 'pin', body?.device, ctx, linked);
  }

  /** POST auth/step-up/pin: a sensitive action confirmed with the PIN (in place of a fresh code). */
  async stepUpWithPin(accountId: string, sessionId: string, body: { purpose?: unknown; pin?: unknown }, ctx: RequestContext) {
    pinModeOnly();
    const purpose = this.signIn.stepUpPurpose(body?.purpose);
    const pin = requirePin(body?.pin);
    const now = this.clock.now();
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: PIN_SELECT });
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

  /**
   * A try is counted BEFORE the PIN is compared, in one statement in the database. Counting it afterwards let many guesses
   * sent at the same moment all read "no wrong tries yet" and all be compared (found 26 Dec 2026).
   */
  private async checkPin(account: PinAccount, pin: string, caller: OtpCaller, now: Date): Promise<void> {
    if (account.pinLockedUntil && account.pinLockedUntil.getTime() > now.getTime()) throw this.lockedError(account.pinLockedUntil);
    const [claimed] = await this.prisma.customerAccount.updateManyAndReturn({
      where: {
        id: account.id, pinHash: account.pinHash, pinFailedAttempts: { lt: PIN_MAX_WRONG },
        OR: [{ pinLockedUntil: null }, { pinLockedUntil: { lte: now } }],
      },
      data: { pinFailedAttempts: { increment: 1 } },
      select: { pinFailedAttempts: true },
    });
    // The tries are used up by guesses still being compared (or cut off half-way), or a lock or a new PIN came in between.
    if (!claimed) throw this.lockedError(await this.lockPin(account.id, now));
    if (await bcrypt.compare(pin, account.pinHash!)) {
      await this.prisma.customerAccount.updateMany({ where: { id: account.id, pinHash: account.pinHash }, data: { pinFailedAttempts: 0, pinLockedUntil: null } });
      return;
    }
    await this.limiter.recordWrongCode(caller, now, true);
    if (claimed.pinFailedAttempts >= PIN_MAX_WRONG) throw this.lockedError(await this.lockPin(account.id, now));
    throw err(CUSTOMER_ERROR_CODES.PIN_INVALID, 'Wrong PIN', HttpStatus.BAD_REQUEST, { attemptsLeft: PIN_MAX_WRONG - claimed.pinFailedAttempts });
  }

  /** Locks an account whose tries are used up, once however many guesses arrive together. Returns when the lock ends. */
  private async lockPin(accountId: string, now: Date): Promise<Date> {
    const row = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { pinLockCount: true, pinLockedUntil: true } });
    const minutes = PIN_LOCK_MINUTES[Math.min(row.pinLockCount, PIN_LOCK_MINUTES.length - 1)];
    const until = new Date(now.getTime() + minutes * MINUTE_MS);
    const locked = await this.prisma.customerAccount.updateMany({
      where: { id: accountId, pinFailedAttempts: { gte: PIN_MAX_WRONG }, pinLockCount: row.pinLockCount },
      data: { pinFailedAttempts: 0, pinLockedUntil: until, pinLockCount: { increment: 1 } },
    });
    if (locked.count === 1) {
      await this.audit.log({ actorId: `customer:${accountId}`, action: 'customer.pin_locked', entityType: 'customer_account', entityCode: accountId, after: { minutes } });
      return until;
    }
    const after = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { pinLockedUntil: true } });
    return after.pinLockedUntil && after.pinLockedUntil.getTime() > now.getTime() ? after.pinLockedUntil : new Date(now.getTime() + MINUTE_MS);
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
    let account = await this.prisma.customerAccount.findUnique({ where: { phone }, select: { id: true, status: true } });
    // Codes on: a person with no WhatsApp cannot sign up by themselves, so the check on the call also makes the account.
    const newAccount = !account && (await signupCodeOn(this.switches));
    if (newAccount) account = await this.prisma.customerAccount.create({ data: { phone, createdVia: 'staff', language: 'en' }, select: { id: true, status: true } });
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
      after: { until: until.toISOString(), role: actor.role, reason, ...(newAccount ? { newAccount } : {}) },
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
