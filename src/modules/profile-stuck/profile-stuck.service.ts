import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { noCheckLeft } from '../business/business-candidate-access';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { eitherWheres, RecordWheres } from '../ceo-portal/record-scope';
import { JobSeekerService } from '../job-seeker/job-seeker.service';
import { PAID_WAITING_ID, PAID_WAITING_ID_LABEL } from '../job-seeker/job-seeker.status';
import { ManagerRecordsService } from '../screens-manager/manager-records.service';
import { TeamLeadRecordsService } from '../screens-team-lead/team-lead-records.service';
import { isHouseholdBusiness } from '../business/business-auto-check.service';
import { businessCheckRoutes } from '../business/business-check-route';

export type StuckKind = 'job_seeker' | 'business' | 'referral';
const KINDS: readonly StuckKind[] = ['job_seeker', 'business', 'referral'];

/**
 * The buttons the box may show. Each is an EXISTING route with its own
 * permissions (nothing new is sent from here):
 *   registration_link   POST /consent/links {jobSeekerId}
 *   payment_link        POST /job-seekers/:id/resend-payment
 *   someone_else_pays   POST /job-seekers/:id/payment-only-link {phone, relation}
 *   agreement_link      POST /businesses/:id/agreement-links
 *   partner_terms_link  POST /referrals/:id/terms-links
 */
export type StuckAction = 'registration_link' | 'payment_link' | 'someone_else_pays' | 'agreement_link' | 'partner_terms_link';

export interface StuckView {
  kind: StuckKind;
  id: string;
  code: string;
  name: string;
  /** Who holds the record: the agent it was assigned to, else the agent who registered it (or the account agent / lead creator). */
  owner: { name: string; code: string } | null;
  /** The step the person is on (job seeker: consent, selfie, payment, id_check (rev 211 order); business: agreement, automatic_check, team_lead_check — households: agreement, visit, team_lead_check; partner: terms, selfie, id_check, upi), or complete. */
  step: string;
  /** done, in_progress, stuck or not_started (of that step). */
  state: string;
  /** Why it is stuck, in words, when the server knows. */
  reason: string | null;
  /** Waiting for the Team Lead's ID check: shown as that, with no resend. */
  waitingForTeamLead: boolean;
  actions: StuckAction[];
  /** The owner's staff id (assigned ?? registered; business: account agent ?? lead creator), for "Remind". */
  ownerId?: string | null;
  /**
   * Business only: whether `owner` above is the business's own Account agent
   * (the field agent who onboarded or verified it, §6 "Account agent") or, with
   * none set yet, the agent who created the lead instead. The two are different
   * concepts (a Team Lead profile shows the real Account agent separately,
   * "Not assigned" until one is set) and must never be shown under the same
   * word, or a Team Lead cannot tell who to actually contact as the account
   * agent. Undefined for a job seeker or referral partner, where there is no
   * separate "account agent" field to collide with.
   */
  isAccountAgent?: boolean;
  /** Rev 211: a job seeker who has paid and waits for the ID check — shown as "Paid, waiting for ID". */
  stage?: 'paid_waiting_id';
}

/** One row of a "Stuck registrations" list (22 Nov): a stuck job seeker, business or partner. */
export interface StuckListRow extends StuckView {
  /** When the record was created (newest first). */
  since: string;
}

/** Job seekers who have not paid yet and may be stuck in registration. */
const OPEN_SEEKER_STATUSES = ['lead', 'consented', 'pending_activation'];
/** Rev 211: paid, but the ID check has not passed — still stuck (at the ID check), "Paid, waiting for ID". */
/** At most this many of each kind are looked at (newest first). */
const LIST_CAP = 40;
/**
 * BUG-TL-03 (QA, 14 Dec): the Team Lead Home card "Needs your attention" counts a registration
 * link as stuck only once it has sat for over 24 hours (`team-lead-checks.service.ts`'s own
 * `work()` query). The Work list's "Stuck registrations" card reads `list()` below, which held no
 * such threshold at all, so a record created minutes ago showed up as "stuck" there while Home
 * correctly left it out — the same record, two different counts. `list()` now applies the same
 * 24-hour threshold.
 */
