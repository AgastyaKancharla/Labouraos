import { appCodeSignInOn, pinSignInOn } from '../../common/customer-auth/customer-signin-mode';
import { ForbiddenException, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { mobileLookupValues, parseIndianMobile, sameIndianMobile } from '../../common/phone/indian-mobile';
import { sendPhoneChangedNotice } from '../../common/phone/phone-change-notice';
import { assertNotBanned } from '../conduct/permanent-ban.check';
import { MessagingService } from '../message/messaging.service';
import { CustomerAccountService } from '../customer-account/customer-account.service';
import { CustomerSignInService, RequestContext } from '../customer-account/customer-sign-in.service';

type Body = Record<string, unknown>;

/** One answer for every number that cannot be used (another account or record, a ban): no oracle. */
export const PHONE_CHANGE_IN_USE_MESSAGE = "This number can't be used for your account. Call Laboura for help.";

/** A non-owner whose number is the business's contact number (Codex #291): only the owner moves it. */
export const BUSINESS_NUMBER_OWNER_ONLY_MESSAGE = "Your number is also your business's contact number, and only the owner can change that. Ask us to change it.";

function phoneInUse(): CustomerApiError {
  return new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.PHONE_IN_USE, PHONE_CHANGE_IN_USE_MESSAGE);
}

function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/**
 * "Change my mobile number" in the Laboura app (owner, 6 Dec 2026). The guide: the old
 * number or an agent verifies the new one. So the person confirms with a code to the
 * CURRENT number (step-up `change_phone`), then a code to the NEW number; without the old
 * SIM an agent changes it (staff OTP flow). The account, its phone sign-in, and every
 * record of this account that carries the old number move to the new number together,
 * the old number is told, the old number's links and the account's other sessions end.
 */
