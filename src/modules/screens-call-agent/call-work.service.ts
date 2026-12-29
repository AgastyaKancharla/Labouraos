import { queueOf } from '../staff/work-queue';
import { NOT_BANNED_SEEKER, isBanned } from '../../common/banned/not-banned';
import { notBannedCaller } from '../../common/banned/banned-callers';
import { payWarning } from '../job-seeker/pay-warning';
import { RegistrationStepsPolicy } from '../registration-steps/registration-steps.policy';
import { candidateAge } from '../vacancy/interview-result-window';
import { staffPartlyVerifiedOf } from '../aadhaar-qr/aadhaar-review';
import { LegalDocumentService } from '../legal/legal-document.service';
import { canChange } from '../vacancy/interview-change';
import { OwnTeam, teamLeadOf } from '../../common/rbac/own-team';
import { REFUND_FORFEITING_HIT_REASONS } from '../job-seeker/job-seeker-refund-guards';
import { agentSeesFullBusiness, agentViewerFor, businessForViewer } from '../business/business-agent-view';
import { CeoJobSeekersService } from '../ceo-portal/ceo-job-seekers.service';
import { CeoBusinessesService } from '../ceo-portal/ceo-businesses.service';
import { LIVE_REFUND_STATUSES, isCurrentGuaranteeRefund, latestPaidActivations } from '../../common/money/current-guarantee-refund';
import { SEEKER_ENDED_STATUSES } from '../refund-priority/refund-priority.rules';
import { ForbiddenException, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { callTestModeEnabled } from '../call/call-test-mode';
import { PrismaService } from '../../common/prisma/prisma.service';
import { shownNumber } from '../../common/phone/shown-number';
import { guaranteeDayOf, refundGuaranteeDeadline } from '../../common/money/money';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PricingService } from '../pricing/pricing.service';
import { AttendanceService } from '../attendance/attendance.service';
import { productionTargetSeconds } from '../attendance/day-rules';
import { CallService } from '../call/call.service';
import { parseClock } from '../call/call-window';
import { FINAL_CALL_STATUSES } from '../call/call-status';
import { PAID_WAITING_ID } from '../job-seeker/job-seeker.status';
import { GUARANTEE_STARTED_REASON, PAID_WAITING_ID_REASON } from '../job-seeker/guarantee-start';
import { MatchingService } from '../vacancy/matching.service';
import { InboundCallRouter } from '../telephony/inbound-call-router.service';
import { TargetOverviewService } from '../target/target-overview.service';
import { LeaderboardService } from '../target/leaderboard.service';
import { loadAgentWaiting } from '../whatsapp-inbox/agent-waiting';
import { SignupFactsService } from '../signup-tracker/signup-facts.service';
import { scriptHintKey } from '../signup-tracker/signup-stage';
import { CALL_TASK_KIND_SIGNUP_HELP } from '../../common/customer-auth/customer-app.constants';
import { CallWorkClock, DAY_MS, istDayStart, istMinuteOfDay } from './call-work-clock';
import { joiningRemindersForCallAgent } from './joining-reminder';
import { openCallRequests } from '../call-request/call-request.reach';
import { callLaneOf, MATCHMAKER_HIDDEN_WORK_KINDS, mayUseMatchmakerLists, seesJobSeekerLists, SUPPLY_HIDDEN_FOLLOW_UP_KINDS } from './call-lane-scope';
import { CALL_LANE_MATCHMAKER, CALL_LANE_SUPPLY } from '../staff/call-lane';
import { matchmakerWaitingCounts } from '../vacancy/matchmaker-waiting';
import { isMatchmakerChaseKind, MATCHMAKER_FOLLOW_UP_KINDS } from '../follow-up/follow-up.constants';
import { liveBlocks } from '../call/contact-block';
import { LIVE_VACANCY_STATUSES } from '../vacancy/live-vacancy-count';
import { tenDigits } from '../telephony/inbound-call-router.service';
import {
  countByCategory,
  KIND_CATEGORY,
  orderWorkItems,
  pickNext,
  WorkItem,
  WorkKind,
} from './work-queue';

type SubjectType = 'job_seeker' | 'business' | 'referral';

const REQUIRED_CONSENTS = ['job_matching', 'profile_sharing', 'call_recording', 'aadhaar_verification', 'job_updates'];
// S10 (rev 176): the legacy offer_rejected is offer_declined everywhere.
const REFUND_ENDING_HITS = [...REFUND_FORFEITING_HIT_REASONS];
const MATCHING_PURPOSES = ['offer', 'follow_up', 'interview_result', 'joining_confirmation', 'match_call'];


/** No refund to come: the one shared list (refunded included). */
const CLOSED_SEEKER = SEEKER_ENDED_STATUSES;
const STUCK_STATUSES = ['lead', 'consented', 'pending_activation'];
const STUCK_LIST_LIMIT = 20;

const FOLLOW_UP_PURPOSE: Record<string, string> = {
  interview_time_change: 'follow_up',
  not_selected_day_7: 'follow_up',
  not_selected_day_30: 'follow_up',
  not_selected_day_90: 'follow_up',
  placement_check_in_day_7: 'check_in',
  placement_check_in_day_30: 'check_in',
  refund_check: 'refund_check',
  exit_call: 'exit_call',
  interview_result_chase: 'follow_up',
  fee_chase: 'follow_up',
  mutual_interest: 'follow_up',
  app_shop_check: 'follow_up',
};

interface SeekerSummary {
  id: string;
  code: string;
  name: string;
  phone: string;
  status: string;
  preferredCallWindowStart: string;
  preferredCallWindowEnd: string;
  paymentReceivedAt: Date | null;
  /** Rev 211: when his 30 days started (paid and ID passed). */
  guaranteeStartsAt: Date | null;
  trades: Array<{ trade: string; isPrimary: boolean; yearsExperience: number }>;
}

interface Subject {
  type: SubjectType;
  id: string;
  code: string | null;
  name: string;
  phone: string | null;
  trade: string | null;
  window: { start: string; end: string } | null;
  seeker?: SeekerSummary;
}

interface RefundInfo {
  daysLeft: number;
  day: number;
  priority: boolean;
}

interface QueueContext {
  now: Date;
  todayStart: Date;
  endOfToday: Date;
  guaranteeDays: number;
  windowDays: number;
}

function primaryTrade(trades: Array<{ trade: string; isPrimary: boolean }>): string | null {
  return trades.find((t) => t.isPrimary)?.trade ?? trades[0]?.trade ?? null;
}

function withinClock(minute: number, start: string, end: string): boolean {
  const s = parseClock(start);
  const e = parseClock(end);
  if (s === null || e === null) return false;
  return minute >= s && minute <= e;
}

/**
 * Reads for the call agent console (CA03 Home, CA04 profile, CA05 on call,
 * CA10 follow-ups, CA11 targets, CA17 incoming call). Every answer is scoped
 * to the signed-in call agent and carries phone numbers as the last 4 digits
 * only. No rupee amounts except the public ₹499 fee label on a profile's
 * history (Phase 21 Task 7: agents see their own people near a refund as
 * counts, without rupees).
 */
/** The queue kinds that are a number to ring today (Home's "Call back" box). */
const CALL_BACK_KINDS: readonly WorkKind[] = ['chat_request', 'callback', 'missed_call', 'refund_check', 'follow_up', 'retry'];

