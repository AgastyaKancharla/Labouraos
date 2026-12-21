import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';
import { SYSTEM_ACTOR_ID } from '../../common/audit/system-actor';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { PricingService } from '../pricing/pricing.service';
import { IdService } from '../../common/id/id.service';
import { AuditService } from '../../common/audit/audit.service';
import { MessagingService } from '../message/messaging.service';
import { OtpService } from '../../common/otp/otp.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { decryptCallRoutingPhone } from '../staff/call-routing-key';
import { publicPageLink } from '../../common/public-pages';
import {
  encryptPayoutValue,
  getPayoutAccountKey,
  hashPayoutValue,
  maskPayoutValue,
  normalizePayoutValue,
} from './payout-account-key';
import { CreatePayoutLinkDto } from './dto/create-payout-link.dto';
import { SubmitPayoutAccountDto } from './dto/submit-payout-account.dto';
import { testModeFields } from '../../common/otp/otp-test-mode';
import { CustomerNotificationHooks } from '../customer-notification/customer-notification-hooks.service';

function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length <= 4) return '***';
  return `+91 ******${digits.slice(-4)}`;
}

@Injectable()
export class PayoutAccountService {
  private ttlMs = 24 * 60 * 60 * 1000; // 24 hours

  constructor(
    private readonly prisma: PrismaService,
    private readonly publicLinks: PublicLinkStoreService,
    private readonly pricingService: PricingService,
    private readonly idService: IdService,
    private readonly auditService: AuditService,
    private readonly messagingService: MessagingService,
    private readonly otpService: OtpService,
    private readonly reviewFlagService: ReviewFlagService,
    @Optional() private readonly customerNotifications?: CustomerNotificationHooks,
  ) {
    getPayoutAccountKey();
  }

  setTtlMs(ttlMs: number) {
    this.ttlMs = ttlMs;
  }

  async createPayoutLink(
    actorId: string,
    actorRole: string,
    dto: CreatePayoutLinkDto,
    now = new Date(),
  ) {
    const submittedFields = Object.keys(dto as unknown as Record<string, unknown>);
    if (submittedFields.some((field) => !['ownerType', 'ownerId', 'channel'].includes(field))) {
      throw new BadRequestException('Staff may create a payout link but cannot submit payout account details');
    }
    if (dto.channel !== undefined && dto.channel !== 'whatsapp' && dto.channel !== 'sms') {
      throw new BadRequestException('channel must be whatsapp or sms');
    }
    let ownerName = '';
    let phone = '';

    if (dto.ownerType === 'job_seeker') {
      const js = await this.prisma.jobSeeker.findUnique({
        where: { id: dto.ownerId },
        select: { id: true, name: true, phone: true },
      });
      if (!js) throw new NotFoundException(`JobSeeker '${dto.ownerId}' not found`);
      ownerName = js.name;
      phone = js.phone;
    } else if (dto.ownerType === 'referral') {
      const ref = await this.prisma.referral.findUnique({
        where: { id: dto.ownerId },
        select: { id: true, name: true, phone: true },
      });
      if (!ref) throw new NotFoundException(`Referral '${dto.ownerId}' not found`);
      ownerName = ref.name;
      phone = ref.phone;
    } else if (dto.ownerType === 'business') {
      const biz = await this.prisma.business.findUnique({
        where: { id: dto.ownerId },
        select: { id: true, name: true, ownerName: true, phone: true },
      });
      if (!biz) throw new NotFoundException(`Business '${dto.ownerId}' not found`);
      ownerName = biz.ownerName || biz.name;
      phone = biz.phone;
    } else {
      throw new BadRequestException(`Invalid ownerType '${dto.ownerType}'`);
    }

    const expiresAt = new Date(now.getTime() + this.ttlMs);
    const { token, id } = await this.publicLinks.create({
      purpose: 'payout_details', subjectType: dto.ownerType, subjectId: dto.ownerId,
      phone, expiresAt, metadata: { ownerName },
    });

    // "Send on WhatsApp" (SMS as backup) or "Send by SMS" (rev 211).
    const sent = await this.messagingService.sendOn(dto.channel, {
      template: 'payout_details_link',
      subjectType: dto.ownerType,
      subjectId: dto.ownerId,
      variables: {
        token,
        // The page (P08-Payout), not the API answer (WhatsApp deep check item 28, 3 Dec 2026).
        link: publicPageLink('payoutDetails', token),
      },
    });

    let effectiveActorId = actorId;
    if (this.prisma.staff?.findUnique) {
      const staff = await this.prisma.staff.findUnique({
        where: { id: actorId },
        select: { id: true },
      });
      // Not a staff member (a partner on his own link, or a job): the System, never the CEO (5 Dec 2026).
      if (!staff) effectiveActorId = SYSTEM_ACTOR_ID;
    }

    await this.auditService.log({
      action: 'payout_link_created',
      entityType: 'PayoutAccount',
      entityCode: id,
      actorId: effectiveActorId,
      after: {
        ownerType: dto.ownerType,
        ownerId: dto.ownerId,
      },
    });

    return { linkSent: true, sentBy: sent.channel };
  }

