import { HttpStatus, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CustomerAuthClock } from '../../common/customer-auth/customer-auth.clock';
import { CustomerScopeService, ScopedProfile } from '../../common/customer-auth/customer-scope.service';
import { CUSTOMER_ERROR_CODES, CustomerApiError } from '../../common/customer-auth/customer-auth.errors';
import { PricingService } from '../pricing/pricing.service';
import { ACCEPT_CLAIM_REASONS, REJECT_CLAIM_REASONS } from '../placement/claim-reasons';
import { addDays, istDayOf } from '../placement/claim-dates';
import { refileRule } from '../placement/claim-refile';
import { workerLeftReportsOpen } from '../../common/customer-auth/customer-app.constants';
import { firstName } from '../customer-account/customer-account.service';
import { customerClaimView } from './customer-claim-state';

type Body = Record<string, unknown>;

/** The same reasons the staff "Report worker left" form offers (placement/worker-left.service.ts). */
export const WORKER_LEFT_COVERED_REASONS = ACCEPT_CLAIM_REASONS.filter((r) => r !== 'never_joined');
export const WORKER_LEFT_NOT_COVERED_REASONS = [...REJECT_CLAIM_REASONS];
const NEVER_JOINED_REASONS = ['never_joined'] as const;
/** Placements a business can tell us about: working now, or selected and paid but never came (D2). */
const REPORTABLE_STATUSES = ['active', 'confirmed'];
const NOTE_MAX = 200;
/** How many earlier reports Home shows. */
const RECENT_REPORTS = 10;

/** no_guarantee (4 Dec 2026): a ₹499 first hire ("starter") has no replacement, so nothing to report. */
export type WorkerState = 'can_report' | 'reported' | 'claim_open' | 'not_again' | 'guarantee_over' | 'not_started' | 'no_guarantee';

/** Whole IST days from one YYYY-MM-DD to another. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** A placement's status as the business reads it ("My staff"). */
export type StaffState = 'fee_due' | 'joining_soon' | 'working' | 'left' | 'replaced' | 'completed' | 'other';
export function staffState(status: string, joinedDate: Date | null): StaffState {
  if (status === 'awaiting_payment') return 'fee_due';
  if (status === 'confirmed') return joinedDate ? 'working' : 'joining_soon';
  if (status === 'active') return 'working';
  if (status === 'dropped_out') return 'left';
  if (status === 'replaced') return 'replaced';
  if (status === 'completed' || status.startsWith('guarantee')) return 'completed';
  return 'other';
}

function validation(message: string, field: string): CustomerApiError {
  return new CustomerApiError(HttpStatus.BAD_REQUEST, CUSTOMER_ERROR_CODES.VALIDATION, message, { field });
}

function notAllowed(message: string, reason: string): CustomerApiError {
  return new CustomerApiError(HttpStatus.CONFLICT, CUSTOMER_ERROR_CODES.NOT_ALLOWED, message, { reason });
}

interface PlacementRow {
  id: string;
  code: string;
  status: string;
  joinedDate: Date | null;
  joiningDate: Date | null;
  rootPlacementId: string | null;
  firstHirePlan?: string | null;
  vacancy: { tradeSkill: string; branchId: string | null };
  jobSeeker: { name: string | null };
  replacementClaims: {
    code: string;
    workerLeftOn: Date;
    reportedAt: Date;
    decision: string | null;
    decisionReason: string | null;
    rejectionCode: string | null;
    decidedByStaffId: string | null;
    overruledByStaffId: string | null;
  }[];
}

/**
 * "A worker left" in the app (Master Guide, customer app 14 Nov: a business
 * may report a worker leaving in the app; claims still go to the Team Lead).
 *
 * This is a report, not the replacement claim. The claim needs an answered,
 * recorded call with the owner and is filed by staff
 * (PlacementService.reportClaim), so the report makes a "Call me back"
 * request at once and the call team takes it from there. The report keeps the
 * moment the business told Laboura.
 *
 * Only the caller's own business (a branch profile: only its branch's
 * workers). A worker shows by first name, trade and placement code, and only
 * once the fee is paid (active or confirmed). Never a phone number or money.
 */
