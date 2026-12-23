import { renderTemplate } from '../message/whatsapp-templates';
import { PRODUCT_LANGUAGE } from '../../common/language/english-only';
import { OwnTeam, businessesOwnedBy } from '../../common/rbac/own-team';
import { BadRequestException, ForbiddenException, HttpStatus, Injectable, Logger, NotFoundException, OnApplicationBootstrap, Optional } from '@nestjs/common';
import { createHash } from 'crypto';
import { codedError } from '../../common/http/coded-error';
import { CustomerNotificationHooks } from '../customer-notification/customer-notification-hooks.service';
import { Prisma, Vacancy } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { OtpService } from '../../common/otp/otp.service';
import { publicPageOtpPurpose } from '../../common/otp/public-page-otp';
import { PublicLinkStoreService } from '../../common/public-link-store.service';
import { PublicOtpLimiter } from '../../common/public-otp-limiter.service';
import { publicPageLink } from '../../common/public-pages';
import { recordStatusChange } from '../../common/status-history/status-history.helper';
import { MessagingService } from '../message/messaging.service';
import { PricingService } from '../pricing/pricing.service';
import { tradeNameKey } from '../trade/trade.service';
import { DEFAULT_MINIMUM_WAGE_ZONE, isMinimumWageZone, MinimumWageLevel, MinimumWageZone, wageCheck } from '../trade/minimum-wage';
import { recheckVacancyWageFlags } from './wage-recheck';
import { testModeFields } from '../../common/otp/otp-test-mode';
import { formatINR } from '../../common/money/money';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { NotificationService } from '../notification/notification.service';
import { notificationLink } from '../notification/notification.constants';
import { VACANCY_PENDING_TL_CHECK, VacancyCheckReason, vacancyCheckReasons } from './vacancy-tl-check';
import { quickOnboardingOn } from '../business/quick-onboarding';
import { linkTargetPhone, noCodeGateOn, noCodeProofOn } from '../../common/number-proof';
import { normaliseIndianMobile } from '../../common/phone/indian-mobile';
import { shownNumber } from '../../common/phone/shown-number';
import { pageGateAnswerBody, PageGateService, PageRequestContext, TickProof } from '../../common/page-gate/page-gate.service';
import { RECORDED_CALL_NOTE_MAX_LENGTH, RECORDED_CALL_NOTE_MIN_LENGTH, callCoversEdit, vacancyDetailsHash } from './vacancy-recorded-call';

/** A vacancy may only be matched, introduced or interviewed for once it is `open`. */
export const UNCONFIRMED_VACANCY_STATUSES = ['draft', 'awaiting_confirmation'] as const;
// in_app: the contact person confirmed in the Laboura app with a fresh OTP on their own verified mobile (customer app, C8).
// NO_CODE_PROOF (13 Dec 2026), no code typed: recorded_call = the agent's own answered call, details read out, his note;
// link_proved = the contact person's tick on his link page, his number proved (their "Hi" or a recorded call).
export const VACANCY_CONFIRMATION_METHODS = ['code_on_call', 'code_on_visit', 'sms_link', 'in_app', 'recorded_call', 'link_proved'] as const;
export type VacancyConfirmationMethod = (typeof VACANCY_CONFIRMATION_METHODS)[number];

const LINK_VALID_HOURS = 48;

/** 26 Nov: at most this many vacancies are saved and confirmed together (one owner code). */
export const MAX_VACANCY_BATCH = 10;

/**
 * Owner, 21 Dec 2026: how a vacancy staff added or edited with BUSINESS_QUICK_ONBOARDING=on is recorded
 * (no owner code: the agent saved it with the owner on the call or at the shop). Never a method the
 * confirm routes accept.
 */
export const AGENT_FORM_CONFIRMATION = 'agent_form';

/** True when a vacancy staff add or edit opens at once (BUSINESS_QUICK_ONBOARDING=on); customer-app ones never do. */
export function staffVacanciesOpenAtOnce(): boolean {
  return quickOnboardingOn();
}

export interface ConfirmationActor {
  id: string;
  role: string;
}

/** What a confirmation without a code keeps with the vacancy (NO_CODE_PROOF). */
interface ConfirmationRecord {
  callRecordId?: string | null;
  note?: string | null;
  detailsHash?: string | null;
  proof?: TickProof | null;
}

/** True when number proof (not a code) decides vacancy confirmation. Always false with NO_CODE_PROOF=off. */
function noCodeGateOnVacancy(): boolean {
  return noCodeGateOn('vacancy');
}

export interface VacancyContact {
  name: string | null;
  role: string | null;
  phone: string;
  language: string;
  branchId: string | null;
}

export interface LegalMinimumCheck {
  monthlySalaryFromPaise: number;
  legalMinimumPaise: number;
  level: MinimumWageLevel;
  zone: MinimumWageZone;
  below: boolean;
}

/**
 * Where the job is, for the legal minimum (rev 193): the business (its
 * `minimumWageZone`) or a zone already known (a business not saved yet).
 */
export type WagePlace = { businessId: string } | { zone: MinimumWageZone };

export function isUnconfirmedVacancyStatus(status: string | null | undefined): boolean {
  return (UNCONFIRMED_VACANCY_STATUSES as readonly string[]).includes(status ?? '');
}

/** 25 Nov (rev 211, B4): confirmed, but an unusual vacancy waits for the Team Lead before candidates. */
export const VACANCY_WAITS_FOR_TEAM_LEAD_MESSAGE = 'This vacancy waits for the Team Lead’s check (unusual salary or many openings): no candidates until it is approved';

export function isVacancyWaitingForTeamLead(status: string | null | undefined): boolean {
  return status === 'pending_tl_check';
}

function last4(phone: string): string {
  return phone.replace(/\D/g, '').slice(-4);
}

@Injectable()
export class VacancyConfirmationService implements OnApplicationBootstrap {
  private readonly logger = new Logger(VacancyConfirmationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly otpService: OtpService,
    private readonly publicLinks: PublicLinkStoreService,
    private readonly messagingService: MessagingService,
    private readonly pricingService: PricingService,
    private readonly otpLimiter: PublicOtpLimiter,
    @Optional() private readonly customerNotifications?: CustomerNotificationHooks,
    @Optional() private readonly reviewFlags?: ReviewFlagService,
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly pageGate?: PageGateService,
  ) {}

  /**
   * Compares the vacancy's salary *from* with the legal minimum for the
   * business's zone and the trade's skill level (rev 193). An unlisted trade
   * is checked against the unskilled figure of that zone.
   */
  async checkLegalMinimum(tradeSkill: string, salaryMinPaise: number, salaryPeriod: string | null | undefined, place: WagePlace): Promise<LegalMinimumCheck> {
    const policy = await this.pricingService.current();
    const trade = await this.prisma.trade.findFirst({
      where: { active: true, nameKey: tradeNameKey(tradeSkill) },
      select: { minimumWageLevel: true },
    });
    const level = (trade?.minimumWageLevel ?? 'unskilled') as MinimumWageLevel;
    const zone = await this.zoneOf(place);
    return { ...wageCheck(policy, zone, level, salaryMinPaise, salaryPeriod), level, zone };
  }