  /**
   * The app's own "Where should we send your money?" (3 Dec 2026, item 28). The signed-in job
   * seeker or business owner gets a payout-details page link for themselves, with no WhatsApp
   * sent: the page still sends its code to the number on record, and saving keeps every rule of
   * the WhatsApp link (name check, waiting time for new or changed details).
   */
  async createPageLinkForCustomer(
    ownerType: 'job_seeker' | 'business' | 'referral',
    ownerId: string,
    issuedTo: string,
    now = new Date(),
  ): Promise<{ token: string; expiresAt: Date }> {
    let ownerName = '';
    let phone = '';
    if (ownerType === 'job_seeker') {
      const js = await this.prisma.jobSeeker.findUnique({ where: { id: ownerId }, select: { name: true, phone: true } });
      if (!js) throw new NotFoundException(`JobSeeker '${ownerId}' not found`);
      ownerName = js.name;
      phone = js.phone;
    } else if (ownerType === 'referral') {
      // Customer app v3 (6 Dec 2026): a partner changes his payout details from the app.
      const partner = await this.prisma.referral.findUnique({ where: { id: ownerId }, select: { name: true, phone: true } });
      if (!partner) throw new NotFoundException(`Referral '${ownerId}' not found`);
      ownerName = partner.name;
      phone = partner.phone;
    } else {
      const biz = await this.prisma.business.findUnique({ where: { id: ownerId }, select: { name: true, ownerName: true, phone: true } });
      if (!biz) throw new NotFoundException(`Business '${ownerId}' not found`);
      ownerName = biz.ownerName || biz.name;
      phone = biz.phone;
    }
    const expiresAt = new Date(now.getTime() + this.ttlMs);
    const { token, id } = await this.publicLinks.create({
      purpose: 'payout_details', subjectType: ownerType, subjectId: ownerId,
      phone, expiresAt, metadata: { ownerName, issuedTo },
    });
    await this.auditService.log({
      action: 'payout_link_created',
      entityType: 'PayoutAccount',
      entityCode: id,
      actorId: issuedTo,
      after: { ownerType, ownerId, from: 'customer_app' },
    });
    return { token, expiresAt };
  }

  hasActiveLink(ownerType: string, ownerId: string, now = new Date()): Promise<boolean> {
    return this.publicLinks.hasActive('payout_details', ownerType, ownerId, now);
  }

  async hasPayoutAccount(ownerType: string, ownerId: string): Promise<boolean> {
    const account = await this.prisma.payoutAccount.findFirst({
      where: {
        ownerType,
        ownerId,
        status: { not: 'superseded' },
      },
    });
    return Boolean(account);
  }