const STUCK_AFTER_MS = 24 * 3600 * 1000;

type Actor = { id: string; role: string };

/**
 * An agent's own records (the owner rule of own-team.ts): a job seeker or partner assigned to him,
 * else registered by him; a business whose account agent he is, else whose lead he created. The
 * "Stuck registrations" list and the call agent console lists (23 Nov) use this one definition.
 */
export function agentOwnedWheres(staffId: string): { seeker: Prisma.JobSeekerWhereInput; referral: Prisma.ReferralWhereInput; business: Prisma.BusinessWhereInput } {
  const mine = { OR: [{ assignedStaffId: staffId }, { assignedStaffId: null, registeredByStaffId: staffId }] };
  return {
    seeker: mine as Prisma.JobSeekerWhereInput,
    referral: mine as Prisma.ReferralWhereInput,
    business: { OR: [{ accountAgentId: staffId }, { accountAgentId: null, leadCreatedByStaffId: staffId }] },
  };
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

function staffLabel(staff: { name: string; code: string } | null | undefined): { name: string; code: string } | null {
  return staff ? { name: staff.name, code: staff.code } : null;
}

const STAFF = { select: { name: true, code: true } } as const;

/**
 * "Where they're stuck" on every job seeker, business and referral partner
 * profile (Master Guide rev 204, 21 Nov), in the call agent, Team Lead,
 * Manager and CEO views: the account owner, the step, and the buttons that
 * match it. A record outside the viewer's normal scope is 404 (the CEO: all;
 * a Manager: his tree plus not-assigned records in his teams' cities; a Team
 * Lead: his team plus not-assigned in his city; a call agent: the city-wide
 * read call agents have for these records).
 */
/**
 * Owner, 21 Dec 2026: every senior and agent gets the send buttons (the sending routes accept them,
 * link-channel.ts LINK_SENDING_ROLES), so the answer lists the same actions for every viewer. Nobody
 * is left in the set: kept as one place to hold a role back again.
 */
const NO_SEND_BUTTON_ROLES = new Set<string>();
function viewFor<T extends { actions: StuckAction[] }>(actor: { role: string }, view: T): T {
  return NO_SEND_BUTTON_ROLES.has(actor.role) ? { ...view, actions: [] } : view;
}

@Injectable()
export class ProfileStuckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jobSeekers: JobSeekerService,
    private readonly managerRecords: ManagerRecordsService,
    private readonly teamLeadRecords: TeamLeadRecordsService,
    private readonly clock: AttendanceClock,
  ) {}

  async stuck(actor: Actor, kind: unknown, ref: unknown): Promise<StuckView> {
    if (typeof kind !== 'string' || !(KINDS as readonly string[]).includes(kind)) throw new BadRequestException('kind must be job_seeker, business or referral');
    if (typeof ref !== 'string' || !ref.trim() || ref.length > 64) throw new BadRequestException('id is required');
    const scope = await this.scopeFor(actor);
    const byRef = isUuid(ref) ? { id: ref } : { code: ref.trim() };
    if (kind === 'job_seeker') return viewFor(actor, await this.jobSeeker(scope ? { AND: [scope.seeker, byRef] } : byRef));
    if (kind === 'business') return viewFor(actor, await this.business(scope ? { AND: [scope.business, byRef] } : byRef));
    return viewFor(actor, await this.referral(scope ? { AND: [scope.referral, byRef] } : byRef));
  }

  /**
   * "Where they're stuck" for one job seeker, with no viewer scope: for callers that
   * have already scoped the record to the viewer (Laboura Field lists and profile,
   * 22 Nov: the field agent's own job seekers only).
   */
  async forJobSeeker(id: string): Promise<StuckView> {
    return this.jobSeeker({ id });
  }

  /** The same for one referral partner (call agent console lists, 23 Nov: the agent's own partners only). */
  async forReferral(id: string): Promise<StuckView> {
    return this.referral({ id });
  }

  /**
   * "Stuck registrations" (22 Nov, owner testing): every stuck job seeker, business and referral
   * partner the viewer answers for, worked out with the same steps as the profile box — job seekers
   * stuck at payment, waiting for the Team Lead's ID check (no resend) or with the link not finished;
   * businesses whose agreement is not signed; partners whose terms, selfie, ID or UPI is not done.
   * Owner = the agent a record is assigned to, else the agent who registered it (business: account
   * agent, else lead creator). A call agent: his own; a Team Lead or Manager: his team's.
   */
  async list(actor: Actor): Promise<{ rows: StuckListRow[] }> {
    const scope = await this.ownerScope(actor);
    // Not "stuck" until it has sat for over 24 hours, same as Home's "Needs your attention"
    // (BUG-TL-03): a record made minutes ago is still being worked on, not stuck.
    const stuckBefore = new Date(this.clock.now().getTime() - STUCK_AFTER_MS);
    const [seekers, businesses, referrals] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        where: {
          AND: [
            scope.seeker,
            { anonymisedAt: null, createdAt: { lte: stuckBefore } },
            { OR: [{ status: { in: OPEN_SEEKER_STATUSES }, paymentReceivedAt: null }, { status: PAID_WAITING_ID }] },
          ],
        },
        select: { id: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: LIST_CAP,
      }),
      this.prisma.business.findMany({
        where: { AND: [scope.business, { anonymisedAt: null, createdAt: { lte: stuckBefore }, agreements: { none: {} } }] },
        select: { id: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: LIST_CAP,
      }),
      this.prisma.referral.findMany({
        where: { AND: [scope.referral, { anonymisedAt: null, createdAt: { lte: stuckBefore }, pausedAt: null }] },
        select: { id: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: LIST_CAP,
      }),
    ]);
    // A job seeker still at the consent step counts only once his link went out ("link not finished").
    const linked = new Set(
      seekers.length
        ? (await this.prisma.publicLink.findMany({ where: { purpose: 'registration', subjectType: 'job_seeker', subjectId: { in: seekers.map((s) => s.id) } }, select: { subjectId: true } })).map((l) => l.subjectId)
        : [],
    );
    const rows: StuckListRow[] = [];
    for (const s of seekers) {
      const view = await this.jobSeeker({ id: s.id });
      if (view.step === 'complete' || view.step === 'closed') continue;
      if (view.step === 'consent' && !linked.has(s.id)) continue;
      rows.push({ ...view, since: s.createdAt.toISOString() });
    }
    for (const b of businesses) {
      const view = await this.business({ id: b.id });
      if (view.step === 'agreement') rows.push({ ...view, since: b.createdAt.toISOString() });
    }
    for (const r of referrals) {
      const view = await this.referral({ id: r.id });
      if (view.step !== 'complete') rows.push({ ...view, since: r.createdAt.toISOString() });
    }
    rows.sort((a, b) => b.since.localeCompare(a.since));
    return { rows: rows.map((row) => viewFor(actor, row)) };
  }

  /** Whose records a "Stuck registrations" list holds (owner rules of own-team.ts / record-scope.ts). */
  private async ownerScope(actor: Actor): Promise<RecordWheres> {
    if (actor.role === 'call_agent' || actor.role === 'field_agent') {
      return {
        ...agentOwnedWheres(actor.id),
        vacancy: {},
        interview: {},
        placement: {},
      };
    }
    if (actor.role === 'team_lead') return (await this.teamLeadRecords.scope(actor)).team;
    if (actor.role === 'manager') return (await this.managerRecords.sectionScope(actor)).team;
    throw new ForbiddenException('Not available for this role');
  }

  /** The viewer's record scope (null = every record). */
  private async scopeFor(actor: Actor): Promise<RecordWheres | null> {
    if (actor.role === 'ceo' || actor.role === 'call_agent') return null;
    if (actor.role === 'manager') {
      const s = await this.managerRecords.sectionScope(actor);
      return eitherWheres(s.team, s.unassigned);
    }
    if (actor.role === 'team_lead') {
      const s = await this.teamLeadRecords.scope(actor);
      return eitherWheres(s.team, s.unassigned);
    }
    throw new ForbiddenException('Not available for this role');
  }

  /**
   * 5 Dec (Manager browser test B7): an app sign-up has no registering agent; once its sign-up
   * tracker is given to an agent it is that agent's (as the "My teams" lists count it), so the
   * profile names that agent instead of "No owner yet".
   */
  private async signupAgent(kind: 'job_seeker' | 'referral', id: string): Promise<{ id: string; name: string; code: string } | null> {
    const tracker = await this.prisma.signupTracker.findFirst({
      where: { subjectType: kind, subjectId: id, assignedStaffId: { not: null } },
      orderBy: { updatedAt: 'desc' },
      select: { assignedStaffId: true },
    });
    if (!tracker?.assignedStaffId) return null;
    return this.prisma.staff.findUnique({ where: { id: tracker.assignedStaffId }, select: { id: true, name: true, code: true } });
  }

  private async jobSeeker(where: Prisma.JobSeekerWhereInput): Promise<StuckView> {
    const seeker = await this.prisma.jobSeeker.findFirst({
      where,
      select: {
        id: true, code: true, name: true, status: true, paymentReceivedAt: true,
        assignedStaff: STAFF, registeredBy: STAFF, assignedStaffId: true, registeredByStaffId: true,
      },
    });
    if (!seeker) throw new NotFoundException('Job seeker not found');
    const appAgent = seeker.assignedStaff || seeker.registeredBy ? null : await this.signupAgent('job_seeker', seeker.id);
    const base = {
      kind: 'job_seeker' as const, id: seeker.id, code: seeker.code, name: seeker.name,
      owner: staffLabel(seeker.assignedStaff ?? seeker.registeredBy ?? appAgent), ownerId: seeker.assignedStaffId ?? seeker.registeredByStaffId ?? appAgent?.id ?? null,
    };
    const { steps } = await this.jobSeekers.getRegistrationStatus(seeker.id);
    const paidWaitingForId = seeker.status === PAID_WAITING_ID;
    if (seeker.status === 'active' || (seeker.paymentReceivedAt && steps.payment.state === 'done' && !paidWaitingForId)) {
      return { ...base, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] };
    }
    if (['banned', 'deactivated', 'refunded', 'anonymised'].includes(seeker.status)) {
      return { ...base, step: 'closed', state: 'stuck', reason: `Status: ${seeker.status}`, waitingForTeamLead: false, actions: [] };
    }
    // Rev 211 (25 Nov): Consent → Selfie → Payment → ID check.
    const order: Array<[string, { state: string; reason: string | null; required?: boolean }]> = [
      ['consent', steps.consent], ['selfie', steps.selfie], ['payment', steps.payment], ['id_check', steps.idCheck],
    ];
    // Owner, 21 Dec 2026: on a consent-only link the selfie and ID check are not asked, so nobody is "stuck" there.
    const current = order.find(([, s]) => s.required !== false && s.state !== 'done');
    if (!current) return { ...base, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] };
    const [step, s] = current;
    if (step === 'id_check') {
      const waiting = s.state === 'in_progress' && /Team Lead/i.test(s.reason ?? '');
      // Paid and waiting for the ID check: the stage staff see is "Paid, waiting for ID" (view only for TL / Manager).
      const reason = paidWaitingForId ? [PAID_WAITING_ID_LABEL, s.reason].filter(Boolean).join(' — ') : s.reason;
      const stage = paidWaitingForId ? { stage: 'paid_waiting_id' as const } : {};
      if (waiting || s.state === 'stuck') return { ...base, ...stage, step, state: s.state, reason, waitingForTeamLead: waiting, actions: [] };
      return { ...base, ...stage, step, state: s.state, reason, waitingForTeamLead: false, actions: ['registration_link'] };
    }
    if (step === 'payment') {
      // Waiting for a new trade to be added: nothing to send until it is.
      if (s.state === 'stuck') return { ...base, step, state: s.state, reason: s.reason, waitingForTeamLead: false, actions: [] };
      return { ...base, step, state: s.state, reason: s.reason, waitingForTeamLead: false, actions: ['payment_link', 'someone_else_pays'] };
    }
    return { ...base, step, state: s.state, reason: s.reason, waitingForTeamLead: false, actions: ['registration_link'] };
  }

  private async business(where: Prisma.BusinessWhereInput): Promise<StuckView> {
    const business = await this.prisma.business.findFirst({
      where,
      select: {
        id: true, code: true, name: true, verificationStatus: true, verifiedAt: true, inPersonOnboardedAt: true, appCheckStatus: true,
        accountAgentId: true, leadCreatedByStaffId: true, businessType: true, autoCheckStatus: true, autoCheckReasons: true,
        agreements: { orderBy: { signedAt: 'desc' }, take: 1, select: { signedAt: true } },
        visits: { orderBy: { visitedAt: 'desc' }, take: 1, select: { visitedAt: true } },
        visitAssignments: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, assignedStaff: STAFF, suggestedStaff: STAFF } },
      },
    });
    if (!business) throw new NotFoundException('Business not found');
    const ownerId = business.accountAgentId ?? business.leadCreatedByStaffId;
    const owner = ownerId ? await this.prisma.staff.findUnique({ where: { id: ownerId }, select: { name: true, code: true } }) : null;
    const base = {
      kind: 'business' as const,
      id: business.id,
      code: business.code,
      name: business.name,
      owner: staffLabel(owner),
      ownerId: ownerId ?? null,
      // No account agent is set yet: `owner` above is the lead creator, a stand-in for "who to
      // follow up with", never the business's own Account agent (§6).
      isAccountAgent: Boolean(business.accountAgentId),
    };
    const status = business.verificationStatus ?? 'lead';
    const verified = status === 'verified' || Boolean(business.inPersonOnboardedAt);
    if (!business.agreements[0]) {
      return { ...base, step: 'agreement', state: 'not_started', reason: null, waitingForTeamLead: false, actions: ['agreement_link'] };
    }
    // 27 Dec 2026: with the business check off a signed business has nothing left to wait for.
    if (verified || noCheckLeft(business, true)) return { ...base, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] };
    if (status === 'rejected') return { ...base, step: 'team_lead_check', state: 'stuck', reason: 'The Team Lead rejected the verification', waitingForTeamLead: false, actions: [] };
    // 25 Nov (rev 211, B5): agreement → automatic check → Team Lead check only when the check failed.
    const failed = Array.isArray(business.autoCheckReasons)
      ? (business.autoCheckReasons as Array<{ ok?: boolean; detail?: string }>).filter((r) => r && r.ok === false).map((r) => r.detail).filter(Boolean)
      : [];
    if (status === 'pending_tl_check') {
      // Owner decision 5 Dec 2026: say whose check it is (the Team Lead, else the Manager, else the CEO).
      const route = (await businessCheckRoutes(this.prisma, [business])).get(business.id);
      const waitingFor = route ? route.label.replace(/^Waiting for /, '') : "the Team Lead's check";
      return {
        ...base,
        step: 'team_lead_check',
        state: 'in_progress',
        reason: business.autoCheckStatus === 'failed' && failed.length
          ? `The automatic check did not pass (${failed.join('; ')}): waiting for ${waitingFor}`
          : `Waiting for ${waitingFor}`,
        waitingForTeamLead: true,
        actions: [],
      };
    }
    if (!isHouseholdBusiness(business.businessType)) {
      // Signed, not checked yet (an agreement signed before 25 Nov): the check runs when a proof or photo is added.
      return { ...base, step: 'automatic_check', state: 'in_progress', reason: 'Signed: the automatic check runs once the owner photos and 2 proofs are in', waitingForTeamLead: false, actions: [] };
    }
    const assignment = business.visitAssignments[0];
    const who = assignment?.assignedStaff ?? assignment?.suggestedStaff;
    return {
      ...base,
      step: 'visit',
      state: business.visits[0] ? 'done' : assignment ? 'in_progress' : 'not_started',
      reason: who ? `Verification visit with ${who.name} (${who.code})` : 'Waiting for a field agent’s verification visit',
      waitingForTeamLead: false,
      actions: [],
    };
  }

  private async referral(where: Prisma.ReferralWhereInput): Promise<StuckView> {
    const referral = await this.prisma.referral.findFirst({
      where,
      select: {
        id: true, code: true, name: true, photoStoragePath: true, pausedAt: true,
        assignedStaff: STAFF, registeredBy: STAFF, assignedStaffId: true, registeredByStaffId: true,
        identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1, select: { status: true, nameMatches: true, isAdult: true, failureReason: true } },
      },
    });
    if (!referral) throw new NotFoundException('Referral partner not found');
    const appAgent = referral.assignedStaff || referral.registeredBy ? null : await this.signupAgent('referral', referral.id);
    const base = {
      kind: 'referral' as const, id: referral.id, code: referral.code, name: referral.name,
      owner: staffLabel(referral.assignedStaff ?? referral.registeredBy ?? appAgent), ownerId: referral.assignedStaffId ?? referral.registeredByStaffId ?? appAgent?.id ?? null,
    };
    const [terms, account] = await Promise.all([
      this.prisma.consent.findFirst({ where: { subjectType: 'referral', subjectId: referral.id, purpose: 'agreement_terms', granted: true, withdrawnAt: null }, select: { id: true } }),
      this.prisma.payoutAccount.findFirst({ where: { ownerType: 'referral', ownerId: referral.id, status: { not: 'superseded' } }, orderBy: { createdAt: 'desc' }, select: { status: true, nameMatches: true } }),
    ]);
    const identity = referral.identityVerifications[0];
    const link: StuckAction[] = ['partner_terms_link'];
    if (!terms) return { ...base, step: 'terms', state: 'not_started', reason: null, waitingForTeamLead: false, actions: link };
    if (!referral.photoStoragePath) return { ...base, step: 'selfie', state: 'not_started', reason: null, waitingForTeamLead: false, actions: link };
    const idDone = identity?.status === 'verified' && identity.nameMatches === true && identity.isAdult === true;
    if (!idDone) {
      if (identity?.status === 'pending') {
        return { ...base, step: 'id_check', state: 'in_progress', reason: "Waiting for the Team Lead's ID check", waitingForTeamLead: true, actions: [] };
      }
      if (identity && identity.isAdult === false) {
        return { ...base, step: 'id_check', state: 'stuck', reason: 'Under 18: registration stops (only a Manager or the CEO can lift it)', waitingForTeamLead: false, actions: [] };
      }
      return { ...base, step: 'id_check', state: identity ? 'stuck' : 'not_started', reason: identity?.failureReason ?? null, waitingForTeamLead: false, actions: link };
    }
    if (account?.status !== 'verified') {
      return {
        ...base,
        step: 'upi',
        state: account ? 'in_progress' : 'not_started',
        reason: account?.nameMatches === false ? 'UPI or bank account name did not match the verified identity' : null,
        waitingForTeamLead: false,
        actions: account ? [] : link,
      };
    }
    return { ...base, step: 'complete', state: 'done', reason: null, waitingForTeamLead: false, actions: [] };
  }
}