@Injectable()
export class CustomerPhoneChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly signIn: CustomerSignInService,
    private readonly accounts: CustomerAccountService,
    private readonly audit: AuditService,
    @Optional() private readonly publicLinks?: PublicLinkStoreService,
    @Optional() private readonly messaging?: MessagingService,
    @Optional() private readonly switches?: RuntimeSwitchService,
  ) {}

  private newPhone(value: unknown): string {
    const phone = parseIndianMobile(value);
    if (!phone) {
      throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.PHONE_INVALID, 'Enter a 10-digit mobile number', { field: 'newPhone' });
    }
    return phone;
  }

  /** The account's current verified number; refuses an account being deleted. */
  private async currentPhone(accountId: string): Promise<string> {
    if (pinSignInOn() && !(await appCodeSignInOn(this.switches))) {
      // No codes while sign-in is by PIN (owner, 10 Dec 2026): an agent changes the number after a call.
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.SIGN_IN_BY_PIN, 'To change your mobile number, call or WhatsApp Laboura.');
    }
    const account = await this.prisma.customerAccount.findUniqueOrThrow({
      where: { id: accountId },
      select: { phone: true, phoneVerifiedAt: true, status: true },
    });
    if (account.status === 'deletion_requested') {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
    }
    if (!account.phone || !account.phoneVerifiedAt) {
      throw new CustomerApiError(HttpStatus.FORBIDDEN, CUSTOMER_ERROR_CODES.PHONE_REQUIRED, 'Verify your mobile number first');
    }
    return account.phone;
  }

  /** Another account (or its phone sign-in), another person's record or a permanent ban: one generic 409. */
  private async assertUsable(accountId: string, oldPhone: string, newPhone: string): Promise<void> {
    if (sameIndianMobile(oldPhone, newPhone)) {
      throw new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, 'This is already your number', { field: 'newPhone' });
    }
    const values = mobileLookupValues(newPhone);
    const [account, jobSeeker, referral, business] = await Promise.all([
      this.prisma.customerAccount.findFirst({
        where: { id: { not: accountId }, OR: [{ phone: { in: values } }, { identities: { some: { provider: 'phone', subject: { in: values } } } }] },
        select: { id: true },
      }),
      this.prisma.jobSeeker.findFirst({ where: { phone: { in: values } }, select: { id: true } }),
      this.prisma.referral.findFirst({ where: { phone: { in: values } }, select: { id: true } }),
      this.prisma.business.findFirst({ where: { phone: { in: values } }, select: { id: true } }),
    ]);
    if (account || jobSeeker || referral || business) throw phoneInUse();
    try {
      await assertNotBanned(this.prisma, { phone: newPhone });
    } catch (error) {
      if (error instanceof ForbiddenException) throw phoneInUse();
      throw error;
    }
  }

  /** POST /me/phone-change/send: after the step-up on the current number, a code to the new number. */
  async send(accountId: string, sessionId: string, body: Body, ctx: RequestContext) {
    await this.signIn.assertFreshStepUp(sessionId, 'change_phone');
    const oldPhone = await this.currentPhone(accountId);
    const newPhone = this.newPhone(body?.newPhone);
    await this.assertUsable(accountId, oldPhone, newPhone);
    return this.signIn.sendChangePhoneCode(accountId, newPhone, {
      requestId: body?.requestId,
      humanCheckToken: body?.humanCheckToken,
      channel: body?.channel,
    }, ctx);
  }

  /** The missed-call row for a "lost old SIM" request: one per code, prefixed per account (one open at a time). */
  static lostOldCallId(accountId: string, requestId: string): string {
    return `phone-change:${accountId}:${requestId}`;
  }

  /**
   * POST /me/phone-change/lost-old/send (addendum, 6 Dec 2026): "I don't have my old number".
   * No step-up (the old SIM is gone); the same checks on the new number, then a code to it.
   */
  async lostOldSend(accountId: string, body: Body, ctx: RequestContext) {
    const oldPhone = await this.currentPhone(accountId);
    const newPhone = this.newPhone(body?.newPhone);
    await this.assertUsable(accountId, oldPhone, newPhone);
    return this.signIn.sendChangePhoneCode(accountId, newPhone, {
      requestId: body?.requestId,
      humanCheckToken: body?.humanCheckToken,
      channel: body?.channel,
    }, ctx);
  }

  /**
   * POST /me/phone-change/lost-old/verify: the code proves the NEW number; nothing is swapped.
   * The new number goes on the missed-call list, so an agent calls it, checks it is him (as
   * staff do today) and changes the number with the staff edit, which moves this account too.
   */
  async lostOldVerify(accountId: string, body: Body, ctx: RequestContext) {
    const oldPhone = await this.currentPhone(accountId);
    const newPhone = this.newPhone(body?.newPhone);
    await this.assertUsable(accountId, oldPhone, newPhone);
    const prefix = CustomerPhoneChangeService.lostOldCallId(accountId, '');
    const openRequest = () => this.prisma.callbackTask.findFirst({
      where: { callId: { startsWith: prefix }, status: { in: ['pending', 'assigned'] } },
      select: { id: true },
    });
    if (await openRequest()) return { requested: true, alreadyOpen: true };
    await this.signIn.checkChangePhoneCode(accountId, newPhone, body?.requestId, body?.code, ctx);
    const profiles = await this.prisma.customerProfile.findMany({
      where: { accountId, status: 'active' },
      orderBy: { createdAt: 'asc' },
      select: { jobSeekerId: true, jobSeeker: { select: { code: true } }, referral: { select: { code: true } }, business: { select: { code: true } } },
    });
    const codes = [...new Set(profiles.map((p) => p.jobSeeker?.code ?? p.referral?.code ?? p.business?.code).filter((c): c is string => Boolean(c)))];
    const jobSeekerId = profiles.find((p) => p.jobSeekerId)?.jobSeekerId ?? null;
    const callId = CustomerPhoneChangeService.lostOldCallId(accountId, String(body?.requestId));
    let created: boolean;
    try {
      // One open request per account, even for two codes verified at once (Codex #291): the open
      // check and the new row run under one per-account lock.
      created = await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`phone-change-lost-old:${accountId}`}))`);
        const open = await tx.callbackTask.findFirst({
          where: { callId: { startsWith: prefix }, status: { in: ['pending', 'assigned'] } },
          select: { id: true },
        });
        if (open) return false;
        await tx.callbackTask.create({
          data: {
            callId,
            phone: newPhone,
            jobSeekerId,
            callerName: `Change of mobile (old SIM lost)${codes.length ? ` · ${codes.join(', ')}` : ''}`.slice(0, 190),
            status: 'pending',
          },
        });
        return true;
      });
    } catch (error) {
      // The same code sent twice: already on the list.
      if (!isUniqueViolation(error)) throw error;
      created = false;
    }
    if (!created) return { requested: true, alreadyOpen: true };
    await this.audit.log({
      actorId: `customer:${accountId}`,
      action: 'customer.phone_change_requested',
      entityType: 'customer_account',
      entityCode: accountId,
      // Never the number: which records, and that the new number passed its code.
      after: { records: codes, newNumberVerifiedByCode: true, via: 'missed_call_list' },
      reason: 'Old SIM lost: the new number passed its code and an agent will call it to check and change the number',
    });
    return { requested: true };
  }

  /** POST /me/phone-change/verify: the new number's code, then the swap (decision 1). */
  async verify(accountId: string, sessionId: string, body: Body, ctx: RequestContext) {
    await this.signIn.assertFreshStepUp(sessionId, 'change_phone');
    const oldPhone = await this.currentPhone(accountId);
    const newPhone = this.newPhone(body?.newPhone);
    await this.assertUsable(accountId, oldPhone, newPhone);
    await this.signIn.checkChangePhoneCode(accountId, newPhone, body?.requestId, body?.code, ctx);
    await this.signIn.consumeStepUp(sessionId, 'change_phone');

    const now = this.clock.now();
    const profiles = await this.prisma.customerProfile.findMany({
      where: { accountId, status: 'active' },
      select: {
        id: true,
        role: true,
        jobSeeker: { select: { id: true, code: true, phone: true } },
        referral: { select: { id: true, code: true, phone: true } },
        business: { select: { id: true, code: true, phone: true, additionalContactPhone: true } },
        branch: { select: { id: true, contactPersonPhone: true } },
      },
    });
    // Only records that carry the old number move (a business someone was invited to keeps its own number).
    const jobSeekers = uniqueById(profiles.map((p) => p.jobSeeker).filter((r): r is NonNullable<typeof r> => Boolean(r && sameIndianMobile(r.phone, oldPhone))));
    const referrals = uniqueById(profiles.map((p) => p.referral).filter((r): r is NonNullable<typeof r> => Boolean(r && sameIndianMobile(r.phone, oldPhone))));
    // A business's own number moves only with its owner (owner-only rule for business details, Codex #291).
    // A manager or supervisor whose number is the business's contact number cannot move it here: refused,
    // rather than leaving that profile cut off (stillMine) after the swap. The team changes it.
    const onBusinessNumber = profiles.filter((p) => !p.branch && p.business && sameIndianMobile(p.business.phone, oldPhone));
    if (onBusinessNumber.some((p) => p.role !== 'owner')) {
      throw new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, BUSINESS_NUMBER_OWNER_ONLY_MESSAGE);
    }
    const businesses = uniqueById(onBusinessNumber.map((p) => p.business).filter((r): r is NonNullable<typeof r> => Boolean(r)));
    const branchIds = [...new Set(profiles.map((p) => p.branch).filter((b): b is NonNullable<typeof b> => Boolean(b && sameIndianMobile(b.contactPersonPhone, oldPhone))).map((b) => b.id))];
    const oldValues = mobileLookupValues(oldPhone);

    let otherSessionsEnded = 0;
    try {
      otherSessionsEnded = await this.prisma.$transaction(async (tx) => {
        await tx.customerAccount.update({ where: { id: accountId }, data: { phone: newPhone, phoneVerifiedAt: now } });
        await tx.customerIdentity.updateMany({
          where: { accountId, provider: 'phone', subject: { in: oldValues } },
          data: { subject: newPhone, verifiedAt: now },
        });
        for (const row of jobSeekers) {
          await tx.jobSeeker.update({ where: { id: row.id }, data: { phone: newPhone, phoneVerified: true } });
        }
        for (const row of referrals) {
          await tx.referral.update({ where: { id: row.id }, data: { phone: newPhone, phoneVerified: true } });
        }
        for (const row of businesses) {
          await tx.business.update({ where: { id: row.id }, data: { phone: newPhone, phoneVerified: true } });
          await tx.business.updateMany({ where: { id: row.id, additionalContactPhone: { in: oldValues } }, data: { additionalContactPhone: newPhone } });
        }
        if (branchIds.length) {
          await tx.businessBranch.updateMany({ where: { id: { in: branchIds }, contactPersonPhone: { in: oldValues } }, data: { contactPersonPhone: newPhone } });
        }
        // Every other phone signed in to this account signs in again with the new number.
        const ended = await tx.customerSession.updateMany({
          where: { accountId, id: { not: sessionId }, revokedAt: null },
          data: { revokedAt: now, endedReason: 'phone_changed' },
        });
        return ended.count;
      });
    } catch (error) {
      // Someone took the number between the check and the swap.
      if (isUniqueViolation(error)) throw phoneInUse();
      throw error;
    }

    // The old number's links stop working (as when staff change a number).
    let linksRevoked = 0;
    if (this.publicLinks) {
      for (const row of jobSeekers) linksRevoked += (await this.publicLinks.revokeActive('registration', 'job_seeker', row.id, now)).count;
      for (const row of referrals) linksRevoked += (await this.publicLinks.revokeActive('referral_registration', 'referral', row.id, now)).count;
    }
    await this.audit.log({
      actorId: `customer:${accountId}`,
      action: 'customer.phone_changed',
      entityType: 'customer_account',
      entityCode: accountId,
      // Never a number in the audit row: only which records moved.
      after: {
        records: [...jobSeekers, ...referrals, ...businesses].map((r) => r.code),
        branches: branchIds.length,
        otherSessionsEnded,
        linksRevoked,
        verifiedBy: 'code_to_old_and_new_number',
      },
      reason: 'Mobile number changed in the Laboura app (code to the old and the new number)',
    });
    // M3: the old number is told, once per record.
    for (const row of jobSeekers) await sendPhoneChangedNotice(this.messaging, { subjectType: 'job_seeker', subjectId: row.id, code: row.code, oldPhone, newPhone });
    for (const row of referrals) await sendPhoneChangedNotice(this.messaging, { subjectType: 'referral', subjectId: row.id, code: row.code, oldPhone, newPhone });
    for (const row of businesses) await sendPhoneChangedNotice(this.messaging, { subjectType: 'business', subjectId: row.id, code: row.code, oldPhone, newPhone });

    return { account: await this.accounts.me(accountId) };
  }
}

function uniqueById<T extends { id: string }>(rows: T[]): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => (seen.has(row.id) ? false : (seen.add(row.id), true)));
}