  async sendLinkIfNotOnRecord(
    ownerType: 'referral' | 'job_seeker' | 'business',
    ownerId: string,
    actorId: string,
    actorRole = 'system',
    now = new Date(),
  ): Promise<{ linkSent: boolean; reason?: string }> {
    const hasAccount = await this.hasPayoutAccount(ownerType, ownerId);
    if (hasAccount) {
      return { linkSent: false, reason: 'account_exists' };
    }
    if (await this.hasActiveLink(ownerType, ownerId, now)) {
      return { linkSent: false, reason: 'link_already_active' };
    }
    return this.createPayoutLink(actorId, actorRole, { ownerType, ownerId }, now);
  }

  async getLinkDetails(token: string) {
    const record = await this.getPayoutLink(token, new Date(), false);
    if (record.purpose !== 'payout_details' || !record.phone) throw new NotFoundException('Payout link token not found');

    return {
      valid: true,
      ownerType: record.subjectType,
      ownerName: String((record.metadata as unknown as { ownerName?: string } | null)?.ownerName ?? ''),
      maskedPhone: maskPhone(record.phone),
    };
  }

  async sendOtp(token: string, channel?: 'whatsapp' | 'sms') {
    const record = await this.getPayoutLink(token, new Date(), true);
    if (record.purpose !== 'payout_details' || !record.phone) throw new BadRequestException('Invalid or expired payout link token');

    // AC-3: a code bound to this payout link; staff-sent codes are never accepted on it.
    const otp = await this.otpService.sendPublicPageOtp(record.phone, token, channel);
    return {
      success: true,
      requestId: otp.requestId,
      maskedPhone: maskPhone(record.phone),
      ...testModeFields(otp),
    };
  }

