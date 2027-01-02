import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { SIGNED_AGREEMENT } from '../business/business-candidate-access';
import { AppMeeting, AppPosition, Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { IdService } from '../../common/id/id.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService, type ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError, type CustomerErrorCode } from '../../common/customer-auth/customer-auth.errors';
import { APP_PAYMENTS_OFF_MESSAGE, appPaymentsOn } from '../../common/customer-auth/app-payment';
import { appInterviewsOn, businessCheckNeeded, jobSeekersFree } from '../../common/customer-auth/app-interviews';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { CustomerNotificationService } from '../customer-notification/customer-notification.service';
import { PricingService } from '../pricing/pricing.service';
import { UpiCollectionService } from '../payment/upi-collection.service';
import { PaymentSucceededHooks } from '../payment/payment-succeeded-hooks';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { idPassedAt } from '../job-seeker/guarantee-start';
import { MatchingService, monthlyAmount } from '../vacancy/matching.service';
import { InterviewService, NOT_SELECTED_REASONS } from '../vacancy/interview.service';
import { agentForBusiness, agentForJobSeeker, rescheduleSlot } from '../vacancy/interview-change';
import { inPersonStartWindow } from '../field-selling/in-person-window';
import { openMutualInterestTask } from '../vacancy/mutual-interest-task';
import { APP_REQUESTS_SWITCH } from '../../common/runtime-switch/runtime-switch.keys';
import { appSwitchOn, payToApplyOn } from '../app-blue/app-blue.switches';
import { AppLegalService } from '../app-blue/app-legal.service';
import { AppPhotoService } from '../app-blue/app-photo.service';
import { RESULT_SOURCE_OWNER_APP } from '../vacancy/interview-result-source';
import { AppShopCheckService, type ShopCheckNeed } from './app-shop-check.service';
import {
  afterMeeting, COUNTED_FOR_SEEKER, dayPartHours, DID_NOT_HAPPEN, freeTimesOf, insideFreeTimes, isDeclineReason, isPositionPlan, readFreeTimes, LIVE_MEETING, MAX_TIMES, POSITION_PAYMENT_TYPE, POSITION_REFUND_KIND, positionOpenForNext, positionPrice,
  waitingForSeekerAnswer, type PositionPlan,
} from './app-meeting.rules';

const HOUR_MS = 60 * 60 * 1000;
/** A picked time must still be this far away when it is fixed. */
const FIX_AHEAD_MS = HOUR_MS;
const BOOKED_SLOT_MS = HOUR_MS;
const SWEEP_PAGE = 200;
/** Review flags on an interview that keep the next person locked until staff close them. */
const LOCKING_FLAGS = ['interview_result_mismatch', 'interview_no_result'];

type Body = Record<string, unknown> | null | undefined;
type Tx = Prisma.TransactionClient;

const VACANCY = {
  id: true, code: true, city: true, businessId: true, branchId: true, status: true, tradeSkill: true, roleTitle: true, headcount: true,
  salaryMinPaise: true, salaryMaxPaise: true, salaryPeriod: true, locality: true, shift: true, workingHours: true, latitude: true, longitude: true,
  replacementForPlacementId: true,
  business: { include: SIGNED_AGREEMENT },
  branch: { select: { contactPersonName: true, address: true, locality: true, latitude: true, longitude: true } },
} satisfies Prisma.VacancySelect;
type VacancyRow = Prisma.VacancyGetPayload<{ select: typeof VACANCY }>;

const fail = (status: HttpStatus, code: CustomerErrorCode, message: string, extra: Record<string, unknown> = {}) => new CustomerApiError(status, code, message, extra);
const changed = () => fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.MEETING_CHANGED, 'This changed meanwhile. Open the list again.');
const invalid = (message: string, field: string) => fail(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, { field });

/**
 * Paid interviews in the Laboura app (docs/customer-app-api.md §26; the rules are in app-meeting.rules.ts). Off by default:
 * every route answers 404 FEATURE_OFF and nothing is read or written.
 *
 * A meeting that is fixed becomes a normal confirmed Interview, so staff screens, "Change time", the details message, results,
 * placements, the replacement promise and the job seeker's 30 days all work as for any other interview. Money is only asked
 * for here; it counts when Finance finds it in the bank (PaymentService). Phone numbers never leave this service.
 */
@Injectable()
export class AppMeetingService {
  private readonly logger = new Logger(AppMeetingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly ids: IdService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly switches: RuntimeSwitchService,
    private readonly pricing: PricingService,
    private readonly upi: UpiCollectionService,
    private readonly matching: MatchingService,
    private readonly interviews: InterviewService,
    private readonly flags: ReviewFlagService,
    private readonly notifications: CustomerNotificationService,
    private readonly shop: AppShopCheckService,
    private readonly photos: AppPhotoService,
    private readonly appLegal: AppLegalService,
    hooks: PaymentSucceededHooks,
  ) {
    this.sweepHooks.push(() => this.photos.makeMissing());
    hooks.on(POSITION_PAYMENT_TYPE, (paymentId, at) => this.onPositionPaid(paymentId, at));
  }

  private readonly sweepHooks: Array<() => Promise<unknown>> = [];
  /** More work for the two-minute job of the app's interviews (held applications), while paid interviews are on. */
  onSweep(work: () => Promise<unknown>): void {
    this.sweepHooks.push(work);
  }

  /** Brings one person's or one business's interviews up to date before a list shows them. */
  async refresh(own: { businessId: string } | { jobSeekerId: string }): Promise<void> {
    await this.settle(own);
  }

  // ─── Lists ────────────────────────────────────────────────────────────