  /**
   * Once at start-up, outside tests, in the background: vacancies saved by an older rule or another
   * path get the same wage flag as the one check gives today (B7, 5 Dec). Never blocks anything.
   */
  onApplicationBootstrap(): void {
    if (process.env.NODE_ENV === 'test') return;
    void this.pricingService.current()
      .then((policy) => recheckVacancyWageFlags(this.prisma, policy))
      .catch((error: unknown) => {
        this.logger.warn(`Vacancy wage recheck failed: ${error instanceof Error ? error.message : String(error)}`);
      });
  }

  private async zoneOf(place: WagePlace): Promise<MinimumWageZone> {
    if ('zone' in place) return isMinimumWageZone(place.zone) ? place.zone : DEFAULT_MINIMUM_WAGE_ZONE;
    const business = await this.prisma.business.findUnique({ where: { id: place.businessId }, select: { minimumWageZone: true } });
    return isMinimumWageZone(business?.minimumWageZone) ? business!.minimumWageZone as MinimumWageZone : DEFAULT_MINIMUM_WAGE_ZONE;
  }

  /** Throws unless an owner-told tick accompanies a below-minimum salary; returns the fields to store. */
  async legalMinimumFields(tradeSkill: string, salaryMinPaise: number, salaryPeriod: string | null | undefined, ownerTold: unknown, place: WagePlace) {
    const check = await this.checkLegalMinimum(tradeSkill, salaryMinPaise, salaryPeriod, place);
    if (check.below && ownerTold !== true) {
      throw new BadRequestException({
        statusCode: 400,
        error: 'Bad Request',
        code: 'MINIMUM_WAGE_TICK_REQUIRED',
        message: 'The salary is below the legal minimum wage. Tell the owner and tick “Owner told about the legal minimum wage” to save.',
        legalMinimumPaise: check.legalMinimumPaise,
        monthlySalaryFromPaise: check.monthlySalaryFromPaise,
        level: check.level,
        zone: check.zone,
      });
    }
    return {
      belowLegalMinimum: check.below,
      ownerToldMinimumWage: check.below ? true : ownerTold === true,
      legalMinimumPaise: check.legalMinimumPaise,
    };
  }