  async submitPayoutAccount(
    dto: SubmitPayoutAccountDto,
    now = new Date(),
    /**
     * Server-side only (never from a request body): the referral partner's own
     * registration link already holds a verified code for this phone, so the
     * first payout details need no second code. Changes still need a fresh one.
     */
    options: { otpVerifiedForPhone?: string } = {},
  ) {
    const record = await this.getPayoutLink(dto.token, now, false);
    const isReferralRegistration = record.purpose === 'referral_registration' && record.subjectType === 'referral';
    if ((record.purpose !== 'payout_details' && !isReferralRegistration) || !record.phone) throw new NotFoundException('Payout link token not found');
    const metadataOwnerName = String((record.metadata as unknown as { ownerName?: string } | null)?.ownerName ?? '');
    const ownerName = metadataOwnerName || (isReferralRegistration
      ? (await this.prisma.referral.findUnique({ where: { id: record.subjectId }, select: { name: true } }))?.name ?? ''
      : '');
    if (isReferralRegistration) {
      const [identity, terms, recording] = await Promise.all([
        this.prisma.referralIdentityVerification.findFirst({ where: { referralId: record.subjectId }, orderBy: { createdAt: 'desc' } }),
        this.prisma.consent.findFirst({ where: { subjectType: 'referral', subjectId: record.subjectId, purpose: 'agreement_terms', granted: true, withdrawnAt: null } }),
        this.prisma.consent.findFirst({ where: { subjectType: 'referral', subjectId: record.subjectId, purpose: 'call_recording', granted: true, withdrawnAt: null } }),
      ]);
      if (!identity || identity.status !== 'verified' || identity.nameMatches !== true || identity.isAdult !== true || !terms || !recording) {
        throw new BadRequestException('Referral terms, ID verification, and call-recording consent are required before UPI details');
      }
    }

    let rawValue = '';
    let normalized = '';
    let maskedValue = '';
    let valueHash = '';
    let upiIdEncrypted: string | null = null;
    let bankAccountEncrypted: string | null = null;
    let ifsc: string | null = null;

    if (dto.method === 'upi') {
      if (!dto.upiId || !dto.upiId.trim() || !dto.upiId.includes('@')) {
        throw new BadRequestException('A valid UPI ID is required (e.g. handle@bank)');
      }
      rawValue = dto.upiId.trim();
      normalized = normalizePayoutValue('upi', rawValue);
      maskedValue = maskPayoutValue('upi', normalized);
      valueHash = hashPayoutValue('upi', normalized);
      upiIdEncrypted = encryptPayoutValue(rawValue);
    } else if (dto.method === 'bank') {
      if (!dto.accountNumber || !dto.accountNumber.trim()) {
        throw new BadRequestException('Account number is required');
      }
      if (!dto.ifsc || !dto.ifsc.trim() || dto.ifsc.trim().length !== 11) {
        throw new BadRequestException('A valid 11-character IFSC code is required');
      }
      rawValue = dto.accountNumber.trim();
      normalized = normalizePayoutValue('bank', rawValue);
      maskedValue = maskPayoutValue('bank', normalized);
      valueHash = hashPayoutValue('bank', normalized);
      bankAccountEncrypted = encryptPayoutValue(rawValue);
      ifsc = dto.ifsc.trim().toUpperCase();
    } else {
      throw new BadRequestException(`Invalid method '${dto.method}'`);
    }

    // Checked once the details themselves are valid, so a typo never uses up the code.
    // The session code is consumed here, atomically: of two saves sent at once
    // (a double tap), only one gets past this line; the other is refused.
    // AC-3: either way, only a code sent from this link's own page to the link's number
    // counts, and it is used up by this save.
    const validCode = options.otpVerifiedForPhone && isReferralRegistration && !dto.otpCode
      ? await this.otpService.consumeVerifiedForPage(dto.otpRequestId, options.otpVerifiedForPhone, dto.token)
      : (await this.otpService.verifyOtp(dto.otpRequestId, dto.otpCode))
        && (await this.otpService.consumeVerifiedForPage(dto.otpRequestId, record.phone, dto.token));
    if (!validCode) {
      throw new BadRequestException('Invalid or expired OTP code');
    }

    // Fraud check 1: Duplicate hash across different owners
    const sharedAccount = await this.prisma.payoutAccount.findFirst({
      where: {
        valueHash,
        status: { not: 'superseded' },
        OR: [
          { ownerType: { not: record.subjectType } },
          { ownerId: { not: record.subjectId } },
        ],
      },
    });

    let isFlagged = false;
    let flagReason: string | null = null;
    // Which staff member's number the UPI ID matched (that person never resolves the flag).
    let matchedStaff: { id: string; code: string } | null = null;

    if (sharedAccount) {
      isFlagged = true;
      flagReason = 'payout_shared_account';
    }

    // Fraud check 2: Staff number check on UPI handle
    if (dto.method === 'upi') {
      const upiDigits = normalized.replace(/\D/g, '');
      if (upiDigits.length >= 10) {
        const staffList = await this.prisma.staff.findMany({
          where: { callRoutingPhone: { not: null } },
          select: { id: true, code: true, callRoutingPhone: true },
        });

        for (const staff of staffList) {
          if (!staff.callRoutingPhone) continue;
          let routingPhoneDigits = '';
          try {
            const decryptedRouting = decryptCallRoutingPhone(staff.callRoutingPhone);
            routingPhoneDigits = decryptedRouting.replace(/\D/g, '');
          } catch {
            // Ignore decryption failures for tests or empty values
          }

          if (routingPhoneDigits && routingPhoneDigits.length >= 10) {
            const last10Routing = routingPhoneDigits.slice(-10);
            const last10Upi = upiDigits.slice(-10);
            if (
              last10Routing === last10Upi ||
              routingPhoneDigits.includes(upiDigits) ||
              upiDigits.includes(routingPhoneDigits)
            ) {
              isFlagged = true;
              flagReason = 'payout_matches_staff';
              matchedStaff = { id: staff.id, code: staff.code };
              break;
            }
          }
        }
      }
    }

    // Check existing accounts for this owner
    const existingAccounts = await this.prisma.payoutAccount.findMany({
      where: {
      ownerType: record.subjectType,
      ownerId: record.subjectId,
        status: { not: 'superseded' },
      },
    });

    let activeFrom = now;
    const isChange = existingAccounts.length > 0;

    // Partner test (21 Dec 2026): the details this change replaces (the newest still in use) and their
    // status, so the person can cancel the change during the wait and get them back exactly as they were.
    const replaced = isChange ? [...existingAccounts].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] : null;