@Injectable()
export class CustomerWorkersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: CustomerAuthClock,
    private readonly scope: CustomerScopeService,
    private readonly pricing: PricingService,
  ) {}

  private placementWhere(profile: ScopedProfile, extra: Prisma.PlacementWhereInput = {}): Prisma.PlacementWhereInput {
    return {
      businessId: profile.businessId!,
      status: { in: REPORTABLE_STATUSES },
      ...(profile.branchId ? { vacancy: { branchId: profile.branchId } } : {}),
      ...extra,
    };
  }

  private async placements(profile: ScopedProfile, extra: Prisma.PlacementWhereInput = {}): Promise<PlacementRow[]> {
    return this.prisma.placement.findMany({
      where: this.placementWhere(profile, extra),
      orderBy: [{ joinedDate: { sort: 'desc', nulls: 'last' } }, { joiningDate: { sort: 'desc', nulls: 'last' } }],
      take: 100,
      select: {
        id: true,
        code: true,
        status: true,
        joinedDate: true,
        joiningDate: true,
        rootPlacementId: true,
        firstHirePlan: true,
        vacancy: { select: { tradeSkill: true, branchId: true } },
        jobSeeker: { select: { name: true } },
        // Every claim, so both "one waits for the Team Lead" and the staff refile rule (claim-refile.ts) can be checked.
        replacementClaims: {
          select: { code: true, workerLeftOn: true, reportedAt: true, decision: true, decisionReason: true, rejectionCode: true, decidedByStaffId: true, overruledByStaffId: true },
          orderBy: { reportedAt: 'desc' },
          take: 20,
        },
      },
    });
  }

  /** The 60 days run from the first worker in the chain who joined (D2: a first candidate who never joined does not start it). */
  private async guaranteeStart(row: PlacementRow): Promise<Date | null> {
    const rootId = row.rootPlacementId ?? row.id;
    const root = row.rootPlacementId
      ? await this.prisma.placement.findUnique({ where: { id: row.rootPlacementId }, select: { joinedDate: true } })
      : { joinedDate: row.joinedDate };
    if (root?.joinedDate) return root.joinedDate;
    const first = await this.prisma.placement.findFirst({
      where: { rootPlacementId: rootId, joinedDate: { not: null } },
      orderBy: { joinedDate: 'asc' },
      select: { joinedDate: true },
    });
    return first?.joinedDate ?? null;
  }

  /** Dates and state for one placement, worked out the way the staff claim checks them. */
  private async describe(row: PlacementRow, openReports: Set<string>, windowDays: number, reportDays: number) {
    const today = istDayOf(this.clock.now())!;
    // 4 Dec 2026: the ₹499 first hire has no guarantee — no last day, no report (the staff claim is refused too).
    if (row.firstHirePlan === 'starter') {
      return { neverJoined: false, earliest: null, latest: today, guaranteeLastDay: null, state: 'no_guarantee' as WorkerState };
    }
    const neverJoined = row.status === 'confirmed' && !row.joinedDate && Boolean(row.joiningDate) && istDayOf(row.joiningDate!)! <= today;
    const start = await this.guaranteeStart(row);
    const startDay = start ? istDayOf(start) : null;
    const ownStart = row.joinedDate ?? (neverJoined ? row.joiningDate : start);
    const earliest = ownStart ? istDayOf(ownStart) : null;
    const lastDay = startDay ? addDays(startDay, windowDays) : null;
    const latest = lastDay && lastDay < today ? lastDay : today;
    // The call team files the claim as a call agent would; the staff refile rule decides whether it can be filed again.
    const refile = refileRule(row.replacementClaims, 'call_agent', today, reportDays);
    let state: WorkerState = 'can_report';
    if (openReports.has(row.id)) state = 'reported';
    else if (row.replacementClaims.some((c) => c.decision === null)) state = 'claim_open';
    else if (!refile.allowed) state = 'not_again';
    else if (row.status !== 'active' && !neverJoined) state = 'not_started';
    else if (!earliest) state = 'not_started';
    // Staff check the leaving day against the window, then the 7-day rule: a worker who left on the
    // last guarantee day can still be told about for 7 more days.
    else if (lastDay && today > addDays(lastDay, reportDays) && !neverJoined) state = 'guarantee_over';
    return { neverJoined, earliest, latest, guaranteeLastDay: lastDay, state };
  }

  /** GET /me/profiles/:profileId/workers — the workers this business can report on, and its recent reports. */
  async workers(accountId: string, profileId: string) {
    const profile = await this.scope.profile(accountId, profileId, 'business');
    const policy = await this.pricing.current();
    const rows = await this.placements(profile);
    const open = await this.prisma.customerWorkerLeftReport.findMany({
      where: { placementId: { in: rows.map((r) => r.id) }, status: 'open' },
      select: { placementId: true },
    });
    const openIds = new Set(open.map((r) => r.placementId));
    const workers = [];
    for (const row of rows) {
      const d = await this.describe(row, openIds, policy.replacementWindowDays, policy.claimReportDays);
      workers.push({
        placementId: row.id,
        placementCode: row.code,
        workerFirstName: firstName(row.jobSeeker.name),
        trade: row.vacancy.tradeSkill,
        joinedOn: row.joinedDate ? istDayOf(row.joinedDate) : null,
        joiningOn: row.joiningDate ? istDayOf(row.joiningDate) : null,
        neverJoined: d.neverJoined,
        guaranteeLastDay: d.guaranteeLastDay,
        leftOnEarliest: d.earliest,
        leftOnLatest: d.latest,
        state: d.state,
      });
    }
    const reports = await this.prisma.customerWorkerLeftReport.findMany({
      where: { businessId: profile.businessId!, ...(profile.branchId ? { branchId: profile.branchId } : {}) },
      orderBy: { createdAt: 'desc' },
      take: RECENT_REPORTS,
      select: { id: true, placementId: true, workerLeftOn: true, reason: true, status: true, claimId: true, createdAt: true },
    });
    const claimIds = reports.map((r) => r.claimId).filter((id): id is string => Boolean(id));
    const claims = claimIds.length
      ? await this.prisma.replacementClaim.findMany({ where: { id: { in: claimIds } }, select: { id: true, decision: true } })
      : [];
    const decisionOf = new Map(claims.map((c) => [c.id, c.decision]));
    const codes = await this.prisma.placement.findMany({
      where: { id: { in: reports.map((r) => r.placementId) }, businessId: profile.businessId! },
      select: { id: true, code: true, jobSeeker: { select: { name: true } } },
    });
    const codeOf = new Map(codes.map((p) => [p.id, p]));
    return {
      /** The report is switched on (CUSTOMER_WORKER_LEFT_REPORTS=on) once the office software uses it. */
      open: workerLeftReportsOpen(),
      reasons: {
        covered: [...WORKER_LEFT_COVERED_REASONS],
        notCovered: WORKER_LEFT_NOT_COVERED_REASONS,
        neverJoined: [...NEVER_JOINED_REASONS],
      },
      reportWithinDays: policy.claimReportDays,
      windowDays: policy.replacementWindowDays,
      workers,
      reports: reports.map((r) => ({
        id: r.id,
        placementCode: codeOf.get(r.placementId)?.code ?? null,
        workerFirstName: firstName(codeOf.get(r.placementId)?.jobSeeker.name ?? null),
        workerLeftOn: istDayOf(r.workerLeftOn),
        reason: r.reason,
        status: r.status,
        /** accepted / rejected once the Team Lead decided the claim filed from it; null while waiting. */
        claimDecision: r.claimId ? decisionOf.get(r.claimId) ?? null : null,
        reportedAt: r.createdAt,
      })),
    };
  }

  /**
   * POST /me/profiles/:profileId/workers/:placementId/left
   * Body: { workerLeftOn: "YYYY-MM-DD", reason, note? }
   * Saves the report and asks the call team to call (a "Call me back" with
   * topic worker_left, unless one is already open for this account).
   */
  /**
   * Customer app v3 "My staff" (owner, 6 Dec 2026): every person hired through Laboura for the
   * business (a branch profile: its branch's), newest first, with the 60-day guarantee as the
   * claim checks count it. First name and trade only, never a phone number; the agreed job salary
   * is shown (a job salary, not a fee). "Report left" follows the CUSTOMER_WORKER_LEFT_REPORTS switch
   * and the same rules as the workers list.
   */
  async staff(profile: ScopedProfile) {
    const policy = await this.pricing.current();
    const today = istDayOf(this.clock.now())!;
    const rows = await this.prisma.placement.findMany({
      where: {
        businessId: profile.businessId!,
        status: { notIn: ['cancelled'] },
        ...(profile.branchId ? { vacancy: { branchId: profile.branchId } } : {}),
      },
      orderBy: [{ createdAt: 'desc' }],
      take: 100,
      select: {
        id: true,
        code: true,
        status: true,
        joinedDate: true,
        joiningDate: true,
        rootPlacementId: true,
        replacementNumber: true,
        firstHirePlan: true,
        agreedSalary: true,
        guaranteeEndedReason: true,
        vacancy: { select: { code: true, tradeSkill: true, branchId: true } },
        jobSeeker: { select: { name: true } },
        replacementClaims: {
          select: {
            code: true, workerLeftOn: true, reportedAt: true, decision: true, decisionReason: true, rejectionCode: true, decidedByStaffId: true,
            overruledByStaffId: true, decisionDueAt: true, searchPausedAt: true, searchPausedSeconds: true,
          },
          orderBy: { reportedAt: 'desc' },
          take: 20,
        },
        replacementCandidates: { select: { status: true } },
      },
    });
    const open = await this.prisma.customerWorkerLeftReport.findMany({
      where: { placementId: { in: rows.map((r) => r.id) }, status: 'open' },
      select: { placementId: true, createdAt: true, claimId: true },
    });
    const openIds = new Set(open.map((r) => r.placementId));
    const claims = await this.claimFacts(profile.businessId!, rows);
    const reportsOpen = workerLeftReportsOpen();
    const staff = [];
    for (const row of rows) {
      const starter = row.firstHirePlan === 'starter';
      let guarantee: { plan: 'starter' | 'guarantee'; day: number | null; of: number; endsOn: string | null; replacementsLeft: number | null; ended: boolean } | null = null;
      let state: WorkerState | null = null;
      if (starter) {
        guarantee = { plan: 'starter', day: null, of: policy.replacementWindowDays, endsOn: null, replacementsLeft: null, ended: false };
      } else if (REPORTABLE_STATUSES.includes(row.status)) {
        const d = await this.describe(row, openIds, policy.replacementWindowDays, policy.claimReportDays);
        state = d.state;
        const start = await this.guaranteeStart(row);
        const startDay = start ? istDayOf(start) : null;
        const rootId = row.rootPlacementId ?? row.id;
        const [root, used] = await Promise.all([
          row.rootPlacementId
            ? this.prisma.placement.findUnique({ where: { id: row.rootPlacementId }, select: { guaranteeEndedReason: true } })
            : { guaranteeEndedReason: row.guaranteeEndedReason },
          this.prisma.placement.count({ where: { rootPlacementId: rootId, replacementNumber: { gt: 0 }, countsAsReplacement: true } }),
        ]);
        const ended = Boolean(root?.guaranteeEndedReason);
        guarantee = {
          plan: 'guarantee',
          day: startDay ? Math.min(daysBetween(startDay, today) + 1, policy.replacementWindowDays) : null,
          of: policy.replacementWindowDays,
          endsOn: startDay ? addDays(startDay, policy.replacementWindowDays) : null,
          replacementsLeft: ended ? 0 : Math.max(0, policy.maxFreeReplacements - used),
          ended,
        };
      }
      staff.push({
        placementId: row.id,
        placementCode: row.code,
        firstName: firstName(row.jobSeeker.name),
        trade: row.vacancy.tradeSkill,
        vacancyCode: row.vacancy.code,
        joinedOn: row.joinedDate ? istDayOf(row.joinedDate) : null,
        joiningOn: row.joiningDate ? istDayOf(row.joiningDate) : null,
        salaryPaise: row.agreedSalary || null,
        state: staffState(row.status, row.joinedDate),
        guarantee,
        canReportLeft: reportsOpen && state === 'can_report',
        // 7 Dec 2026: where "a worker left" stands (customer-claim-state.ts); null when nothing was reported.
        claim: customerClaimView({
          claim: row.replacementClaims[0] ?? null,
          openReportAt: open.find((r) => r.placementId === row.id && !r.claimId)?.createdAt ?? null,
          candidateStatuses: row.replacementCandidates.map((c) => c.status),
          replacement: claims.nextOf(row),
          guaranteeEndedReason: claims.endedReasonOf(row),
          refundStatus: claims.refundOf(row),
          refundRejected: claims.refundRejected(row),
          business: claims.business,
          searchDays: policy.replacementSearchDays,
          now: this.clock.now(),
        }),
      });
    }
    return staff;
  }

  /**
   * What the claim view needs besides the placement rows (customer-claim-state.ts), read in a few
   * queries for the whole list: the next placement of each chain, the chain's end reason, refunds
   * (paid, raised, or decided "not owed") and the business's suspension.
   */
  private async claimFacts(
    businessId: string,
    rows: Array<{ id: string; rootPlacementId: string | null; replacementNumber: number; guaranteeEndedReason: string | null; replacementClaims: unknown[] }>,
  ) {
    const claimed = rows.filter((r) => r.replacementClaims.length > 0);
    const rootOf = (r: { id: string; rootPlacementId: string | null }) => r.rootPlacementId ?? r.id;
    const rootIds = [...new Set(claimed.map(rootOf))];
    const ids = [...new Set([...claimed.map((r) => r.id), ...rootIds])];
    const [chain, refunds, rejections, business] = claimed.length
      ? await Promise.all([
          this.prisma.placement.findMany({
            where: { businessId, OR: [{ rootPlacementId: { in: rootIds } }, { id: { in: rootIds } }], status: { not: 'cancelled' } },
            select: { id: true, rootPlacementId: true, replacementNumber: true, status: true, joinedDate: true, guaranteeEndedReason: true },
          }),
          this.prisma.payment.findMany({
            where: { type: 'refund', placementId: { in: ids }, status: { notIn: ['rejected', 'cancelled'] } },
            orderBy: { createdAt: 'desc' },
            select: { placementId: true, status: true },
          }),
          this.prisma.refundRejection.findMany({ where: { kind: 'business', placementId: { in: ids } }, select: { placementId: true } }),
          this.prisma.business.findUnique({ where: { id: businessId }, select: { suspendedAt: true, suspendedUntil: true } }),
        ])
      : [[], [], [], null];
    const rejected = new Set(rejections.map((r) => r.placementId));
    return {
      business,
      nextOf: (row: { id: string; rootPlacementId: string | null; replacementNumber: number }) =>
        chain
          .filter((p) => (p.rootPlacementId ?? p.id) === rootOf(row) && p.id !== row.id && p.replacementNumber > row.replacementNumber)
          .sort((a, b) => a.replacementNumber - b.replacementNumber)[0] ?? null,
      endedReasonOf: (row: { id: string; rootPlacementId: string | null; guaranteeEndedReason: string | null }) =>
        chain.find((p) => p.id === rootOf(row))?.guaranteeEndedReason ?? row.guaranteeEndedReason,
      refundOf: (row: { id: string; rootPlacementId: string | null }) =>
        refunds.find((p) => p.placementId === row.id || p.placementId === rootOf(row))?.status ?? null,
      refundRejected: (row: { id: string; rootPlacementId: string | null }) => rejected.has(row.id) || rejected.has(rootOf(row)),
    };
  }

  async reportLeft(accountId: string, profileId: string, placementId: string, body: Body) {
    // Off until the office side shows the report and counts its time for the 7-day rule.
    if (!workerLeftReportsOpen()) {
      throw new CustomerApiError(HttpStatus.NOT_IMPLEMENTED, CUSTOMER_ERROR_CODES.NOT_IMPLEMENTED, 'Reporting a worker in the app is not switched on yet');
    }
    const profile = await this.scope.profile(accountId, profileId, 'business');
    const policy = await this.pricing.current();
    const rows = typeof placementId === 'string' && placementId.length <= 64 ? await this.placements(profile, { id: placementId }) : [];
    const row = rows[0];
    // Someone else's placement, or not reportable: the same answer as one that does not exist.
    if (!row) throw new CustomerApiError(HttpStatus.NOT_FOUND, CUSTOMER_ERROR_CODES.PROFILE_NOT_FOUND, 'Worker not found');
    const existing = await this.prisma.customerWorkerLeftReport.findFirst({
      where: { placementId: row.id, status: 'open' },
      select: { id: true, status: true, createdAt: true },
    });
    if (existing) return { created: false, body: { reportId: existing.id, status: existing.status, reportedAt: existing.createdAt } };

    const d = await this.describe(row, new Set(), policy.replacementWindowDays, policy.claimReportDays);
    if (d.state === 'claim_open') throw notAllowed('Our team is already looking at this worker leaving', 'claim_open');
    if (d.state === 'not_again') throw notAllowed('Our team already decided about this worker; please call us', 'not_again');
    if (d.state === 'not_started') throw notAllowed('This worker has not started yet', 'not_started');
    if (d.state === 'guarantee_over') throw notAllowed('The free replacement time for this worker is over', 'guarantee_over');
    if (d.state === 'no_guarantee') throw notAllowed('Your ₹499 first hire has no free replacement', 'no_guarantee');

    const leftDay = typeof body?.workerLeftOn === 'string' ? istDayOf(body.workerLeftOn) : null;
    if (!leftDay || !/^\d{4}-\d{2}-\d{2}$/.test(String(body.workerLeftOn).trim())) throw validation('workerLeftOn must be a date (YYYY-MM-DD)', 'workerLeftOn');
    if (d.earliest && leftDay < d.earliest) throw validation(`workerLeftOn cannot be before ${d.earliest}`, 'workerLeftOn');
    if (leftDay > d.latest) throw validation(`workerLeftOn cannot be after ${d.latest}`, 'workerLeftOn');

    const allowed: readonly string[] = d.neverJoined ? NEVER_JOINED_REASONS : [...WORKER_LEFT_COVERED_REASONS, ...WORKER_LEFT_NOT_COVERED_REASONS];
    const reason = typeof body?.reason === 'string' ? body.reason : '';
    if (!allowed.includes(reason)) throw validation(`reason must be one of ${allowed.join(', ')}`, 'reason');

    const note = typeof body?.note === 'string' && body.note.trim() ? body.note.trim() : null;
    if (note && note.length > NOTE_MAX) throw validation(`note is too long (${NOTE_MAX} characters at most)`, 'note');
    // No ID or phone numbers in free text (never a raw Aadhaar).
    if (note && /\d{9,}/.test(note.replace(/[\s-]/g, ''))) throw validation('Do not write ID or phone numbers in the note', 'note');

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        // Its own "Call me back" for this business profile. An older request of the account is never
        // reused: an "assigned" one is never closed again, and it may be about another profile.
        const openCallback = await tx.customerCallbackRequest.findFirst({
          where: { accountId, profileId: profile.id, topic: 'worker_left', status: 'open' },
          select: { id: true },
        });
        const callback = openCallback
          ? null
          : await tx.customerCallbackRequest.create({
              data: { accountId, profileId: profile.id, topic: 'worker_left', note: `${row.code}: worker left on ${leftDay}`, preferredFrom: null, preferredTo: null },
              select: { id: true },
            });
        return tx.customerWorkerLeftReport.create({
          data: {
            accountId,
            profileId: profile.id,
            businessId: profile.businessId!,
            branchId: row.vacancy.branchId,
            placementId: row.id,
            // UTC midnight of the day, as ReplacementClaim.workerLeftOn is stored (new Date('YYYY-MM-DD')).
            workerLeftOn: new Date(`${leftDay}T00:00:00.000Z`),
            reason,
            note,
            callbackRequestId: callback?.id ?? openCallback?.id ?? null,
          },
          select: { id: true, status: true, createdAt: true },
        });
      });
      return { created: true, body: { reportId: created.id, status: created.status, reportedAt: created.createdAt } };
    } catch (error) {
      // Two taps at once: the partial unique index keeps one open report per placement.
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const again = await this.prisma.customerWorkerLeftReport.findFirst({
          where: { placementId: row.id, status: 'open' },
          select: { id: true, status: true, createdAt: true },
        });
        if (again) return { created: false, body: { reportId: again.id, status: again.status, reportedAt: again.createdAt } };
      }
      throw error;
    }
  }
}