  /**
   * 1 Dec (owner): a salary below the legal minimum is warned about, and the owner himself ticks
   * that he understands (on his link page, on the agent's phone at the shop, or tells the agent on
   * the call) before the vacancy is confirmed. Checked before the code is used up.
   */
  private requireOwnerAccepted(rows: Array<{ belowLegalMinimum: boolean | null; legalMinimumPaise: number | null }>, accepted: unknown) {
    const below = rows.find((row) => row.belowLegalMinimum === true);
    if (!below || accepted === true) return;
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      code: 'BELOW_MINIMUM_ACCEPT_REQUIRED',
      message: 'This salary is below the legal minimum wage. The owner must tick that he understands before confirming.',
      legalMinimumPaise: below.legalMinimumPaise ?? null,
    });
  }

  async contactFor(vacancyId: string): Promise<VacancyContact> {
    const vacancy = await this.prisma.vacancy.findUnique({
      where: { id: vacancyId },
      include: { business: true, branch: true },
    });
    if (!vacancy) throw new NotFoundException(`Vacancy '${vacancyId}' not found`);
    return this.contactOf(vacancy);
  }

  private contactOf(vacancy: {
    business: { phone: string; additionalContactName: string | null; ownerName: string | null; contactRole: string | null; contactLanguage: string | null };
    branch: { id: string; contactPersonName: string; contactPersonRole: string; contactPersonPhone: string; contactLanguage: string | null } | null;
  }): VacancyContact {
    if (vacancy.branch) {
      return {
        name: vacancy.branch.contactPersonName,
        role: vacancy.branch.contactPersonRole,
        phone: vacancy.branch.contactPersonPhone,
        language: PRODUCT_LANGUAGE,
        branchId: vacancy.branch.id,
      };
    }
    return {
      name: vacancy.business.additionalContactName ?? vacancy.business.ownerName,
      role: vacancy.business.contactRole,
      phone: vacancy.business.phone,
      language: PRODUCT_LANGUAGE,
      branchId: null,
    };
  }

  private async loadForConfirmation(vacancyRef: string) {
    const vacancy = await this.prisma.vacancy.findFirst({
      where: vacancyRef.startsWith('VC-') ? { code: vacancyRef } : { id: vacancyRef },
      include: { business: true, branch: true },
    });
    if (!vacancy) throw new NotFoundException(`Vacancy '${vacancyRef}' not found`);
    return vacancy;
  }

  private detailsFor(vacancy: Vacancy & { business: { name: string } }) {
    return {
      business: vacancy.business.name,
      trade: vacancy.tradeSkill,
      headcount: String(vacancy.headcount),
      salaryFromPaise: String(vacancy.salaryMinPaise ?? ''),
      salaryUpToPaise: String(vacancy.salaryMaxPaise ?? ''),
      salaryPeriod: vacancy.salaryPeriod ?? 'monthly',
      shift: vacancy.shift ?? '',
      startDate: vacancy.startDate ? vacancy.startDate.toISOString().slice(0, 10) : '',
    };
  }

  /**
   * The vacancy details a message carries: the raw values (the SMS) plus the
   * WhatsApp text's words (rev 211) — salary in rupees, and no empty value
   * (Meta refuses an empty parameter).
   */
  private messageDetailsFor(vacancy: Vacancy & { business: { name: string } }) {
    const from = vacancy.salaryMinPaise;
    const upTo = vacancy.salaryMaxPaise ?? from;
    const period = vacancy.salaryPeriod === 'daily' ? 'a day' : 'a month';
    const salary = from === null || from === undefined
      ? 'not set'
      : `${formatINR(from)}${upTo !== null && upTo !== undefined && upTo !== from ? `–${formatINR(upTo)}` : ''} ${period}`;
    const details = this.detailsFor(vacancy);
    // Item 40 (3 Dec 2026): the WhatsApp text says "10 Dec 2026", not "2026-12-10" (the SMS keeps the raw date).
    const startDate = vacancy.startDate
      ? new Intl.DateTimeFormat('en-IN', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' }).format(vacancy.startDate)
      : 'as soon as possible';
    return { ...details, salary, shift: details.shift || 'any', startDate };
  }


  /**
   * Sends (or resends) the confirmation code to the business's or branch's contact person, with the vacancy details.
   * Only a vacancy awaiting confirmation can be sent a code.
   */
  async sendCode(vacancyRef: string, actor: ConfirmationActor, otpRequestId?: string, channel?: 'whatsapp' | 'sms') {
    const vacancy = await this.loadForConfirmation(vacancyRef);
    if (vacancy.status !== 'awaiting_confirmation') {
      throw new BadRequestException(`Only a vacancy awaiting confirmation can be sent a code (this one is ${vacancy.status})`);
    }
    const contact = this.contactOf(vacancy);
    // M2: the code confirms this vacancy in its current confirmation round only; editing the
    // vacancy starts a new round, so a code the owner got for the old details stops working.
    const result = await this.otpService.sendBoundOtp(contact.phone, await this.codePurpose(vacancy.id), actor.id, otpRequestId, channel);
    if (!otpRequestId) {
      // WhatsApp first, SMS as backup (rev 211).
      await this.messagingService.sendPreferWhatsApp({
        template: 'vacancy_confirm_details',
        subjectType: 'business',
        subjectId: vacancy.businessId,
        relatedType: 'vacancy',
        relatedId: vacancy.id,
        recipientPhone: contact.phone,
        variables: this.messageDetailsFor(vacancy),
      });
    }
    return {
      otpRequestId: result.requestId,
      sentToLast4: last4(contact.phone),
      sentToPhone: shownNumber(contact.phone),
      contactName: contact.name,
      resendAvailableAt: result.resendAvailableAt,
      resendsLeft: result.resendsLeft,
      ...testModeFields(result),
    };
  }

  /** The agent types the code the contact person reads out on the call or at the visit. */
  async confirmWithCode(
    vacancyRef: string,
    body: { otpRequestId?: string; code?: string; method?: string; acceptBelowMinimum?: unknown; note?: unknown; callRecordId?: unknown },
    actor: ConfirmationActor,
  ) {
    // NO_CODE_PROOF=on (vacancy gate): "recorded_call" needs no code, only the agent's own answered call and his note.
    // With the setting off this branch never runs and the method is refused below exactly as before.
    if (body.method === 'recorded_call' && noCodeGateOnVacancy()) return this.confirmOnRecordedCall(vacancyRef, body, actor);
    const method = body.method ?? 'code_on_call';
    if (method !== 'code_on_call' && method !== 'code_on_visit') {
      throw new BadRequestException('method must be code_on_call or code_on_visit');
    }
    if (!body.otpRequestId || !body.code) throw new BadRequestException('otpRequestId and code are required');
    const vacancy = await this.loadForConfirmation(vacancyRef);
    if (vacancy.status !== 'awaiting_confirmation') {
      throw new BadRequestException(`This vacancy is not awaiting confirmation (it is ${vacancy.status})`);
    }
    this.requireOwnerAccepted([vacancy], body.acceptBelowMinimum);
    const contact = this.contactOf(vacancy);
    // M2-R1: the round the code is checked against; the confirm below holds only if it is still current.
    const round = await this.currentRound(vacancy.id);
    const valid = await this.otpService.verifyOtp(body.otpRequestId, body.code, actor.id);
    if (!valid) throw new BadRequestException('Wrong or expired code');
    if (!(await this.otpService.consumeVerified(body.otpRequestId, contact.phone, await this.codePurpose(vacancy.id, round)))) {
      throw new BadRequestException("This code was not sent to the vacancy's contact person for these details. Send a new code.");
    }
    return this.markConfirmed(vacancy, contact, method, actor.id, undefined, round, body.acceptBelowMinimum === true);
  }

  /**
   * NO_CODE_PROOF: the owner said yes on the agent's OWN answered call to this business, after the vacancy's last edit, with the
   * details read out. Refused (403) without such a call; the call id, a fingerprint of the details and the agent's note are
   * kept with the vacancy. No code, none recorded.
   */
  private async confirmOnRecordedCall(
    vacancyRef: string,
    body: { acceptBelowMinimum?: unknown; note?: unknown; callRecordId?: unknown },
    actor: ConfirmationActor,
  ) {
    const vacancy = await this.loadForConfirmation(vacancyRef);
    if (vacancy.status !== 'awaiting_confirmation') {
      throw new BadRequestException(`This vacancy is not awaiting confirmation (it is ${vacancy.status})`);
    }
    this.requireOwnerAccepted([vacancy], body.acceptBelowMinimum);
    const note = typeof body.note === 'string' ? body.note.trim().slice(0, RECORDED_CALL_NOTE_MAX_LENGTH) : '';
    if (note.length < RECORDED_CALL_NOTE_MIN_LENGTH) {
      throw new BadRequestException('Write what the owner told you on the call (a note is required)');
    }
    const contact = this.contactOf(vacancy);
    // M2-R1: the round the call is checked against; the confirm below holds only if it is still current.
    const round = await this.currentRound(vacancy.id);
    const call = await this.ownAnsweredCall(vacancy, actor, body.callRecordId, round);
    return this.markConfirmed(vacancy, contact, 'recorded_call', actor.id, undefined, round, body.acceptBelowMinimum === true, {
      callRecordId: call.id,
      note,
      detailsHash: vacancyDetailsHash(this.detailsFor(vacancy)),
    });
  }

  /** When the vacancy's details were last changed: the later of its current round starting and its last write. */
  private async lastEditAt(vacancy: { id: string; updatedAt: Date }, round: string): Promise<Date> {
    const started = round === 'first'
      ? null
      : await this.prisma.statusHistory.findUnique({ where: { id: round }, select: { changedAt: true } });
    return started && started.changedAt.getTime() > vacancy.updatedAt.getTime() ? started.changedAt : vacancy.updatedAt;
  }

  /** The agent's own answered call to this business that came after the last edit (his latest, or the one he names). */
  private async ownAnsweredCall(vacancy: { id: string; businessId: string; updatedAt: Date }, actor: ConfirmationActor, callRecordId: unknown, round: string) {
    const refusal = new ForbiddenException('Record it on your own answered call to this business, after the vacancy details were last changed, with the details read out');
    const now = new Date();
    const lastEditAt = await this.lastEditAt(vacancy, round);
    const wanted = typeof callRecordId === 'string' && callRecordId ? callRecordId : null;
    const candidates = wanted
      ? [await this.prisma.callRecord.findUnique({ where: { id: wanted } })]
      : await this.prisma.callRecord.findMany({
        where: { staffId: actor.id, subjectType: 'business', subjectId: vacancy.businessId, answered: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });
    const call = candidates.find((c) => c
      && c.staffId === actor.id && c.subjectType === 'business' && c.subjectId === vacancy.businessId && c.answered
      && callCoversEdit(c, lastEditAt, now));
    if (!call) throw refusal;
    return call;
  }

  /**
   * 26 Nov (owner): several vacancies saved together on Laboura Field are confirmed by the owner
   * with ONE code. The vacancies must all be this business's, all waiting for the owner, and all
   * for the same contact person. The code is bound to exactly these vacancies in their current
   * confirmation rounds (M2), so it confirms nothing else, and any edit to one of them since the
   * code was sent refuses it.
   */
  private async loadBatch(businessId: string, vacancyIds: unknown) {
    if (
      !Array.isArray(vacancyIds) || vacancyIds.length < 1 || vacancyIds.length > MAX_VACANCY_BATCH ||
      vacancyIds.some((v) => typeof v !== 'string' || !v || v.length > 64)
    ) {
      throw codedError(HttpStatus.BAD_REQUEST, 'BATCH_INVALID', `Send 1 to ${MAX_VACANCY_BATCH} vacancy ids`);
    }
    const ids = [...new Set(vacancyIds as string[])];
    const rows = await this.prisma.vacancy.findMany({ where: { id: { in: ids } }, include: { business: true, branch: true }, orderBy: { code: 'asc' } });
    if (rows.length !== ids.length || rows.some((r) => r.businessId !== businessId)) {
      throw new NotFoundException('Every vacancy must be one of this business\'s vacancies');
    }
    const notWaiting = rows.filter((r) => r.status !== 'awaiting_confirmation');
    if (notWaiting.length) {
      throw codedError(HttpStatus.BAD_REQUEST, 'BATCH_NOT_WAITING', 'Only vacancies waiting for the owner can be confirmed together', {
        notWaiting: notWaiting.map((r) => ({ id: r.id, code: r.code, status: r.status })),
      });
    }
    const contact = this.contactOf(rows[0]);
    const phone = contact.phone.replace(/\D/g, '').slice(-10);
    if (rows.some((r) => this.contactOf(r).phone.replace(/\D/g, '').slice(-10) !== phone)) {
      throw codedError(HttpStatus.BAD_REQUEST, 'BATCH_DIFFERENT_CONTACTS', 'These vacancies go to different contact people; confirm them one by one');
    }
    return { rows, contact };
  }

  /** The current round of each vacancy and the OTP purpose bound to exactly this set of rounds. */
  private async batchRounds(rows: Array<{ id: string }>) {
    const rounds = new Map<string, string>();
    for (const r of rows) rounds.set(r.id, await this.currentRound(r.id));
    const key = [...rounds.entries()].map(([id, round]) => `${id}:${round}`).sort().join('|');
    return { rounds, purpose: `vacancy_confirm_batch:${createHash('sha256').update(key).digest('hex').slice(0, 32)}` };
  }

  /** Sends (or resends) one code for several vacancies, with each vacancy's details (first send only). */
  async sendBatchCode(businessId: string, vacancyIds: unknown, actor: ConfirmationActor, otpRequestId?: string, channel?: 'whatsapp' | 'sms') {
    const { rows, contact } = await this.loadBatch(businessId, vacancyIds);
    const { purpose } = await this.batchRounds(rows);
    const result = await this.otpService.sendBoundOtp(contact.phone, purpose, actor.id, otpRequestId, channel);
    if (!otpRequestId) {
      for (const vacancy of rows) {
        await this.messagingService.sendPreferWhatsApp({
          template: 'vacancy_confirm_details',
          subjectType: 'business',
          subjectId: vacancy.businessId,
          relatedType: 'vacancy',
          relatedId: vacancy.id,
          recipientPhone: contact.phone,
          variables: this.messageDetailsFor(vacancy),
        });
      }
    }
    return {
      otpRequestId: result.requestId,
      sentToLast4: last4(contact.phone),
      sentToPhone: shownNumber(contact.phone),
      contactName: contact.name,
      vacancyIds: rows.map((r) => r.id),
      resendAvailableAt: result.resendAvailableAt,
      resendsLeft: result.resendsLeft,
      ...testModeFields(result),
    };
  }

  /** The owner read out the one code: every vacancy of the set is confirmed (each in its own round). */
  async confirmBatchWithCode(
    businessId: string,
    body: { vacancyIds?: unknown; otpRequestId?: string; code?: string; method?: string; acceptBelowMinimum?: unknown },
    actor: ConfirmationActor,
  ) {
    const method = body.method ?? 'code_on_visit';
    if (method !== 'code_on_call' && method !== 'code_on_visit') {
      throw new BadRequestException('method must be code_on_call or code_on_visit');
    }
    if (!body.otpRequestId || !body.code) throw new BadRequestException('otpRequestId and code are required');
    const { rows, contact } = await this.loadBatch(businessId, body.vacancyIds);
    this.requireOwnerAccepted(rows, body.acceptBelowMinimum);
    const { rounds, purpose } = await this.batchRounds(rows);
    const valid = await this.otpService.verifyOtp(body.otpRequestId, body.code, actor.id);
    if (!valid) throw new BadRequestException('Wrong or expired code');
    if (!(await this.otpService.consumeVerified(body.otpRequestId, contact.phone, purpose))) {
      throw new BadRequestException('This code was not sent to the contact person for these vacancies and details. Send a new code.');
    }
    const vacancies: Array<{ id: string; code: string; confirmed: boolean; status: string; error?: string }> = [];
    for (const row of rows) {
      try {
        const done = await this.markConfirmed(row, this.contactOf(row), method, actor.id, undefined, rounds.get(row.id)!, body.acceptBelowMinimum === true);
        vacancies.push({ id: row.id, code: row.code, confirmed: true, status: done.status });
      } catch (error: unknown) {
        vacancies.push({ id: row.id, code: row.code, confirmed: false, status: row.status, error: error instanceof Error ? error.message : 'Not confirmed' });
      }
    }
    return { confirmed: vacancies.filter((v) => v.confirmed).length, vacancies };
  }

  /**
   * M2: the vacancy's current confirmation round: the id of its latest move to
   * awaiting_confirmation (every details change past the draft writes a new one).
   */
  async currentRound(vacancyId: string, client: Pick<Prisma.TransactionClient, 'statusHistory'> = this.prisma): Promise<string> {
    const round = typeof client.statusHistory?.findFirst === 'function'
      ? await client.statusHistory.findFirst({
        where: { subjectType: 'vacancy', subjectId: vacancyId, toStatus: 'awaiting_confirmation' },
        orderBy: { changedAt: 'desc' },
        select: { id: true },
      })
      : null;
    return round?.id ?? 'first';
  }

  /** M2: the OTP purpose of a confirmation round (by default the current one). */
  async codePurpose(vacancyId: string, round?: string): Promise<string> {
    return `vacancy_confirm:${vacancyId}:${round ?? (await this.currentRound(vacancyId))}`;
  }

  /** M2: after a details change, no earlier link confirms the vacancy (earlier codes die with the round). */
  async revokeLiveConfirmations(vacancyId: string, now: Date = new Date()): Promise<void> {
    await this.publicLinks.revokeActive('vacancy_confirm', 'vacancy', vacancyId, now);
  }

  /**
   * "Copy link" beside "Send confirmation link" (23 Dec 2026): the same 48-hour link, sent to nobody; the agent pastes the text in
   * the contact person's chat. Same checks as sending; the link sent earlier keeps working; audited.
   */
  async copyLink(vacancyRef: string, actor: ConfirmationActor) {
    const vacancy = await this.loadForConfirmation(vacancyRef);
    if (vacancy.status !== 'awaiting_confirmation') {
      throw new BadRequestException(`Only a vacancy awaiting confirmation can be sent a link (this one is ${vacancy.status})`);
    }
    const contact = this.contactOf(vacancy);
    const linkPhone = await this.linkPhoneFor(vacancy, contact);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + LINK_VALID_HOURS * 60 * 60 * 1000);
    const { token } = await this.publicLinks.create({
      purpose: 'vacancy_confirm',
      subjectType: 'vacancy',
      subjectId: vacancy.id,
      phone: linkPhone,
      language: contact.language,
      expiresAt,
      createdByStaffId: actor.id,
      metadata: { round: await this.currentRound(vacancy.id), issuedTo: 'copied' },
    });
    const link = publicPageLink('vacancyConfirm', token);
    await this.auditService.log({
      actorId: actor.id, action: 'vacancy.link_copied', entityType: 'vacancy', entityCode: vacancy.code,
      after: { kind: 'vacancy_confirmation', expiresAt: expiresAt.toISOString() }, reason: 'Copy link to paste in the chat', city: vacancy.city,
    });
    return { link, text: renderTemplate('vacancy_confirm_link', { link, ...this.messageDetailsFor(vacancy) }), expiresAt };
  }

  /** Sends a 48-hour link so the contact person can confirm later; the vacancy stays awaiting confirmation. */
  async sendLink(vacancyRef: string, actor: ConfirmationActor, channel?: 'whatsapp' | 'sms') {
    const vacancy = await this.loadForConfirmation(vacancyRef);
    if (vacancy.status !== 'awaiting_confirmation') {
      throw new BadRequestException(`Only a vacancy awaiting confirmation can be sent a link (this one is ${vacancy.status})`);
    }
    const contact = this.contactOf(vacancy);
    // NO_CODE_PROOF (owner NEW RULE): the link goes to the contact person's WhatsApp number when one is set, and the proof of
    // the number is checked for that same number. Off: the contact's phone, exactly as before.
    const linkPhone = await this.linkPhoneFor(vacancy, contact);
    const now = new Date();
    await this.publicLinks.revokeActive('vacancy_confirm', 'vacancy', vacancy.id, now);
    const expiresAt = new Date(now.getTime() + LINK_VALID_HOURS * 60 * 60 * 1000);
    const { token } = await this.publicLinks.create({
      purpose: 'vacancy_confirm',
      subjectType: 'vacancy',
      subjectId: vacancy.id,
      phone: linkPhone,
      language: contact.language,
      expiresAt,
      createdByStaffId: actor.id,
      // M2-R1: the link confirms the details of this round only.
      metadata: { round: await this.currentRound(vacancy.id) },
    });
    // "Send on WhatsApp" (SMS as backup) or "Send by SMS" (rev 211).
    const sent = await this.messagingService.sendOn(channel, {
      template: 'vacancy_confirm_link',
      subjectType: 'business',
      subjectId: vacancy.businessId,
      relatedType: 'vacancy',
      relatedId: vacancy.id,
      recipientPhone: linkPhone,
      // Rev 192 fix S3: the owner's phone page (P07-VacancyConfirm), like the agreement link.
      variables: { link: publicPageLink('vacancyConfirm', token), ...this.messageDetailsFor(vacancy) },
    });
    await this.auditService.log({
      actorId: actor.id,
      action: 'vacancy.confirmation_link_sent',
      entityType: 'vacancy',
      entityCode: vacancy.code,
      after: { expiresAt: expiresAt.toISOString(), sentToLast4: last4(linkPhone) },
      changedFields: ['confirmationLink'],
      city: vacancy.city,
    });
    return { success: true, expiresAt, sentToLast4: last4(linkPhone), sentToPhone: shownNumber(linkPhone), sentBy: sent.channel };
  }

  /** The number a vacancy link goes to: the contact's phone (off), or their WhatsApp number when set (NO_CODE_PROOF=on). */
  private async linkPhoneFor(
    vacancy: { businessId: string; branch: { contactWhatsAppPhone: string | null } | null },
    contact: VacancyContact,
  ): Promise<string> {
    if (!noCodeProofOn()) return contact.phone;
    if (vacancy.branch) return normaliseIndianMobile(vacancy.branch.contactWhatsAppPhone ?? contact.phone) ?? contact.phone;
    const target = await linkTargetPhone(this.prisma, 'business', vacancy.businessId);
    return target?.phone ?? normaliseIndianMobile(contact.phone) ?? contact.phone;
  }

  private async requireLink(token: string) {
    const link = await this.publicLinks.findByToken(token);
    if (link.purpose !== 'vacancy_confirm' || link.subjectType !== 'vacancy' || !link.phone) {
      throw new BadRequestException('A valid vacancy confirmation link is required');
    }
    return link;
  }

  /**
   * What the contact person sees when they open the link: the vacancy details only, never personal data.
   * The phone page (P07-VacancyConfirm) shows role, how many people, salary range, shift, start date and
   * the business name, in English (rev 193).
   */
  async linkDetails(token: string, ctx: PageRequestContext = {}) {
    const link = await this.requireLink(token);
    const vacancy = await this.loadForConfirmation(link.subjectId);
    // NO_CODE_PROOF: the page gate decides. Closed: nothing about the vacancy, only the masked number and what to do next.
    const gated = this.pageGate && this.pageGate.on('vacancy')
      ? await this.pageGate.admit(this.gateLinkOf(link, vacancy), 'vacancy', ctx)
      : null;
    if (gated && !gated.open) {
      return {
        pageClosed: true as const,
        pageGate: pageGateAnswerBody(gated),
        sentToLast4: last4(link.phone!),
        maskedPhone: `******${last4(link.phone!)}`,
        expiresAt: link.expiresAt,
        preferredLanguage: PRODUCT_LANGUAGE,
      };
    }
    return {
      ...(gated ? { pageGate: pageGateAnswerBody(gated) } : {}),
      vacancyCode: vacancy.code,
      status: vacancy.status,
      sentToLast4: last4(link.phone!),
      maskedPhone: `******${last4(link.phone!)}`,
      expiresAt: link.expiresAt,
      preferredLanguage: PRODUCT_LANGUAGE,
      roleTitle: vacancy.roleTitle ?? null,
      headcountCount: vacancy.headcount,
      salaryMinPaise: vacancy.salaryMinPaise ?? null,
      salaryMaxPaise: vacancy.salaryMaxPaise ?? null,
      // 29 Nov (owner decision): the owner sees on his own page that the pay is below the legal
      // minimum (the agent already had to tell him and tick it), before he confirms.
      belowLegalMinimum: vacancy.belowLegalMinimum === true,
      legalMinimumPaise: vacancy.belowLegalMinimum === true ? vacancy.legalMinimumPaise ?? null : null,
      ...this.detailsFor(vacancy),
    };
  }

  /**
   * Item 19 (3 Dec 2026): "Details are wrong" on the confirm page. The vacancy does not change; the
   * agent who captured it and the business's account agent get a bell to call the owner and fix it
   * (an edit sends a new confirmation link). One open bell per person and vacancy, so pressing it
   * again adds nothing. No code is needed: it only asks for a call.
   */
  async reportDetailsWrong(token: string, rawNote?: unknown) {
    const link = await this.requireLink(token);
    const vacancy = await this.loadForConfirmation(link.subjectId);
    if (vacancy.status !== 'awaiting_confirmation') {
      throw new BadRequestException(`This vacancy is not awaiting confirmation (it is ${vacancy.status})`);
    }
    // A short note in the owner's words; long digit runs (phone or ID numbers) are not kept.
    const note = typeof rawNote === 'string' ? rawNote.replace(/\s+/g, ' ').trim().slice(0, 300).replace(/\d{9,}/g, '…') : '';
    const recipientIds = [...new Set([vacancy.capturedByStaffId, vacancy.business.accountAgentId, vacancy.business.leadCreatedByStaffId].filter((id): id is string => Boolean(id)))];
    const staff = recipientIds.length
      ? await this.prisma.staff.findMany({ where: { id: { in: recipientIds }, status: 'active' }, select: { id: true, role: true } })
      : [];
    for (const person of staff) {
      // Pressed again with no note: the open bell (and the owner's earlier note) stays as it is.
      if (!note) {
        const open = await this.prisma.notification.findFirst({ where: { recipientStaffId: person.id, kind: 'vacancy_details_wrong', subjectType: 'vacancy', subjectId: vacancy.id, openKey: { not: null } }, select: { id: true } });
        if (open) continue;
      }
      await this.notifications?.open({
        recipientStaffId: person.id,
        kind: 'vacancy_details_wrong',
        title: `${vacancy.code}: the owner says the vacancy details are wrong`,
        body: note ? `"${note}" Call ${vacancy.business.name} and correct the vacancy.` : `Call ${vacancy.business.name} and correct the vacancy.`,
        link: notificationLink(person.role, 'vacancy_details_wrong'),
        subjectType: 'vacancy',
        subjectId: vacancy.id,
      });
    }
    return { reported: true, agentTold: staff.length > 0 };
  }

  /** The page gate's view of a vacancy link: a vacancy link is admitted as its business (ProofSubject), at the vacancy gate. */
  private gateLinkOf(link: { id: string; phone: string | null }, vacancy: { businessId: string }) {
    return { id: link.id, phone: link.phone, subjectType: 'business' as const, subjectId: vacancy.businessId };
  }

  async sendLinkOtp(token: string, otpRequestId?: string, channel?: 'whatsapp' | 'sms') {
    const link = await this.requireLink(token);
    // Every public "Send code" costs an SMS: limited per link and per phone on the server,
    // like the agreement page (rev 192 fix S3).
    await this.otpLimiter.claimSend(this.publicLinks.hashToken(token), link.phone!);
    // AC-3: a code bound to this link (a staff-sent vacancy_confirm code is for the
    // agent's own "code on call" route and never confirms on the owner's page).
    const purpose = publicPageOtpPurpose(token);
    // 29 Nov: a resend after the first code expired sends a fresh one (OtpService.sendResendOrFresh).
    const result = await this.otpService.sendResendOrFresh(link.phone!, { purpose, ...(otpRequestId ? { requestId: otpRequestId } : {}), ...(channel ? { channel } : {}) });
    return {
      otpRequestId: result.requestId,
      // The phone page's code box reads these two (same answer as the agreement page's send-otp).
      requestId: result.requestId,
      phone: `******${last4(link.phone!)}`,
      sentToLast4: last4(link.phone!),
      resendAvailableAt: result.resendAvailableAt,
      resendsLeft: result.resendsLeft,
      ...testModeFields(result),
    };
  }

  async confirmFromLink(
    token: string,
    body: { otpRequestId?: string; code?: string; acceptBelowMinimum?: unknown },
    context: { userAgent?: string; ipHash?: string } = {},
    page: PageRequestContext = {},
  ) {
    // NO_CODE_PROOF: no code is asked at all (the number proof on file and the open page gate replace it).
    const gated = this.pageGate?.on('vacancy') === true;
    if (!gated && (!body.otpRequestId || !body.code)) throw new BadRequestException('otpRequestId and code are required');
    const link = await this.requireLink(token);
    const vacancy = await this.loadForConfirmation(link.subjectId);
    if (vacancy.status !== 'awaiting_confirmation') {
      throw new BadRequestException(`This vacancy is not awaiting confirmation (it is ${vacancy.status})`);
    }
    this.requireOwnerAccepted([vacancy], body.acceptBelowMinimum);
    // M2-R1: the link confirms the round it was sent for; any change since refuses the confirm.
    const round = (link.metadata as { round?: unknown } | null)?.round;
    if (typeof round !== 'string') {
      throw new BadRequestException('This confirmation link is out of date. Ask Laboura for a new link.');
    }
    const proof = gated ? await this.pageGate!.proofForTick(this.gateLinkOf(link, vacancy), 'vacancy', page) : null;
    if (!proof) {
      const valid = await this.otpService.verifyOtp(body.otpRequestId!, body.code!);
      if (!valid) throw new BadRequestException('Wrong or expired code');
      if (!(await this.otpService.consumeVerifiedForPage(body.otpRequestId!, link.phone!, token))) {
        throw new BadRequestException('This code was not sent to the number this link was sent to');
      }
    }
    await this.publicLinks.markUsed(token, new Date(), context);
    const contact = this.contactOf(vacancy);
    return this.markConfirmed(vacancy, contact, proof ? 'link_proved' : 'sms_link', null, undefined, round, body.acceptBelowMinimum === true,
      proof ? { proof, detailsHash: vacancyDetailsHash(this.detailsFor(vacancy)) } : null);
  }

  /**
   * One-link business onboarding (16 Dec 2026): the owner confirms the vacancies waiting for him on his
   * agreement link, after proving his number on that same link (a number proof, or the code that signed or
   * a fresh one). It records exactly what the vacancy's own link records: the same statuses, the same
   * Team Lead hold for an unusual vacancy, the same audit row, the same round check (a vacancy edited since
   * the owner saw it is refused). Method: link_proved (number proof) or sms_link (code), like the link page.
   */
  async confirmFromJourney(
    vacancyId: string,
    input: { round: string; proof: TickProof | null; acceptBelowMinimum: boolean; linkId: string },
  ) {
    const vacancy = await this.loadForConfirmation(vacancyId);
    if (vacancy.status !== 'awaiting_confirmation') {
      throw new BadRequestException(`This vacancy is not awaiting confirmation (it is ${vacancy.status})`);
    }
    this.requireOwnerAccepted([vacancy], input.acceptBelowMinimum);
    const contact = this.contactOf(vacancy);
    const confirmed = await this.markConfirmed(
      vacancy, contact, input.proof ? 'link_proved' : 'sms_link', null, undefined, input.round, input.acceptBelowMinimum,
      input.proof ? { proof: input.proof, detailsHash: vacancyDetailsHash(this.detailsFor(vacancy)) } : null,
    );
    await this.auditService.log({
      actorId: 'system',
      action: 'vacancy.confirmed_on_business_journey',
      entityType: 'vacancy',
      entityCode: vacancy.code,
      after: { linkId: input.linkId, confirmationMethod: input.proof ? 'link_proved' : 'sms_link' },
      changedFields: ['confirmationMethod'],
      reason: 'The owner confirmed this vacancy on his agreement link (one-link onboarding)',
      city: vacancy.city,
    });
    return confirmed;
  }

  /**
   * Customer app (C8): the signed-in contact person confirmed with a fresh OTP on
   * their own verified mobile. The caller checks that the mobile is this
   * vacancy's contact; refused otherwise.
   */
  async confirmInApp(vacancyId: string, verifiedPhone: string, auditActorId: string, expectedUpdatedAt?: Date) {
    const vacancy = await this.prisma.vacancy.findUnique({ where: { id: vacancyId }, include: { business: true, branch: true } });
    if (!vacancy) throw new NotFoundException(`Vacancy '${vacancyId}' not found`);
    // M2-R1: the details the contact person confirmed in the app are the ones just created.
    if (expectedUpdatedAt && vacancy.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw new BadRequestException('The vacancy details changed. Open it again.');
    }
    const round = await this.currentRound(vacancy.id);
    const contact = this.contactOf(vacancy);
    if (last4(contact.phone) !== last4(verifiedPhone) || contact.phone.replace(/\D/g, '').slice(-10) !== verifiedPhone.replace(/\D/g, '').slice(-10)) {
      throw new ForbiddenException('Only the vacancy contact person can confirm it');
    }
    return this.markConfirmed(vacancy, contact, 'in_app', null, auditActorId, round);
  }

  /**
   * 25 Nov (rev 211, B4): why an unusual vacancy (salary far above its trade's usual range, or more
   * than 5 openings) waits for the Team Lead before any candidate is shown. None for a replacement.
   */
  async teamLeadHoldReasons(v: {
    tradeSkill: string;
    headcount: number;
    salaryMinPaise: number | null;
    salaryMaxPaise: number | null;
    salaryPeriod: string | null;
    replacementForPlacementId?: string | null;
  }): Promise<VacancyCheckReason[]> {
    if (v.replacementForPlacementId) return [];
    const policy = await this.pricingService.current();
    const trade = await this.prisma.trade.findUnique({ where: { nameKey: tradeNameKey(v.tradeSkill) }, select: { salaryMaxPaise: true, active: true } });
    return vacancyCheckReasons({
      headcount: v.headcount,
      salaryMinPaise: v.salaryMinPaise,
      salaryMaxPaise: v.salaryMaxPaise,
      salaryPeriod: v.salaryPeriod,
      tradeSalaryMaxPaise: trade?.active ? trade.salaryMaxPaise : null,
      salaryDaysPerMonth: policy.salaryDaysPerMonth,
    });
  }

  /** The Team Lead's open check for an unusual vacancy (one open flag per vacancy). */
  async raiseTeamLeadHold(
    vacancy: { id: string; code: string; businessId: string; capturedByStaffId: string | null },
    business: { accountAgentId: string | null; leadCreatedByStaffId: string | null },
    reasons: VacancyCheckReason[],
  ): Promise<void> {
    await this.reviewFlags?.raise({
      kind: 'vacancy_tl_check',
      subjectType: 'vacancy',
      subjectId: vacancy.id,
      raisedForStaffId: vacancy.capturedByStaffId ?? business.accountAgentId ?? business.leadCreatedByStaffId,
      details: { vacancyCode: vacancy.code, businessId: vacancy.businessId, reasons },
    });
  }

  /**
   * Owner, 21 Dec 2026 ("The business is not verified, but I want to add vacancies… fix this"): with
   * BUSINESS_QUICK_ONBOARDING=on, a vacancy staff add or edit is open at once, like the vacancies typed on
   * the business form (19 Dec 2026): recorded as `agent_form` by that staff member, the contact person's
   * name and role kept, no code, link or recorded call. The Team Lead's check of an unusual vacancy
   * (B4) still applies: such a vacancy waits in pending_tl_check. Returns the columns to write.
   */
  async agentFormOpening(
    v: {
      businessId: string;
      branchId: string | null;
      tradeSkill: string;
      headcount: number;
      salaryMinPaise: number | null;
      salaryMaxPaise: number | null;
      salaryPeriod: string | null;
      replacementForPlacementId?: string | null;
    },
    staffId: string,
    now: Date,
  ) {
    const reasons = await this.teamLeadHoldReasons(v);
    const held = reasons.length > 0;
    const [business, branch] = await Promise.all([
      this.prisma.business.findUniqueOrThrow({
        where: { id: v.businessId },
        select: { phone: true, additionalContactName: true, ownerName: true, contactRole: true, contactLanguage: true },
      }),
      v.branchId
        ? this.prisma.businessBranch.findUnique({
            where: { id: v.branchId },
            select: { id: true, contactPersonName: true, contactPersonRole: true, contactPersonPhone: true, contactLanguage: true },
          })
        : Promise.resolve(null),
    ]);
    const contact = this.contactOf({ business, branch });
    const status: 'open' | typeof VACANCY_PENDING_TL_CHECK = held ? VACANCY_PENDING_TL_CHECK : 'open';
    return {
      status,
      held,
      reasons,
      data: {
        status,
        tlCheckReasons: held ? (reasons as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
        tlCheckedAt: null,
        tlCheckedByStaffId: null,
        tlCheckDecision: null,
        confirmedAt: now,
        confirmationMethod: AGENT_FORM_CONFIRMATION,
        confirmedByName: contact.name?.trim() || null,
        confirmedByRole: contact.role?.trim() || null,
        confirmedPhoneLast4: last4(contact.phone) || null,
        confirmationRecordedByStaffId: staffId,
        confirmationCallRecordId: null,
        confirmationNote: null,
        confirmationDetailsHash: null,
        confirmationProofMethod: null,
        confirmationProofRef: null,
        confirmationLinkId: null,
        confirmationIpHash: null,
        confirmationDevice: null,
      },
    };
  }

  private async markConfirmed(
    vacancy: Vacancy,
    contact: VacancyContact,
    method: VacancyConfirmationMethod,
    recordedByStaffId: string | null,
    auditActorId: string | undefined,
    expectedRound: string,
    ownerAcceptedBelowMinimum = false,
    record: ConfirmationRecord | null = null,
  ) {
    const now = new Date();
    const acceptedBelow = vacancy.belowLegalMinimum === true && ownerAcceptedBelowMinimum;
    const heldReasons = await this.teamLeadHoldReasons(vacancy);
    const held = heldReasons.length > 0;
    const nextStatus = held ? VACANCY_PENDING_TL_CHECK : 'open';
    const confirmed = await this.prisma.$transaction(async (tx) => {
      // M2-R1: lock the row (an edit locks it too), then check that the details are still the
      // ones the code or link was for: same round, unchanged since they were loaded.
      await tx.$queryRaw(Prisma.sql`SELECT "id" FROM "Vacancy" WHERE "id" = ${vacancy.id} FOR UPDATE`);
      if ((await this.currentRound(vacancy.id, tx)) !== expectedRound) {
        throw new BadRequestException('The vacancy details changed after this code or link was sent. Send the owner a new code or link.');
      }
      const changed = await tx.vacancy.updateMany({
        where: { id: vacancy.id, status: 'awaiting_confirmation', updatedAt: vacancy.updatedAt },
        data: {
          status: nextStatus,
          tlCheckReasons: held ? (heldReasons as unknown as Prisma.InputJsonValue) : Prisma.DbNull,
          tlCheckedAt: null,
          tlCheckedByStaffId: null,
          tlCheckDecision: null,
          confirmedAt: now,
          confirmationMethod: method,
          confirmedByName: contact.name,
          confirmedByRole: contact.role,
          confirmedPhoneLast4: last4(contact.phone),
          confirmationRecordedByStaffId: recordedByStaffId,
          confirmationCallRecordId: record?.callRecordId ?? null,
          confirmationNote: record?.note ?? null,
          confirmationDetailsHash: record?.detailsHash ?? null,
          confirmationProofMethod: record?.proof?.method ?? null,
          confirmationProofRef: record?.proof?.ref ?? null,
          confirmationLinkId: record?.proof?.linkId ?? null,
          confirmationIpHash: record?.proof?.ipHash ?? null,
          confirmationDevice: record?.proof?.device ?? null,
        },
      });
      if (changed.count !== 1) {
        throw new BadRequestException('This vacancy was already confirmed, or its details changed. Open it again.');
      }
      await recordStatusChange(tx as Prisma.TransactionClient, {
        subjectType: 'vacancy',
        subjectId: vacancy.id,
        fromStatus: 'awaiting_confirmation',
        toStatus: nextStatus,
        changedByStaffId: recordedByStaffId,
        reason: `${held ? `confirmed_by_contact:${method}; waits for the Team Lead: ${heldReasons.map((r) => r.code).join(', ')}` : `confirmed_by_contact:${method}`}${acceptedBelow ? '; owner accepted pay below the legal minimum' : ''}`,
      });
      return tx.vacancy.findUniqueOrThrow({ where: { id: vacancy.id }, include: { business: true, branch: true } });
    });
    await this.auditService.log({
      actorId: recordedByStaffId ?? auditActorId ?? 'system',
      action: 'vacancy.confirmed',
      entityType: 'vacancy',
      entityCode: vacancy.code,
      before: { status: 'awaiting_confirmation' },
      after: {
        status: nextStatus,
        ...(held ? { tlCheckReasons: heldReasons.map((r) => r.code) } : {}),
        confirmationMethod: method,
        confirmedByRole: contact.role,
        confirmedPhoneLast4: last4(contact.phone),
        // Ids and field names only (never the agent's note): the call, how the number was proved, which link.
        ...(record?.callRecordId ? { confirmationCallRecordId: record.callRecordId, confirmationDetailsHash: record.detailsHash ?? null } : {}),
        ...(record?.proof ? { proofMethod: record.proof.method, proofRef: record.proof.ref, linkId: record.proof.linkId } : {}),
        ...(acceptedBelow ? { ownerAcceptedBelowMinimum: true, legalMinimumPaise: vacancy.legalMinimumPaise } : {}),
      },
      changedFields: ['status', 'confirmedAt', 'confirmationMethod'],
      city: vacancy.city,
    });
    if (held) await this.raiseTeamLeadHold(vacancy, confirmed.business, heldReasons);
    // Customer app notification (Agent C).
    await this.customerNotifications?.vacancyConfirmed(vacancy.id);
    return confirmed;
  }

  /**
   * 25 Nov (rev 211, B4): the Team Lead (of the vacancy's team; the route's vacancy write scope),
   * a Manager or the CEO decides a vacancy held for an unusual salary or many openings:
   * approve → open (candidates can be shown); reject → cancelled, with a reason. Audited.
   */
  async decideTeamLeadCheck(vacancyId: string, actor: ConfirmationActor, decision: 'approve' | 'reject', reason: string | undefined) {
    if (!['team_lead', 'manager', 'ceo'].includes(actor.role)) throw new ForbiddenException('Only a Team Lead, Manager or the CEO checks a vacancy');
    if (decision !== 'approve' && decision !== 'reject') throw new BadRequestException('decision must be approve or reject');
    const trimmed = reason?.trim() ?? '';
    if (decision === 'reject' && !trimmed) throw new BadRequestException('A reason is required to reject a vacancy');
    const vacancy = await this.prisma.vacancy.findUnique({ where: { id: vacancyId } });
    if (!vacancy) throw new NotFoundException(`Vacancy '${vacancyId}' not found`);
    if (vacancy.status !== 'pending_tl_check') throw new BadRequestException('This vacancy is not waiting for the Team Lead’s check');
    const now = new Date();
    const next = decision === 'approve' ? 'open' : 'cancelled';
    await this.prisma.$transaction(async (tx) => {
      const changed = await tx.vacancy.updateMany({
        where: { id: vacancy.id, status: 'pending_tl_check' },
        data: { status: next, tlCheckedAt: now, tlCheckedByStaffId: actor.id, tlCheckDecision: decision },
      });
      if (changed.count !== 1) throw new BadRequestException('This vacancy was already decided');
      await recordStatusChange(tx as Prisma.TransactionClient, {
        subjectType: 'vacancy',
        subjectId: vacancy.id,
        fromStatus: 'pending_tl_check',
        toStatus: next,
        changedByStaffId: actor.id,
        reason: decision === 'approve' ? `Team Lead approved the vacancy check${trimmed ? `: ${trimmed}` : ''}` : `Team Lead rejected the vacancy: ${trimmed}`,
      });
    });
    await this.auditService.log({
      actorId: actor.id,
      action: decision === 'approve' ? 'vacancy.tl_check_approved' : 'vacancy.tl_check_rejected',
      entityType: 'vacancy',
      entityCode: vacancy.code,
      before: { status: 'pending_tl_check' },
      after: { status: next, tlCheckDecision: decision },
      changedFields: ['status', 'tlCheckedAt', 'tlCheckedByStaffId', 'tlCheckDecision'],
      reason: trimmed || 'Vacancy check approved',
      city: vacancy.city,
    });
    const flag = await this.prisma.reviewFlag.findFirst({ where: { kind: 'vacancy_tl_check', subjectType: 'vacancy', subjectId: vacancy.id, status: 'open' }, select: { id: true } });
    if (flag && this.reviewFlags) {
      await this.reviewFlags.resolve(flag.id, actor, { status: 'resolved', resolution: decision === 'approve' ? 'Vacancy approved by the Team Lead' : `Vacancy rejected: ${trimmed}` }, { closedByOwnWork: true });
    }
    return this.prisma.vacancy.findUniqueOrThrow({ where: { id: vacancy.id } });
  }

  /** Below-minimum vacancies for Team Leads (their team's businesses), Managers and the CEO. */
  async belowLegalMinimum(actor: ConfirmationActor) {
    if (!['team_lead', 'manager', 'ceo'].includes(actor.role)) {
      throw new ForbiddenException('Only Team Leads, Managers and the CEO see this list');
    }
    const where: Prisma.VacancyWhereInput = { belowLegalMinimum: true, status: { notIn: ['cancelled'] } };
    if (actor.role === 'team_lead') {
      const teamIds = await new OwnTeam(this.prisma).memberIds(actor.id);
      where.OR = [
        { capturedByStaffId: { in: teamIds } },
        { business: businessesOwnedBy(teamIds) },
      ];
    }
    const rows = await this.prisma.vacancy.findMany({
      where,
      include: { business: { select: { id: true, code: true, name: true } } },
      orderBy: { createdAt: 'desc' },
    });
    return rows.map((row) => ({
      id: row.id,
      code: row.code,
      status: row.status,
      business: row.business,
      tradeSkill: row.tradeSkill,
      salaryMinPaise: row.salaryMinPaise,
      salaryPeriod: row.salaryPeriod,
      legalMinimumPaise: row.legalMinimumPaise,
      ownerToldMinimumWage: row.ownerToldMinimumWage,
      capturedByStaffId: row.capturedByStaffId,
      createdAt: row.createdAt,
    }));
  }
}