    if (isChange) {
      const policy = await this.pricingService.current();
      const coolingHours = policy.payoutDetailsCoolingHours ?? 48;
      activeFrom = new Date(now.getTime() + coolingHours * 60 * 60 * 1000);

      // Supersede all existing active/pending accounts
      await this.prisma.payoutAccount.updateMany({
        where: {
          ownerType: record.subjectType,
          ownerId: record.subjectId,
          status: { not: 'superseded' },
        },
        data: {
          status: 'superseded',
        },
      });
    }

    const initialStatus = isFlagged ? 'flagged' : 'pending_validation';
    const code = await this.idService.generateCode('payout_account');

    const account = await this.prisma.payoutAccount.create({
      data: {
        code,
        ownerType: record.subjectType,
        ownerId: record.subjectId,
        ownerNameAtEntry: ownerName,
        method: dto.method,
        maskedValue,
        valueHash,
        upiIdEncrypted,
        bankAccountEncrypted,
        ifsc,
        status: initialStatus,
        activeFrom,
        changeOtpRequestId: isChange ? dto.otpRequestId : null,
        replacedAccountId: replaced?.id ?? null,
        replacedAccountStatus: replaced?.status ?? null,
      },
    });

    await this.publicLinks.markUsed(dto.token, now);

    // Raise ReviewFlag if fraud checks triggered
    if (flagReason === 'payout_shared_account') {
      await this.reviewFlagService.raise({
        kind: 'payout_shared_account',
        subjectType: record.subjectType,
        subjectId: record.subjectId,
        details: {
          payoutAccountId: account.id,
          payoutAccountCode: account.code,
          sharedWithAccountId: sharedAccount?.id,
          sharedWithAccountCode: sharedAccount?.code,
          sharedWithOwnerType: sharedAccount?.ownerType,
          sharedWithOwnerId: sharedAccount?.ownerId,
        },
      });
    } else if (flagReason === 'payout_matches_staff') {
      await this.reviewFlagService.raise({
        kind: 'payout_matches_staff',
        subjectType: record.subjectType,
        subjectId: record.subjectId,
        details: {
          payoutAccountId: account.id,
          payoutAccountCode: account.code,
          upiIdMasked: maskedValue,
          matchedStaffId: matchedStaff?.id ?? null,
          matchedStaffCode: matchedStaff?.code ?? null,
        },
      });
    }

    await this.auditService.log({
      action: isChange ? 'payout_account_changed' : 'payout_account_created',
      entityType: 'PayoutAccount',
      entityCode: account.code,
      actorId: 'system',
      after: {
        ownerType: record.subjectType,
        ownerId: record.subjectId,
        isChange,
        activeFrom: activeFrom.toISOString(),
        status: initialStatus,
      },
    });

    // Partner test (21 Dec 2026): the owner is told in the app at once that the details changed and from
    // when they are used, with a way to cancel it (never throws; nothing for a person without the app).
    if (isChange) await this.customerNotifications?.payoutDetailsChanged(account.id);