  /** Every pair of this profile where both said Interested, with where its interview stands. */
  async matches(accountId: string, profileId: string) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId);
    if (profile.kind !== 'job_seeker' && profile.kind !== 'business') return { matches: [] };
    const own = profile.kind === 'business' ? { businessId: profile.businessId! } : { jobSeekerId: profile.jobSeekerId! };
    await this.settleStoreReview(own);
    await this.settle(own);
    const rows = await this.prisma.matchInterest.findMany({
      where: {
        ...(profile.kind === 'business' ? { businessId: profile.businessId!, ...(profile.branchId ? { vacancy: { branchId: profile.branchId } } : {}) } : { jobSeekerId: profile.jobSeekerId! }),
        // With app_pay_to_apply a business may also invite someone who did not apply: that pair is here from the day it picked times.
        ...(await payToApplyOn(this.switches) ? { OR: [{ seekerSaidAt: { not: null }, businessSaidAt: { not: null } }, { id: { in: await this.invited(profile) } }] } : { seekerSaidAt: { not: null }, businessSaidAt: { not: null } }),
        status: { not: 'closed' },
        // The shop check failed on staff's call: its jobs are not shown, so neither are its matches (tellResults told him).
        ...(profile.kind === 'job_seeker' ? { vacancy: { business: { OR: [{ appCheckStatus: null }, { appCheckStatus: { not: 'failed' } }] } } } : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
      include: { vacancy: { select: VACANCY }, jobSeeker: { select: { id: true, name: true, status: true, paymentReceivedAt: true, storeReview: true } } },
    });
    const meetings = await this.prisma.appMeeting.findMany({
      where: { matchInterestId: { in: rows.map((r) => r.id) } },
      include: { position: true },
      orderBy: { createdAt: 'desc' },
    });
    const latest = new Map<string, (typeof meetings)[number]>();
    for (const m of meetings) if (!latest.has(m.matchInterestId)) latest.set(m.matchInterestId, m);
    const interviews = new Map((await this.prisma.interview.findMany({
      where: { id: { in: [...latest.values()].map((m) => m.interviewId).filter((id): id is string => id !== null) } },
      select: { id: true, slotStartsAt: true, slotEndsAt: true, status: true },
    })).map((i) => [i.id, i]));
    const now = this.clock.now();
    const free = await jobSeekersFree(this.switches);
    const idPassed = profile.kind === 'job_seeker' ? Boolean(await this.idPassed(profile.jobSeekerId!)) : false;
    const requestsOn = await appSwitchOn(this.switches, APP_REQUESTS_SWITCH);
    const hours = dayPartHours(inPersonStartWindow(await this.pricing.current()) ?? { from: '00:00', to: '00:00' });
    const opened = profile.kind === 'business' ? await this.paidPeople([...latest.values()]) : new Map<string, { photoUrl: string | null; fullName: string | null }>();
    const shopPhotos = new Map<string, string | null>();
    const times = new Map<string, { stopped: boolean; until: Date | null }>();
    for (const m of latest.values()) if (m.status === 'waiting_seeker') times.set(m.id, await this.seekerTime(m));
    if (profile.kind === 'job_seeker') {
      for (const m of latest.values()) if (m.bookedAt && !shopPhotos.has(m.businessId)) shopPhotos.set(m.businessId, await this.shop.photoForVisitor(m.businessId));
    }

    return {
      matches: rows.map((row) => {
        const m = latest.get(row.id) ?? null;
        const interview = m?.interviewId ? interviews.get(m.interviewId) ?? null : null;
        const v = row.vacancy;
        const isBusiness = profile.kind === 'business';
        // Names, the time's place and the map: only once it is fixed, which is after both paid and the ID check.
        const review = m !== null && m.bookedAt !== null && m.interviewId === null && row.jobSeeker.storeReview;
        const fixed = m !== null && m.bookedAt !== null && (interview !== null || review);
        return {
          vacancyId: v.id,
          job: {
            trade: v.tradeSkill, roleTitle: v.roleTitle, area: v.locality ?? v.business.locality,
            salaryMinPaise: v.salaryMinPaise, salaryMaxPaise: v.salaryMaxPaise, salaryPeriod: v.salaryPeriod, shift: v.shift, workingHours: v.workingHours,
          },
          person: isBusiness
            ? {
                ref: row.ref, name: fixed ? row.jobSeeker.name : row.jobSeeker.name.trim().split(/\s+/)[0] ?? '',
                // §30.3: both only once this business paid for this person, and only while he allows it.
                fullName: (m && opened.get(m.id)?.fullName) ?? (fixed ? row.jobSeeker.name : null),
                photoUrl: (m && opened.get(m.id)?.photoUrl) ?? null,
              }
            : null,
          business: !isBusiness && fixed ? { ...this.placeOf(v), photoUrl: shopPhotos.get(v.businessId) ?? null } : null,
          /** The business picked him and he did not apply (he may still say no). */
          invited: row.seekerSaidAt === null,
          meeting: m === null ? null : {
            id: m.id,
            state: this.stateFor(profile.kind as 'business' | 'job_seeker', m, interview, now),
            timesOffered: m.timesOffered.filter((t) => t.getTime() > now.getTime() + FIX_AHEAD_MS),
            timeChosen: m.timeChosen,
            // "None of these suit me": when he is free, with the clock hours each part stands for (§30.7).
            freeTimes: m.status === 'needs_times' ? freeTimesOf(m.seekerFreeTimes).map((t) => ({ ...t, ...hours[t.part] })) : [],
            canSendFreeTimes: requestsOn && !isBusiness && m.status === 'waiting_seeker',
            // Null while the hours are stopped (our team is looking at his ID): the business never reads that anything is "checked".
            payBy: times.has(m.id) && !times.get(m.id)!.stopped ? times.get(m.id)!.until : null,
            startsAt: interview?.slotStartsAt ?? (review ? m.timeChosen : null),
            endsAt: interview?.slotEndsAt ?? (review && m.timeChosen ? new Date(m.timeChosen.getTime() + BOOKED_SLOT_MS) : null),
            myAnswer: isBusiness ? m.businessAnswer : m.seekerAnswer,
            ...(isBusiness && profile.role === 'owner' && !profile.branchId
              ? { plan: m.position.plan, totalPaise: m.position.feePaise + m.position.gstPaise, paid: m.position.paidAt !== null }
              : {}),
            ...(isBusiness ? {} : { needs: { payment: !free && row.jobSeeker.paymentReceivedAt === null, idCheck: !idPassed, idWithTeam: times.get(m.id)?.stopped ?? false } }),
          },
        };
      }),
    };
  }

  /** Pairs of this profile a business picked times for although he had not applied. */
  private async invited(profile: ScopedProfile): Promise<string[]> {
    const rows = await this.prisma.appMeeting.findMany({
      where: {
        ...(profile.kind === 'business' ? { businessId: profile.businessId! } : { jobSeekerId: profile.jobSeekerId! }),
        // He never hears of an invitation that is not paid.
        status: { notIn: profile.kind === 'business' ? [] : ['waiting_payment', 'cancelled'] },
      },
      select: { matchInterestId: true }, orderBy: { createdAt: 'desc' }, take: 200,
    });
    return [...new Set(rows.map((row) => row.matchInterestId))];
  }

  /** Who a business paid for: the clear photo (and, where his permission says so, the full name) opens. Gone again when it let him go. */
  private async paidPeople(meetings: Array<AppMeeting & { position: AppPosition }>) {
    const out = new Map<string, { photoUrl: string | null; fullName: string | null }>();
    if (!(await this.photos.on())) return out;
    for (const m of meetings) {
      if (m.position.paidAt === null || !(LIVE_MEETING.includes(m.status) || m.status === 'selected')) continue;
      const photoUrl = await this.photos.clearUrl(m.jobSeekerId);
      const fullName = (await this.photos.nameOpensOnPayment(m.jobSeekerId))
        ? (await this.prisma.jobSeeker.findUnique({ where: { id: m.jobSeekerId }, select: { name: true } }))?.name ?? null
        : null;
      out.set(m.id, { photoUrl, fullName });
    }
    return out;
  }

  private stateFor(side: 'business' | 'job_seeker', m: AppMeeting, interview: { slotStartsAt: Date } | null, now: Date): string {
    if (m.status === 'booked') {
      if (!interview || now.getTime() < interview.slotStartsAt.getTime()) return 'booked';
      return (side === 'business' ? m.businessAnswer : m.seekerAnswer) ? 'waiting_other_answer' : 'answer_due';
    }
    if (m.status === 'not_selected' && side === 'job_seeker' && waitingForSeekerAnswer(m, now)) return 'answer_due';
    // The business's payment is its own matter: the job seeker only sees that nothing is asked of him yet.
    if (side === 'job_seeker' && (m.status === 'waiting_payment' || m.status === 'needs_times')) return 'waiting_business';
    if (m.status === 'waiting_seeker' && side === 'job_seeker' && m.seekerAcceptedAt) return 'accepted';
    return m.status;
  }

  private placeOf(v: VacancyRow) {
    const b = v.business;
    return {
      name: b.name,
      address: v.branch?.address ?? b.address,
      area: v.branch?.locality ?? v.locality ?? b.locality,
      contactPerson: v.branch?.contactPersonName || b.additionalContactName || b.ownerName || null,
      latitude: v.branch?.latitude ?? v.latitude,
      longitude: v.branch?.longitude ?? v.longitude,
    };
  }

  // ─── Business: pick a person, pay for the position ────────────────────

  /** What picking this person would cost now, on each plan; or that this position is already paid for. */
  async options(accountId: string, profileId: string, vacancyRef: string, ref: string) {
    await this.assertOn();
    const { profile, vacancy } = await this.ownPair(accountId, profileId, vacancyRef, ref);
    this.scope.assertBusinessOwner(profile);
    await this.settle({ businessId: vacancy.businessId });
    const now = this.clock.now();
    const covered = (await this.positionsOf(this.prisma, vacancy.id)).find((p) => positionOpenForNext(p, p.meetings, now)) ?? null;
    const [policy, agreement] = await Promise.all([this.pricing.current(), this.agreement(vacancy.businessId)]);
    const plans = covered ? [] : (['single', 'full'] as const).map((plan) => ({
      plan, ...this.price(plan, vacancy, policy, agreement),
      gstPercent: policy.gstPercent,
      people: plan === 'single' ? policy.appSinglePlanPeople : policy.appFullPlanPeople,
      freeRebookings: policy.appFreeRebookings,
      replacement: plan === 'full' ? { days: policy.replacementWindowDays, times: policy.maxFreeReplacements } : null,
    })).filter((p) => p.totalPaise > 0);
    return {
      covered: covered ? { plan: covered.plan, peopleLeft: covered.peopleAllowed - covered.peopleUsed } : null,
      plans,
      // With the app's own agreement on (app_blue_terms) that one is signed before the first payment.
      agreementSigned: Boolean(agreement) && !(await this.appLegal.businessMustAgree(vacancy.businessId)),
      check: await this.checkOf(vacancy, now),
      paymentsOn: await appPaymentsOn(this.switches),
      seekerHours: policy.appSeekerPayHours,
      times: { max: MAX_TIMES, notBefore: new Date(now.getTime() + policy.appSeekerPayHours * HOUR_MS), from: policy.walkInStart, to: policy.walkInEnd },
    };
  }

  /** Picks this person with one to three times. Uses a paid position with a place left, else asks for the payment of a new one. */
  async start(accountId: string, profileId: string, vacancyRef: string, ref: string, body: Body) {
    await this.assertOn();
    const { profile, vacancy, pair } = await this.ownPair(accountId, profileId, vacancyRef, ref);
    this.scope.assertBusinessOwner(profile);
    await this.assertNotDeleting(accountId);
    await this.settle({ businessId: vacancy.businessId });
    const now = this.clock.now();
    // Already picked: the same meeting and payment, whatever is sent (the app opens the payment again this way).
    const running = await this.prisma.appMeeting.findFirst({ where: { matchInterestId: pair.id, status: { in: LIVE_MEETING } }, include: { position: true } });
    if (running) return this.answerFor(running, running.position);
    const policy = await this.pricing.current();
    const times = this.readTimes(body?.times, policy, now);
    if (!['open', 'pending_tl_check'].includes(vacancy.status)) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NO_LONGER_SUITABLE, 'This vacancy is not open any more.');
    if (vacancy.replacementForPlacementId) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This is a replacement. Laboura fixes this interview with you, and you do not pay for it.');
    const agreement = await this.agreement(vacancy.businessId);
    if (!agreement || (await this.appLegal.businessMustAgree(vacancy.businessId))) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.AGREEMENT_NEEDED, 'Sign the agreement first. Then you can fix interviews.');
    const check = await this.checkOf(vacancy, now);
    if (check === 'blocked' || check === 'failed') throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This cannot be done now. Talk to Laboura in Help.');
    // Before the payment, never after it: nobody pays and then waits for us.
    if (check !== 'done') throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.CHECK_FIRST, 'One short check comes first. Nothing is paid before it.', { check });
    await this.assertSeekerFree(vacancy.id, pair.jobSeekerId, policy.appSeekerInterviews);
    const openings = (await this.matching.openingsLeft([{ id: vacancy.id, headcount: vacancy.headcount }])).get(vacancy.id) ?? 0;

    const seekerHours = policy.appSeekerPayHours;
    // Read before the lock: inside it a second connection would be needed, and a few taps at once freeze the pool.
    const paymentsOn = await appPaymentsOn(this.switches);
    const made = await this.prisma.$transaction(async (tx) => {
      await this.lockVacancy(tx, vacancy.id);
      const again = await tx.appMeeting.findFirst({ where: { matchInterestId: pair.id, status: { in: LIVE_MEETING } }, include: { position: true } });
      if (again) return { meeting: again, position: again.position, isNew: false };
      const positions = await this.positionsOf(tx, vacancy.id);
      const covered = positions.find((p) => positionOpenForNext(p, p.meetings, now));
      if (covered) {
        const meeting = await tx.appMeeting.create({
          data: {
            positionId: covered.id, matchInterestId: pair.id, vacancyId: vacancy.id, businessId: vacancy.businessId, jobSeekerId: pair.jobSeekerId,
            status: 'waiting_seeker', timesOffered: times, seekerAskedAt: now, seekerPayBy: new Date(now.getTime() + seekerHours * HOUR_MS),
          },
        });
        return { meeting, position: covered, isNew: true };
      }
      // One position for each opening still free: the next person of a paid position waits until its interview is answered.
      if (positions.filter((p) => p.status === 'waiting_payment' || p.status === 'open').length >= openings) {
        throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.POSITION_LOCKED, 'You already picked someone for this position. Finish that interview, or let that person go, and then pick the next one.');
      }
      if (!isPositionPlan(body?.plan)) throw invalid('Choose how you want to pay', 'plan');
      if (!paymentsOn) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.PAYMENTS_OFF, APP_PAYMENTS_OFF_MESSAGE);
      await this.assertNoUnusedFirstHire(tx, vacancy.businessId);
      const price = this.price(body.plan, vacancy, policy, agreement);
      if (price.totalPaise <= 0) throw invalid('The pay of this vacancy is missing', 'plan');
      const position = await tx.appPosition.create({
        data: {
          vacancyId: vacancy.id, businessId: vacancy.businessId, plan: body.plan, boughtByAccountId: accountId,
          peopleAllowed: body.plan === 'single' ? policy.appSinglePlanPeople : policy.appFullPlanPeople,
          rebookingsAllowed: policy.appFreeRebookings,
          feePaise: price.feePaise, gstPaise: price.gstPaise, feePercent: price.feePercent, gstPercent: policy.gstPercent, salaryBasisPaise: price.salaryBasisPaise,
        },
      });
      const meeting = await tx.appMeeting.create({
        data: {
          positionId: position.id, matchInterestId: pair.id, vacancyId: vacancy.id, businessId: vacancy.businessId, jobSeekerId: pair.jobSeekerId,
          status: 'waiting_payment', timesOffered: times,
        },
      });
      return { meeting, position, isNew: true };
    });
    if (made.isNew) {
      // Picked without a tap on Interested first (an applicant's card, or an invitation): picking is the business's yes.
      await this.prisma.matchInterest.updateMany({ where: { id: pair.id, businessSaidAt: null }, data: { businessSaidAt: now, businessAccountId: accountId, businessSaidBy: 'app' } });
      await this.prisma.matchInterest.updateMany({ where: { id: pair.id, seekerSaidAt: { not: null }, status: 'open' }, data: { status: 'both_yes' } });
      await this.log(accountId, 'app_meeting.person_picked', vacancy, { plan: made.position.plan, status: made.meeting.status, totalPaise: made.position.feePaise + made.position.gstPaise });
      if (made.meeting.status === 'waiting_seeker') await this.tellSeekerWaiting(made.meeting, seekerHours);
    }
    return this.answerFor(made.meeting, made.position);
  }

  /** New times, while the job seeker has not agreed to one (or every offered time has passed). */
  async offerTimes(accountId: string, profileId: string, meetingId: string, body: Body) {
    const { meeting } = await this.ownMeeting(accountId, profileId, meetingId, 'business', true);
    const now = this.clock.now();
    const policy = await this.pricing.current();
    const times = this.readTimes(body?.times, policy, now);
    if (!['waiting_payment', 'needs_times'].includes(meeting.status)) throw changed();
    const ask = meeting.status === 'needs_times';
    // One time out of the free times he sent himself: he already said yes to it, so it is fixed if his fee and ID are done.
    const free = freeTimesOf(meeting.seekerFreeTimes);
    const agreed = ask && times.length === 1 && free.length > 0
      && insideFreeTimes(times[0]!, free, dayPartHours(inPersonStartWindow(policy) ?? { from: '00:00', to: '00:00' }));
    const saved = ask
      ? await this.prisma.appMeeting.updateMany({
          where: { id: meeting.id, status: 'needs_times' },
          data: {
            status: 'waiting_seeker', timesOffered: times, timeChosen: agreed ? times[0]! : null, seekerAcceptedAt: agreed ? now : null, seekerFreeTimes: Prisma.DbNull,
            seekerAskedAt: now, seekerPayBy: new Date(now.getTime() + policy.appSeekerPayHours * HOUR_MS),
          },
        })
      : await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'waiting_payment' }, data: { timesOffered: times } });
    if (saved.count !== 1) throw changed();
    if (agreed && (await this.fixIfReady(meeting.id))) return { ok: true, booked: true };
    if (ask) await this.tellSeekerWaiting(meeting, policy.appSeekerPayHours);
    return { ok: true, booked: false };
  }

  /** Lets the person go before anything is paid or fixed. A paid position stays paid and open for someone else. */
  async cancel(accountId: string, profileId: string, meetingId: string) {
    const { meeting } = await this.ownMeeting(accountId, profileId, meetingId, 'business', true);
    await this.prisma.$transaction(async (tx) => {
      await this.lockVacancy(tx, meeting.vacancyId);
      const now = this.clock.now();
      const saved = await tx.appMeeting.updateMany({ where: { id: meeting.id, status: { in: ['waiting_payment', 'needs_times', 'waiting_seeker'] } }, data: { status: 'cancelled' } });
      if (saved.count !== 1) throw changed();
      const position = await tx.appPosition.findUniqueOrThrow({ where: { id: meeting.positionId } });
      if (position.status !== 'waiting_payment') return;
      if (position.paymentId) {
        const payment = await tx.payment.findUnique({ where: { id: position.paymentId }, select: { status: true, payerUtrHint: true } });
        // He typed a UPI reference: the money may be on its way, so nothing is closed here.
        if (payment?.payerUtrHint) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'Your payment is being checked, so this cannot be taken back here. Talk to Laboura in Help.');
        // Money that still arrives for a closed request is flagged for a refund (PaymentService.flagPaidAfterClosed).
        await tx.payment.updateMany({ where: { id: position.paymentId, status: 'pending' }, data: { status: 'failed' } });
      }
      await tx.appPosition.update({ where: { id: position.id }, data: { status: 'cancelled', closedAt: now } });
    });
    return { ok: true };
  }

  /** The bank has the money of a position (after-payment hook; safe to run twice). */
  async onPositionPaid(paymentId: string, confirmedAt: Date, invoice = true): Promise<void> {
    const position = await this.prisma.appPosition.findUnique({ where: { paymentId } });
    if (!position) return;
    const now = this.clock.now();
    const policy = await this.pricing.current();
    const asked = await this.prisma.$transaction(async (tx) => {
      await this.lockVacancy(tx, position.vacancyId);
      const paid = await tx.appPosition.updateMany({ where: { id: position.id, status: 'waiting_payment' }, data: { status: 'open', paidAt: confirmedAt } });
      if (paid.count !== 1) return null;
      const meeting = await tx.appMeeting.findFirst({ where: { positionId: position.id, status: 'waiting_payment' } });
      if (!meeting) return null;
      const usable = meeting.timesOffered.some((t) => t.getTime() > now.getTime() + FIX_AHEAD_MS);
      return tx.appMeeting.update({
        where: { id: meeting.id },
        data: {
          status: usable ? 'waiting_seeker' : 'needs_times',
          seekerAskedAt: usable ? now : null,
          seekerPayBy: usable ? new Date(now.getTime() + policy.appSeekerPayHours * HOUR_MS) : null,
        },
      });
    });
    if (invoice) await this.issueInvoice(paymentId, position);
    if (asked?.status === 'waiting_seeker') await this.tellSeekerWaiting(asked, policy.appSeekerPayHours);
    if (asked?.status === 'needs_times') await this.tellBusiness(asked, 'meeting_needs_times');
  }

  /** The position's invoice is on its own payment, in the month paid, once (like the first-hire fee). */
  private async issueInvoice(paymentId: string, position: AppPosition): Promise<void> {
    const payment = await this.prisma.payment.findUnique({ where: { id: paymentId }, select: { invoiceCode: true } });
    if (!payment || payment.invoiceCode) return;
    const invoiceCode = await this.ids.generateCode('invoice');
    await this.prisma.payment.updateMany({
      where: { id: paymentId, invoiceCode: null },
      data: { invoiceCode, invoiceFeePaise: position.feePaise, invoiceGstPaise: position.gstPaise },
    });
  }

  // ─── Job seeker: pick a time, pay once ────────────────────────────────

  /** He picks one of the offered times. The interview is fixed at once when his fee and ID check are done, else when they are. */
  async accept(accountId: string, profileId: string, meetingId: string, body: Body) {
    const { meeting } = await this.ownMeeting(accountId, profileId, meetingId, 'job_seeker');
    const now = this.clock.now();
    const at = typeof body?.time === 'string' ? new Date(body.time) : null;
    if (!at || !Number.isFinite(at.getTime()) || !meeting.timesOffered.some((t) => t.getTime() === at.getTime())) throw invalid('Pick one of the times', 'time');
    if (at.getTime() <= now.getTime() + FIX_AHEAD_MS) throw invalid('This time is too close now. Pick another one.', 'time');
    const time = await this.seekerTime(meeting);
    if (!time.stopped && time.until !== null && now.getTime() >= time.until.getTime()) throw changed();
    const saved = await this.prisma.appMeeting.updateMany({
      where: { id: meeting.id, status: 'waiting_seeker' },
      data: { timeChosen: at, seekerAcceptedAt: meeting.seekerAcceptedAt ?? now },
    });
    if (saved.count !== 1) throw changed();
    // He was invited and had not applied: picking a time is his yes.
    await this.prisma.matchInterest.updateMany({ where: { id: meeting.matchInterestId, seekerSaidAt: null }, data: { seekerSaidAt: now, seekerAccountId: accountId, seekerSaidBy: 'app', status: 'both_yes' } });
    return { booked: await this.fixIfReady(meeting.id) };
  }

  /**
   * "None of these times suit me" (§30.7, switch app_requests): he ticks when he is free and the business picks out of it, on the
   * same payment. His hours start again with the new time. Asked a second time, or not answered by the business within the same
   * hours, staff get the usual task to call both.
   */
  async sendFreeTimes(accountId: string, profileId: string, meetingId: string, body: Body) {
    if (!(await appSwitchOn(this.switches, APP_REQUESTS_SWITCH))) throw fail(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.FEATURE_OFF, 'This is not available yet');
    const { meeting } = await this.ownMeeting(accountId, profileId, meetingId, 'job_seeker');
    const now = this.clock.now();
    const policy = await this.pricing.current();
    const hours = dayPartHours(inPersonStartWindow(policy) ?? { from: '00:00', to: '00:00' });
    const free = readFreeTimes(body?.freeTimes, hours, new Date(now.getTime() + policy.appSeekerPayHours * HOUR_MS));
    if (!free) throw invalid('Tick the days and times when you are free', 'freeTimes');
    const saved = await this.prisma.appMeeting.updateMany({
      where: { id: meeting.id, status: 'waiting_seeker' },
      data: {
        status: 'needs_times', timeChosen: null, seekerAcceptedAt: null, seekerFreeTimes: free as unknown as Prisma.InputJsonValue,
        seekerAskedTimesAt: now, askedTimesCount: (meeting.askedTimesCount ?? 0) + 1,
      },
    });
    if (saved.count !== 1) throw changed();
    const again = (meeting.askedTimesCount ?? 0) >= 1;
    if (again) await this.askTeamToFixTime(meeting, now);
    await this.tellBusiness(meeting, 'meeting_needs_times', `${meeting.id}:${now.getTime()}`);
    await this.log(accountId, 'app_meeting.free_times_sent', await this.vacancy(meeting.vacancyId), { freeTimes: free.length, teamCalls: again });
    return { ok: true, teamCalls: again };
  }

  /** The two found no time by themselves: the existing "call both and fix the interview" task, once for the pair. */
  private async askTeamToFixTime(meeting: Pick<AppMeeting, 'vacancyId' | 'jobSeekerId' | 'matchInterestId'>, now: Date): Promise<void> {
    const [vacancy, seeker] = await Promise.all([
      this.vacancy(meeting.vacancyId),
      this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: meeting.jobSeekerId }, select: { assignedStaffId: true, registeredByStaffId: true, storeReview: true } }),
    ]);
    if (seeker.storeReview) return;
    const task = await openMutualInterestTask(this.prisma, this.ids, {
      vacancyId: vacancy.id, vacancyCode: vacancy.code, trade: vacancy.tradeSkill, jobSeekerId: meeting.jobSeekerId,
      assignedStaffId: agentForJobSeeker(seeker, agentForBusiness(vacancy.business, null)), noTimeSuits: true, now,
    });
    await this.prisma.matchInterest.updateMany({ where: { id: meeting.matchInterestId, followUpTaskId: null }, data: { followUpTaskId: task.id } });
  }

  /** The business did not pick out of his free times within the hours both sides have: staff call both. */
  private async freeTimesNotAnswered(): Promise<void> {
    if (!(await appSwitchOn(this.switches, APP_REQUESTS_SWITCH))) return;
    const now = this.clock.now();
    const before = new Date(now.getTime() - (await this.pricing.current()).appSeekerPayHours * HOUR_MS);
    const late = await this.prisma.appMeeting.findMany({ where: { status: 'needs_times', seekerAskedTimesAt: { lt: before } }, take: SWEEP_PAGE });
    for (const meeting of late) {
      const pair = await this.prisma.matchInterest.findUnique({ where: { id: meeting.matchInterestId }, select: { followUpTaskId: true } });
      if (pair && !pair.followUpTaskId) await this.askTeamToFixTime(meeting, now);
    }
  }

  async decline(accountId: string, profileId: string, meetingId: string, body?: Body) {
    const { meeting } = await this.ownMeeting(accountId, profileId, meetingId, 'job_seeker');
    const reason = body?.reason;
    if (reason !== undefined && reason !== null && !isDeclineReason(reason)) throw invalid('Pick one of the reasons', 'reason');
    const saved = await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'waiting_seeker' }, data: { status: 'declined', ...(isDeclineReason(reason) ? { declineReason: reason } : {}) } });
    if (saved.count !== 1) throw changed();
    await this.tellBusiness(meeting, 'meeting_not_taken');
    return { ok: true };
  }

  /** Fixes the interview when he agreed to a time, paid (or pays nothing) and his ID passed. True when it is fixed. */
  private async fixIfReady(meetingId: string): Promise<boolean> {
    const meeting = await this.prisma.appMeeting.findUnique({ where: { id: meetingId } });
    if (!meeting || meeting.status !== 'waiting_seeker' || !meeting.timeChosen || !meeting.seekerAcceptedAt) return false;
    const now = this.clock.now();
    if (meeting.timeChosen.getTime() <= now.getTime() + FIX_AHEAD_MS) return false;
    const seeker = await this.prisma.jobSeeker.findUniqueOrThrow({ where: { id: meeting.jobSeekerId }, select: { status: true, storeReview: true } });
    const ready = seeker.status === 'active'
      || (['consented', 'pending_activation', 'paid_waiting_id'].includes(seeker.status) && (await jobSeekersFree(this.switches)));
    // The ID check is never skipped, whoever pays: a worker's ID is checked before he goes to any business.
    if (!ready || !(await this.idPassed(meeting.jobSeekerId))) return false;
    if (seeker.storeReview) {
      // An example only: the app shows the fixed interview, and no real interview, call or staff task is made.
      const shown = await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'waiting_seeker' }, data: { status: 'booked', bookedAt: now } });
      if (shown.count === 1) await this.prisma.appPosition.update({ where: { id: meeting.positionId }, data: { peopleUsed: { increment: 1 } } });
      return shown.count === 1;
    }
    const booked = await this.interviews.bookFromApp(
      { vacancyId: meeting.vacancyId, jobSeekerId: meeting.jobSeekerId, startsAt: meeting.timeChosen, endsAt: new Date(meeting.timeChosen.getTime() + BOOKED_SLOT_MS), now },
      async (tx, interviewId) => {
        await this.lockVacancy(tx, meeting.vacancyId);
        const claimed = await tx.appMeeting.updateMany({ where: { id: meeting.id, status: 'waiting_seeker' }, data: { status: 'booked', bookedAt: now, interviewId } });
        if (claimed.count !== 1) throw changed();
        await tx.appPosition.update({ where: { id: meeting.positionId }, data: { peopleUsed: { increment: 1 } } });
      },
    );
    await this.notifications.notifySafely({ jobSeekerId: meeting.jobSeekerId }, 'meeting_fixed', {}, { dedupeKey: `meeting-fixed:${booked.id}:job_seeker` });
    await this.tellBusiness(meeting, 'meeting_fixed', booked.id);
    return true;
  }

  // ─── Afterwards: Selected or Not selected ─────────────────────────────

  async answer(accountId: string, profileId: string, meetingId: string, body: Body) {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId);
    return profile.kind === 'business' ? this.businessAnswer(accountId, profileId, meetingId, body) : this.seekerAnswer(accountId, profileId, meetingId, body);
  }

  private async businessAnswer(accountId: string, profileId: string, meetingId: string, body: Body) {
    const { meeting } = await this.ownMeeting(accountId, profileId, meetingId, 'business', true);
    const answer = body?.answer;
    if (answer === DID_NOT_HAPPEN) return this.didNotHappen(accountId, meeting, 'business');
    if (answer !== 'selected' && answer !== 'not_selected' && answer !== 'no_show') throw invalid('Tap Selected, Not selected or Did not come', 'answer');
    const now = this.clock.now();
    const interview = meeting.interviewId ? await this.prisma.interview.findUnique({ where: { id: meeting.interviewId } }) : null;
    if (meeting.status !== 'booked' || !interview || interview.status !== 'confirmed' || meeting.businessAnswer) throw changed();
    if (now.getTime() < (answer === 'no_show' ? interview.slotEndsAt : interview.slotStartsAt).getTime()) throw invalid('You can answer after the interview', 'answer');
    const reason = typeof body?.reason === 'string' && (NOT_SELECTED_REASONS as readonly string[]).includes(body.reason) ? body.reason : 'other';
    const salaryPaise = Number(body?.salaryPaise);
    if (answer === 'selected' && (!Number.isSafeInteger(salaryPaise) || salaryPaise <= 0)) throw invalid('Type the monthly pay you agreed', 'salaryPaise');
    const joiningDate = typeof body?.joiningDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.joiningDate) ? body.joiningDate : null;
    if (answer === 'selected' && (!joiningDate || Number.isNaN(Date.parse(joiningDate)))) throw invalid('Pick the joining date', 'joiningDate');

    const claimed = await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'booked', businessAnswer: null }, data: { businessAnswer: answer, businessAnsweredAt: now } });
    if (claimed.count !== 1) throw changed();
    // "Did not come" against his own word (or a field agent who saw him) costs him nothing: staff look first.
    const disputed = answer === 'no_show' && (meeting.seekerAnswer !== null || interview.candidateArrivedAt !== null);
    try {
      if (disputed) await this.raiseMismatch(interview.id, interview.businessId, 'no_show', meeting.seekerAnswer ?? 'arrived');
      else {
        await this.interviews.applyOwnerResult(
          interview.id,
          {
            result: answer === 'no_show' ? 'candidate_no_show' : answer,
            ...(answer === 'not_selected' ? { resultReason: reason } : {}),
            ...(answer === 'selected' ? { selectedSalaryPaise: salaryPaise, selectedJoiningDate: joiningDate! } : {}),
          },
          { otpRequestId: null, recordedByStaffId: null, reason: 'The owner answered in the Laboura app', source: RESULT_SOURCE_OWNER_APP, guardNoShowAgainstCandidate: answer === 'no_show' },
        );
      }
    } catch (error) {
      const after = await this.prisma.interview.findUnique({ where: { id: interview.id }, select: { resultRecordedAt: true } });
      // Not recorded: his answer is open again. Recorded but a later step failed: it stays, and the sweep carries on from it.
      if (!after?.resultRecordedAt) await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'booked' }, data: { businessAnswer: null, businessAnsweredAt: null } });
      if (error instanceof HttpException && !(error instanceof CustomerApiError) && error.getStatus() < 500) {
        throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, 'This could not be saved now. Talk to Laboura in Help.');
      }
      throw error;
    }
    await this.log(accountId, 'app_meeting.business_answered', await this.vacancy(meeting.vacancyId), { answer, disputed });
    await this.settle({ id: meeting.id });
    return { ok: true };
  }

  private async seekerAnswer(accountId: string, profileId: string, meetingId: string, body: Body) {
    const { meeting } = await this.ownMeeting(accountId, profileId, meetingId, 'job_seeker');
    const answer = body?.answer;
    if (answer === DID_NOT_HAPPEN) return this.didNotHappen(accountId, meeting, 'job_seeker');
    if (answer !== 'selected' && answer !== 'not_selected') throw invalid('Tap Selected or Not selected', 'answer');
    const now = this.clock.now();
    const interview = meeting.interviewId ? await this.prisma.interview.findUnique({ where: { id: meeting.interviewId }, select: { id: true, slotStartsAt: true } }) : null;
    if (!interview || meeting.seekerAnswer || !(meeting.status === 'booked' || waitingForSeekerAnswer(meeting, now))) throw changed();
    if (now.getTime() < interview.slotStartsAt.getTime()) throw invalid('You can answer after the interview', 'answer');
    const claimed = await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, seekerAnswer: null, status: meeting.status }, data: { seekerAnswer: answer, seekerAnsweredAt: now } });
    if (claimed.count !== 1) throw changed();
    // The interview keeps it too ("Did they offer you the job?"), and staff get the usual flag when the two answers differ.
    await this.interviews.recordCandidateAnswerFromApp(interview.id, answer === 'selected', now);
    await this.log(accountId, 'app_meeting.job_seeker_answered', await this.vacancy(meeting.vacancyId), { answer });
    if (meeting.status === 'not_selected' && answer === 'selected') {
      await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'not_selected' }, data: { status: 'check' } });
      await this.prisma.appPosition.updateMany({ where: { id: meeting.positionId, status: 'used' }, data: { status: 'open', closedAt: null } });
    }
    await this.settle({ id: meeting.id });
    return { ok: true };
  }

  /** "It did not happen" (§30.7): nothing is recorded against anyone. Staff get the usual review and say what comes next. */
  private async didNotHappen(accountId: string, meeting: AppMeeting, side: 'business' | 'job_seeker') {
    if (!(await appSwitchOn(this.switches, APP_REQUESTS_SWITCH))) throw invalid('Tap Selected or Not selected', 'answer');
    const now = this.clock.now();
    const interview = meeting.interviewId ? await this.prisma.interview.findUnique({ where: { id: meeting.interviewId }, select: { id: true, businessId: true, slotStartsAt: true } }) : null;
    if (meeting.status !== 'booked' || !interview || (side === 'business' ? meeting.businessAnswer : meeting.seekerAnswer)) throw changed();
    if (now.getTime() < interview.slotStartsAt.getTime()) throw invalid('You can answer after the interview', 'answer');
    const mine = side === 'business' ? { businessAnswer: DID_NOT_HAPPEN, businessAnsweredAt: now } : { seekerAnswer: DID_NOT_HAPPEN, seekerAnsweredAt: now };
    const claimed = await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'booked', ...(side === 'business' ? { businessAnswer: null } : { seekerAnswer: null }) }, data: mine });
    if (claimed.count !== 1) throw changed();
    await this.raiseMismatch(interview.id, interview.businessId, side === 'business' ? DID_NOT_HAPPEN : meeting.businessAnswer ?? 'none', side === 'job_seeker' ? DID_NOT_HAPPEN : meeting.seekerAnswer ?? 'none');
    await this.log(accountId, side === 'business' ? 'app_meeting.business_answered' : 'app_meeting.job_seeker_answered', await this.vacancy(meeting.vacancyId), { answer: DID_NOT_HAPPEN });
    await this.settle({ id: meeting.id });
    return { ok: true };
  }

  // ─── Keeping up with time and with staff ──────────────────────────────

  /** Every two minutes or so with the interview deadlines (interview-reply.job.ts), and for one profile whenever it looks. */
  async sweep(): Promise<number> {
    if (!(await appInterviewsOn(this.switches))) return 0;
    await this.shop.tellResults();
    await this.tidyStoreReview();
    await this.freeTimesNotAnswered();
    const moved = await this.settle({});
    for (const work of this.sweepHooks) await work().catch((error: Error) => this.logger.warn(`App sweep step failed: ${error.message}`));
    return moved;
  }

  /**
   * The two store review accounts (JobSeeker/Business.storeReview): nobody pays, so a typed UPI reference is taken as the
   * example of a payment and the next screen opens. No payment is confirmed, no invoice is made and no bank line is matched.
   */
  private async settleStoreReview(where: { businessId?: string; jobSeekerId?: string }): Promise<void> {
    if (where.businessId) {
      const business = await this.prisma.business.findUnique({ where: { id: where.businessId }, select: { storeReview: true } });
      if (!business?.storeReview) return;
      const paid = await this.prisma.payment.findMany({
        where: { businessId: where.businessId, type: POSITION_PAYMENT_TYPE, status: 'pending', payerUtrHint: { not: null } }, select: { id: true },
      });
      for (const payment of paid) await this.onPositionPaid(payment.id, this.clock.now(), false);
      return;
    }
    if (!where.jobSeekerId) return;
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: where.jobSeekerId }, select: { storeReview: true, paymentReceivedAt: true } });
    if (!seeker?.storeReview || seeker.paymentReceivedAt) return;
    const typed = await this.prisma.payment.count({ where: { jobSeekerId: where.jobSeekerId, type: 'activation', status: 'pending', payerUtrHint: { not: null } } });
    if (typed > 0) await this.prisma.jobSeeker.update({ where: { id: where.jobSeekerId }, data: { status: 'active', paymentReceivedAt: this.clock.now() } });
  }

  /** What the store review accounts leave behind never becomes work for staff: open tasks close, and day-old example payments too. */
  private async tidyStoreReview(): Promise<void> {
    const [seekers, businesses] = await Promise.all([
      this.prisma.jobSeeker.findMany({ where: { storeReview: true }, select: { id: true } }),
      this.prisma.business.findMany({ where: { storeReview: true }, select: { id: true } }),
    ]);
    const ids = [...seekers, ...businesses].map((row) => row.id);
    if (ids.length === 0) return;
    await this.prisma.followUpTask.updateMany({ where: { subjectId: { in: ids }, status: 'pending' }, data: { status: 'done' } });
    await this.prisma.payment.updateMany({
      where: { status: 'pending', createdAt: { lt: new Date(this.clock.now().getTime() - 24 * HOUR_MS) }, OR: [{ jobSeekerId: { in: ids } }, { businessId: { in: ids } }] },
      data: { status: 'failed' },
    });
  }

  /** Goes through every live interview, a page at a time: with only the oldest page, 200 that wait for their day would hold up all later ones. */
  private async settle(where: Prisma.AppMeetingWhereInput): Promise<number> {
    let moved = 0;
    let after: string | undefined;
    for (;;) {
      const rows = await this.prisma.appMeeting.findMany({
        where: { AND: [where, { status: { in: ['waiting_seeker', 'booked', 'check'] } }, ...(after ? [{ id: { gt: after } }] : [])] },
        orderBy: { id: 'asc' }, take: SWEEP_PAGE,
      });
      for (const row of rows) {
        try {
          if (row.status === 'waiting_seeker' ? await this.settleWaiting(row) : await this.settleInterview(row)) moved += 1;
        } catch (error) {
          this.logger.warn(`App interview ${row.id} could not be brought up to date: ${(error as Error).message}`);
        }
      }
      if (rows.length < SWEEP_PAGE) return moved;
      after = rows[rows.length - 1]!.id;
    }
  }

  private async settleWaiting(meeting: AppMeeting): Promise<boolean> {
    if (await this.fixIfReady(meeting.id)) return true;
    const now = this.clock.now();
    const timeLeft = meeting.timesOffered.some((t) => t.getTime() > now.getTime() + FIX_AHEAD_MS);
    const time = await this.seekerTime(meeting);
    if ((time.stopped || (time.until !== null && now.getTime() < time.until.getTime())) && timeLeft) return false;
    // He did his part in time and only our check of the money or the ID is left: he keeps the place.
    const didHisPart = time.stopped || (meeting.seekerAcceptedAt !== null && (await this.paidOrPaying(meeting.jobSeekerId)));
    if (didHisPart) {
      if (meeting.timeChosen && meeting.timeChosen.getTime() > now.getTime() + FIX_AHEAD_MS) return false;
      const saved = await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'waiting_seeker' }, data: { status: 'needs_times' } });
      if (saved.count === 1) await this.tellBusiness(meeting, 'meeting_needs_times');
      return saved.count === 1;
    }
    const saved = await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'waiting_seeker' }, data: { status: 'not_taken' } });
    if (saved.count === 1) await this.tellBusiness(meeting, 'meeting_not_taken');
    return saved.count === 1;
  }

  /**
   * His hours stop while our team looks at a photo of another ID (PAN, driving licence, voter ID): he cannot pay before that,
   * and it is our time, not his. What was left when he sent it is given back once the ID passes.
   */
  private async seekerTime(meeting: Pick<AppMeeting, 'jobSeekerId' | 'seekerAskedAt' | 'seekerPayBy'>): Promise<{ stopped: boolean; until: Date | null }> {
    const until = meeting.seekerPayBy;
    if (!until || !meeting.seekerAskedAt) return { stopped: false, until };
    const passed = await this.idPassed(meeting.jobSeekerId);
    const last = await this.prisma.identityVerification.findFirst({
      where: { jobSeekerId: meeting.jobSeekerId, status: { in: ['pending', 'verified'] } },
      orderBy: { createdAt: 'desc' },
      select: { status: true, createdAt: true, verifiedAt: true },
    });
    if (!passed) return { stopped: last?.status === 'pending', until };
    if (!last?.verifiedAt || last.verifiedAt.getTime() <= meeting.seekerAskedAt.getTime()) return { stopped: false, until };
    const from = Math.max(meeting.seekerAskedAt.getTime(), last.createdAt.getTime());
    return { stopped: false, until: new Date(Math.max(until.getTime(), last.verifiedAt.getTime() + Math.max(0, until.getTime() - from))) };
  }

  /** When his ID passed. A store reviewer has no Indian ID to show and never goes to a real business, so nothing is asked of them. */
  private async idPassed(jobSeekerId: string): Promise<Date | null> {
    const passed = await idPassedAt(this.prisma, jobSeekerId);
    if (passed) return passed;
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { storeReview: true, createdAt: true } });
    return seeker?.storeReview ? seeker.createdAt : null;
  }

  /** Paid, or gave the UPI reference and Finance has not matched it yet. */
  private async paidOrPaying(jobSeekerId: string): Promise<boolean> {
    if (await jobSeekersFree(this.switches)) return true;
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { paymentReceivedAt: true } });
    if (seeker?.paymentReceivedAt) return true;
    return Boolean(await this.prisma.payment.findFirst({ where: { jobSeekerId, type: 'activation', status: 'pending', payerUtrHint: { not: null } }, select: { id: true } }));
  }

  /** Follows the real interview: a new time, a cancel, or a result, whoever recorded it. */
  private async settleInterview(meeting: AppMeeting): Promise<boolean> {
    const interview = meeting.interviewId ? await this.prisma.interview.findUnique({ where: { id: meeting.interviewId } }) : null;
    if (!interview) return false;
    if (interview.status === 'rescheduled') {
      const next = await this.prisma.interview.findFirst({ where: { rescheduledFromId: interview.id } });
      if (!next) return false;
      await this.prisma.appMeeting.update({ where: { id: meeting.id }, data: { interviewId: next.id, businessAnswer: null, businessAnsweredAt: null, seekerAnswer: null, seekerAnsweredAt: null } });
      return true;
    }
    if (interview.status === 'cancelled' || interview.status === 'declined' || interview.status === 'no_reply') return this.finish(meeting, 'cancelled');
    if (interview.result === 'selected') return this.finish(meeting, 'selected');
    if (interview.status === 'no_show') return this.finish(meeting, 'no_show');
    const differs = (interview.result === 'not_selected' && meeting.seekerAnswer === 'selected') || (interview.status === 'confirmed' && meeting.businessAnswer === 'no_show')
      || (interview.status === 'confirmed' && (meeting.businessAnswer === DID_NOT_HAPPEN || meeting.seekerAnswer === DID_NOT_HAPPEN));
    if (interview.status === 'no_result' || differs) {
      if (meeting.status === 'booked') {
        const saved = await this.prisma.appMeeting.updateMany({ where: { id: meeting.id, status: 'booked' }, data: { status: 'check' } });
        return saved.count === 1;
      }
      const open = await this.prisma.reviewFlag.count({ where: { subjectType: 'interview', subjectId: interview.id, kind: { in: LOCKING_FLAGS }, status: 'open' } });
      const closed = await this.prisma.reviewFlag.count({ where: { subjectType: 'interview', subjectId: interview.id, kind: { in: LOCKING_FLAGS }, status: { not: 'open' } } });
      // Staff closed the flag without recording Selected: the next person opens.
      return open === 0 && closed > 0 ? this.finish(meeting, 'not_selected') : false;
    }
    if (interview.result === 'not_selected') return this.finish(meeting, 'not_selected');
    return false;
  }

  private async finish(meeting: AppMeeting, outcome: 'selected' | 'not_selected' | 'no_show' | 'cancelled'): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      await this.lockVacancy(tx, meeting.vacancyId);
      const saved = await tx.appMeeting.updateMany({
        where: { id: meeting.id, status: { in: ['booked', 'check'] } },
        data: { status: outcome, businessAnsweredAt: meeting.businessAnsweredAt ?? this.clock.now() },
      });
      if (saved.count !== 1) return false;
      const position = await tx.appPosition.findUniqueOrThrow({ where: { id: meeting.positionId } });
      const next = afterMeeting(position, outcome);
      await tx.appPosition.update({
        where: { id: position.id },
        data: { status: next.status, peopleUsed: next.peopleUsed, rebookingsUsed: next.rebookingsUsed, closedAt: next.status === 'open' ? null : this.clock.now() },
      });
      return true;
    });
  }

  private async raiseMismatch(interviewId: string, businessId: string, ownerResult: string, candidateAnswer: string): Promise<void> {
    await this.flags.raise({
      kind: 'interview_result_mismatch', subjectType: 'interview', subjectId: interviewId, raisedForStaffId: null,
      details: { businessId, interviewId, ownerResult, candidateAnswer, from: 'laboura_app' },
    });
  }

  // ─── Helpers ──────────────────────────────────────────────────────────

  private async assertOn(): Promise<void> {
    if (!(await appInterviewsOn(this.switches))) throw fail(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.FEATURE_OFF, 'This is not available yet');
  }

  private async assertNotDeleting(accountId: string): Promise<void> {
    const account = await this.prisma.customerAccount.findUniqueOrThrow({ where: { id: accountId }, select: { status: true } });
    if (account.status === 'deletion_requested') throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.DELETION_PENDING, 'This account is being deleted. Cancel the deletion first.');
  }

  /** One vacancy's positions change one at a time (released with the transaction). */
  private async lockVacancy(tx: Tx, vacancyId: string): Promise<void> {
    await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`app-position:${vacancyId}`}))`);
  }

  private positionsOf(client: PrismaService | Tx, vacancyId: string) {
    return client.appPosition.findMany({
      where: { vacancyId, status: { in: ['waiting_payment', 'open'] } },
      include: { meetings: { select: { status: true, seekerAnswer: true, businessAnsweredAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  private vacancy(id: string): Promise<VacancyRow> {
    return this.prisma.vacancy.findUniqueOrThrow({ where: { id }, select: VACANCY });
  }

  /** The caller's own vacancy (a branch profile: its branch) and a person who also said Interested. */
  private async ownPair(accountId: string, profileId: string, vacancyRef: string, ref: string) {
    const profile = await this.scope.profile(accountId, profileId, 'business');
    const vacancy = typeof vacancyRef === 'string' && vacancyRef.length <= 64
      ? await this.prisma.vacancy.findFirst({ where: { id: vacancyRef, businessId: profile.businessId!, ...(profile.branchId ? { branchId: profile.branchId } : {}) }, select: VACANCY })
      : null;
    if (!vacancy) throw fail(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.VACANCY_NOT_FOUND, 'Vacancy not found');
    const pair = typeof ref === 'string' && ref.length <= 64
      ? await this.prisma.matchInterest.findFirst({
          where: { ref, vacancyId: vacancy.id, status: { not: 'closed' }, ...(await payToApplyOn(this.switches) ? {} : { seekerSaidAt: { not: null }, businessSaidAt: { not: null } }) },
          select: { id: true, jobSeekerId: true },
        })
      : null;
    if (!pair) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NO_LONGER_SUITABLE, 'Both of you must be interested first. Open the list again.');
    return { profile, vacancy, pair };
  }

  private async ownMeeting(accountId: string, profileId: string, meetingId: string, side: 'business' | 'job_seeker', ownerOnly = false): Promise<{ profile: ScopedProfile; meeting: AppMeeting }> {
    await this.assertOn();
    const profile = await this.scope.profile(accountId, profileId, side);
    if (ownerOnly) this.scope.assertBusinessOwner(profile);
    await this.assertNotDeleting(accountId);
    const meeting = typeof meetingId === 'string' && meetingId.length <= 64
      ? await this.prisma.appMeeting.findFirst({ where: { id: meetingId, ...(side === 'business' ? { businessId: profile.businessId! } : { jobSeekerId: profile.jobSeekerId! }) } })
      : null;
    if (!meeting) throw fail(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.MEETING_NOT_FOUND, 'Interview not found');
    return { profile, meeting };
  }

  private price(plan: PositionPlan, vacancy: VacancyRow, policy: { firstHireFeePaise: number; placementFeePercent: number; gstPercent: number; salaryDaysPerMonth: number }, agreement: { feePercent: number | null } | null) {
    return positionPrice(plan, {
      // The percent this business signed for wins over a later change of the policy, as for every placement fee.
      fixedFeePaise: policy.firstHireFeePaise, feePercent: agreement?.feePercent ?? policy.placementFeePercent, gstPercent: policy.gstPercent,
      // The highest pay the vacancy offers, a month: what the owner sees before paying is what he pays.
      monthlyPayPaise: monthlyAmount(vacancy.salaryMaxPaise ?? vacancy.salaryMinPaise ?? 0, vacancy.salaryPeriod, policy.salaryDaysPerMonth),
    });
  }

  private readTimes(value: unknown, policy: { walkInStart: string; walkInEnd: string; appSeekerPayHours: number }, now: Date): Date[] {
    if (!Array.isArray(value) || value.length < 1 || value.length > MAX_TIMES) throw invalid(`Pick one to ${MAX_TIMES} times`, 'times');
    const earliest = now.getTime() + policy.appSeekerPayHours * HOUR_MS;
    const times = value.map((row) => {
      const slot = row && typeof row === 'object' ? (row as { date?: unknown; time?: unknown }) : {};
      try {
        return rescheduleSlot({ date: slot.date, time: slot.time, type: 'at_shop' }, policy, now).startsAt;
      } catch (error) {
        throw invalid((error as Error).message, 'times');
      }
    });
    if (times.some((t) => t.getTime() < earliest)) throw invalid(`Pick times at least ${policy.appSeekerPayHours} hours from now, so the person can confirm`, 'times');
    return [...new Set(times.map((t) => t.getTime()))].sort((a, b) => a - b).map((t) => new Date(t));
  }

  /** done: may pay for an interview; vacancy: only this unusual vacancy is still looked at; the rest is the business's shop check. */
  private async checkOf(vacancy: VacancyRow, now: Date): Promise<ShopCheckNeed | 'vacancy'> {
    const shop = await this.shop.needOf(vacancy.business, now);
    if (shop !== 'done') return shop;
    return vacancy.status === 'pending_tl_check' && (await businessCheckNeeded(this.switches)) ? 'vacancy' : 'done';
  }

  private agreement(businessId: string) {
    return this.prisma.businessAgreement.findFirst({ where: { businessId }, orderBy: { signedAt: 'desc' }, select: { id: true, feePercent: true } });
  }

  /** He can take one more interview: still a match, and his fee covers it. */
  private async assertSeekerFree(vacancyId: string, jobSeekerId: string, interviewsPerFee: number): Promise<void> {
    const suitable = (await this.matching.appPairCheck(vacancyId, jobSeekerId, { freeMatching: true })) === 'suitable';
    const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: jobSeekerId }, select: { paymentReceivedAt: true } });
    const used = await this.prisma.appMeeting.count({
      where: { jobSeekerId, status: { in: COUNTED_FOR_SEEKER }, ...(seeker?.paymentReceivedAt ? { OR: [{ bookedAt: null }, { bookedAt: { gte: seeker.paymentReceivedAt } }] } : {}) },
    });
    if (!suitable || used >= interviewsPerFee) throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.PERSON_NOT_AVAILABLE, 'This person cannot take another interview now. Pick someone else.');
  }

  /** An old first-hire fee that brought nobody yet: Laboura uses that one, so the business never pays twice. */
  private async assertNoUnusedFirstHire(tx: Tx, businessId: string): Promise<void> {
    const business = await tx.business.findUniqueOrThrow({ where: { id: businessId }, select: { firstHirePaidAt: true } });
    if (!business.firstHirePaidAt) return;
    if (await tx.placement.count({ where: { businessId, status: { not: 'cancelled' } } })) return;
    if (await tx.payment.count({ where: { businessId, type: 'refund', refundKind: 'first_hire_unfilled', status: { notIn: ['rejected', 'cancelled', 'failed'] } } })) return;
    throw fail(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.FIRST_HIRE_NOT_USED, 'You already paid a first hire fee. Laboura will use it for this person, so do not pay again. Talk to Laboura in Help.');
  }

  /** What the app shows after picking someone: pay now (with the pay page's token), or wait for the job seeker. */
  private async answerFor(meeting: AppMeeting, position: AppPosition) {
    if (meeting.status !== 'waiting_payment') return { meetingId: meeting.id, state: meeting.status, payment: null };
    if (!(await appPaymentsOn(this.switches))) return { meetingId: meeting.id, state: meeting.status, payment: null };
    const vacancy = await this.vacancy(position.vacancyId);
    const request = await this.upi.prepareRequest({
      type: POSITION_PAYMENT_TYPE, subjectType: 'app_position', subjectId: position.id,
      amountPaise: position.feePaise + position.gstPaise, city: vacancy.city, businessId: position.businessId,
    });
    if (position.paymentId !== request.payment.id) await this.prisma.appPosition.update({ where: { id: position.id }, data: { paymentId: request.payment.id } });
    return {
      meetingId: meeting.id, state: meeting.status,
      payment: { id: request.payment.id, amountPaise: position.feePaise + position.gstPaise, payPageToken: await this.upi.payPageToken(request.payment.id) },
    };
  }

  private async tellSeekerWaiting(meeting: Pick<AppMeeting, 'id' | 'jobSeekerId'>, hours: number): Promise<void> {
    await this.notifications.notifySafely({ jobSeekerId: meeting.jobSeekerId }, 'meeting_waiting', { hours: String(hours) }, { dedupeKey: `meeting-waiting:${meeting.id}:${this.clock.now().toISOString().slice(0, 13)}` });
  }

  private async tellBusiness(meeting: Pick<AppMeeting, 'id' | 'businessId' | 'vacancyId'>, kind: 'meeting_not_taken' | 'meeting_needs_times' | 'meeting_fixed', key = meeting.id): Promise<void> {
    const vacancy = await this.prisma.vacancy.findUnique({ where: { id: meeting.vacancyId }, select: { branchId: true } });
    await this.notifications.notifySafely({ businessId: meeting.businessId, branchId: vacancy?.branchId ?? null }, kind, {}, { dedupeKey: `${kind}:${key}:business` });
  }

  /**
   * Staff give a position fee back by hand (Finance or the CEO, always with a written reason). The agreement
   * (clause 7.0, owner 27 Dec 2026) promises it when no interview can be arranged, with no fixed number of days; until then the
   * business picks its next person on the same payment. The refund waits in Refunds and is
   * paid like every other one; the position closes at once, so it cannot be used and refunded.
   */
  async refundPosition(actor: { id: string }, body: { paymentCode?: unknown; reason?: unknown }) {
    const code = typeof body?.paymentCode === 'string' ? body.paymentCode.trim().toUpperCase().slice(0, 40) : '';
    const reason = typeof body?.reason === 'string' ? body.reason.trim().slice(0, 500) : '';
    if (!code) throw new BadRequestException('Give the code of the payment to refund');
    if (reason.length < 5) throw new BadRequestException('Write why this is refunded');
    const refundCode = await this.ids.generateCode('payment');
    const done = await this.prisma.$transaction(async (tx) => {
      const paid = await tx.payment.findUnique({ where: { code } });
      if (!paid || paid.type !== POSITION_PAYMENT_TYPE || !paid.businessId) throw new NotFoundException(`${code} is not a position fee paid in the app`);
      if (!['succeeded', 'completed'].includes(paid.status)) throw new BadRequestException(`${code} is not received in the bank, so there is nothing to refund`);
      await tx.$queryRaw`SELECT "id" FROM "Payment" WHERE "id" = ${paid.id} FOR UPDATE`;
      if (await tx.payment.count({ where: { type: 'refund', refundsPaymentId: paid.id, status: { notIn: ['rejected', 'cancelled'] } } })) throw new ConflictException(`${code} already has a refund`);
      const position = await tx.appPosition.findUnique({ where: { paymentId: paid.id }, include: { meetings: { select: { status: true } } } });
      if (position?.meetings.some((m) => LIVE_MEETING.includes(m.status))) throw new ConflictException('An interview is still open for this position. Close that first, then refund.');
      if (position?.status === 'filled') throw new ConflictException('Someone was selected for this position, so this fee is used. A replacement refund goes through the placement.');
      const refund = await tx.payment.create({
        data: {
          code: refundCode, city: paid.city, type: 'refund', amount: paid.amount, status: 'pending', subjectType: 'business', subjectId: paid.businessId,
          businessId: paid.businessId, refundKind: POSITION_REFUND_KIND, refundsPaymentId: paid.id, approvalNote: `Position fee ${paid.code}: ${reason}`,
        },
      });
      if (position) await tx.appPosition.update({ where: { id: position.id }, data: { status: 'cancelled', closedAt: this.clock.now() } });
      return { refund, paid };
    });
    await this.audit.log({
      actorId: actor.id, action: 'app_position.refund_recorded', entityType: 'payment', entityCode: done.refund.code, city: done.paid.city,
      after: { refundOf: done.paid.code, amountPaise: done.refund.amount, reason }, changedFields: ['status'],
    });
    return { id: done.refund.id, code: done.refund.code, amountPaise: done.refund.amount, status: done.refund.status };
  }

  /** Codes and choices only: never a name or a number. */
  private async log(accountId: string, action: string, vacancy: Pick<VacancyRow, 'code' | 'city'>, after: Record<string, unknown>): Promise<void> {
    await this.audit.log({ actorId: `customer:${accountId}`, action, entityType: 'vacancy', entityCode: vacancy.code, city: vacancy.city, after, changedFields: ['appMeeting'] });
  }
}
