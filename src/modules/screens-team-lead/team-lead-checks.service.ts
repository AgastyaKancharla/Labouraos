import { canChange } from '../vacancy/interview-change';
import { metresFromPin, photoPinWarningMeters } from '../../common/geo/geo.util';
import { BadRequestException, ForbiddenException, Inject, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { PAID_WAITING_ID, PAID_WAITING_ID_LABEL } from '../job-seeker/job-seeker.status';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam, personOwners } from '../../common/rbac/own-team';
import { AuditService } from '../../common/audit/audit.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { BUSINESS_PHOTO_LINK_TTL_SECONDS, BUSINESS_PHOTO_STORAGE, BusinessPhotoStorage } from '../business/storefront-photo.storage';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { CANDIDATE_PHOTO_LINK_TTL_SECONDS, CANDIDATE_PHOTO_STORAGE, CandidatePhotoStorage } from '../job-seeker/photo-storage';
import { notificationLink } from '../notification/notification.constants';
import { NotificationService } from '../notification/notification.service';
import { ReviewFlagService } from '../review-flag/review-flag.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { Actor, TeamLeadScreensService } from './team-lead-screens.service';
import { RecordSectionsService } from '../screens-manager/record-sections.service';
import { QUALITY_CHECKLIST, scoreOf } from './quality';
import { IdCheckPhotoService, verifiedByUidai } from '../aadhaar-qr/id-check-photo.service';
import { OtherIdService } from '../aadhaar-qr/other-id.service';
import { OtherIdApprovalService, SELF_APPROVAL_REFUSED } from '../aadhaar-qr/other-id-approval.service';
import { isAadhaarNameReview, isWaitingForTeamLead, WAITING_FOR_TEAM_LEAD } from '../aadhaar-qr/team-lead-review';

/** Nobody checks a registration they made themselves (rev 169). */
export const SELF_CHECK_REFUSED = "You registered this person, so you can't check this registration yourself.";
import { maskedAadhaarReference } from '../aadhaar-qr/secure-qr.parser';
import { oneRegistrationCheck } from '../aadhaar-qr/one-registration-check';
import { parseRegistrationDecision } from '../aadhaar-qr/registration-decision';
import { comparisonOf } from '../aadhaar-qr/aadhaar-review';
import type { Comparison } from '../aadhaar-qr/partly-verified';

const DAY_MS = 24 * 3600 * 1000;
const HOUR_MS = 3600 * 1000;
const VISIT_FLAG_KINDS = ['visit_far_from_pin', 'visit_short', 'visits_too_far_apart', 'visit_photo_reused', 'visit_gps_suspect', 'visits_no_onboarding', 'visit_flagged'];
/** The system picks this many calls a day for the Team Lead to score (guide, 9 Nov). */
const CALLS_PICKED_PER_DAY = 3;
const STUCK_STATUSES: Record<string, string> = {
  lead: "Didn't finish the consent step",
  consented: 'Stopped before the ID check or payment',
  pending_activation: 'Stopped at payment',
};

/** One registration on T-Verify (a job seeker, or a referral partner whose other ID waits for the check). */
export interface VerifyRow {
  subjectType: 'job_seeker' | 'referral';
  person: { id: string; code: string; name: string };
  jobSeeker: { id: string; code: string; name: string } | null;
  trade: string | null;
  registeredBy: { id: string; code: string; name: string; role: string } | null;
  registeredAt: string;
  paid: boolean;
  /** Rev 211: "Paid, waiting for ID" while he has paid and no ID check has passed (job seekers only). */
  stage?: string | null;
  hasSelfie: boolean;
  idCheck: {
    method: string;
    status: string;
    nameMatches: boolean | null;
    isAdult: boolean | null;
    verifiedByUidai: boolean;
    waitingForTeamLead: boolean;
    nameReview?: boolean;
    anotherIdRequested?: boolean;
    maskedReference: string | null;
    idNumberLast4: string | null;
    phoneLinked: string | null;
    idPhotoKept: boolean;
    qrPhotoKept: boolean;
  } | null;
  /**
   * Rev 169: may this Team Lead decide it? needsAnotherTeamLead: a Team Lead registered the
   * person, or nobody's team did — another Team Lead of the city checks the ID (fromAnotherTeam:
   * such a row from outside this team, which this Team Lead may decide).
   */
  approval: { canDecide: boolean; needsAnotherTeamLead: boolean; fromAnotherTeam: boolean; reason: string | null };
  /** 4 Dec 2026 (§4): a partly verified Aadhaar side by side, only when this viewer decides it. */
  comparison?: Comparison | null;
  /** 4 Dec 2026 (§6): waiting for him, another ID, or any warning: shown by default (the rest is folded away). */
  needsTeamLead?: boolean;
  duplicates: string[];
  /**
   * 1 Dec (owner): other people whose ID is the same type with the same last 4 characters. Only
   * the last 4 are ever stored, so this is a warning to compare the cards, not proof.
   */
  sameIdAs: string[];
  /** Matches outside this Team Lead's team: counted only, never named (their records are not his to see). */
  sameIdOutside: number;
  signals: string[];
  verdict: string;
}

/**
 * Actions and checks on the Team Lead portal: the work list, reminders,
 * moving a business inside the team, registration checks (T-Verify), visit
 * proof (T-Visits, photos through short-lived links only), call scoring
 * (T-Quality) and coaching notes (T-Agent). Every write is audited.
 */
const NO_SAME_ID = { codes: [] as string[], outside: 0 };