    return {
      success: true,
      id: account.id,
      accountId: account.id,
      code: account.code,
      maskedValue: account.maskedValue,
      status: account.status,
      activeFrom: account.activeFrom,
    };
  }

  /**
   * The change waiting out its 48 hours that the owner may still cancel: one made after 21 Dec 2026
   * (it knows the details it replaced) whose replaced details can come back. Null when there is none.
   */
  async pendingChange(ownerType: string, ownerId: string, now = new Date()) {
    const pending = await this.prisma.payoutAccount.findFirst({
      where: { ownerType, ownerId, status: { not: 'superseded' }, activeFrom: { gt: now }, replacedAccountId: { not: null } },
      orderBy: { createdAt: 'desc' },
    });
    if (!pending) return null;
    const replaced = await this.prisma.payoutAccount.findFirst({
      where: { id: pending.replacedAccountId!, ownerType, ownerId, status: 'superseded', changeCancelledAt: null },
      select: { id: true },
    });
    return replaced ? pending : null;
  }

  /**
   * Partner test (21 Dec 2026): the owner cancels a change of his UPI ID or bank account during the
   * 48-hour wait (the app asks for the same step-up as opening the change page). The new details stop
   * (superseded, `changeCancelledAt`) and the ones they replaced come back with their own status and
   * activeFrom, so any wait or flag they had still applies. Nothing about money changes. 409 when no
   * change is waiting. Audited (codes only, never the UPI ID).
   */
  async cancelPendingChange(ownerType: string, ownerId: string, actor: string, now = new Date()) {
    const pending = await this.pendingChange(ownerType, ownerId, now);
    if (!pending) throw new ConflictException('No change of payout details is waiting to be cancelled');
    const restoredStatus = pending.replacedAccountStatus && pending.replacedAccountStatus !== 'superseded' ? pending.replacedAccountStatus : 'pending_validation';
    const restored = await this.prisma.$transaction(async (tx) => {
      const stopped = await tx.payoutAccount.updateMany({
        where: { id: pending.id, status: pending.status, activeFrom: { gt: now } },
        data: { status: 'superseded', changeCancelledAt: now },
      });
      if (stopped.count !== 1) throw new ConflictException('The payout details changed meanwhile; reload');
      const back = await tx.payoutAccount.updateMany({
        where: { id: pending.replacedAccountId!, ownerType, ownerId, status: 'superseded' },
        data: { status: restoredStatus },
      });
      if (back.count !== 1) throw new ConflictException('The earlier payout details cannot come back; call Laboura');
      return tx.payoutAccount.findUniqueOrThrow({ where: { id: pending.replacedAccountId! }, select: { id: true, code: true, maskedValue: true, method: true, status: true, activeFrom: true } });
    });
    await this.auditService.log({
      action: 'payout_account_change_cancelled',
      entityType: 'PayoutAccount',
      entityCode: pending.code,
      actorId: SYSTEM_ACTOR_ID,
      before: { status: pending.status, activeFrom: pending.activeFrom.toISOString() },
      after: { status: 'superseded', restoredAccountCode: restored.code, restoredStatus: restored.status, cancelledBy: actor },
      changedFields: ['status', 'changeCancelledAt'],
      reason: 'The owner cancelled the change during the 48-hour wait',
    });
    return { cancelled: true, payoutDetails: { type: restored.method === 'bank' ? 'bank' : 'upi', masked: restored.maskedValue }, activeFrom: restored.activeFrom };
  }

  async listAccountsForOwner(ownerType: string, ownerId: string) {
    const accounts = await this.prisma.payoutAccount.findMany({
      where: { ownerType, ownerId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        code: true,
        ownerType: true,
        ownerId: true,
        ownerNameAtEntry: true,
        method: true,
        maskedValue: true,
        ifsc: true,
        verifiedName: true,
        nameMatches: true,
        status: true,
        validatedAt: true,
        activeFrom: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    return accounts;
  }

  private async getPayoutLink(token: string, now: Date, invalidAsBadRequest: boolean) {
    try {
      return await this.publicLinks.findByToken(token, now);
    } catch (error: unknown) {
      if (error instanceof NotFoundException) {
        if (invalidAsBadRequest) throw new BadRequestException('Invalid or expired payout link token');
        throw new NotFoundException('Payout link token not found');
      }
      if (error instanceof BadRequestException) {
        if (invalidAsBadRequest) throw new BadRequestException('Invalid or expired payout link token');
        if (error.message === 'Public link has already been used') throw new BadRequestException('Payout link token has already been used');
        if (error.message === 'Public link has expired') throw new BadRequestException('Payout link token has expired');
      }
      throw error;
    }
  }

  async listCoolingAccounts(now = new Date()) {
    return this.prisma.payoutAccount.findMany({
      where: {
        activeFrom: { gt: now },
        status: { not: 'superseded' },
      },
      orderBy: { activeFrom: 'asc' },
      select: {
        id: true,
        code: true,
        ownerType: true,
        ownerId: true,
        ownerNameAtEntry: true,
        method: true,
        maskedValue: true,
        status: true,
        activeFrom: true,
        createdAt: true,
      },
    });
  }
}