@Injectable()
export class CallWorkService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pricing: PricingService,
    private readonly attendance: AttendanceService,
    private readonly calls: CallService,
    private readonly matching: MatchingService,
    private readonly router: InboundCallRouter,
    private readonly targetOverview: TargetOverviewService,
    private readonly leaderboard: LeaderboardService,
    private readonly clock: CallWorkClock,
    private readonly signupFacts: SignupFactsService,
    private readonly legal: LegalDocumentService,
    private readonly seekerRecords: CeoJobSeekersService,
    private readonly businessRecords: CeoBusinessesService,
    @Optional() private readonly audit?: AuditService,
    /** Owner, 21 Dec 2026: no selfie / ID step for people on a consent-only call-centre link. */
    @Optional() private readonly registrationSteps?: RegistrationStepsPolicy,
  ) {}

  // ---------------------------------------------------------------- context

  private async context(): Promise<QueueContext> {
    const now = this.clock.now();
    const policy = await this.pricing.current();
    const todayStart = istDayStart(now);
    return {
      now,
      todayStart,
      endOfToday: new Date(todayStart.getTime() + DAY_MS),
      guaranteeDays: policy.jobSeekerGuaranteeDays,
      windowDays: policy.refundPriorityWindowDays,
    };
  }

  private async loadSeekers(ids: string[]): Promise<Map<string, SeekerSummary>> {
    if (ids.length === 0) return new Map();
    const rows = await this.prisma.jobSeeker.findMany({
      // 23 Dec 2026: the one place every queue row, follow-up and "done today" line finds its person: a banned one is not found.
      where: { id: { in: [...new Set(ids)] }, ...NOT_BANNED_SEEKER },
      select: {
        id: true,
        code: true,
        name: true,
        phone: true,
        status: true,
        preferredCallWindowStart: true,
        preferredCallWindowEnd: true,
        paymentReceivedAt: true,
        guaranteeStartsAt: true,
        trades: { select: { trade: true, isPrimary: true, yearsExperience: true } },
      },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private async loadSubjects(refs: Array<{ type: SubjectType; id: string }>): Promise<Map<string, Subject>> {
    const ids = (type: SubjectType) => [...new Set(refs.filter((r) => r.type === type).map((r) => r.id))];
    const [seekers, businesses, referrals] = await Promise.all([
      this.loadSeekers(ids('job_seeker')),
      ids('business').length
        ? this.prisma.business.findMany({
            where: { id: { in: ids('business') } },
            select: { id: true, code: true, name: true, phone: true, businessType: true },
          })
        : Promise.resolve([]),
      ids('referral').length
        ? this.prisma.referral.findMany({
            where: { id: { in: ids('referral') } },
            select: { id: true, code: true, name: true, phone: true },
          })
        : Promise.resolve([]),
    ]);
    const map = new Map<string, Subject>();
    for (const s of seekers.values()) {
      map.set(`job_seeker:${s.id}`, {
        type: 'job_seeker',
        id: s.id,
        code: s.code,
        name: s.name,
        phone: s.phone,
        trade: primaryTrade(s.trades),
        window: { start: s.preferredCallWindowStart, end: s.preferredCallWindowEnd },
        seeker: s,
      });
    }
    for (const b of businesses) {
      map.set(`business:${b.id}`, { type: 'business', id: b.id, code: b.code, name: b.name, phone: b.phone, trade: b.businessType, window: null });
    }
    for (const r of referrals) {
      map.set(`referral:${r.id}`, { type: 'referral', id: r.id, code: r.code, name: r.name, phone: r.phone, trade: null, window: null });
    }
    return map;
  }

  private async consentMap(seekerIds: string[]): Promise<Map<string, Set<string>>> {
    const map = new Map<string, Set<string>>();
    if (seekerIds.length === 0) return map;
    const rows = await this.prisma.consent.findMany({
      where: { subjectType: 'job_seeker', subjectId: { in: [...new Set(seekerIds)] }, granted: true, withdrawnAt: null },
      select: { subjectId: true, purpose: true },
    });
    for (const row of rows) {
      const set = map.get(row.subjectId) ?? new Set<string>();
      set.add(row.purpose);
      map.set(row.subjectId, set);
    }
    return map;
  }

  /**
   * Paid job seekers and where they are on the 30-day clock. `priority` is
   * the 15-day close-to-refund window: paid, refund still possible, no
   * suitable offer (interview) since paying.
   */
  private async refundInfo(seekers: SeekerSummary[], ctx: QueueContext): Promise<Map<string, RefundInfo>> {
    // Rev 211: on the 30-day clock only once it runs (paid and ID passed; guaranteeStartsAt).
    const paid = seekers.filter((s) => s.paymentReceivedAt && s.guaranteeStartsAt && !CLOSED_SEEKER.includes(s.status));
    const map = new Map<string, RefundInfo>();
    if (paid.length === 0) return map;
    const ids = paid.map((s) => s.id);
    const [hits, refunds, interviews] = await Promise.all([
      this.prisma.jobSeekerHit.findMany({
        where: { jobSeekerId: { in: ids }, reason: { in: REFUND_ENDING_HITS }, reversedAt: null, supersededAt: null },
        select: { jobSeekerId: true },
      }),
      this.prisma.payment.findMany({
        where: { jobSeekerId: { in: ids }, type: 'refund', status: { in: [...LIVE_REFUND_STATUSES] } },
        select: { jobSeekerId: true, refundsPaymentId: true, createdAt: true },
      }),
      this.prisma.interview.findMany({
        where: { jobSeekerId: { in: ids }, status: { not: 'cancelled' } },
        select: { jobSeekerId: true, createdAt: true },
      }),
    ]);
    // Only a refund of his current guarantee ends it (by link; dates only for older refunds).
    const latest = await latestPaidActivations(this.prisma, ids);
    const paidAt = new Map(paid.map((s) => [s.id, s.paymentReceivedAt]));
    const currentRefunds = refunds.filter((r) =>
      isCurrentGuaranteeRefund(r, { latestPaidActivationId: latest.get(r.jobSeekerId!)?.id ?? null, paymentReceivedAt: paidAt.get(r.jobSeekerId!) ?? null }),
    );
    const ended = new Set([...hits.map((h) => h.jobSeekerId), ...currentRefunds.map((r) => r.jobSeekerId!)]);
    for (const s of paid) {
      const deadline = refundGuaranteeDeadline(s.guaranteeStartsAt!, ctx.guaranteeDays);
      const msLeft = deadline.getTime() - ctx.now.getTime();
      const daysLeft = Math.ceil(msLeft / DAY_MS);
      const day = guaranteeDayOf(s.guaranteeStartsAt!, ctx.guaranteeDays, ctx.now);
      const offered = interviews.some((i) => i.jobSeekerId === s.id && i.createdAt >= s.paymentReceivedAt!);
      const priority = msLeft > 0 && daysLeft <= ctx.windowDays && !ended.has(s.id) && !offered;
      map.set(s.id, { daysLeft, day, priority });
    }
    return map;
  }

  /** Who has any row for the recording question, given or not: the rule CallService.place uses. */
  private async recordingAnswered(seekerIds: string[]): Promise<Set<string>> {
    if (seekerIds.length === 0) return new Set();
    const rows = await this.prisma.consent.findMany({
      where: { subjectType: 'job_seeker', subjectId: { in: [...new Set(seekerIds)] }, purpose: 'call_recording' },
      select: { subjectId: true },
    });
    return new Set(rows.map((r) => r.subjectId));
  }

  private lockedReason(
    subject: Subject,
    purpose: string,
    consents: Map<string, Set<string>>,
    recordingAnswered: Set<string>,
    ctx: QueueContext,
    dueAt: Date,
  ): string | null {
    // No calling window and no lock on the person's best time to call (owner decision, 5 Dec 2026).
    if (dueAt.getTime() > ctx.now.getTime()) return 'due_later';
    if (subject.type === 'job_seeker') {
      const given = consents.get(subject.id) ?? new Set<string>();
      // Answered and not given (refused or taken back): no call. No answer at all does not lock.
      if (purpose !== 'consent_explain' && !given.has('call_recording') && recordingAnswered.has(subject.id)) return 'no_call_consent';
      if (MATCHING_PURPOSES.includes(purpose) && !given.has('job_matching')) return 'no_matching_consent';
    }
    return null;
  }

  // ---------------------------------------------------------------- queue

  /** Today's work for one call agent, in priority order, one row per person. */
  async queue(staffId: string): Promise<{ ctx: QueueContext; items: WorkItem[]; stuck: StuckRow[]; newCallers: NewCallerRow[]; callBack: WorkItem[] }> {
    const ctx = await this.context();
    // 12 Dec 2026: the call lane decides which work he sees (call-lane-scope.ts); no lane sees everything.
    const lane = await callLaneOf(this.prisma, staffId);
    type Raw = {
      kind: WorkKind;
      key: string;
      type: SubjectType;
      id: string;
      dueAt: Date;
      purpose: string;
      relatedType: string | null;
      relatedId: string | null;
      detail: Record<string, string | number | null>;
    };
    const raw: Raw[] = [];

    const [tasks, callbacks, followUps, mine, offers, todays] = await Promise.all([
      this.prisma.callTask.findMany({
        where: { staffId, status: 'open', dueAt: { lt: ctx.endOfToday } },
        orderBy: { dueAt: 'asc' },
      }),
      this.prisma.callbackTask.findMany({
        // 23 Dec 2026: a banned person's callbacks are never offered.
        where: { assignedToStaffId: staffId, status: 'assigned', ...(await notBannedCaller(this.prisma)) },
        orderBy: { createdAt: 'asc' },
        take: 100,
      }),
      this.prisma.followUpTask.findMany({
        where: {
          assignedStaffId: staffId, status: 'pending', dueAt: { lt: ctx.endOfToday },
          ...(lane === CALL_LANE_SUPPLY ? { kind: { notIn: [...SUPPLY_HIDDEN_FOLLOW_UP_KINDS] } } : {}),
          // A matchmaker works the chase tasks only: a candidate-side task left from before he had a lane is not his now.
          ...(lane === CALL_LANE_MATCHMAKER ? { kind: { in: [...MATCHMAKER_FOLLOW_UP_KINDS] } } : {}),
        },
        orderBy: { dueAt: 'asc' },
      }),
      this.prisma.jobSeeker.findMany({
        where: {
          // A Team Lead's Assign reaches the assigned agent (21 Nov fixes): assigned, else the registering agent.
          OR: [{ assignedStaffId: staffId }, { assignedStaffId: null, registeredByStaffId: staffId }],
          // Rev 211: close to a refund counts from the start of his 30 days (paid and ID passed).
          paymentReceivedAt: { not: null },
          guaranteeStartsAt: {
            not: null,
            gt: new Date(ctx.now.getTime() - ctx.guaranteeDays * DAY_MS),
            lte: new Date(ctx.now.getTime() - (ctx.guaranteeDays - ctx.windowDays) * DAY_MS),
          },
          status: { notIn: CLOSED_SEEKER },
        },
        select: { id: true, paymentReceivedAt: true, guaranteeStartsAt: true },
      }),
      this.prisma.interview.findMany({
        where: { proposedByStaffId: staffId, status: 'offered', replyDueAt: { gt: ctx.now } },
        select: { id: true, jobSeekerId: true, offerSentAt: true, replyDueAt: true, slotStartsAt: true, vacancy: { select: { tradeSkill: true } } },
      }),
      this.prisma.interview.findMany({
        where: { proposedByStaffId: staffId, status: 'confirmed', slotStartsAt: { gte: ctx.now, lt: ctx.endOfToday } },
        select: { id: true, jobSeekerId: true, slotStartsAt: true },
      }),
    ]);

    const signups = await this.signupDetails(tasks);
    const liked = await this.likedJobs(tasks);
    const appRequests = await this.appRequests(tasks);
    for (const t of tasks) {
      const signup = t.kind === CALL_TASK_KIND_SIGNUP_HELP ? signups.get(t.id) : undefined;
      if (signup) {
        raw.push({
          kind: signup.kind,
          key: `task:${t.id}`,
          type: t.subjectType as SubjectType,
          id: t.subjectId,
          dueAt: t.dueAt,
          purpose: signup.purpose,
          relatedType: null,
          relatedId: null,
          detail: { taskId: t.id, ...signup.detail },
        });
        continue;
      }
      // 1 Dec (owner): a retry of a field agent's unanswered in-shop call about a liked job
      // tells the call agent which job, and "Call" is about that vacancy.
      const job = t.kind === 'retry' ? liked.get(t.id) : undefined;
      raw.push({
        kind: t.kind === 'callback' ? 'callback' : 'retry',
        key: `task:${t.id}`,
        type: t.subjectType as SubjectType,
        id: t.subjectId,
        dueAt: t.dueAt,
        purpose: job ? 'offer' : 'general',
        relatedType: job ? 'vacancy' : null,
        relatedId: job ? job.vacancyId : null,
        detail: job ? { taskId: t.id, ...job } : { taskId: t.id, ...(appRequests.get(t.id) ?? {}) },
      });
    }
    // Missed calls (21 Nov fixes): repeat calls from one number are one row; an unknown
    // number stays on the list as a "New caller — register" row until handled.
    const byNumber = new Map<string, typeof callbacks>();
    for (const c of callbacks) {
      const key = tenDigits(c.phone) || c.id;
      const list = byNumber.get(key) ?? [];
      list.push(c);
      byNumber.set(key, list);
    }
    const newCallers: NewCallerRow[] = [];
    for (const group of byNumber.values()) {
      const first = group[0];
      const last = group[group.length - 1];
      let ref: { type: SubjectType; id: string } | null = first.jobSeekerId ? { type: 'job_seeker', id: first.jobSeekerId } : null;
      if (!ref) {
        const who = await this.router.identify(first.phone);
        // 23 Dec 2026: a banned caller is neither a row nor a "new caller".
        if (who?.banned) continue;
        if (who) ref = { type: who.type, id: who.id };
      }
      if (!ref) {
        newCallers.push({
          callbackTaskId: first.id,
          callbackTaskIds: group.map((g) => g.id),
          count: group.length,
          maskedPhone: shownNumber(first.phone),
          firstCalledAt: first.createdAt.toISOString(),
          lastCalledAt: last.createdAt.toISOString(),
          tried: group.some((g) => g.firstAttemptAt),
        });
        continue;
      }
      raw.push({
        kind: 'missed_call',
        key: `inbound:${first.id}`,
        type: ref.type,
        id: ref.id,
        dueAt: first.createdAt,
        purpose: 'general',
        relatedType: null,
        relatedId: null,
        detail: { callbackTaskId: first.id, calledAt: first.createdAt.toISOString(), lastCalledAt: last.createdAt.toISOString(), count: group.length, tried: group.some((g) => g.firstAttemptAt) ? 1 : 0 },
      });
    }
    // 22 Dec 2026 ("Ask call team to ring"): people a chat handler handed to the call team are at the top of the pile for every
    // call agent. One that was a new person when asked and has a record now (the chat got linked) is found through the chat.
    const requests = await openCallRequests(this.prisma, ctx.now);
    const unlinked = requests.filter((r) => !(r.subjectType && r.subjectId));
    const relinked = unlinked.length
      ? new Map((await this.prisma.whatsAppConversation.findMany({ where: { id: { in: unlinked.map((r) => r.conversationId) } }, select: { id: true, subjectType: true, subjectId: true } })).map((c) => [c.id, c]))
      : new Map<string, { subjectType: string | null; subjectId: string | null }>();
    for (const r of requests) {
      const subjectType = r.subjectType ?? relinked.get(r.conversationId)?.subjectType ?? null;
      const subjectId = r.subjectId ?? relinked.get(r.conversationId)?.subjectId ?? null;
      if (!subjectType || !subjectId) continue;
      raw.push({
        kind: 'chat_request',
        key: `chat_request:${r.id}`,
        type: subjectType as SubjectType,
        id: subjectId,
        dueAt: r.requestedAt,
        purpose: 'general',
        relatedType: null,
        relatedId: null,
        detail: { callRequestId: r.id, note: r.note, rings: r.rings, requestedAt: r.requestedAt.toISOString() },
      });
    }
    const relatedInterviewIds = followUps.filter((f) => f.relatedType === 'interview' && f.relatedId).map((f) => f.relatedId!);
    const relatedPlacementIds = followUps.filter((f) => f.relatedType === 'placement' && f.relatedId).map((f) => f.relatedId!);
    // "Both said Interested" (the Laboura app): the task is about a vacancy.
    const relatedVacancyIds = followUps.filter((f) => f.relatedType === 'vacancy' && f.relatedId).map((f) => f.relatedId!);
    const [fInterviews, fPlacements, fVacancies] = await Promise.all([
      relatedInterviewIds.length
        ? this.prisma.interview.findMany({ where: { id: { in: relatedInterviewIds } }, select: { id: true, business: { select: { name: true } } } })
        : Promise.resolve([]),
      relatedPlacementIds.length
        ? this.prisma.placement.findMany({ where: { id: { in: relatedPlacementIds } }, select: { id: true, business: { select: { name: true } } } })
        : Promise.resolve([]),
      relatedVacancyIds.length
        ? this.prisma.vacancy.findMany({ where: { id: { in: relatedVacancyIds } }, select: { id: true, business: { select: { name: true } } } })
        : Promise.resolve([]),
    ]);
    const businessFor = new Map<string, string>([
      ...fInterviews.map((i) => [i.id, i.business.name] as [string, string]),
      ...fPlacements.map((p) => [p.id, p.business.name] as [string, string]),
      ...fVacancies.map((v) => [v.id, v.business.name] as [string, string]),
    ]);
    for (const f of followUps) {
      raw.push({
        kind: f.kind === 'refund_check' ? 'refund_check' : 'follow_up',
        key: `follow_up:${f.id}`,
        type: f.subjectType as SubjectType,
        id: f.subjectId,
        dueAt: f.dueAt,
        purpose: FOLLOW_UP_PURPOSE[f.kind] ?? 'follow_up',
        relatedType: 'follow_up_task',
        relatedId: f.id,
        detail: {
          followUpTaskId: f.id,
          followUpKind: f.kind,
          businessName: f.relatedId ? businessFor.get(f.relatedId) ?? null : null,
          missed: f.dueAt < ctx.todayStart ? 1 : 0,
        },
      });
    }
    // 5 Dec: joining tomorrow and no field agent owns it: the call agent who created the placement reminds him.
    for (const j of await joiningRemindersForCallAgent(this.prisma, staffId, ctx.endOfToday)) {
      raw.push({
        kind: 'follow_up',
        key: `joining_tomorrow:${j.placementId}`,
        type: 'job_seeker',
        id: j.jobSeekerId,
        dueAt: ctx.todayStart,
        purpose: 'follow_up', // not 'joining_confirmation': that purpose is the on-the-day call that records the joining
        relatedType: 'placement',
        relatedId: j.placementId,
        detail: { followUpKind: 'joining_tomorrow', businessName: j.businessName, missed: 0 },
      });
    }
    for (const s of mine) {
      raw.push({
        kind: 'close_to_refund',
        key: `refund:${s.id}`,
        type: 'job_seeker',
        id: s.id,
        dueAt: s.guaranteeStartsAt!,
        purpose: 'general',
        relatedType: null,
        relatedId: null,
        detail: {},
      });
    }
    for (const o of offers) {
      raw.push({
        kind: 'offer_reply',
        key: `offer:${o.id}`,
        type: 'job_seeker',
        id: o.jobSeekerId,
        dueAt: o.offerSentAt,
        purpose: 'offer',
        relatedType: 'interview',
        relatedId: o.id,
        // 4 Dec: with the interview time, so the console asks for a reply before an interview that comes first.
        detail: { interviewId: o.id, replyDueAt: o.replyDueAt.toISOString(), slotStartsAt: o.slotStartsAt.toISOString(), jobTrade: o.vacancy.tradeSkill },
      });
    }
    for (const i of todays) {
      raw.push({
        kind: 'interview_today',
        key: `interview:${i.id}`,
        type: 'job_seeker',
        id: i.jobSeekerId,
        dueAt: ctx.todayStart,
        purpose: 'general',
        relatedType: 'interview',
        relatedId: i.id,
        detail: { interviewId: i.id, slotStartsAt: i.slotStartsAt.toISOString() },
      });
    }

    // N5 win-back list: shared by every call agent (growth module keeps it).
    const winBack = await this.prisma.winBackEntry.findMany({
      where: { status: 'open' },
      orderBy: { addedAt: 'asc' },
      take: 30,
      select: { id: true, jobSeekerId: true, addedAt: true, reason: true },
    });
    for (const w of winBack) {
      raw.push({
        kind: 'win_back',
        key: `win_back:${w.id}`,
        type: 'job_seeker',
        id: w.jobSeekerId,
        dueAt: w.addedAt,
        purpose: 'general',
        relatedType: 'win_back_entry',
        relatedId: w.id,
        detail: { winBackEntryId: w.id, reason: w.reason },
      });
    }

    const stuck = lane === CALL_LANE_MATCHMAKER ? [] : await this.stuckRegistrations(staffId, ctx);
    for (const s of stuck) {
      // Waiting for the Team Lead's ID check is not his to chase (21 Nov fixes): no call row.
      if (s.step === 'id_team_lead_check') continue;
      raw.push({
        kind: 'stuck_registration',
        key: `stuck:${s.jobSeekerId}`,
        type: 'job_seeker',
        id: s.jobSeekerId,
        dueAt: new Date(s.since),
        purpose: 'consent_explain',
        relatedType: null,
        relatedId: null,
        detail: { step: s.step, failures: s.failures },
      });
    }

    // A matchmaker works businesses: the job seeker side of the queue is not his (server-side, not just hidden on screen).
    if (lane === CALL_LANE_MATCHMAKER) {
      // Every job seeker row goes (interview today, callback, missed call and follow-ups about a seeker too), not only the kinds that are always his.
      for (let i = raw.length - 1; i >= 0; i -= 1) if ((MATCHMAKER_HIDDEN_WORK_KINDS as readonly string[]).includes(raw[i].kind) || raw[i].type === 'job_seeker') raw.splice(i, 1);
    }

    const subjects = await this.loadSubjects(raw.map((r) => ({ type: r.type, id: r.id })));
    const seekers = [...subjects.values()].filter((s) => s.seeker).map((s) => s.seeker!);
    const [consents, recordingAnswered, refunds, blocks] = await Promise.all([
      this.consentMap(seekers.map((s) => s.id)),
      this.recordingAnswered(seekers.map((s) => s.id)),
      this.refundInfo(seekers, ctx),
      liveBlocks(this.prisma, [...subjects.values()].map((x) => ({ subjectType: x.type, subjectId: x.id }))),
    ]);

    const items: WorkItem[] = [];
    for (const r of raw) {
      const subject = subjects.get(`${r.type}:${r.id}`);
      if (!subject) continue;
      const refund = r.type === 'job_seeker' ? refunds.get(r.id) : undefined;
      if (r.kind === 'close_to_refund' && !refund?.priority) continue;
      const blocked = blocks.get(`${r.type}:${r.id}`);
      // Owner, 28 Dec 2026: not answered the recording question yet = still callable, as a general call (CallService.place
      // makes it the call that explains consent). The job or follow-up it was about is not sent: that needs his consent.
      const notAsked = r.type === 'job_seeker' && r.purpose !== 'consent_explain' && !consents.get(r.id)?.has('call_recording') && !recordingAnswered.has(r.id);
      // Owner, 29 Dec 2026: agreed to recorded calls but not to job matching = callable as an ordinary call, not locked.
      const given = consents.get(r.id);
      const noMatching = r.type === 'job_seeker' && MATCHING_PURPOSES.includes(r.purpose) && Boolean(given?.has('call_recording')) && !given?.has('job_matching');
      const call = notAsked || noMatching ? { purpose: 'general', relatedType: null, relatedId: null } : { purpose: r.purpose, relatedType: r.relatedType, relatedId: r.relatedId };
      // Do not call / wrong number (21 Nov fixes): on the list for the record, never dialled.
      const lockedReason = blocked?.has('do_not_call')
        ? 'do_not_call'
        : blocked?.has('wrong_number')
          ? 'wrong_number'
          : this.lockedReason(subject, call.purpose, consents, recordingAnswered, ctx, r.dueAt);
      items.push({
        key: r.key,
        kind: r.kind,
        category: KIND_CATEGORY[r.kind],
        subjectType: r.type,
        subjectId: r.id,
        code: subject.code,
        name: subject.name,
        maskedPhone: subject.phone ? shownNumber(subject.phone) : null,
        trade: subject.trade,
        dueAt: r.dueAt.toISOString(),
        priority: refund?.priority ?? false,
        daysLeft: refund ? refund.daysLeft : null,
        guaranteeDay: refund ? refund.day : null,
        guaranteeDays: refund ? ctx.guaranteeDays : null,
        detail: r.detail,
        call,
        callable: lockedReason === null,
        lockedReason,
      });
    }
    // Home's one "Call back" list keeps a person's missed call or promised call even when another reason wins their queue row.
    const callBack = orderWorkItems(items.filter((i) => (CALL_BACK_KINDS as readonly string[]).includes(i.kind)));
    return { ctx, items: orderWorkItems(items), stuck, newCallers, callBack };
  }

  /**
   * "Sign-up help" tasks (customer app): the stage, the step he is on, what is
   * still missing, why he is stuck and the script hint key, read fresh from the
   * records. A job seeker who has not given consent yet is called to explain
   * it (the only call allowed before the call-recording consent).
   */
  /**
   * 1 Dec: retries whose missed call was a field agent's in-shop call about a vacancy (the owner
   * liked him): the job, the business and who called, keyed by task id.
   */
  /**
   * A "Call me back" from the Laboura app says what it is about (6 Dec 2026): e.g. "Ask us to
   * change" on a locked detail (topic `profile_change`, note "Wants to change: Name, Date of birth").
   */
  private async appRequests(tasks: Array<{ id: string; kind: string }>) {
    const out = new Map<string, { appTopic: string; appNote: string | null }>();
    const ids = tasks.filter((t) => t.kind === 'callback').map((t) => t.id);
    const requests = (this.prisma as { customerCallbackRequest?: PrismaService['customerCallbackRequest'] }).customerCallbackRequest;
    if (!ids.length || !requests) return out;
    const rows = await requests.findMany({ where: { callTaskId: { in: ids } }, select: { callTaskId: true, topic: true, note: true } });
    for (const row of rows) if (row.callTaskId) out.set(row.callTaskId, { appTopic: row.topic, appNote: row.note });
    return out;
  }

  private async likedJobs(tasks: Array<{ id: string; kind: string; sourceCallRecordId: string | null }>) {
    const out = new Map<string, { likedVacancyId: string; vacancyId: string; likedTrade: string; likedBusiness: string; likedByName: string | null }>();
    const ids = tasks.filter((t) => t.kind === 'retry' && t.sourceCallRecordId).map((t) => t.sourceCallRecordId!);
    if (!ids.length) return out;
    const calls = await this.prisma.callRecord.findMany({
      where: { id: { in: ids }, purpose: 'offer', relatedType: 'vacancy', relatedId: { not: null } },
      select: { id: true, relatedId: true, staff: { select: { name: true, role: true } } },
    });
    const field = calls.filter((c) => c.staff?.role === 'field_agent');
    if (!field.length) return out;
    const vacancies = new Map((await this.prisma.vacancy.findMany({
      where: { id: { in: field.map((c) => c.relatedId!) } },
      select: { id: true, tradeSkill: true, roleTitle: true, business: { select: { name: true } } },
    })).map((v) => [v.id, v]));
    for (const t of tasks) {
      const call = field.find((c) => c.id === t.sourceCallRecordId);
      const v = call ? vacancies.get(call.relatedId!) : undefined;
      if (!call || !v) continue;
      out.set(t.id, { likedVacancyId: v.id, vacancyId: v.id, likedTrade: v.roleTitle?.trim() || v.tradeSkill, likedBusiness: v.business.name, likedByName: call.staff?.name ?? null });
    }
    return out;
  }

  private async signupDetails(tasks: Array<{ id: string; kind: string; signupTrackerId: string | null }>) {
    const out = new Map<string, { kind: WorkKind; purpose: string; detail: Record<string, string | number | null> }>();
    const wanted = tasks.filter((t) => t.kind === CALL_TASK_KIND_SIGNUP_HELP && t.signupTrackerId);
    if (wanted.length === 0) return out;
    const trackers = await this.prisma.signupTracker.findMany({
      where: { id: { in: wanted.map((t) => t.signupTrackerId!) } },
    });
    const byId = new Map(trackers.map((t) => [t.id, t]));
    for (const task of wanted) {
      const tracker = byId.get(task.signupTrackerId!);
      if (!tracker) continue;
      const stage = await this.signupFacts.stageOf(tracker.profileKind, tracker);
      const atPayment = tracker.profileKind === 'job_seeker' && stage.stage === 'E';
      const needsConsent = tracker.profileKind === 'job_seeker' && stage.missing.includes('consent');
      out.set(task.id, {
        kind: atPayment ? 'signup_payment' : 'signup_help',
        purpose: needsConsent ? 'consent_explain' : 'general',
        detail: {
          signupTrackerId: tracker.id,
          signupKind: tracker.profileKind,
          stage: stage.stage,
          step: stage.step,
          missing: stage.missing.join(','),
          stuckReason: tracker.stuckReason ?? stage.stuckReason,
          scriptHint: scriptHintKey(tracker.profileKind, stage.step),
          callTry: tracker.callTries,
        },
      });
    }
    return out;
  }

  /** Registration link sent, not finished: which step he is stuck on. Newest first. */
  private async stuckRegistrations(staffId: string, ctx: QueueContext): Promise<StuckRow[]> {
    const seekers = await this.prisma.jobSeeker.findMany({
      where: {
        AND: [
          { OR: [{ assignedStaffId: staffId }, { assignedStaffId: null, registeredByStaffId: staffId }] },
          // Rev 211: paid but waiting for the ID check is stuck too (at the ID check).
          { OR: [{ paymentReceivedAt: null, status: { in: STUCK_STATUSES } }, { status: PAID_WAITING_ID }] },
        ],
        anonymisedAt: null,
      },
      select: {
        id: true,
        code: true,
        name: true,
        phone: true,
        status: true,
        createdAt: true,
        photoStoragePath: true,
        guaranteeFloorPaise: true,
        trades: { select: { trade: true, isPrimary: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    if (seekers.length === 0) return [];
    const ids = seekers.map((s) => s.id);
    const links = await this.prisma.publicLink.findMany({
      where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: { in: ids } },
      select: { subjectId: true, createdAt: true, expiresAt: true, usedAt: true, revokedAt: true },
      orderBy: { createdAt: 'desc' },
    });
    // 22 Nov (owner testing): also people registered on the call (consent by the read-aloud OTP, no
    // link sent) who went on past consent — stuck at the selfie, the ID, the Team Lead's check or
    // payment. Before, only people with a link were listed, so one of two stuck people was missing.
    const allConsents = await this.consentMap(ids);
    const startedOnCall = (id: string) => REQUIRED_CONSENTS.every((p) => (allConsents.get(id) ?? new Set<string>()).has(p));
    const sent = seekers.filter((s) => links.some((l) => l.subjectId === s.id) || startedOnCall(s.id)).slice(0, STUCK_LIST_LIMIT);
    if (sent.length === 0) return [];
    const sentIds = sent.map((s) => s.id);
    const [consents, verifications, payments] = await Promise.all([
      Promise.resolve(allConsents),
      this.prisma.identityVerification.findMany({
        where: { jobSeekerId: { in: sentIds } },
        orderBy: { createdAt: 'desc' },
        select: { jobSeekerId: true, status: true, method: true },
      }),
      this.prisma.payment.findMany({
        where: { jobSeekerId: { in: sentIds }, type: 'activation' },
        select: { jobSeekerId: true, status: true },
      }),
    ]);
    const selfieIdRequired = this.registrationSteps ? await this.registrationSteps.requiredForSeekers(sentIds) : new Map<string, boolean>();
    return sent.map((s) => {
      const required = selfieIdRequired.get(s.id) !== false;
      const given = consents.get(s.id) ?? new Set<string>();
      const consentDone = REQUIRED_CONSENTS.every((p) => given.has(p));
      const idv = verifications.find((v) => v.jobSeekerId === s.id);
      const failures = payments.filter((p) => p.jobSeekerId === s.id && p.status === 'failed').length;
      // Rev 211: Consent → Selfie → Payment → ID check.
      let step: string;
      if (!consentDone) step = 'consent';
      else if (required && !s.photoStoragePath) step = 'selfie';
      else if (s.status !== PAID_WAITING_ID) step = s.guaranteeFloorPaise === null ? 'trade_pending' : failures > 0 ? 'payment_failed' : 'payment';
      // Paid: another government ID waits for the Team Lead's check by eye (guide, 14 Nov), or no ID check yet.
      else step = idv?.status === 'pending' ? 'id_team_lead_check' : 'id_check';
      const latest = links.find((l) => l.subjectId === s.id) ?? null;
      const linkLive = Boolean(latest && !latest.usedAt && !latest.revokedAt && latest.expiresAt > ctx.now);
      return {
        jobSeekerId: s.id,
        code: s.code,
        name: s.name,
        maskedPhone: shownNumber(s.phone),
        trade: primaryTrade(s.trades),
        step,
        failures,
        linkLive,
        // Nothing for him to do (no Resend): the Team Lead checks the ID card photo.
        waitingForTeamLead: step === 'id_team_lead_check',
        since: (latest?.createdAt ?? s.createdAt).toISOString(),
      };
    });
  }

  // ---------------------------------------------------------------- home

  async home(user: JwtPayload) {
    const staffId = user.sub;
    const lane = await callLaneOf(this.prisma, staffId);
    const { ctx, items, stuck, newCallers, callBack } = await this.queue(staffId);
    const [numbers, team, today, month, done, me, whatsapp] = await Promise.all([
      this.todaysNumbers([staffId], ctx),
      this.teamAverages(staffId, ctx),
      this.attendance.today(staffId),
      this.monthTargets(user),
      this.doneToday(staffId, ctx),
      this.prisma.staff.findUnique({ where: { id: staffId }, select: { callRoutingPhone: true, workQueue: true } }),
      // 9 Dec 2026: WhatsApp and partner leads waiting for this agent, and those given to him while he was off shift.
      loadAgentWaiting(this.prisma, staffId, ctx.now),
    ]);
    const policy = await this.pricing.current();
    const mine = numbers.get(staffId) ?? emptyNumbers();
    const available = today.status === 'available';
    const next = pickNext(items);
    return {
      now: ctx.now.toISOString(),
      attendanceStatus: today.status,
      canCall: available,
      // Whether the phone the calling system rings is set (never the number itself): Home shows "Your calling phone".
      callRoutingPhoneSet: Boolean(me?.callRoutingPhone),
      // Work queue (21 Dec 2026): "Your queue: Chats" on Home.
      workQueue: queueOf(me?.workQueue),
      callNext: next ? { key: next.key, name: next.name, subjectType: next.subjectType, subjectId: next.subjectId } : null,
      today: {
        callsAnswered: mine.callsAnswered,
        // 16 Dec 2026, like a phone: dialled (placed today, answered or not), received (incoming he answered), missed (incoming handed to him).
        callsDialled: mine.callsDialled,
        callsReceived: mine.callsReceived,
        callsMissed: mine.callsMissed,
        talkSeconds: mine.talkSeconds,
        productionSeconds: today.productionSeconds,
        // Half the production on a day with a half day of leave (owner decision 12 Nov).
        productionTargetSeconds: productionTargetSeconds(policy, Boolean(today.leaveHalf)),
        registrations: mine.registrations,
        interviewsBooked: mine.interviewsBooked,
        teamAverage: team,
      },
      work: { items, counts: countByCategory(items) },
      month,
      stuck,
      newCallers,
      callBack,
      whatsapp,
      // Counts only: agents see their own people near a refund, without rupees (Phase 21 Task 7).
      nearRefund: {
        count: items.filter((i) => i.priority).length,
        windowDays: ctx.windowDays,
      },
      doneToday: done,
      // 12 Dec 2026: the matchmaker tiles (counts only, no rupees); null for a supply-lane agent.
      matchmaker: mayUseMatchmakerLists(lane) ? { lane, ...(await matchmakerWaitingCounts(this.prisma, ctx.now)) } : null,
    };
  }

  private async todaysNumbers(staffIds: string[], ctx: QueueContext): Promise<Map<string, DayNumbers>> {
    const since = ctx.todayStart;
    const [calls, regs, interviews, dialled, received, missed] = await Promise.all([
      this.prisma.callRecord.groupBy({
        by: ['staffId'],
        where: { staffId: { in: staffIds }, answered: true, createdAt: { gte: since } },
        _count: { _all: true },
        _sum: { durationSec: true },
      }),
      this.prisma.jobSeeker.groupBy({
        by: ['registeredByStaffId'],
        where: { registeredByStaffId: { in: staffIds }, createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.prisma.interview.groupBy({
        by: ['proposedByStaffId'],
        where: { proposedByStaffId: { in: staffIds }, proposedAt: { gte: since } },
        _count: { _all: true },
      }),
      // Dialled: every call he placed today, answered or not (a call the phone system refused was never placed).
      this.prisma.callRecord.groupBy({
        by: ['staffId'],
        where: { staffId: { in: staffIds }, direction: 'outbound', providerStatus: { not: 'failed' }, createdAt: { gte: since } },
        _count: { _all: true },
      }),
      this.prisma.callRecord.groupBy({
        by: ['staffId'],
        where: { staffId: { in: staffIds }, direction: 'inbound', answered: true, createdAt: { gte: since } },
        _count: { _all: true },
      }),
      // Missed: incoming calls handed to him today (given to him today, else missed today).
      this.prisma.callbackTask.groupBy({
        by: ['assignedToStaffId'],
        where: { assignedToStaffId: { in: staffIds }, OR: [{ assignedAt: { gte: since } }, { assignedAt: null, createdAt: { gte: since } }] },
        _count: { _all: true },
      }),
    ]);
    const map = new Map<string, DayNumbers>();
    for (const id of staffIds) map.set(id, emptyNumbers());
    for (const c of calls) {
      if (!c.staffId) continue;
      const row = map.get(c.staffId)!;
      row.callsAnswered = c._count._all;
      row.talkSeconds = c._sum.durationSec ?? 0;
    }
    for (const d of dialled) if (d.staffId) map.get(d.staffId)!.callsDialled = d._count._all;
    for (const r of received) if (r.staffId) map.get(r.staffId)!.callsReceived = r._count._all;
    for (const m of missed) if (m.assignedToStaffId) map.get(m.assignedToStaffId)!.callsMissed = m._count._all;
    for (const r of regs) if (r.registeredByStaffId) map.get(r.registeredByStaffId)!.registrations = r._count._all;
    for (const i of interviews) map.get(i.proposedByStaffId)!.interviewsBooked = i._count._all;
    return map;
  }

  /** Average over the call agents in the same team (or every call agent when there is no team). */
  private async teamAverages(staffId: string, ctx: QueueContext) {
    const me = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { role: true, teamLeadId: true, reportsToId: true, reportsTo: { select: { role: true } } } });
    // An owner account under a CEO has no team: compared with every call agent.
    const lead = me ? teamLeadOf(me) : null;
    // The same team as OwnTeam (teamLeadId links and the reporting line).
    const members = lead ? await new OwnTeam(this.prisma).memberIds(lead) : null;
    const team = await this.prisma.staff.findMany({
      where: { role: 'call_agent', status: 'active', ...(members ? { id: { in: members } } : {}) },
      select: { id: true },
    });
    const ids = team.map((t) => t.id);
    if (!ids.includes(staffId)) ids.push(staffId);
    const numbers = await this.todaysNumbers(ids, ctx);
    const rows = [...numbers.values()];
    const avg = (pick: (n: DayNumbers) => number) => Math.round(rows.reduce((sum, n) => sum + pick(n), 0) / rows.length);
    return {
      agents: rows.length,
      callsAnswered: avg((n) => n.callsAnswered),
      callsDialled: avg((n) => n.callsDialled),
      talkSeconds: avg((n) => n.talkSeconds),
      registrations: avg((n) => n.registrations),
      interviewsBooked: avg((n) => n.interviewsBooked),
    };
  }

  private async monthTargets(user: JwtPayload) {
    const overview = await this.targetOverview.getOverview({ staffId: user.sub }, user, this.clock.now());
    const agent = overview.agent;
    const metric = (key: 'candidatesActivated' | 'vacanciesCaptured' | 'refundRate') => {
      const m = agent?.metrics?.[key];
      return {
        achieved: m?.achieved ?? null,
        target: m?.effectiveTarget ?? null,
        expectedPace: m?.expectedPace ?? null,
        status: m?.status ?? null,
        behindPace: m?.isBehindPace ?? false,
        breached: m?.isBreached ?? false,
      };
    };
    return {
      year: overview.period.year,
      month: overview.period.month,
      currentDay: overview.period.currentDay,
      daysInMonth: overview.period.daysInMonth,
      candidatesActivated: metric('candidatesActivated'),
      vacanciesCaptured: metric('vacanciesCaptured'),
      refundRate: { ...metric('refundRate'), matured: agent?.metrics?.refundRate?.maturedCount ?? null },
    };
  }

  private async doneToday(staffId: string, ctx: QueueContext) {
    const since = ctx.todayStart;
    const [regs, interviews, vacancies, outcomes, businessRegs, partnerRegs] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        where: { registeredByStaffId: staffId, createdAt: { gte: since }, ...NOT_BANNED_SEEKER },
        select: { id: true, code: true, name: true, status: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      this.prisma.interview.findMany({
        where: { proposedByStaffId: staffId, proposedAt: { gte: since } },
        select: { id: true, slotStartsAt: true, proposedAt: true, status: true, jobSeeker: { select: { id: true, code: true, name: true } } },
        orderBy: { proposedAt: 'desc' },
        take: 10,
      }),
      this.prisma.vacancy.findMany({
        where: { capturedByStaffId: staffId, createdAt: { gte: since } },
        select: { id: true, code: true, tradeSkill: true, createdAt: true, business: { select: { name: true, code: true } } },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      this.prisma.callRecord.findMany({
        where: { staffId, agentOutcomeAt: { gte: since }, agentOutcome: { not: null } },
        select: { id: true, subjectType: true, subjectId: true, agentOutcome: true, agentOutcomeAt: true },
        orderBy: { agentOutcomeAt: 'desc' },
        take: 10,
      }),
      // 22 Nov: businesses and referral partners he registered today, as for job seekers.
      this.prisma.business.findMany({
        where: { leadCreatedByStaffId: staffId, createdAt: { gte: since } },
        select: { code: true, name: true, verificationStatus: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      this.prisma.referral.findMany({
        where: { registeredByStaffId: staffId, createdAt: { gte: since } },
        select: { code: true, name: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);
    const subjects = await this.loadSubjects(
      outcomes.filter((o) => o.subjectType && o.subjectId).map((o) => ({ type: o.subjectType as SubjectType, id: o.subjectId! })),
    );
    // `ref` (23 Nov): the person the row opens (JS-, BZ- or RF- code; a vacancy opens its business).
    const rows = [
      ...regs.map((r) => ({ kind: 'registered', at: r.createdAt.toISOString(), name: r.name, code: r.code, ref: r.code as string | null, status: r.status, extra: null as string | null })),
      ...businessRegs.map((b) => ({ kind: 'business_registered', at: b.createdAt.toISOString(), name: b.name, code: b.code, ref: b.code as string | null, status: b.verificationStatus ?? 'lead', extra: null as string | null })),
      ...partnerRegs.map((r) => ({ kind: 'partner_registered', at: r.createdAt.toISOString(), name: r.name, code: r.code, ref: r.code as string | null, status: 'registered', extra: null as string | null })),
      ...interviews.map((i) => ({ kind: 'interview_booked', at: i.proposedAt.toISOString(), name: i.jobSeeker.name, code: i.jobSeeker.code, ref: i.jobSeeker.code as string | null, status: i.status, extra: i.slotStartsAt.toISOString() })),
      ...vacancies.map((v) => ({ kind: 'vacancy_added', at: v.createdAt.toISOString(), name: v.business.name, code: v.code, ref: v.business.code as string | null, status: 'captured', extra: v.tradeSkill })),
      ...outcomes.map((o) => {
        const s = subjects.get(`${o.subjectType}:${o.subjectId}`);
        return { kind: 'call_outcome', at: o.agentOutcomeAt!.toISOString(), name: s?.name ?? '', code: s?.code ?? null, ref: s?.code ?? null, status: o.agentOutcome!, extra: null };
      }),
    ];
    return rows.sort((a, b) => b.at.localeCompare(a.at)).slice(0, 12);
  }

  // ---------------------------------------------------------------- call next

  /**
   * "Call next": picks the most urgent person the agent may call now and
   * places the call through the calling system, at any time of day (owner
   * decision, 5 Dec 2026). Refuses when the agent is not Available. `skip`
   * holds people the agent set aside this session.
   */
  async callNext(user: JwtPayload, skip: string[] = []) {
    const { items } = await this.queue(user.sub);
    // 30 Nov: Save & call next comes straight after the notes; After-call work ends here.
    await this.attendance.endAfterCallNotes(user.sub);
    if (!(await this.attendance.isAvailable(user.sub))) {
      return { placed: false, blocked: 'not_available', item: null, callRecordId: null };
    }
    const next = pickNext(items, new Set(skip));
    if (!next) {
      return { placed: false, blocked: 'nothing_to_call', item: null, callRecordId: null };
    }
    try {
      const placed = await this.calls.place(
        { id: user.sub, role: user.role },
        {
          subjectType: next.subjectType,
          subjectId: next.subjectId,
          purpose: next.call.purpose,
          relatedType: next.call.relatedType ?? undefined,
          relatedId: next.call.relatedId ?? undefined,
        },
      );
      return { placed: true, blocked: null, item: next, callRecordId: placed.callRecordId };
    } catch (err) {
      // Owner, 21 Dec 2026: an answered call without an outcome blocks the next one; the screen opens that call's outcome box.
      const body = typeof (err as { getResponse?: () => unknown }).getResponse === 'function' ? ((err as { getResponse: () => unknown }).getResponse() as { code?: string; callRecordId?: string }) : null;
      return {
        placed: false,
        blocked: 'call_refused',
        message: (err as Error).message,
        item: next,
        callRecordId: null,
        ...(body?.code === 'OUTCOME_REQUIRED' && body.callRecordId ? { outcomeRequiredCallId: body.callRecordId } : {}),
      };
    }
  }

  // ---------------------------------------------------------------- profile

  private async resolveRef(ref: string): Promise<{ type: SubjectType; id: string }> {
    const value = ref.trim();
    const upper = value.toUpperCase();
    if (upper.startsWith('JS-')) {
      const row = await this.prisma.jobSeeker.findUnique({ where: { code: upper }, select: { id: true, status: true } });
      if (row && !isBanned(row)) return { type: 'job_seeker', id: row.id };
    } else if (upper.startsWith('BZ-')) {
      const row = await this.prisma.business.findUnique({ where: { code: upper }, select: { id: true } });
      if (row) return { type: 'business', id: row.id };
    } else if (upper.startsWith('RF-')) {
      const row = await this.prisma.referral.findUnique({ where: { code: upper }, select: { id: true } });
      if (row) return { type: 'referral', id: row.id };
    } else {
      const [js, bz, rf] = await Promise.all([
        this.prisma.jobSeeker.findUnique({ where: { id: value }, select: { id: true, status: true } }).catch(() => null),
        this.prisma.business.findUnique({ where: { id: value }, select: { id: true } }).catch(() => null),
        this.prisma.referral.findUnique({ where: { id: value }, select: { id: true } }).catch(() => null),
      ]);
      if (js && !isBanned(js)) return { type: 'job_seeker', id: js.id };
      if (bz) return { type: 'business', id: bz.id };
      if (rf) return { type: 'referral', id: rf.id };
    }
    throw new NotFoundException(`No one found for '${ref}'`);
  }

  /** The one full profile opened from Home, follow-ups, search or an incoming call. */
  /** A matchmaker-lane agent reads no job seeker profile (owner decision 12 Dec 2026); businesses and partners stay open. */
  private async assertLaneMayRead(staffId: string, type: SubjectType): Promise<void> {
    if (type === 'job_seeker' && !seesJobSeekerLists(await callLaneOf(this.prisma, staffId))) throw new ForbiddenException('Job seekers are not part of the matchmaker lane');
  }

  async profile(user: JwtPayload, ref: string) {
    const { type, id } = await this.resolveRef(ref);
    await this.assertLaneMayRead(user.sub, type);
    const { ctx, items } = await this.queue(user.sub);
    const onList = items.find((i) => i.subjectType === type && i.subjectId === id) ?? null;
    const available = await this.attendance.isAvailable(user.sub);
    const history = await this.history(user.sub, type, id);
    const blocked = (await liveBlocks(this.prisma, [{ subjectType: type, subjectId: id }])).get(`${type}:${id}`);
    const contactBlocks = blocked ? [...blocked] : [];
    const base = {
      onList,
      history,
      contactBlocks,
      canCallNow: available && !contactBlocks.includes('do_not_call'),
      attendanceAvailable: available,
    };
    if (type === 'job_seeker') return { type, ...base, ...(await this.seekerProfile(id, ctx)) };
    if (type === 'business') return { type, ...base, ...(await this.businessProfile(id, user)) };
    return { type, ...base, ...(await this.referralProfile(id)) };
  }

  /**
   * Owner, 18 Dec 2026: "like how the Registration status is shown in CEO, same in Agent console." The
   * same step-by-step status as the CEO's profile (CeoJobSeekersService / CeoBusinessesService
   * .registrationStatus), for any record the call agent may open here (the profile's own rules: every
   * job seeker unless he is in the matchmaker lane, every business). No amount anywhere. What call agents
   * never saw stays out: the ID's last 4 digits and the name match; for a business the agent does not
   * hold (M2), the signer's name and the proofs and reasons of the automatic check.
   */
  async registrationStatus(user: JwtPayload, ref: string) {
    const { type, id } = await this.resolveRef(ref);
    await this.assertLaneMayRead(user.sub, type);
    const now = this.clock.now();
    if (type === 'job_seeker') {
      const s = await this.seekerRecords.registrationStatus(id, now);
      const idCheck = s.registration.idCheck;
      return {
        type,
        ...s,
        registration: { ...s.registration, idCheck: idCheck && 'last4' in idCheck ? { method: idCheck.method, last4: null, adult: idCheck.adult, at: idCheck.at } : idCheck },
      };
    }
    if (type === 'business') {
      const [b, owners] = await Promise.all([
        this.businessRecords.registrationStatus(id, now),
        this.prisma.business.findUniqueOrThrow({ where: { id }, select: { id: true, accountAgentId: true, leadCreatedByStaffId: true } }),
      ]);
      if (agentSeesFullBusiness(owners, await agentViewerFor(this.prisma, user.sub, user.role))) return { type, ...b, detailsLimited: false };
      return {
        type,
        ...b,
        detailsLimited: true,
        agreement: b.agreement ? { ...b.agreement, signedName: null, signedRole: null } : null,
        verification: {
          household: b.verification.household,
          runsFromHome: b.verification.runsFromHome,
          autoCheck: b.verification.autoCheck
            ? { status: b.verification.autoCheck.status, checkedAt: b.verification.autoCheck.checkedAt, verifiedAutomatically: b.verification.autoCheck.verifiedAutomatically, distanceMeters: null, reasons: [], failed: [] }
            : null,
          proofs: [],
          mapsPlaceName: null,
          otherLicences: [],
        },
      };
    }
    throw new NotFoundException('A referral partner has no registration status here');
  }

  private async seekerProfile(id: string, ctx: QueueContext) {
    const s = await this.prisma.jobSeeker.findUniqueOrThrow({
      where: { id },
      include: {
        trades: true,
        languages: true,
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1 },
        hits: { where: { supersededAt: null, reversedAt: null }, select: { id: true } },
        registeredBy: { select: { name: true } },
      },
    });
    const policy = await this.pricing.current();
    const [consents, refund, interviews, followUp, terms] = await Promise.all([
      this.consentMap([s.id]),
      this.refundInfo([s as unknown as SeekerSummary], ctx),
      this.prisma.interview.findMany({
        where: { jobSeekerId: s.id },
        orderBy: { createdAt: 'desc' },
        include: {
          business: { select: { id: true, name: true } },
          vacancy: { select: { tradeSkill: true, roleTitle: true } },
          placement: { select: { paidAt: true, status: true } },
          rescheduledTo: { select: { slotStartsAt: true } },
        },
      }),
      this.prisma.followUpTask.findFirst({
        where: { subjectType: 'job_seeker', subjectId: s.id, status: 'pending' },
        orderBy: { dueAt: 'asc' },
      }),
      // An older terms version blocks bookings and offers until he accepts the new one (RECONSENT_REQUIRED).
      this.legal.status('job_seeker', s.id),
    ]);
    const given = consents.get(s.id) ?? new Set<string>();
    const consentCount = REQUIRED_CONSENTS.filter((p) => given.has(p)).length;
    const idv = s.identityVerifications[0];
    const r = refund.get(s.id);
    const minute = istMinuteOfDay(ctx.now);
    const regSteps = {
      consent: consentCount === REQUIRED_CONSENTS.length,
      selfie: Boolean(s.photoStoragePath),
      idCheck: idv?.status === 'verified',
      payment: Boolean(s.paymentReceivedAt),
    };
    const liveOffer = interviews.find((i) => i.status === 'offered');
    return {
      id: s.id,
      code: s.code,
      name: s.name,
      maskedPhone: shownNumber(s.phone),
      status: s.status,
      trades: s.trades
        .sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary))
        .map((t) => ({ trade: t.trade, typedAs: t.typedAs ?? null, years: t.yearsExperience, primary: t.isPrimary })),
      languages: s.languages.filter((l) => l.speaks).map((l) => l.language),
      salary: { minPaise: s.minSalary, maxPaise: s.maxSalary, period: s.salaryPeriod ?? 'monthly', warning: payWarning(s.minSalary, s.maxSalary, s.salaryPeriod) },
      locality: s.locality,
      travelDistanceKm: s.travelDistanceKm,
      shiftPreference: s.shiftPreference,
      availableFrom: s.availableFrom?.toISOString() ?? null,
      // Owner, 19 Dec 2026: "show every single thing of a job seeker that we are taking". Everything his profile holds,
      // except what has its own place (phone, consent, ID check, payment). Salaries are job details, as everywhere.
      about: {
        dateOfBirth: s.dateOfBirth?.toISOString() ?? null,
        // On the IST calendar day, as everywhere else (review on #495).
        age: s.dateOfBirth ? candidateAge(s.dateOfBirth, ctx.now) : null,
        gender: s.gender,
        whatsappNumber: s.whatsappPhone && s.whatsappPhone !== s.phone ? shownNumber(s.whatsappPhone) : null,
        city: s.city,
        pincode: s.pincode,
        preferredLocalities: s.preferredLocalities,
        willingToRelocate: s.willingToRelocate,
        needsAccommodation: s.needsAccommodation,
        jobType: s.jobType,
        lookingSince: s.lookingSince?.toISOString() ?? null,
        currentlyWorking: s.currentlyWorking,
        lastEmployer: s.lastEmployer,
        lastRole: s.lastRole,
        lastSalaryPaise: s.lastSalaryPaise,
        currentSalaryPaise: s.currentSalaryPaise,
        educationLevel: s.educationLevel,
        qualification: s.qualification,
        keySkills: s.keySkills,
        certificates: s.certificates,
        drivingLicenceType: s.drivingLicenceType,
        ownVehicle: s.ownVehicle,
        hasSmartphone: s.hasSmartphone,
        heardFrom: s.heardFrom,
      },
      bestTime: { start: s.preferredCallWindowStart, end: s.preferredCallWindowEnd },
      withinBestTimeNow: withinClock(minute, s.preferredCallWindowStart, s.preferredCallWindowEnd),
      registeredBy: s.registeredBy?.name ?? null,
      registeredAt: s.createdAt.toISOString(),
      // Money involved (he has paid): agents can't edit; a Team Lead corrects.
      editLocked: Boolean(s.paymentReceivedAt),
      glance: {
        consentsGiven: consentCount,
        consentsRequired: REQUIRED_CONSENTS.length,
        callRecordingConsent: given.has('call_recording'),
        // Any row for the recording question, given or not: the rule CallService.place uses.
        callRecordingAnswered: (await this.prisma.consent.count({ where: { subjectType: 'job_seeker', subjectId: s.id, purpose: 'call_recording' } })) > 0,
        paid: Boolean(s.paymentReceivedAt),
        /** Rev 211: paid, waiting for the ID check — not active, the 30 days have not started. */
        paidWaitingForId: s.status === PAID_WAITING_ID,
        guaranteeDay: r?.day ?? null,
        guaranteeDays: ctx.guaranteeDays,
        daysLeft: r?.daysLeft ?? null,
        priority: r?.priority ?? false,
        aadhaar: idv?.status ?? 'not_started',
        hits: s.hits.length,
        maxHits: policy.maxHits,
      },
      registration: { steps: regSteps, done: Object.values(regSteps).filter(Boolean).length, total: 4 },
      // 4 Dec 2026 (design §3): "Aadhaar partly verified · waiting for Team Lead", why, and what to tell him.
      partlyVerified: idv?.status === 'pending' ? await staffPartlyVerifiedOf(this.prisma, s) : null,
      terms: { currentVersion: terms.currentVersion, acceptedVersion: terms.acceptedVersion, needsReconsent: terms.needsReconsent },
      liveOffer: liveOffer
        ? { interviewId: liveOffer.id, replyDueAt: liveOffer.replyDueAt.toISOString(), trade: liveOffer.vacancy.tradeSkill }
        : null,
      followUpDue: followUp
        ? { id: followUp.id, kind: followUp.kind, dueAt: followUp.dueAt.toISOString() }
        : null,
      introductions: interviews.map((i) => ({
        interviewId: i.id,
        businessId: i.business.id,
        businessName: i.business.name,
        trade: i.vacancy.roleTitle ?? i.vacancy.tradeSkill,
        slotStartsAt: i.slotStartsAt.toISOString(),
        offerSentAt: i.offerSentAt.toISOString(),
        status: i.status,
        result: i.result,
        feePaid: Boolean(i.placement?.paidAt),
        // 4 Dec 2026: "Change time" / "Cancel" on the card (the server checks again on the write).
        canChange: canChange(i, ctx.now),
        slotEndsAt: i.slotEndsAt.toISOString(),
        interviewType: i.interviewType,
        rescheduleCount: i.rescheduleCount,
        rescheduledTo: i.rescheduledTo?.slotStartsAt.toISOString() ?? null,
        cancelReason: i.cancelReason,
        needsNewTime: Boolean(i.needsNewTimeAt),
      })),
    };
  }

  private async businessProfile(id: string, user: JwtPayload) {
    const found = await this.prisma.business.findUniqueOrThrow({
      where: { id },
      include: {
        // 18 Dec 2026 (owner): open ones and the ones still waiting for the owner or the check (each with its status).
        vacancies: { where: { status: { in: LIVE_VACANCY_STATUSES } }, orderBy: { createdAt: 'asc' }, select: { id: true, code: true, tradeSkill: true, headcount: true, roleTitle: true, status: true } },
      },
    });
    // M2: an agent sees the owner's name and registration details only of businesses they hold.
    const b = businessForViewer(found, await agentViewerFor(this.prisma, user.sub, user.role));
    const agent = b.accountAgentId
      ? await this.prisma.staff.findUnique({ where: { id: b.accountAgentId }, select: { name: true } })
      : null;
    return {
      id: b.id,
      code: b.code,
      name: b.name,
      maskedPhone: shownNumber(b.phone),
      businessType: b.businessType,
      businessTypeOther: b.businessTypeOther ?? null,
      locality: b.locality,
      contactName: b.additionalContactName ?? b.ownerName,
      contactRole: b.contactRole,
      detailsLimited: b.detailsLimited ?? false,
      verificationStatus: b.verificationStatus,
      accountAgent: agent?.name ?? null,
      openVacancies: b.vacancies,
    };
  }

  private async referralProfile(id: string) {
    const r = await this.prisma.referral.findUniqueOrThrow({
      where: { id },
      include: { jobSeekers: { select: { id: true, status: true } } },
    });
    return {
      id: r.id,
      code: r.code,
      name: r.name,
      maskedPhone: shownNumber(r.phone),
      partnerType: r.type,
      occupation: r.individualRole ?? r.partnerBusinessType,
      locality: r.locality,
      referred: r.jobSeekers.length,
      joined: r.jobSeekers.filter((j) => j.status === 'placed').length,
    };
  }

  /** Calls, messages, interviews and payments for one person, newest first. */
  private async history(staffId: string, type: SubjectType, id: string) {
    const [calls, messages, interviews, payments, seeker, linkAfterId] = await Promise.all([
      this.prisma.callRecord.findMany({
        where: { subjectType: type, subjectId: id },
        orderBy: { createdAt: 'desc' },
        take: 30,
        select: {
          id: true,
          staffId: true,
          direction: true,
          answered: true,
          providerStatus: true,
          durationSec: true,
          createdAt: true,
          startedAt: true,
          agentOutcome: true,
          agentOutcomeReason: true,
          staff: { select: { name: true } },
        },
      }),
      this.prisma.messageLog.findMany({
        where: { subjectType: type, subjectId: id },
        orderBy: { createdAt: 'desc' },
        take: 20,
        select: { id: true, channel: true, template: true, status: true, createdAt: true, sentAt: true },
      }),
      type === 'job_seeker'
        ? this.prisma.interview.findMany({
            where: { jobSeekerId: id },
            select: { id: true, status: true, result: true, offerSentAt: true, slotStartsAt: true, shopCheckAsked: true, shopCheckAnswer: true, resultRequestSentAt: true, resultRecordedAt: true, business: { select: { name: true } } },
          })
        : Promise.resolve([]),
      type === 'job_seeker'
        ? this.prisma.payment.findMany({
            where: { jobSeekerId: id, type: { in: ['activation', 'reactivation'] }, status: { in: ['succeeded', 'completed'] } },
            select: { id: true, confirmedAt: true, createdAt: true, amount: true },
          })
        : Promise.resolve([]),
      type === 'job_seeker'
        ? this.prisma.jobSeeker.findUnique({ where: { id }, select: { createdAt: true, registeredBy: { select: { name: true } } } })
        : Promise.resolve(null),
      // 22 Nov: the payment link sent by itself after another ID was approved (or why it was not).
      type === 'job_seeker'
        ? this.prisma.statusHistory.findMany({
            // Rev 211: also "paid, waiting for ID" and "30 days started" (codes only).
            where: { subjectType: 'job_seeker', subjectId: id, OR: [{ reason: { startsWith: 'payment_link_after_id_approval:' } }, { reason: { in: [PAID_WAITING_ID_REASON, GUARANTEE_STARTED_REASON] } }] },
            orderBy: { changedAt: 'desc' },
            take: 8,
            select: { reason: true, changedAt: true },
          })
        : Promise.resolve([]),
    ]);
    const rows: HistoryRow[] = [
      ...calls.map((c) => ({
        kind: 'call',
        at: (c.startedAt ?? c.createdAt).toISOString(),
        direction: c.direction,
        answered: c.answered,
        status: c.providerStatus,
        durationSec: c.durationSec,
        by: c.staffId === staffId ? 'you' : c.staff?.name ?? null,
        outcome: c.agentOutcome,
        // Notes are shown only to the agent who wrote them.
        note: c.staffId === staffId ? c.agentOutcomeReason : null,
      })),
      ...messages.map((m) => ({ kind: 'message', at: (m.sentAt ?? m.createdAt).toISOString(), channel: m.channel, template: m.template, status: m.status })),
      ...interviews.flatMap((i) => [
        {
          kind: 'offer', at: i.offerSentAt.toISOString(), businessName: i.business.name, status: i.status, result: i.result, slotStartsAt: i.slotStartsAt.toISOString(),
          // 25 Nov (rev 211, B6): the agent records "Was the shop real…?" from the call or his WhatsApp.
          interviewId: i.id, shopCheckPending: i.shopCheckAsked && !i.shopCheckAnswer, shopCheckAnswer: i.shopCheckAnswer,
          // 4 Dec 2026: "Resend the result link to the owner" once the slot ended with no result yet.
          resultLinkResendable: i.status === 'confirmed' && !!i.resultRequestSentAt && !i.resultRecordedAt && !i.result,
        },
      ]),
      ...payments.map((p) => ({ kind: 'payment_confirmed', at: (p.confirmedAt ?? p.createdAt).toISOString(), feePaise: p.amount })),
      ...(seeker ? [{ kind: 'registered', at: seeker.createdAt.toISOString(), by: seeker.registeredBy?.name ?? null }] : []),
      ...linkAfterId.map((h) => {
        if (h.reason === PAID_WAITING_ID_REASON) return { kind: 'paid_waiting_id', at: h.changedAt.toISOString() };
        if (h.reason === GUARANTEE_STARTED_REASON) return { kind: 'guarantee_started', at: h.changedAt.toISOString() };
        const [, outcome, why] = (h.reason ?? '').split(':');
        return { kind: 'payment_link_after_id', at: h.changedAt.toISOString(), sent: outcome === 'sent', reason: why ?? null };
      }),
    ];
    return rows.sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 40);
  }

  async jobs(ref: string, page: number, vacancyId?: string, user?: JwtPayload) {
    const { type, id } = await this.resolveRef(ref);
    if (user) await this.assertLaneMayRead(user.sub, type);
    if (type !== 'job_seeker') throw new NotFoundException('Matching jobs are only for job seekers');
    return this.matching.jobsForSeeker(id, { page, vacancyId });
  }

  // ---------------------------------------------------------------- on call

  /** The on-call screen: the call's state from the calling system, and what was done automatically. */
  async call(user: JwtPayload, callRecordId: string) {
    const call = await this.prisma.callRecord.findUnique({ where: { id: callRecordId } });
    if (!call) throw new NotFoundException('Call not found');
    if (call.staffId !== user.sub) throw new ForbiddenException('This is not your call');
    const ctx = await this.context();
    const final = (FINAL_CALL_STATUSES as readonly string[]).includes(call.providerStatus);
    let noAnswer: Record<string, unknown> | null = null;
    if (final && !call.answered) {
      const [whatsapp, retry, followUp, missedToday] = await Promise.all([
        call.subjectType === 'job_seeker'
          ? this.prisma.messageLog.findFirst({
              where: { subjectType: 'job_seeker', subjectId: call.subjectId!, template: 'call_attempt_notice', channel: 'whatsapp', createdAt: { gte: ctx.todayStart } },
              orderBy: { createdAt: 'desc' },
              select: { status: true, sentAt: true, createdAt: true },
            })
          : Promise.resolve(null),
        this.prisma.callTask.findFirst({ where: { sourceCallRecordId: call.id, kind: 'retry' }, select: { dueAt: true, status: true } }),
        call.relatedType === 'follow_up_task' && call.relatedId
          ? this.prisma.followUpTask.findUnique({ where: { id: call.relatedId }, select: { dueAt: true } })
          : Promise.resolve(null),
        call.subjectType === 'job_seeker'
          ? this.prisma.contactAttempt.findMany({
              where: { jobSeekerId: call.subjectId!, channel: 'call', outcome: 'no_pickup', attemptedAt: { gte: ctx.todayStart } },
              select: { timeOfDay: true },
            })
          : Promise.resolve([] as Array<{ timeOfDay: string | null }>),
      ]);
      noAnswer = {
        endedAt: (call.endedAt ?? call.createdAt).toISOString(),
        whatsapp: whatsapp ? { status: whatsapp.status, at: (whatsapp.sentAt ?? whatsapp.createdAt).toISOString() } : null,
        nextTryAt: retry?.dueAt.toISOString() ?? followUp?.dueAt.toISOString() ?? null,
        // AM and PM calls unanswered plus a WhatsApp, all on one day, is one hit (Master Guide, Hits):
        // two missed calls in the same half of the day are not, so the screen says which halves missed.
        missedToday: missedToday.length,
        missedMorning: missedToday.some((a) => a.timeOfDay === 'am'),
        missedEvening: missedToday.some((a) => a.timeOfDay === 'pm'),
        missedForHit: 2,
      };
    }
    let next: { name: string; subjectId: string } | null = null;
    if (final) {
      const { items } = await this.queue(user.sub);
      const candidate = pickNext(items, new Set(call.subjectId ? [call.subjectId] : []));
      next = candidate ? { name: candidate.name, subjectId: candidate.subjectId } : null;
    }
    return {
      id: call.id,
      code: call.code,
      subjectType: call.subjectType,
      subjectId: call.subjectId,
      purpose: call.purpose,
      relatedType: call.relatedType,
      relatedId: call.relatedId,
      status: call.providerStatus,
      answered: call.answered,
      final,
      startedAt: call.startedAt?.toISOString() ?? null,
      answeredAt: call.answeredAt?.toISOString() ?? null,
      endedAt: call.endedAt?.toISOString() ?? null,
      durationSec: call.durationSec,
      recorded: call.announcementPlayed,
      direction: call.direction,
      agentOutcome: call.agentOutcome,
      noAnswer,
      next,
      // Call test mode (call-test-mode.ts): the screen offers "Pretend they answered…".
      testMode: callTestModeEnabled(),
    };
  }

  // ---------------------------------------------------------------- follow-ups

  async followUps(user: JwtPayload) {
    const ctx = await this.context();
    const lane = await callLaneOf(this.prisma, user.sub);
    const tasks = await this.prisma.followUpTask.findMany({
      where: {
        assignedStaffId: user.sub,
        ...(lane === CALL_LANE_SUPPLY ? { kind: { notIn: [...SUPPLY_HIDDEN_FOLLOW_UP_KINDS] } } : {}),
        ...(lane === CALL_LANE_MATCHMAKER ? { kind: { in: [...MATCHMAKER_FOLLOW_UP_KINDS] } } : {}),
        OR: [{ status: 'pending' }, { status: 'done', completedAt: { gte: ctx.todayStart } }],
      },
      orderBy: { dueAt: 'asc' },
      take: 200,
    });
    const subjects = await this.loadSubjects(tasks.map((t) => ({ type: t.subjectType as SubjectType, id: t.subjectId })));
    const names = await this.relatedBusinessNames(tasks);
    return {
      now: ctx.now.toISOString(),
      rows: tasks.map((t) => {
        const s = subjects.get(`${t.subjectType}:${t.subjectId}`);
        return {
          id: t.id,
          code: t.code,
          kind: t.kind,
          status: t.status,
          answer: t.answer,
          subjectType: t.subjectType,
          subjectId: t.subjectId,
          personCode: s?.code ?? null,
          name: s?.name ?? '',
          maskedPhone: s?.phone ? shownNumber(s.phone) : null,
          businessName: t.relatedId ? names.get(t.relatedId) ?? null : null,
          dueAt: t.dueAt.toISOString(),
          missed: t.status === 'pending' && t.dueAt < ctx.todayStart,
          call: { purpose: FOLLOW_UP_PURPOSE[t.kind] ?? 'follow_up', relatedType: 'follow_up_task', relatedId: t.id },
        };
      }),
    };
  }

  private async relatedBusinessNames(tasks: Array<{ relatedType: string | null; relatedId: string | null }>) {
    const ids = (type: string) => tasks.filter((t) => t.relatedType === type && t.relatedId).map((t) => t.relatedId!);
    const [interviews, placements, claims, vacancies] = await Promise.all([
      ids('interview').length ? this.prisma.interview.findMany({ where: { id: { in: ids('interview') } }, select: { id: true, business: { select: { name: true } } } }) : Promise.resolve([]),
      ids('placement').length ? this.prisma.placement.findMany({ where: { id: { in: ids('placement') } }, select: { id: true, business: { select: { name: true } } } }) : Promise.resolve([]),
      ids('replacement_claim').length
        ? this.prisma.replacementClaim.findMany({ where: { id: { in: ids('replacement_claim') } }, select: { id: true, placement: { select: { business: { select: { name: true } } } } } })
        : Promise.resolve([]),
      ids('vacancy').length ? this.prisma.vacancy.findMany({ where: { id: { in: ids('vacancy') } }, select: { id: true, business: { select: { name: true } } } }) : Promise.resolve([]),
    ]);
    return new Map<string, string>([
      ...interviews.map((i) => [i.id, i.business.name] as [string, string]),
      ...placements.map((p) => [p.id, p.business.name] as [string, string]),
      ...claims.map((c) => [c.id, c.placement.business.name] as [string, string]),
      ...vacancies.map((v) => [v.id, v.business.name] as [string, string]),
    ]);
  }

  async followUp(user: JwtPayload, id: string) {
    const task = await this.prisma.followUpTask.findUnique({ where: { id } });
    if (!task) throw new NotFoundException('Follow-up not found');
    if (task.assignedStaffId !== user.sub) throw new ForbiddenException('This follow-up is not on your list');
    if (isMatchmakerChaseKind(task.kind) && !mayUseMatchmakerLists(await callLaneOf(this.prisma, user.sub))) throw new ForbiddenException('This follow-up is not on your list');
    if (!isMatchmakerChaseKind(task.kind) && (await callLaneOf(this.prisma, user.sub)) === CALL_LANE_MATCHMAKER) throw new ForbiddenException('This follow-up is not on your list');
    const subjects = await this.loadSubjects([{ type: task.subjectType as SubjectType, id: task.subjectId }]);
    const s = subjects.get(`${task.subjectType}:${task.subjectId}`);
    const names = await this.relatedBusinessNames([task]);
    let introduced: Array<Record<string, unknown>> = [];
    if (task.subjectType === 'job_seeker') {
      const intros = await this.prisma.candidateIntroduction.findMany({
        where: { jobSeekerId: task.subjectId },
        select: { businessId: true, shownAt: true, business: { select: { id: true, name: true } } },
        orderBy: { shownAt: 'asc' },
      });
      const byBusiness = new Map<string, { id: string; name: string; introducedAt: Date }>();
      for (const i of intros) if (!byBusiness.has(i.businessId)) byBusiness.set(i.businessId, { id: i.business.id, name: i.business.name, introducedAt: i.shownAt });
      const interviews = await this.prisma.interview.findMany({
        where: { jobSeekerId: task.subjectId },
        select: { businessId: true, result: true, resultRecordedAt: true, slotStartsAt: true, business: { select: { id: true, name: true } }, placement: { select: { paidAt: true } } },
        orderBy: { createdAt: 'desc' },
      });
      for (const i of interviews) if (!byBusiness.has(i.businessId)) byBusiness.set(i.businessId, { id: i.business.id, name: i.business.name, introducedAt: i.slotStartsAt });
      introduced = [...byBusiness.values()].map((b) => {
        const last = interviews.find((i) => i.businessId === b.id);
        return {
          businessId: b.id,
          name: b.name,
          introducedAt: b.introducedAt.toISOString(),
          result: last?.result ?? null,
          resultAt: last?.resultRecordedAt?.toISOString() ?? null,
          feePaid: interviews.some((i) => i.businessId === b.id && i.placement?.paidAt),
        };
      });
    }
    return {
      id: task.id,
      code: task.code,
      kind: task.kind,
      status: task.status,
      dueAt: task.dueAt.toISOString(),
      subjectType: task.subjectType,
      subjectId: task.subjectId,
      personCode: s?.code ?? null,
      name: s?.name ?? '',
      maskedPhone: s?.phone ? shownNumber(s.phone) : null,
      businessName: task.relatedId ? names.get(task.relatedId) ?? null : null,
      call: { purpose: FOLLOW_UP_PURPOSE[task.kind] ?? 'follow_up', relatedType: 'follow_up_task', relatedId: task.id },
      introducedBusinesses: introduced,
      // 4 Dec 2026: a time-change request — the interview to change (Change time / Cancel close the task) and the request's words.
      interviewId: task.kind === 'interview_time_change' && task.relatedType === 'interview' ? task.relatedId : null,
      // A "both said Interested" task carries its vacancy code and trade.
      note: ['interview_time_change', 'mutual_interest', 'app_shop_check'].includes(task.kind) ? task.notes : null,
    };
  }

  // ---------------------------------------------------------------- incoming

  /** CA17 / CA17b: who is calling, before the agent says hello. */
  async incoming(user: JwtPayload, callbackTaskId: string) {
    const task = await this.prisma.callbackTask.findUnique({ where: { id: callbackTaskId } });
    if (!task) throw new NotFoundException('Incoming call not found');
    if (task.assignedToStaffId !== user.sub) throw new ForbiddenException('This call did not ring you');
    const caller = await this.router.identify(task.phone);
    const base = {
      callbackTaskId: task.id,
      status: task.status,
      ringingSince: task.createdAt.toISOString(),
      maskedPhone: shownNumber(task.phone),
      // Owner decision, 17 Dec 2026: the agent the call was handed to sees the caller's full number on this card
      // (the answer passes the masking through CALLER_NUMBER_ANSWER on the route) and can call back. Audited below.
      phone: shownNumber(task.phone),
      known: Boolean(caller),
    };
    // Fail closed: the number is never shown unless its showing is recorded.
    if (!this.audit) throw new ServiceUnavailableException('The call card could not be opened. Try again.');
    await this.audit.log({
      actorId: user.sub, action: 'pii.full_phone_viewed', entityType: 'CallbackTask', entityCode: task.id,
      after: { last4: tenDigits(task.phone).slice(-4), screen: 'incoming_call_card' },
      reason: 'Caller number shown to the agent the call was handed to (owner decision, 17 Dec 2026)',
    });
    if (!caller || caller.banned) return { ...base, caller: null, known: false };
    const ctx = await this.context();
    const lastCall = await this.prisma.callRecord.findFirst({
      where: { subjectType: caller.type, subjectId: caller.id, OR: [{ answered: true }, { agentOutcome: { not: null } }] },
      orderBy: { createdAt: 'desc' },
      select: { createdAt: true, staffId: true, agentOutcome: true, agentOutcomeReason: true, staff: { select: { name: true } } },
    });
    let standing: Record<string, unknown> = {};
    let likelyAbout = 'general';
    if (caller.type === 'job_seeker') {
      const seeker = (await this.loadSeekers([caller.id])).get(caller.id)!;
      const refund = (await this.refundInfo([seeker], ctx)).get(seeker.id);
      const offer = await this.prisma.interview.findFirst({
        where: { jobSeekerId: seeker.id, status: { in: ['offered', 'confirmed'] } },
        select: { status: true },
      });
      standing = {
        status: seeker.status,
        guaranteeDay: refund?.day ?? null,
        guaranteeDays: ctx.guaranteeDays,
        hasOffer: Boolean(offer),
        trade: primaryTrade(seeker.trades),
      };
      if (STUCK_STATUSES.includes(seeker.status) || seeker.status === PAID_WAITING_ID) likelyAbout = 'registration';
      else if (offer) likelyAbout = 'offer';
      else if (seeker.status === 'placed') likelyAbout = 'job';
      else if (seeker.paymentReceivedAt) likelyAbout = 'job_search_refund';
    } else if (caller.type === 'business') {
      likelyAbout = 'staff_vacancy';
    } else {
      likelyAbout = 'referral';
    }
    return {
      ...base,
      caller: { type: caller.type, id: caller.id, code: caller.code, name: caller.name },
      standing,
      likelyAbout,
      lastContact: lastCall
        ? {
            at: lastCall.createdAt.toISOString(),
            by: lastCall.staffId === user.sub ? 'you' : lastCall.staff?.name ?? null,
            outcome: lastCall.agentOutcome,
            note: lastCall.staffId === user.sub ? lastCall.agentOutcomeReason : null,
          }
        : null,
    };
  }

  // ---------------------------------------------------------------- targets

  async targets(user: JwtPayload) {
    const [month, board] = await Promise.all([this.monthTargets(user), this.leaderboard.getLeaderboard({}, user, this.clock.now())]);
    return {
      ...month,
      leaderboard: board.leaderboard.slice(0, 10).map((row) => ({
        position: row.position,
        name: row.name,
        staffCode: row.staffCode,
        placementsClosed: row.placementsClosed,
        isMe: row.staffId === user.sub,
      })),
    };
  }
}

export interface StuckRow {
  jobSeekerId: string;
  code: string;
  name: string;
  maskedPhone: string;
  trade: string | null;
  step: string;
  failures: number;
  linkLive: boolean;
  waitingForTeamLead: boolean;
  since: string;
}

export interface NewCallerRow {
  callbackTaskId: string;
  callbackTaskIds: string[];
  count: number;
  maskedPhone: string;
  firstCalledAt: string;
  lastCalledAt: string;
  /** He has already rung them back at least once. */
  tried?: boolean;
}

interface DayNumbers {
  callsAnswered: number;
  callsDialled: number;
  callsReceived: number;
  callsMissed: number;
  talkSeconds: number;
  registrations: number;
  interviewsBooked: number;
}

type HistoryRow = Record<string, unknown> & { kind: string; at: string };

function emptyNumbers(): DayNumbers {
  return { callsAnswered: 0, callsDialled: 0, callsReceived: 0, callsMissed: 0, talkSeconds: 0, registrations: 0, interviewsBooked: 0 };
}