@Injectable()
export class TeamLeadChecksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: AttendanceClock,
    private readonly screens: TeamLeadScreensService,
    private readonly scope: ReportingScopeService,
    private readonly flags: ReviewFlagService,
    private readonly notifications: NotificationService,
    @Inject(BUSINESS_PHOTO_STORAGE) private readonly photoStore: BusinessPhotoStorage,
    private readonly sections: RecordSectionsService,
    @Optional() @Inject(CANDIDATE_PHOTO_STORAGE) private readonly candidatePhotos?: CandidatePhotoStorage,
    @Optional() private readonly idPhotos?: IdCheckPhotoService,
    @Optional() private readonly otherIds?: OtherIdService,
    @Optional() private readonly approvals?: OtherIdApprovalService,
  ) {}

  // ---------------------------------------------------------------- work

  /** T-Work: registrations stuck, follow-ups overdue, interviews today and results overdue, the team's businesses. */
  /**
   * App sign-ups (customer app): a job seeker who registered in the app has no
   * registering agent; the agent the sign-up is assigned to
   * (SignupTracker.assignedStaffId) stands in for it in these lists.
   */
  private async appSignupAgents(people: string[]): Promise<Map<string, string>> {
    const rows = await this.prisma.signupTracker.findMany({
      where: { subjectType: 'job_seeker', subjectId: { not: null }, assignedStaffId: { in: people } },
      select: { subjectId: true, assignedStaffId: true },
    });
    return new Map(rows.map((r) => [r.subjectId!, r.assignedStaffId!]));
  }

  /** Who answers for a registration: the agent who registered it, or for an app sign-up the agent it is assigned to. */
  private async registrationOwner(jobSeekerId: string, registeredByStaffId: string | null): Promise<string | null> {
    if (registeredByStaffId) return registeredByStaffId;
    const tracker = await this.prisma.signupTracker.findFirst({
      where: { subjectType: 'job_seeker', subjectId: jobSeekerId, assignedStaffId: { not: null } },
      orderBy: { updatedAt: 'desc' },
      select: { assignedStaffId: true },
    });
    return tracker?.assignedStaffId ?? null;
  }

  private registeredOrAssigned(people: string[], appAgents: Map<string, string>): Prisma.JobSeekerWhereInput {
    return { OR: [{ registeredByStaffId: { in: people } }, { id: { in: [...appAgents.keys()] }, registeredByStaffId: null }] };
  }

  async work(actor: Actor) {
    const team = await this.screens.members(actor);
    const ids = team.map((row) => row.id);
    const people = [...ids, actor.id];
    const now = this.clock.now();
    const dayStart = istStartOfDay(istDayKey(now));
    const appAgents = await this.appSignupAgents(people);
    const [stuck, followUpsOverdue, interviewsToday, overdue, businesses] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        // 22 Nov: the owner is the agent it is assigned to, else the registering agent (as every other list).
        where: {
          AND: [{ OR: [this.registeredOrAssigned(people, appAgents), { assignedStaffId: { in: people } }] }],
          status: { in: Object.keys(STUCK_STATUSES) }, createdAt: { lte: new Date(now.getTime() - DAY_MS), gte: new Date(now.getTime() - 30 * DAY_MS) }, anonymisedAt: null,
        },
        select: { id: true, code: true, name: true, status: true, createdAt: true, registeredByStaffId: true, assignedStaffId: true },
        orderBy: { createdAt: 'asc' },
        take: 50,
      }),
      this.prisma.followUpTask.count({ where: { assignedStaffId: { in: people }, status: 'pending', dueAt: { lt: now } } }),
      this.prisma.interview.findMany({
        where: { slotStartsAt: { gte: dayStart, lt: new Date(dayStart.getTime() + DAY_MS) }, status: { notIn: ['cancelled', 'declined', 'rescheduled'] }, OR: [{ proposedByStaffId: { in: people } }, { business: { accountAgentId: { in: people } } }] },
        select: { id: true, code: true, slotStartsAt: true, slotEndsAt: true, status: true, candidateArrivedAt: true, result: true, resultRecordedAt: true, needsNewTimeAt: true, jobSeeker: { select: { code: true, name: true } }, business: { select: { name: true, accountAgentId: true } }, vacancy: { select: { tradeSkill: true, roleTitle: true } } },
        orderBy: { slotStartsAt: 'asc' },
      }),
      this.prisma.interview.findMany({
        where: { resultDueAt: { lt: now }, result: null, slotStartsAt: { lt: dayStart }, status: { in: ['confirmed', 'offered', 'no_result'] }, needsNewTimeAt: null, OR: [{ proposedByStaffId: { in: people } }, { business: { accountAgentId: { in: people } } }] },
        select: { id: true, code: true, slotStartsAt: true, status: true, jobSeeker: { select: { code: true, name: true } }, business: { select: { name: true, accountAgentId: true } }, vacancy: { select: { tradeSkill: true, roleTitle: true } } },
        orderBy: { slotStartsAt: 'desc' },
        take: 30,
      }),
      this.prisma.business.findMany({ where: { accountAgentId: { in: ids }, anonymisedAt: null }, select: { id: true, code: true, name: true, locality: true, accountAgentId: true }, orderBy: { name: 'asc' }, take: 300 }),
    ]);
    const nameOf = (id: string | null | undefined) => team.find((row) => row.id === id) ?? null;
    // 5 Dec (Team Lead plan M-3): the follow-ups behind "Follow-ups overdue" (oldest first, 100 at most).
    const overdueTasks = followUpsOverdue
      ? await this.prisma.followUpTask.findMany({
          where: { assignedStaffId: { in: people }, status: 'pending', dueAt: { lt: now } },
          select: { id: true, code: true, kind: true, subjectType: true, subjectId: true, dueAt: true, assignedStaffId: true },
          orderBy: { dueAt: 'asc' },
          take: 100,
        })
      : [];
    const seekerIds = overdueTasks.filter((t) => t.subjectType === 'job_seeker').map((t) => t.subjectId);
    const businessIds = overdueTasks.filter((t) => t.subjectType === 'business').map((t) => t.subjectId);
    const [taskSeekers, taskBusinesses] = await Promise.all([
      seekerIds.length ? this.prisma.jobSeeker.findMany({ where: { id: { in: seekerIds } }, select: { id: true, code: true, name: true } }) : [],
      businessIds.length ? this.prisma.business.findMany({ where: { id: { in: businessIds } }, select: { id: true, code: true, name: true } }) : [],
    ]);
    const subjectOf = (type: string, id: string) => {
      const found = type === 'job_seeker' ? taskSeekers.find((row) => row.id === id) : type === 'business' ? taskBusinesses.find((row) => row.id === id) : undefined;
      // A job seeker by first name only, like every Team Lead list; a business by its name.
      return found ? { type, id: found.id, code: found.code, name: type === 'job_seeker' ? found.name.split(' ')[0] : found.name } : { type, id, code: null, name: null };
    };
    const lead = { id: actor.id };
    const interviewRow = (row: (typeof interviewsToday)[number] | (typeof overdue)[number], late: boolean) => ({
      id: row.id,
      code: row.code,
      at: row.slotStartsAt.toISOString(),
      jobSeeker: { code: row.jobSeeker.code, firstName: row.jobSeeker.name.split(' ')[0] },
      trade: row.vacancy?.roleTitle ?? row.vacancy?.tradeSkill ?? null,
      business: row.business.name,
      fieldAgent: nameOf(row.business.accountAgentId),
      status: late ? 'Owner result overdue' : 'candidateArrivedAt' in row && row.candidateArrivedAt ? 'Arrived' : 'result' in row && row.result ? 'Result in' : 'Booked',
      // 4 Dec 2026: "Change time" / "Cancel interview" (the server checks his team again on the write).
      canChange: !late && 'slotEndsAt' in row ? canChange(row, now) : false,
    });
    return {
      summary: { stuck: stuck.length, followUpsOverdue, interviewsToday: interviewsToday.length, resultsOverdue: overdue.length },
      followUpsOverdueList: overdueTasks.map((task) => ({
        id: task.id,
        code: task.code,
        kind: task.kind,
        dueAt: task.dueAt.toISOString(),
        daysLate: Math.floor((now.getTime() - task.dueAt.getTime()) / DAY_MS),
        agent: task.assignedStaffId === lead.id ? { id: lead.id, name: 'You', code: '', role: 'team_lead' } : nameOf(task.assignedStaffId),
        subject: subjectOf(task.subjectType, task.subjectId),
      })),
      stuck: stuck.map((row) => ({
        jobSeeker: { id: row.id, code: row.code, firstName: row.name.split(' ')[0] },
        agent: nameOf(row.assignedStaffId ?? row.registeredByStaffId ?? appAgents.get(row.id)),
        where: STUCK_STATUSES[row.status] ?? row.status,
        hours: Math.floor((now.getTime() - row.createdAt.getTime()) / HOUR_MS),
      })),
      interviews: [...interviewsToday.map((row) => interviewRow(row, false)), ...overdue.map((row) => interviewRow(row, true))],
      businesses: businesses.map((row) => ({ id: row.id, code: row.code, name: row.name, locality: row.locality, accountAgent: nameOf(row.accountAgentId) })),
      fieldAgents: team.filter((row) => row.role === 'field_agent'),
    };
  }

  /** "Remind the agent": a bell for the agent about one job seeker (or anything), audited. */
  async remind(actor: Actor, body: { staffId?: string; jobSeekerId?: string; text?: string }) {
    const member = await this.screens.requireMember(actor, String(body?.staffId ?? ''));
    const text = String(body?.text ?? '').trim().slice(0, 200);
    let seeker: { id: string; code: string; name: string } | null = null;
    if (body?.jobSeekerId) {
      const found = await this.prisma.jobSeeker.findUnique({
        where: { id: String(body.jobSeekerId) },
        select: { id: true, code: true, name: true, registeredByStaffId: true, assignedStaffId: true },
      });
      // Only a job seeker of his own team (personOwners, as every Team Lead check); another team's is 404 like an unknown one.
      if (!found || !(await new OwnTeam(this.prisma).includesAny(actor.id, personOwners(found)))) throw new NotFoundException('Job seeker not found');
      seeker = { id: found.id, code: found.code, name: found.name };
    }
    if (!seeker && !text) throw new BadRequestException('Say what the reminder is about');
    const now = this.clock.now();
    const lead = await this.prisma.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { name: true } });
    await this.notifications.open(
      {
        recipientStaffId: member.id,
        kind: 'agent_reminder',
        title: seeker ? `${lead.name} reminds you: call ${seeker.code} · ${seeker.name.split(' ')[0]} first` : `${lead.name} reminds you`,
        body: text || 'Close to a refund — call first today',
        link: notificationLink(member.role, 'agent_reminder', { id: seeker?.id ?? null }),
        subjectType: 'team_lead_reminder',
        subjectId: `${seeker?.id ?? 'note'}:${istDayKey(now)}:${now.getTime()}`,
        once: true,
      },
      now,
    );
    await this.audit.log({
      actorId: actor.id,
      action: 'team_lead.agent_reminded',
      entityType: 'staff',
      entityCode: member.code,
      after: { jobSeekerCode: seeker?.code ?? null },
    });
    return { ok: true, staff: member };
  }

  /** Move a business to another field agent in the team; its open visits and follow-ups move with it. */
  async moveBusiness(actor: Actor, businessId: string, body: { toStaffId?: string }) {
    const team = await this.screens.members(actor);
    const business = await this.prisma.business.findUnique({ where: { id: businessId }, select: { id: true, code: true, city: true, accountAgentId: true } });
    if (!business) throw new NotFoundException('Business not found');
    const from = team.find((row) => row.id === business.accountAgentId);
    if (!from) throw new ForbiddenException("Only your team's businesses move here; moving to another team is done by the Manager");
    const to = team.find((row) => row.id === body?.toStaffId && row.role === 'field_agent');
    if (!to) throw new BadRequestException('Pick a field agent in your team');
    if (to.id === from.id) throw new BadRequestException('It is already with this agent');
    // The one account-agent change of the Team Lead and Manager portals (RecordSectionsService).
    const moved = await this.sections.setAccountAgent(actor, business, to.id);
    return { ok: true, business: business.code, from, to, ...moved };
  }

  // ------------------------------------------------------- registrations

  /**
   * T-Verify: registrations from the team in the last 7 days not yet checked,
   * plus every job seeker or referral partner whose other ID (PAN, driving
   * licence, voter ID) waits for the Team Lead's check (rev 154) — those
   * first, then the ones with signals.
   */
  async registrations(actor: Actor) {
    const team = await this.screens.members(actor);
    const people = [...team.map((row) => row.id), actor.id];
    const now = this.clock.now();
    const monthStart = istStartOfDay(`${istDayKey(now).slice(0, 8)}01`);
    const seekerSelect = {
      id: true, code: true, name: true, whatsappPhone: true, dateOfBirth: true, photoStoragePath: true, registeredByStaffId: true, paymentReceivedAt: true, status: true, createdAt: true,
      gender: true, locality: true, pincode: true, phone: true,
      trades: { select: { trade: true }, orderBy: { isPrimary: 'desc' as const }, take: 1 },
      identityVerifications: { orderBy: { createdAt: 'desc' as const }, take: 1, select: { id: true, method: true, vendor: true, status: true, nameMatches: true, isAdult: true, phoneLinked: true, last4: true, createdAt: true, anotherIdRequestedAt: true } },
    };
    // An app sign-up with no registering agent counts for the team of the agent it is assigned to (#144).
    const appAgents = await this.appSignupAgents(people);
    const [recent, waiting, referrals] = await Promise.all([
      this.prisma.jobSeeker.findMany({
        where: { ...this.registeredOrAssigned(people, appAgents), createdAt: { gte: new Date(now.getTime() - 7 * DAY_MS) }, anonymisedAt: null, status: { notIn: ['lead'] } },
        select: seekerSelect,
        orderBy: { createdAt: 'desc' },
        take: 100,
      }),
      this.prisma.jobSeeker.findMany({
        where: { ...this.registeredOrAssigned(people, appAgents), anonymisedAt: null, identityVerifications: { some: WAITING_FOR_TEAM_LEAD } },
        select: seekerSelect,
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
      this.prisma.referral.findMany({
        where: { registeredByStaffId: { in: people }, anonymisedAt: null, identityVerifications: { some: WAITING_FOR_TEAM_LEAD } },
        select: {
          id: true, code: true, name: true, photoStoragePath: true, registeredByStaffId: true, createdAt: true,
          identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, method: true, vendor: true, status: true, nameMatches: true, isAdult: true, phoneLinked: true, last4: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);
    // Rev 169: pending other IDs from outside this team that need ANOTHER Team Lead of the city
    // (a Team Lead registered them, or no team did) — this Team Lead may decide those.
    const crossTeam = this.approvals ? await this.approvals.waitingFor(actor, 'another_team_lead') : [];
    // ...and, by the same rule, the general check of recent registrations made by a Team Lead or by
    // nobody's team (never this Team Lead's own).
    const crossRecent = this.approvals ? await this.approvals.uncheckedRegistrationsFor(actor, 'another_team_lead', new Date(now.getTime() - 7 * DAY_MS)) : [];
    const ownSeekerIds = new Set([...waiting, ...recent].map((s) => s.id));
    const ownReferralIds = new Set(referrals.map((r) => r.id));
    const crossSeekerIds = [...new Set([...crossTeam.filter((c) => c.subjectType === 'job_seeker').map((c) => c.id), ...crossRecent])].filter((id) => !ownSeekerIds.has(id));
    const crossReferralIds = crossTeam.filter((c) => c.subjectType === 'referral' && !ownReferralIds.has(c.id)).map((c) => c.id);
    const [crossSeekers, crossReferrals] = await Promise.all([
      crossSeekerIds.length ? this.prisma.jobSeeker.findMany({ where: { id: { in: crossSeekerIds } }, select: seekerSelect }) : Promise.resolve([]),
      crossReferralIds.length
        ? this.prisma.referral.findMany({
          where: { id: { in: crossReferralIds } },
          select: {
            id: true, code: true, name: true, photoStoragePath: true, registeredByStaffId: true, createdAt: true,
            identityVerifications: { orderBy: { createdAt: 'desc' }, take: 1, select: { id: true, method: true, vendor: true, status: true, nameMatches: true, isAdult: true, phoneLinked: true, last4: true } },
          },
        })
        : Promise.resolve([]),
    ]);
    const fromAnotherTeam = new Set([...crossSeekers.map((s) => s.id), ...crossReferrals.map((r) => r.id)]);
    const outsiders = await this.prisma.staff.findMany({
      where: { id: { in: [...crossSeekers, ...crossReferrals].map((p) => p.registeredByStaffId).filter((id): id is string => Boolean(id)) } },
      select: { id: true, code: true, name: true, role: true },
    });
    const registrarOf = (id: string | null) => team.find((row) => row.id === id) ?? outsiders.find((row) => row.id === id) ?? null;
    const isPending = (rows: { status: string; vendor: string | null }[]) => isWaitingForTeamLead(rows[0]);
    const approvalOf = (personId: string, registeredByStaffId: string | null, pending: boolean): VerifyRow['approval'] => {
      if (fromAnotherTeam.has(personId)) return { canDecide: true, needsAnotherTeamLead: true, fromAnotherTeam: true, reason: null };
      if (registeredByStaffId === actor.id) {
        return { canDecide: false, needsAnotherTeamLead: true, fromAnotherTeam: false, reason: pending ? SELF_APPROVAL_REFUSED : SELF_CHECK_REFUSED };
      }
      return { canDecide: true, needsAnotherTeamLead: false, fromAnotherTeam: false, reason: null };
    };
    const allWaiting = [...waiting, ...crossSeekers];
    const waitingIds = new Set(allWaiting.filter((s) => s.identityVerifications[0]?.status === 'pending').map((s) => s.id));
    // His own registrations show only while their other ID waits (for another Team Lead): he can't check them himself.
    const crossRecentRows = crossSeekers.filter((s) => !waitingIds.has(s.id));
    const seekers = [
      ...allWaiting.filter((s) => waitingIds.has(s.id)),
      ...recent.filter((s) => !waitingIds.has(s.id) && s.registeredByStaffId !== actor.id),
      ...crossRecentRows,
    ];
    const checked = await this.prisma.teamLeadCheck.findMany({ where: { subjectType: 'job_seeker', subjectId: { in: seekers.map((s) => s.id) } }, select: { subjectId: true } });
    const allReferrals = [...referrals, ...crossReferrals];
    const verificationIds = [...seekers, ...allReferrals].flatMap((s) => s.identityVerifications.map((v) => v.id));
    const details = await this.prisma.idCheckDetail.findMany({ where: { verificationId: { in: verificationIds } }, select: { verificationId: true, photoPath: true } });
    const photoKept = new Set(details.filter((d) => d.photoPath).map((d) => d.verificationId));
    const checkedIds = new Set(checked.map((row) => row.subjectId));
    type IdRow = Omit<(typeof seekers)[number]['identityVerifications'][number], 'createdAt' | 'anotherIdRequestedAt'> & { createdAt?: Date; anotherIdRequestedAt?: Date | null };
    const idCheckOf = (idCheck: IdRow | null) => {
      if (!idCheck) return null;
      const uidai = verifiedByUidai(idCheck);
      return {
        method: idCheck.method,
        status: idCheck.status,
        nameMatches: idCheck.nameMatches,
        isAdult: idCheck.isAdult,
        verifiedByUidai: uidai,
        /** Another ID waiting for this Team Lead's check (photo of the card + typed number). */
        waitingForTeamLead: isWaitingForTeamLead(idCheck),
        /** 3 Dec: a genuine Aadhaar whose name differs, waiting for this Team Lead's decision. */
        nameReview: isAadhaarNameReview(idCheck),
        /** 4 Dec: "Aadhaar partly verified" and someone asked him for another ID (it keeps waiting). */
        anotherIdRequested: isAadhaarNameReview(idCheck) && Boolean(idCheck.anotherIdRequestedAt),
        maskedReference: uidai ? maskedAadhaarReference(idCheck.last4) : null,
        idNumberLast4: idCheck.method !== 'aadhaar_qr' ? idCheck.last4 : null,
        phoneLinked: uidai ? idCheck.phoneLinked : null,
        idPhotoKept: photoKept.has(idCheck.id),
        /** Kept for older screens: the same as idPhotoKept. */
        qrPhotoKept: photoKept.has(idCheck.id),
      };
    };
    const signalsOf = (idCheck: IdRow | null) => {
      const signals: string[] = [];
      if (isAadhaarNameReview(idCheck)) signals.push('Aadhaar partly verified: compare and decide');
      else if (isWaitingForTeamLead(idCheck)) signals.push('ID card photo to check');
      if (idCheck?.status === 'failed') signals.push('ID check failed');
      if (idCheck && idCheck.nameMatches === false) signals.push('Name does not match the ID');
      if (idCheck && verifiedByUidai(idCheck) && idCheck.phoneLinked === 'not_linked') signals.push('Phone not linked to the Aadhaar');
      if (!idCheck || (idCheck.status !== 'verified' && idCheck.status !== 'pending')) signals.push('ID not verified yet');
      return signals;
    };
    // The same-ID warning names only people in this Team Lead's team (review on #231).
    const sameScope = { seekers: this.registeredOrAssigned(people, appAgents), referrals: { registeredByStaffId: { in: people } } as Prisma.ReferralWhereInput };
    const rows: VerifyRow[] = [];
    for (const seeker of seekers.filter((s) => waitingIds.has(s.id) || !checkedIds.has(s.id))) {
      const duplicateWhere: Prisma.JobSeekerWhereInput[] = [];
      if (seeker.whatsappPhone) duplicateWhere.push({ whatsappPhone: seeker.whatsappPhone }, { phone: seeker.whatsappPhone });
      if (seeker.dateOfBirth) duplicateWhere.push({ name: { equals: seeker.name, mode: 'insensitive' }, dateOfBirth: seeker.dateOfBirth });
      const duplicates = duplicateWhere.length
        ? await this.prisma.jobSeeker.findMany({ where: { id: { not: seeker.id }, anonymisedAt: null, OR: duplicateWhere }, select: { code: true }, take: 3 })
        : [];
      const idCheck = seeker.identityVerifications[0] ?? null;
      const same = idCheck?.last4 ? await this.sameIdAs(idCheck.method, idCheck.last4, { jobSeekerId: seeker.id }, sameScope) : NO_SAME_ID;
      const signals = signalsOf(idCheck);
      if (same.codes.length || same.outside) signals.unshift('Same ID as another person');
      if (duplicates.length) signals.unshift('Possible duplicate');
      const approval = approvalOf(seeker.id, seeker.registeredByStaffId, isPending(seeker.identityVerifications));
      // 4 Dec 2026 (§4): the Aadhaar's details next to the registered ones, only on a row waiting for
      // this Team Lead's own decision (never on a row he may only look at).
      let comparison: Comparison | null = null;
      if (idCheck && isAadhaarNameReview(idCheck) && approval.canDecide) {
        const detail = await this.prisma.idCheckDetail.findUnique({ where: { verificationId: idCheck.id }, select: { nameOnId: true, dateOfBirth: true, gender: true, area: true, pincode: true } });
        if (detail?.nameOnId) {
          comparison = comparisonOf(
            { verificationId: idCheck.id, createdAt: idCheck.createdAt ?? new Date(0), phoneLinked: idCheck.phoneLinked ?? null, anotherIdRequestedAt: idCheck.anotherIdRequestedAt ?? null, aadhaar: { name: detail.nameOnId, dateOfBirth: detail.dateOfBirth, gender: detail.gender, area: detail.area, pincode: detail.pincode } },
            seeker,
          );
        }
      }
      rows.push({
        subjectType: 'job_seeker',
        person: { id: seeker.id, code: seeker.code, name: seeker.name },
        jobSeeker: { id: seeker.id, code: seeker.code, name: seeker.name },
        trade: seeker.trades[0]?.trade ?? null,
        registeredBy: registrarOf(seeker.registeredByStaffId ?? appAgents.get(seeker.id) ?? null),
        registeredAt: seeker.createdAt.toISOString(),
        paid: Boolean(seeker.paymentReceivedAt),
        /** Rev 211: paid, and the ID check has not passed — "Paid, waiting for ID" (view only). */
        stage: seeker.status === PAID_WAITING_ID ? PAID_WAITING_ID_LABEL : null,
        hasSelfie: Boolean(seeker.photoStoragePath),
        idCheck: idCheckOf(idCheck),
        approval,
        comparison,
        duplicates: duplicates.map((row) => row.code),
        sameIdAs: same.codes,
        sameIdOutside: same.outside,
        signals,
        verdict: duplicates.length ? 'Possible duplicate' : signals.filter((s) => s !== 'ID not verified yet').length ? signals[0] : 'Looks normal',
      });
    }
    for (const referral of allReferrals) {
      const idCheck = referral.identityVerifications[0] ?? null;
      if (idCheck?.status !== 'pending') continue;
      const same = idCheck.last4 ? await this.sameIdAs(idCheck.method, idCheck.last4, { referralId: referral.id }, sameScope) : NO_SAME_ID;
      const signals = signalsOf(idCheck);
      if (same.codes.length || same.outside) signals.unshift('Same ID as another person');
      rows.push({
        subjectType: 'referral',
        person: { id: referral.id, code: referral.code, name: referral.name },
        jobSeeker: null,
        trade: null,
        registeredBy: registrarOf(referral.registeredByStaffId),
        registeredAt: referral.createdAt.toISOString(),
        paid: false,
        hasSelfie: Boolean(referral.photoStoragePath),
        idCheck: idCheckOf(idCheck),
        approval: approvalOf(referral.id, referral.registeredByStaffId, isPending(referral.identityVerifications)),
        duplicates: [],
        sameIdAs: same.codes,
        sameIdOutside: same.outside,
        signals,
        verdict: signals[0] ?? 'Looks normal',
      });
    }
    const rank = (row: VerifyRow) => (row.idCheck?.waitingForTeamLead && row.approval.canDecide ? 3 : row.idCheck?.waitingForTeamLead ? 2 : row.verdict !== 'Looks normal' ? 1 : 0);
    rows.sort((a, b) => rank(b) - rank(a));
    // 4 Dec 2026 (design §6): by default only what needs him — waiting for him (a partly verified
    // Aadhaar or another ID), another ID, or any warning; automatic passes are folded away.
    for (const row of rows) {
      const otherId = Boolean(row.idCheck && row.idCheck.method !== 'aadhaar_qr' && row.idCheck.method !== 'aadhaar_older_check');
      row.needsTeamLead = Boolean(row.idCheck?.waitingForTeamLead) || otherId || row.verdict !== 'Looks normal';
    }
    const needing = rows.filter((row) => row.needsTeamLead);
    const automatic = rows.filter((row) => !row.needsTeamLead);
    const [checkedThisMonth, fakesThisMonth] = await Promise.all([
      this.prisma.teamLeadCheck.count({ where: { subjectType: { in: ['job_seeker', 'referral'] }, checkedByStaffId: actor.id, createdAt: { gte: monthStart } } }),
      this.prisma.teamLeadCheck.count({ where: { subjectType: { in: ['job_seeker', 'referral'] }, checkedByStaffId: actor.id, verdict: 'fake', createdAt: { gte: monthStart } } }),
    ]);
    return {
      summary: {
        toCheck: needing.length,
        /** Verified automatically · no action needed (folded away on T-Verify). */
        automatic: automatic.length,
        idCardsToCheck: rows.filter((row) => row.idCheck?.waitingForTeamLead && row.approval.canDecide).length,
        needsAnotherTeamLead: rows.filter((row) => row.approval.fromAnotherTeam).length,
        possibleDuplicates: rows.filter((row) => row.duplicates.length || row.sameIdAs.length || row.sameIdOutside).length,
        checkedThisMonth,
        fakesThisMonth,
      },
      rows: [...needing.slice(0, 30), ...automatic.slice(0, 20)],
    };
  }

  /**
   * A registration this Team Lead may open ('view') or check ('decide'): one from their team (the
   * registering agent, or for an app sign-up the agent it is assigned to — #144), or — rev 169 — one
   * they may check for another team of their city (OtherIdApprovalService), and that only while
   * something waits for it (an other ID pending, or no registration check yet). Checking one's own
   * registration is refused for every kind of check.
   */
  private async requireTeamSubject(actor: Actor, subjectType: 'job_seeker' | 'referral', id: string, purpose: 'view' | 'decide') {
    const team = await this.screens.members(actor);
    const select = { id: true, code: true, city: true, photoStoragePath: true, registeredByStaffId: true } as const;
    const subject =
      subjectType === 'job_seeker'
        ? await this.prisma.jobSeeker.findUnique({ where: { id }, select })
        : await this.prisma.referral.findUnique({ where: { id }, select });
    if (!subject) throw new NotFoundException('Not a registration from your team');
    const own = subject.registeredByStaffId === actor.id;
    const owner = subjectType === 'job_seeker' ? await this.registrationOwner(subject.id, subject.registeredByStaffId) : subject.registeredByStaffId;
    const inTeam = own || (owner !== null && team.some((row) => row.id === owner));
    const routed = { ...subject, subjectType };
    const pendingWhere = WAITING_FOR_TEAM_LEAD;
    const pending = this.approvals
      ? subjectType === 'job_seeker'
        ? await this.prisma.identityVerification.findFirst({ where: { jobSeekerId: subject.id, ...pendingWhere }, select: { id: true } })
        : await this.prisma.referralIdentityVerification.findFirst({ where: { referralId: subject.id, ...pendingWhere }, select: { id: true } })
      : null;
    if (pending && this.approvals) {
      const right = await this.approvals.rightFor(actor, routed);
      if (right.allowed) return subject;
      if (inTeam && purpose === 'view') return subject;
      if (inTeam) throw new ForbiddenException(right.reason ?? SELF_APPROVAL_REFUSED);
      throw new NotFoundException('Not a registration from your team');
    }
    // The general check follows the same rule (rev 169). Never one's own.
    if (purpose === 'decide' && own) throw new ForbiddenException(SELF_CHECK_REFUSED);
    if (inTeam) return subject;
    // Another team's registration: only while it still waits for its check (M-B), never afterwards.
    const checked = await this.prisma.teamLeadCheck.findFirst({ where: { subjectType, subjectId: subject.id }, select: { id: true } });
    if (!checked && this.approvals && (await this.approvals.rightFor(actor, routed)).allowed) return subject;
    throw new NotFoundException('Not a registration from your team');
  }

  /** The selfie of a registration from the team, through a short-lived private link (audited). */
  async selfie(actor: Actor, id: string, subjectTypeText?: string) {
    const subjectType = subjectTypeText === 'referral' ? 'referral' : 'job_seeker';
    const subject = await this.requireTeamSubject(actor, subjectType, id, 'view');
    if (!subject.photoStoragePath || !this.candidatePhotos) return { url: null, expiresInSeconds: 0 };
    const url = await this.candidatePhotos.signedUrl(subject.photoStoragePath, CANDIDATE_PHOTO_LINK_TTL_SECONDS);
    await this.audit.log({ actorId: actor.id, action: 'team_lead.selfie_viewed', entityType: subjectType, entityCode: subject.code, changedFields: [] });
    return { url, expiresInSeconds: CANDIDATE_PHOTO_LINK_TTL_SECONDS };
  }

  /**
   * "Looks right" or "Fake · flag it" (opens a flag the Manager sees). A
   * pending other ID is approved (verified) or rejected (failed) by this
   * decision; every ID photo of the person is then deleted (audited).
   */
  /**
   * 1 Dec (owner): job seekers and partners (other than this one) whose ID is the same type with
   * the same last 4 characters — verified or waiting for a check. Only the last 4 are kept (never
   * the full number), so the Team Lead compares the cards. People in his team are named (up to 3);
   * anyone else is only counted, since their records are not his to see (review on #231).
   */
  private async sameIdAs(
    method: string,
    last4: string,
    self: { jobSeekerId?: string; referralId?: string },
    scope: { seekers: Prisma.JobSeekerWhereInput; referrals: Prisma.ReferralWhereInput },
  ): Promise<{ codes: string[]; outside: number }> {
    const live = ['verified', 'pending'];
    const [seekers, partners] = await Promise.all([
      this.prisma.identityVerification.findMany({
        where: { method, last4, status: { in: live }, jobSeeker: { anonymisedAt: null, ...(self.jobSeekerId ? { id: { not: self.jobSeekerId } } : {}) } },
        select: { jobSeekerId: true },
        take: 20,
      }),
      this.prisma.referralIdentityVerification.findMany({
        where: { method, last4, status: { in: live }, ...(self.referralId ? { referralId: { not: self.referralId } } : {}) },
        select: { referralId: true },
        take: 20,
      }),
    ]);
    const seekerIds = [...new Set(seekers.map((row) => row.jobSeekerId))];
    const partnerIds = [...new Set(partners.map((row) => row.referralId))];
    const [ownSeekers, ownPartners] = await Promise.all([
      seekerIds.length ? this.prisma.jobSeeker.findMany({ where: { AND: [{ id: { in: seekerIds } }, scope.seekers] }, select: { code: true } }) : Promise.resolve([]),
      partnerIds.length ? this.prisma.referral.findMany({ where: { AND: [{ id: { in: partnerIds } }, scope.referrals] }, select: { code: true } }) : Promise.resolve([]),
    ]);
    const codes = [...ownSeekers.map((row) => row.code), ...ownPartners.map((row) => row.code)];
    return { codes: codes.slice(0, 3), outside: seekerIds.length + partnerIds.length - codes.length };
  }

  async checkRegistration(actor: Actor, id: string, body: { verdict?: string; note?: string; subjectType?: string } & Record<string, unknown>) {
    const decision = parseRegistrationDecision(body);
    const { note } = decision;
    const subjectType = body?.subjectType === 'referral' ? 'referral' : 'job_seeker';
    const subject = await this.requireTeamSubject(actor, subjectType, id, 'decide');
    // 4 Dec 2026 (§5 E): "Ask for another ID" keeps the Aadhaar waiting; it is not a registration check.
    if (decision.verdict === 'another_id') {
      if (!this.otherIds) throw new BadRequestException('ID checks are not available');
      return this.otherIds.askForAnotherId(subjectType, subject.id, actor, this.clock.now(), note);
    }
    const verdict = decision.verdict;
    // One general check per person (L-8): a second tap, or the Manager's fallback at the same moment, gets 409.
    const result = await oneRegistrationCheck(this.prisma, subjectType, subject.id, async () => {
      // The ID decision first: anything it refuses (under-18 stop, not this Team Lead's to decide, photo
      // gone or not opened, a tick or reason missing, decided a moment ago) leaves everything as it was —
      // no check row, no flag, no photo deleted. Then the ID photos (QR or card) go, as they are kept
      // only until this check.
      let otherIdDecided: 'verified' | 'failed' | null = null;
      let photosDeleted = 0;
      if (this.otherIds) {
        const decided = await this.otherIds.recordDecision(subjectType, subject.id, verdict, actor, this.clock.now(), decision.input);
        otherIdDecided = decided.otherIdDecided;
        photosDeleted = decided.photosDeleted;
      } else if (this.idPhotos) {
        photosDeleted = await this.idPhotos.deletePhotos(subjectType, subject.id, verdict === 'ok' ? 'team_lead_approved' : 'team_lead_rejected', actor.id, this.clock.now());
      }
      let flagId: string | null = null;
      if (decision.flagged) {
        flagId = await this.raiseForManager(actor, 'registration_suspect', subjectType, subject.id, subject.registeredByStaffId, {
          [subjectType === 'referral' ? 'referralCode' : 'jobSeekerCode']: subject.code,
          note,
        });
      }
      const check = await this.prisma.teamLeadCheck.create({
        data: { subjectType, subjectId: subject.id, verdict: decision.checkVerdict, note: note || null, flagId, checkedByStaffId: actor.id, createdAt: this.clock.now() },
      });
      await this.audit.log({ actorId: actor.id, action: `team_lead.registration_${decision.checkVerdict}`, entityType: subjectType, entityCode: subject.code, after: { verdict: decision.checkVerdict, flagId, otherIdDecided } });
      return { id: check.id, verdict: decision.checkVerdict, flagId, otherIdDecided, idPhotoDeleted: photosDeleted > 0, qrPhotoDeleted: photosDeleted > 0 };
    });
    // Rev 211 (replaces the 22 Nov automatic payment link): an approved other ID of a paid job seeker
    // starts his 30 days and tells him (after the check is saved). followUp says what happened.
    const followUp = this.otherIds
      ? await this.otherIds.afterDecision(subjectType, subject.id, result.otherIdDecided, actor, this.clock.now())
      : { status: 'none' as const, reason: null };
    return { ...result, followUp };
  }

  // -------------------------------------------------------------- visits

  /** T-Visits: the team's shop visits on a day, with their proof and any visit flags. */
  async visits(actor: Actor, dateText?: string) {
    const team = await this.screens.members(actor);
    const ids = team.map((row) => row.id);
    const now = this.clock.now();
    const day = dateText && /^\d{4}-\d{2}-\d{2}$/.test(dateText) ? dateText : istDayKey(now);
    const start = istStartOfDay(day);
    const end = new Date(start.getTime() + DAY_MS);
    const visits = await this.prisma.businessVisit.findMany({
      where: { staffId: { in: ids }, visitedAt: { gte: start, lt: end } },
      select: {
        id: true, staffId: true, shopName: true, visitedAt: true, startedAt: true, durationSeconds: true, outcome: true, boardPhotoPath: true, selfieUrl: true,
        latitude: true, longitude: true,
        proofDistanceMeters: true, gpsSuspect: true, geofenceFlag: true, purpose: true, business: { select: { id: true, name: true, code: true, latitude: true, longitude: true, mapsLatitude: true, mapsLongitude: true } },
      },
      orderBy: { visitedAt: 'asc' },
    });
    const openFlags = await this.prisma.reviewFlag.findMany({
      where: { status: 'open', kind: { in: VISIT_FLAG_KINDS }, raisedForStaffId: { in: ids } },
      select: { id: true, code: true, kind: true, subjectType: true, subjectId: true, details: true },
    });
    const checks = await this.prisma.teamLeadCheck.findMany({ where: { subjectType: 'business_visit', subjectId: { in: visits.map((v) => v.id) } }, orderBy: { createdAt: 'desc' } });
    const flagsFor = (visitId: string) =>
      openFlags.filter((flag) => (flag.subjectType === 'business_visit' && flag.subjectId === visitId) || (flag.details as Record<string, unknown> | null)?.visitId === visitId);
    const pinWarn = photoPinWarningMeters();
    const rows = visits.map((visit) => {
      const flags = flagsFor(visit.id);
      // 1 Dec (owner): the shop photo's distance from the business's pin; over 200 m is a warning.
      const pinDistanceMeters = metresFromPin(visit.business, visit);
      const check = checks.find((row) => row.subjectId === visit.id) ?? null;
      return {
        id: visit.id,
        agent: team.find((row) => row.id === visit.staffId) ?? null,
        shop: visit.business?.name ?? visit.shopName ?? 'Shop',
        businessCode: visit.business?.code ?? null,
        at: (visit.startedAt ?? visit.visitedAt).toISOString(),
        durationSeconds: visit.durationSeconds,
        proof: {
          boardPhoto: Boolean(visit.boardPhotoPath),
          selfie: Boolean(visit.selfieUrl),
          gpsOk: !visit.gpsSuspect && (pinDistanceMeters === null ? !visit.geofenceFlag : pinDistanceMeters <= pinWarn) && (visit.proofDistanceMeters === null || visit.proofDistanceMeters <= 150),
          distanceMeters: visit.proofDistanceMeters === null ? null : Math.round(visit.proofDistanceMeters),
          pinDistanceMeters,
          pinWarnAboveMeters: pinWarn,
        },
        outcome: visit.outcome,
        flags: flags.map((flag) => ({ id: flag.id, code: flag.code, kind: flag.kind })),
        check: check ? { verdict: check.verdict, at: check.createdAt.toISOString() } : null,
      };
    });
    const agreements = await this.prisma.businessAgreement.findMany({ where: { signedAt: { gte: start, lt: end }, business: { accountAgentId: { in: ids } } }, select: { businessId: true } });
    // 22 Nov (rev 208): revisits his agents closed in the last 30 days, with the reason (nothing is deleted).
    const closed = await this.prisma.businessVisit.findMany({
      where: { staffId: { in: ids }, revisitClosedAt: { gte: new Date(end.getTime() - 30 * DAY_MS), lt: end } },
      orderBy: { revisitClosedAt: 'desc' },
      take: 100,
      select: { id: true, staffId: true, shopName: true, outcome: true, visitedAt: true, revisitClosedAt: true, revisitClosedReason: true, revisitClosedNote: true, revisitClosedByStaffId: true, business: { select: { name: true, code: true } } },
    });
    // 5 Dec (Team Lead plan M-2): flagged visits not checked yet on any of the last 30 days, by day,
    // so an earlier day stays reachable from the day picker and the badge counts them all.
    const flaggedVisitIds = [
      ...new Set(
        openFlags
          .map((flag) => (flag.subjectType === 'business_visit' ? flag.subjectId : String((flag.details as Record<string, unknown> | null)?.visitId ?? '')))
          .filter(Boolean),
      ),
    ];
    const flaggedVisits = flaggedVisitIds.length
      ? await this.prisma.businessVisit.findMany({
          where: { id: { in: flaggedVisitIds }, staffId: { in: ids }, visitedAt: { gte: new Date(now.getTime() - 30 * DAY_MS) } },
          select: { id: true, visitedAt: true, startedAt: true },
        })
      : [];
    const checkedFlagged = flaggedVisits.length
      ? new Set((await this.prisma.teamLeadCheck.findMany({ where: { subjectType: 'business_visit', subjectId: { in: flaggedVisits.map((v) => v.id) } }, select: { subjectId: true } })).map((c) => c.subjectId))
      : new Set<string>();
    const toCheckByDay = new Map<string, number>();
    for (const visit of flaggedVisits) {
      if (checkedFlagged.has(visit.id)) continue;
      const key = istDayKey(visit.visitedAt);
      toCheckByDay.set(key, (toCheckByDay.get(key) ?? 0) + 1);
    }
    return {
      date: day,
      toCheckDays: [...toCheckByDay.entries()].sort(([a], [b]) => b.localeCompare(a)).map(([date, count]) => ({ date, count })),
      closedRevisits: closed.map((v) => ({
        id: v.id,
        agent: team.find((row) => row.id === (v.revisitClosedByStaffId ?? v.staffId)) ?? null,
        shop: v.business?.name ?? v.shopName ?? 'Shop',
        businessCode: v.business?.code ?? null,
        lastVisitAt: v.visitedAt.toISOString(),
        outcome: v.outcome,
        closedAt: v.revisitClosedAt!.toISOString(),
        reason: v.revisitClosedReason,
        note: v.revisitClosedNote,
      })),
      summary: {
        visits: rows.length,
        toCheck: rows.filter((row) => row.flags.length && !row.check).length,
        /** Unchecked flagged visits on every day of the last 30 (the menu badge). */
        toCheckAllDays: [...toCheckByDay.values()].reduce((sum, n) => sum + n, 0),
        signedUp: new Set(agreements.map((row) => row.businessId)).size,
      },
      rows,
    };
  }

  /** The visit's name-board photo and selfie, through short-lived private links only. */
  async visitPhotos(actor: Actor, visitId: string) {
    const visit = await this.requireTeamVisit(actor, visitId);
    const sign = async (path: string | null) => {
      if (!path || !this.photoStore.signedUrl) return null;
      return this.photoStore.signedUrl(path, BUSINESS_PHOTO_LINK_TTL_SECONDS);
    };
    const result = { boardPhoto: await sign(visit.boardPhotoPath), selfie: await sign(visit.selfieUrl), expiresInSeconds: BUSINESS_PHOTO_LINK_TTL_SECONDS };
    await this.audit.log({ actorId: actor.id, action: 'team_lead.visit_photos_viewed', entityType: 'business_visit', entityCode: visit.id, changedFields: [] });
    return result;
  }

  /** "Looks right" closes the visit's open flags; "Flag" opens one the Manager sees. */
  async checkVisit(actor: Actor, visitId: string, body: { verdict?: string; note?: string }) {
    const verdict = body?.verdict === 'flag' ? 'flagged' : body?.verdict === 'ok' ? 'ok' : null;
    if (!verdict) throw new BadRequestException('verdict is ok or flag');
    const note = String(body?.note ?? '').trim();
    if (verdict === 'flagged' && !note) throw new BadRequestException('Say what is wrong with the visit');
    const visit = await this.requireTeamVisit(actor, visitId);
    let flagId: string | null = null;
    if (verdict === 'ok') {
      const open = await this.prisma.reviewFlag.findMany({
        where: { status: 'open', kind: { in: VISIT_FLAG_KINDS }, raisedForStaffId: visit.staffId, OR: [{ subjectType: 'business_visit', subjectId: visit.id }, { details: { path: ['visitId'], equals: visit.id } }] },
        select: { id: true },
      });
      for (const flag of open) {
        await this.flags.resolve(flag.id, actor, { status: 'dismissed', resolution: note || 'Checked the proof: the visit looks right' });
      }
    } else {
      flagId = await this.raiseForManager(actor, 'visit_flagged', 'business_visit', visit.id, visit.staffId, { visitId: visit.id, note });
    }
    await this.prisma.teamLeadCheck.create({
      data: { subjectType: 'business_visit', subjectId: visit.id, verdict, note: note || null, flagId, checkedByStaffId: actor.id, createdAt: this.clock.now() },
    });
    await this.audit.log({ actorId: actor.id, action: `team_lead.visit_${verdict}`, entityType: 'business_visit', entityCode: visit.id, after: { verdict, flagId } });
    return { verdict, flagId };
  }

  private async requireTeamVisit(actor: Actor, visitId: string) {
    const team = await this.screens.members(actor);
    const visit = await this.prisma.businessVisit.findUnique({ where: { id: visitId }, select: { id: true, staffId: true, boardPhotoPath: true, selfieUrl: true } });
    if (!visit || !team.some((row) => row.id === visit.staffId)) throw new NotFoundException('Not a visit by your team');
    return visit;
  }

  // ------------------------------------------------------------- quality

  /**
   * T-Quality: recorded calls by the team in the last 7 days. The system picks
   * up to 3 a day not yet scored (spread across agents, newest first); the
   * Team Lead can score any of them. Minimal on purpose: a six-item checklist.
   */
  async quality(actor: Actor) {
    const team = await this.screens.members(actor);
    const ids = team.map((row) => row.id);
    const now = this.clock.now();
    const monthStart = istStartOfDay(`${istDayKey(now).slice(0, 8)}01`);
    const calls = await this.prisma.callRecord.findMany({
      where: { staffId: { in: ids }, recordingStoragePath: { not: null }, recordingDeletedAt: null, createdAt: { gte: new Date(now.getTime() - 7 * DAY_MS) } },
      select: { id: true, code: true, staffId: true, subjectType: true, subjectId: true, startedAt: true, createdAt: true, durationSec: true, agentOutcome: true, purpose: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    const scores = await this.prisma.callQualityScore.findMany({ where: { callRecordId: { in: calls.map((c) => c.id) } } });
    const scored = new Set(scores.map((s) => s.callRecordId));
    const today = istDayKey(now);
    const picked: typeof calls = [];
    const seenAgents = new Set<string>();
    for (const call of calls.filter((c) => !scored.has(c.id) && istDayKey(c.createdAt) === today)) {
      if (picked.length >= CALLS_PICKED_PER_DAY) break;
      if (call.staffId && seenAgents.has(call.staffId) && calls.some((other) => other.staffId && !seenAgents.has(other.staffId) && !scored.has(other.id) && istDayKey(other.createdAt) === today)) continue;
      picked.push(call);
      if (call.staffId) seenAgents.add(call.staffId);
    }
    const subjects = await this.screens.subjectNames(calls);
    const monthScores = await this.prisma.callQualityScore.findMany({ where: { staffId: { in: ids }, createdAt: { gte: monthStart } }, select: { staffId: true, score: true } });
    const byAgent = team
      .map((member) => {
        const mine = monthScores.filter((s) => s.staffId === member.id);
        return { staff: member, listened: mine.length, average: mine.length ? Math.round(mine.reduce((sum, s) => sum + s.score, 0) / mine.length) : null };
      })
      .filter((row) => row.listened > 0);
    const lowest = [...byAgent].sort((a, b) => (a.average ?? 0) - (b.average ?? 0))[0] ?? null;
    const row = (call: (typeof calls)[number]) => {
      const score = scores.find((s) => s.callRecordId === call.id) ?? null;
      return {
        id: call.id,
        code: call.code,
        agent: team.find((m) => m.id === call.staffId) ?? null,
        with: subjects.get(`${call.subjectType}:${call.subjectId}`) ?? null,
        at: (call.startedAt ?? call.createdAt).toISOString(),
        durationSec: call.durationSec,
        result: call.agentOutcome ?? call.purpose ?? null,
        picked: picked.some((p) => p.id === call.id),
        score: score ? { score: score.score, checks: score.checks, note: score.note, flagged: score.flagged } : null,
      };
    };
    return {
      checklist: QUALITY_CHECKLIST,
      summary: {
        toListen: picked.length,
        listenedThisMonth: monthScores.length,
        teamAverage: monthScores.length ? Math.round(monthScores.reduce((sum, s) => sum + s.score, 0) / monthScores.length) : null,
        lowest: lowest ? { staff: lowest.staff, average: lowest.average } : null,
      },
      picked: picked.map(row),
      calls: calls.map(row),
    };
  }

  /** Saves (or replaces) the checklist score for one call by the team; "Flag this call" opens a flag. */
  async scoreCall(actor: Actor, callId: string, body: { checks?: unknown; note?: string; flag?: boolean }) {
    const team = await this.screens.members(actor);
    const call = await this.prisma.callRecord.findUnique({ where: { id: callId }, select: { id: true, code: true, staffId: true, recordingStoragePath: true } });
    if (!call || !team.some((row) => row.id === call.staffId)) throw new NotFoundException("Not a call by your team");
    if (!call.recordingStoragePath) throw new BadRequestException('This call has no recording to score');
    const checks = Array.isArray(body?.checks) ? body.checks.map((value) => value === true) : null;
    if (!checks || checks.length !== QUALITY_CHECKLIST.length) throw new BadRequestException(`checks is a list of ${QUALITY_CHECKLIST.length} yes/no answers`);
    const note = String(body?.note ?? '').trim().slice(0, 1000) || null;
    const score = scoreOf(checks);
    const flagged = body?.flag === true;
    if (flagged && !note) throw new BadRequestException('Say why the call is flagged');
    const now = this.clock.now();
    const saved = await this.prisma.callQualityScore.upsert({
      where: { callRecordId: call.id },
      create: { callRecordId: call.id, staffId: call.staffId as string, scoredByStaffId: actor.id, checks, score, note, flagged, createdAt: now },
      update: { scoredByStaffId: actor.id, checks, score, note, flagged: flagged || undefined },
    });
    let flagId: string | null = null;
    if (flagged) flagId = await this.raiseForManager(actor, 'call_flagged', 'call_record', call.id, call.staffId, { callCode: call.code, score, note });
    await this.audit.log({ actorId: actor.id, action: 'team_lead.call_scored', entityType: 'call_record', entityCode: call.code, after: { score, flagged, flagId } });
    return { id: saved.id, callId: call.id, score, flagged, flagId };
  }

  // -------------------------------------------------------------- notes

  async addNote(actor: Actor, staffId: string, body: { text?: string; kind?: string }) {
    const member = await this.screens.requireMember(actor, staffId);
    const text = String(body?.text ?? '').trim();
    if (!text) throw new BadRequestException('Write the note');
    if (text.length > 2000) throw new BadRequestException('Keep a note under 2,000 characters');
    // A Team Lead cannot give a written warning: they ask the Manager (POST /requests, written_warning).
    const kind = ['note', 'one_to_one', 'verbal_warning'].includes(String(body?.kind)) ? String(body?.kind) : 'note';
    const note = await this.prisma.staffCoachingNote.create({ data: { staffId: member.id, authorStaffId: actor.id, kind, text, createdAt: this.clock.now() } });
    await this.audit.log({ actorId: actor.id, action: 'team_lead.coaching_note_added', entityType: 'staff', entityCode: member.code, after: { kind } });
    return { id: note.id, kind: note.kind, text: note.text, at: note.createdAt.toISOString() };
  }

  // ------------------------------------------------------------ helpers

  /** Opens a flag owned by the Team Lead's Manager (the Team Lead is reporting it up). */
  private async raiseForManager(
    actor: Actor,
    kind: 'registration_suspect' | 'visit_flagged' | 'call_flagged',
    subjectType: string,
    subjectId: string,
    raisedForStaffId: string | null,
    details: Record<string, unknown>,
  ): Promise<string> {
    const chain = await this.scope.chainOf(actor.id);
    const flag = await this.flags.raise({
      kind,
      subjectType,
      subjectId,
      raisedForStaffId,
      details: { ...details, raisedByStaffId: actor.id },
      owner: { role: chain.manager ? 'manager' : 'ceo', staffId: chain.manager?.id ?? null, byStaffId: actor.id, note: String(details.note ?? '') || null },
    });
    return flag.id;
  }
}
