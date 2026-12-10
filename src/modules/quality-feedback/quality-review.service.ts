import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { managerTreeIds } from '../../common/rbac/manager-scope';
import { OwnTeam } from '../../common/rbac/own-team';
import { qualityAuditorScopeIds } from '../../common/rbac/quality-scope';
import { AttendanceClock } from '../attendance/attendance-clock';
import { WorkingDaysService } from '../attendance/working-days.service';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import { NotificationDraft, NotificationService } from '../notification/notification.service';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { notificationLink } from '../notification/notification.constants';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import {
  AUDIT_TYPE_LABELS,
  AuditType,
  NOTICE_ITEM,
  QUALITY_FORM_VERSION,
  QualityFormError,
  auditTypeOf,
  bandOf,
  containsPhoneNumber,
  maskPhonesInText,
  parseAnswers,
  parseCritical,
  qualityForm,
  scoreAudit,
} from '../screens-team-lead/quality';
import { loadQualitySettings } from '../screens-team-lead/quality-settings';
import { AuditThreadService } from './audit-thread.service';
import { AUDIT_SUBJECT, QualityBellsService } from './quality-bells.service';

const HOUR_MS = 3600 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Who may ask for a review of an audit of his own calls (a Team Lead may, when the auditor or the Manager wrote it). */
const AGENT_ROLES = ['call_agent', 'field_agent', 'team_lead'];
const OPEN_STATES = ['open', 'with_manager'];
/** The Team Lead may send a decided review to the Manager within this many working days of the decision. */
export const REVIEW_ESCALATE_WORKING_DAYS = 2;
/** A review nobody has decided reminds its decider after 2 working days and his boss after 4. */
export const REVIEW_REMIND_DECIDER_DAYS = 2;
export const REVIEW_REMIND_BOSS_DAYS = 4;
const REASON_MIN = 10;
const REASON_MAX = 300;
const STATUS_FILTERS = ['open', 'with_manager', 'decided', 'closed', 'all'];

export interface ReviewViewer {
  id: string;
  role: string;
}

type ReviewWithAudit = Prisma.CallQualityReviewGetPayload<{ include: { audit: true } }>;

interface ParsedChange {
  decision: 'kept' | 'changed';
  reason: string;
  answers?: ReturnType<typeof parseAnswers>;
  critical?: ReturnType<typeof parseCritical>;
  result?: ReturnType<typeof scoreAudit>;
}

/**
 * The three-way review of an audit (audit feedback to agents, 9 Dec 2026 plan, PR 5).
 *
 *  - The agent asks for a review of an audit of his own call, once, for `qualityReviewFlagHours` after the audit first
 *    became visible to him (counted from `sharedAt`). A system line goes into the audit's chat and the people in it hear.
 *  - Who decides is worked out from the audit type and the reporting line (`reviewerOf`), stored on the review, and
 *    checked again (still active, still in scope) on every request. The auditor decides his own audit; a Team Lead's
 *    audit goes to the Manager's Quality Auditor, else the Manager; a Manager's audit to the Manager; a CEO audit to the CEO.
 *  - Keeping the score changes nothing; changing it is the one allowed edit of someone else's audit: a new revision
 *    (`review_auditor` / `review_manager`), the first score stays in the history, `originalScore` is kept.
 *  - The agent's Team Lead may agree, or within 2 working days send it to the tie-breaker (the Manager; the CEO when the
 *    Manager decided first). Where the Manager decided a Team Lead's audit himself, or the CEO decided, it is final.
 *  - A review nobody decides reminds its decider after 2 working days and his boss after 4 (swept with the bells).
 * Every step is audit-logged, with no personal data.
 */
@Injectable()
export class QualityReviewService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly audit: AuditService,
    private readonly bells: QualityBellsService,
    private readonly threads: AuditThreadService,
    private readonly workingDays: WorkingDaysService,
    private readonly notifications: NotificationService,
    private readonly sources: NotificationSourcesService,
  ) {}

  onModuleInit(): void {
    this.sources.registerRequestSource('quality review reminders', (now) => this.syncWaiting(now));
  }

  // ------------------------------------------------------------ small helpers

  private reasonOf(body: unknown, what = 'reason'): string {
    const raw = (body as { reason?: unknown } | null | undefined)?.reason;
    if (typeof raw !== 'string') throw new BadRequestException(`Write the ${what}`);
    const text = raw.trim();
    if (text.length < REASON_MIN) throw new BadRequestException(`Write the ${what} in at least ${REASON_MIN} characters`);
    if (text.length > REASON_MAX) throw new BadRequestException(`Keep the ${what} under ${REASON_MAX} characters`);
    if (containsPhoneNumber(text)) throw new BadRequestException(`Do not write a phone number in the ${what}`);
    return text;
  }

  private async activeStaff(id: string | null | undefined) {
    if (!id) return null;
    return this.prisma.staff.findFirst({ where: { id, status: 'active' }, select: { id: true, name: true, role: true } });
  }

  private async activeCeo() {
    return this.prisma.staff.findFirst({ where: { role: 'ceo', status: 'active' }, orderBy: { createdAt: 'asc' }, select: { id: true, name: true, role: true } });
  }

  /** The agent's Team Lead and Manager from the reporting line, worked out now. */
  private async chainOf(agentId: string) {
    return new ReportingScopeService(this.prisma).chainOf(agentId);
  }

  /**
   * Who decides the review of an audit, and who breaks a tie, worked out from the audit type and the reporting line.
   * `tieBreakerId` is null when the decision is final.
   */
  async reviewerOf(audit: { staffId: string; scoredByStaffId: string; auditType: string | null }): Promise<{ deciderId: string | null; tieBreakerId: string | null; teamLeadId: string | null; managerId: string | null }> {
    const chain = await this.chainOf(audit.staffId);
    const scorer = await this.prisma.staff.findUnique({ where: { id: audit.scoredByStaffId }, select: { id: true, role: true, status: true } });
    const type = ((audit.auditType as AuditType | null) ?? (scorer ? auditTypeOf(scorer.role) : null) ?? 'team_lead') as AuditType;
    const managerId = chain.manager?.id ?? null;
    const manager = await this.activeStaff(managerId);
    const ceo = await this.activeCeo();
    const out = { deciderId: null as string | null, tieBreakerId: null as string | null, teamLeadId: chain.teamLead?.id ?? null, managerId };
    const scorerActive = scorer?.status === 'active';
    if (type === 'quality_auditor') {
      if (scorerActive && scorer?.role === 'quality_auditor') {
        out.deciderId = scorer.id;
        out.tieBreakerId = manager?.id ?? ceo?.id ?? null;
      } else {
        out.deciderId = manager?.id ?? ceo?.id ?? null;
        out.tieBreakerId = manager ? (ceo?.id ?? null) : null;
      }
    } else if (type === 'team_lead') {
      const auditor = manager ? await this.prisma.staff.findFirst({ where: { role: 'quality_auditor', reportsToId: manager.id, status: 'active' }, select: { id: true } }) : null;
      if (auditor) {
        out.deciderId = auditor.id;
        out.tieBreakerId = manager?.id ?? null;
      } else {
        out.deciderId = manager?.id ?? ceo?.id ?? null; // the Manager decided it himself: final
      }
    } else if (type === 'manager') {
      const decider = scorerActive && scorer?.role === 'manager' ? scorer.id : (manager?.id ?? ceo?.id ?? null);
      out.deciderId = decider;
      out.tieBreakerId = ceo && ceo.id !== decider ? ceo.id : null;
    } else {
      out.deciderId = scorerActive && scorer?.role === 'ceo' ? scorer.id : (ceo?.id ?? null);
    }
    if (out.tieBreakerId === out.deciderId) out.tieBreakerId = null;
    return out;
  }

  /** One-day date used by the working-day calendar (an IST calendar date at UTC midnight). */
  private dateOf(dayKey: string): Date {
    return new Date(`${dayKey}T00:00:00.000Z`);
  }

  private plusDays(dayKey: string, days: number): string {
    return istDayKey(new Date(istStartOfDay(dayKey).getTime() + days * DAY_MS));
  }

  /** The moment the Team Lead's 2 working days after a decision end (the end of the second working day, IST). */
  async escalateUntil(decidedAt: Date): Promise<Date> {
    const key = istDayKey(decidedAt);
    const calendar = await this.workingDays.calendar(this.dateOf(this.plusDays(key, 1)), this.dateOf(this.plusDays(key, 14)));
    const last = calendar.workingDates[REVIEW_ESCALATE_WORKING_DAYS - 1];
    if (!last) return new Date(decidedAt.getTime() + 4 * DAY_MS);
    return istStartOfDay(this.plusDays(last.toISOString().slice(0, 10), 1));
  }

  /** Whole working days after the day `since` happened, up to and including today (IST). */
  private async workingDaysSince(since: Date, now: Date): Promise<number> {
    const from = this.plusDays(istDayKey(since), 1);
    const to = istDayKey(now);
    if (from > to) return 0;
    const calendar = await this.workingDays.calendar(this.dateOf(from), this.dateOf(to));
    return calendar.workingDates.length;
  }

  // ------------------------------------------------------------ who may see a review

  private async load(reviewId: string): Promise<ReviewWithAudit> {
    const review = await this.prisma.callQualityReview.findUnique({ where: { id: reviewId }, include: { audit: true } });
    if (!review) throw new NotFoundException('That review is not available to you');
    return review;
  }

  /** The viewer's place in the review, or 404 (an unknown review and one he has no part in look the same). */
  private async side(viewer: ReviewViewer, review: ReviewWithAudit): Promise<'ceo' | 'manager' | 'team_lead' | 'auditor'> {
    const notYours = new NotFoundException('That review is not available to you');
    const agentId = review.agentStaffId;
    if (viewer.role === 'ceo') return 'ceo';
    if (viewer.role === 'manager') {
      const tree = await managerTreeIds(this.prisma, viewer.id);
      if (tree.includes(agentId) || review.deciderStaffId === viewer.id || review.managerStaffId === viewer.id) return 'manager';
      throw notYours;
    }
    if (viewer.role === 'team_lead') {
      if (review.auditorStaffId === viewer.id || review.deciderStaffId === viewer.id || agentId === viewer.id) return 'team_lead';
      if (await new OwnTeam(this.prisma).includesAny(viewer.id, [agentId])) return 'team_lead';
      throw notYours;
    }
    if (viewer.role === 'quality_auditor') {
      if (review.deciderStaffId === viewer.id || review.auditorStaffId === viewer.id) return 'auditor';
      throw notYours;
    }
    throw notYours;
  }

  /** The decider must still be a person who can decide it: active, and the agent still in his scope (checked on every request). */
  private async stillInScope(person: ReviewViewer, agentId: string): Promise<boolean> {
    if (person.role === 'ceo') return true;
    if (person.role === 'manager') return (await managerTreeIds(this.prisma, person.id)).includes(agentId);
    if (person.role === 'quality_auditor') return (await qualityAuditorScopeIds(this.prisma, person.id)).includes(agentId);
    return false;
  }

  // ------------------------------------------------------------ the agent asks

  /** POST /me/quality/:auditId/review `{ reason }`. Once, and only while the window is open (counted from `sharedAt`). */
  async request(agent: ReviewViewer, auditId: string, body: unknown) {
    const now = this.clock.now();
    const audit = await this.prisma.callQualityScore.findUnique({ where: { id: auditId }, include: { review: true } });
    if (!audit || audit.staffId !== agent.id || !AGENT_ROLES.includes(agent.role) || !audit.sharedAt || audit.sharedAt.getTime() > now.getTime()) {
      throw new NotFoundException('That review is not yours');
    }
    const reason = this.reasonOf(body, 'reason');
    if (audit.review) throw new ConflictException({ statusCode: 409, code: 'REVIEW_ALREADY_ASKED', message: 'You already asked for a review of this call. It can be asked for once.' });
    const settings = await loadQualitySettings(this.prisma, now);
    const until = new Date(audit.sharedAt.getTime() + settings.reviewFlagHours * HOUR_MS);
    if (now.getTime() >= until.getTime()) {
      throw new ConflictException({ statusCode: 409, code: 'REVIEW_WINDOW_ENDED', message: 'The time to ask for a review of this call has ended.', reviewOpenUntil: until.toISOString() });
    }
    const who = await this.reviewerOf(audit);
    if (!who.deciderId) throw new ConflictException('Nobody is set up to decide this review yet. Please talk to your Team Lead.');
    let review;
    try {
      review = await this.prisma.$transaction(async (tx) => {
        const created = await tx.callQualityReview.create({
          data: {
            callQualityScoreId: audit.id,
            agentStaffId: agent.id,
            teamLeadStaffId: who.teamLeadId,
            auditorStaffId: audit.scoredByStaffId,
            deciderStaffId: who.deciderId,
            reason,
            status: 'open',
            createdAt: now,
          },
        });
        await tx.callQualityScore.update({ where: { id: audit.id }, data: { reviewStatus: 'requested' } });
        await tx.callQualityAuditMessage.create({
          data: { callQualityScoreId: audit.id, authorStaffId: agent.id, authorRole: agent.role, kind: 'review_requested', text: `Asked for a review: ${reason}`.slice(0, 500), createdAt: now },
        });
        return created;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException({ statusCode: 409, code: 'REVIEW_ALREADY_ASKED', message: 'You already asked for a review of this call. It can be asked for once.' });
      }
      throw e;
    }
    const call = await this.prisma.callRecord.findUnique({ where: { id: audit.callRecordId }, select: { code: true, startedAt: true, createdAt: true } });
    await this.audit.log({
      actorId: agent.id,
      action: 'quality.review_requested',
      entityType: 'call_record',
      entityCode: call?.code ?? audit.callRecordId,
      after: { auditId: audit.id, reviewId: review.id, deciderId: who.deciderId, score: audit.score },
    });
    await this.bells.onReviewRequested({
      reviewId: review.id,
      auditId: audit.id,
      agentId: agent.id,
      deciderId: who.deciderId,
      teamLeadId: who.teamLeadId,
      authorId: audit.scoredByStaffId,
      callAt: call?.startedAt ?? call?.createdAt ?? audit.createdAt,
    });
    return { id: review.id, auditId: audit.id, status: review.status, decidedBy: who.deciderId, createdAt: review.createdAt.toISOString() };
  }

  // ------------------------------------------------------------ reading

  /** GET /quality/reviews?status= — the reviews the viewer is part of, or in his scope (Manager: his tree; CEO: all). */
  async list(viewer: ReviewViewer, query: { status?: unknown }) {
    const status = typeof query?.status === 'string' && query.status ? query.status : 'open';
    if (!STATUS_FILTERS.includes(status)) throw new BadRequestException(`status is one of ${STATUS_FILTERS.join(', ')}`);
    let scope: Prisma.CallQualityReviewWhereInput;
    if (viewer.role === 'ceo') scope = {};
    else if (viewer.role === 'manager') scope = { OR: [{ agentStaffId: { in: await managerTreeIds(this.prisma, viewer.id) } }, { deciderStaffId: viewer.id }, { managerStaffId: viewer.id }] };
    else if (viewer.role === 'team_lead') scope = { OR: [{ agentStaffId: { in: await new OwnTeam(this.prisma).memberIds(viewer.id) } }, { auditorStaffId: viewer.id }, { agentStaffId: viewer.id }] };
    else if (viewer.role === 'quality_auditor') scope = { OR: [{ deciderStaffId: viewer.id }, { auditorStaffId: viewer.id }] };
    else throw new ForbiddenException('Reviews are for the people who decide them');
    const statusWhere: Prisma.CallQualityReviewWhereInput = status === 'all' ? {} : status === 'open' ? { status: { in: OPEN_STATES } } : { status };
    const where: Prisma.CallQualityReviewWhereInput = { AND: [scope, statusWhere] };
    const [rows, grouped] = await Promise.all([
      this.prisma.callQualityReview.findMany({ where, orderBy: { createdAt: 'desc' }, take: 100, include: { audit: { select: { id: true, callRecordId: true, score: true, originalScore: true, criticalFails: true, auditType: true, scoredByStaffId: true } } } }),
      this.prisma.callQualityReview.groupBy({ by: ['status'], where: scope, _count: { _all: true } }),
    ]);
    const people = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(rows.flatMap((r) => [r.agentStaffId, r.audit.scoredByStaffId, r.deciderStaffId].filter((x): x is string => Boolean(x))))] } }, select: { id: true, name: true, role: true } });
    const byId = new Map(people.map((p) => [p.id, p]));
    const calls = rows.length ? await this.prisma.callRecord.findMany({ where: { id: { in: rows.map((r) => r.audit.callRecordId) } }, select: { id: true, code: true } }) : [];
    const codes = new Map(calls.map((c) => [c.id, c.code]));
    const counts: Record<string, number> = { open: 0, with_manager: 0, decided: 0, closed: 0 };
    for (const g of grouped) counts[g.status] = g._count._all;
    return {
      status,
      counts,
      rows: rows.map((r) => ({
        id: r.id,
        auditId: r.audit.id,
        status: r.status,
        callCode: codes.get(r.audit.callRecordId) ?? null,
        agent: { id: r.agentStaffId, name: byId.get(r.agentStaffId)?.name ?? null },
        auditor: { id: r.audit.scoredByStaffId, name: byId.get(r.audit.scoredByStaffId)?.name ?? null, type: r.audit.auditType, label: r.audit.auditType ? (AUDIT_TYPE_LABELS[r.audit.auditType as AuditType] ?? null) : null },
        decider: r.deciderStaffId ? { id: r.deciderStaffId, name: byId.get(r.deciderStaffId)?.name ?? null } : null,
        score: r.audit.score,
        originalScore: r.audit.originalScore,
        criticalFail: r.audit.criticalFails.length > 0,
        decision: r.managerDecision ?? r.auditorDecision,
        createdAt: r.createdAt.toISOString(),
        decidedAt: (r.managerDecidedAt ?? r.auditorDecidedAt)?.toISOString() ?? null,
        mineToDecide: this.isMineToDecide(viewer, r),
      })),
    };
  }

  private isMineToDecide(viewer: ReviewViewer, r: { status: string; deciderStaffId: string | null; managerStaffId: string | null }): boolean {
    if (r.status === 'open') return r.deciderStaffId === viewer.id;
    if (r.status === 'with_manager') return r.managerStaffId === viewer.id;
    return false;
  }

  /** GET /quality/reviews/:id — the audit with its form, the reason, the history of the score and the chat. Marks the chat read. */
  async detail(viewer: ReviewViewer, reviewId: string) {
    const now = this.clock.now();
    const review = await this.load(reviewId);
    const side = await this.side(viewer, review);
    const audit = review.audit;
    const [call, agent, author, revisions, deciderRow, tie] = await Promise.all([
      this.prisma.callRecord.findUnique({ where: { id: audit.callRecordId }, select: { id: true, code: true, direction: true, durationSec: true, startedAt: true, createdAt: true } }),
      this.prisma.staff.findUnique({ where: { id: review.agentStaffId }, select: { id: true, name: true } }),
      this.prisma.staff.findUnique({ where: { id: audit.scoredByStaffId }, select: { id: true, name: true, role: true } }),
      this.prisma.callQualityRevision.findMany({ where: { callQualityScoreId: audit.id }, orderBy: { revision: 'asc' } }),
      review.deciderStaffId ? this.prisma.staff.findUnique({ where: { id: review.deciderStaffId }, select: { id: true, name: true, role: true } }) : null,
      review.managerStaffId ? this.prisma.staff.findUnique({ where: { id: review.managerStaffId }, select: { id: true, name: true, role: true } }) : null,
    ]);
    const changers = revisions.length ? await this.prisma.staff.findMany({ where: { id: { in: [...new Set(revisions.map((r) => r.changedByStaffId))] } }, select: { id: true, name: true } }) : [];
    const changerName = new Map(changers.map((c) => [c.id, c.name]));
    const thread = await this.threads.view(viewer, { id: audit.id, callRecordId: audit.callRecordId, staffId: audit.staffId, sharedAt: audit.sharedAt, createdAt: audit.createdAt, review: { status: review.status } }, now);
    await this.bells.onReviewOpened(viewer.id, audit.id);
    const can = await this.canDo(viewer, side, review, now);
    return {
      id: review.id,
      auditId: audit.id,
      status: review.status,
      reason: maskPhonesInText(review.reason),
      createdAt: review.createdAt.toISOString(),
      call: call ? { id: call.id, code: call.code, direction: call.direction, durationSec: call.durationSec, at: (call.startedAt ?? call.createdAt).toISOString() } : null,
      agent: agent ? { id: agent.id, name: agent.name } : null,
      auditor: author ? { id: author.id, name: author.name, role: author.role, type: audit.auditType, label: audit.auditType ? (AUDIT_TYPE_LABELS[audit.auditType as AuditType] ?? null) : null } : null,
      decider: deciderRow ? { id: deciderRow.id, name: deciderRow.name, role: deciderRow.role } : null,
      tieBreaker: tie ? { id: tie.id, name: tie.name, role: tie.role } : null,
      audit: {
        score: audit.score,
        originalScore: audit.originalScore,
        band: bandOf(audit.score, audit.criticalFails.length > 0),
        criticalFails: audit.criticalFails,
        criticalNotes: audit.criticalNotes,
        answers: audit.answers,
        note: maskPhonesInText(audit.note),
        strengths: maskPhonesInText(audit.strengths),
        revision: audit.revision,
      },
      outcome: {
        auditorDecision: review.auditorDecision,
        auditorReason: maskPhonesInText(review.auditorReason),
        auditorDecidedAt: review.auditorDecidedAt?.toISOString() ?? null,
        teamLeadAgrees: review.teamLeadAgrees,
        escalatedAt: review.escalatedAt?.toISOString() ?? null,
        managerDecision: review.managerDecision,
        managerReason: maskPhonesInText(review.managerReason),
        managerDecidedAt: review.managerDecidedAt?.toISOString() ?? null,
      },
      revisions: revisions.map((r) => ({
        revision: r.revision,
        score: r.score,
        source: r.source,
        reason: maskPhonesInText(r.reason),
        by: { name: changerName.get(r.changedByStaffId) ?? null, role: r.changedByRole },
        at: r.createdAt.toISOString(),
      })),
      form: qualityForm(),
      can,
      thread,
    };
  }

  private async canDo(viewer: ReviewViewer, side: string, review: ReviewWithAudit, now: Date) {
    const decide = review.status === 'open' && (await this.mayDecide(viewer, review));
    const tieBreak = review.status === 'with_manager' && (await this.mayTieBreak(viewer, review));
    let escalate = false;
    let escalateUntil: Date | null = null;
    let agree = false;
    if (side === 'team_lead' && review.status === 'decided' && review.auditorDecidedAt && (review.agentStaffId === viewer.id || (await new OwnTeam(this.prisma).includesAny(viewer.id, [review.agentStaffId])))) {
      agree = true;
      if (review.managerStaffId) {
        escalateUntil = await this.escalateUntil(review.auditorDecidedAt);
        escalate = now.getTime() < escalateUntil.getTime();
      }
    }
    return { decide, tieBreak, escalate, agree, escalateUntil: escalateUntil?.toISOString() ?? null };
  }

  // ------------------------------------------------------------ who may decide

  /** The stored decider (still active, agent still in his scope); the CEO may step in when that person has left. */
  private async mayDecide(viewer: ReviewViewer, review: ReviewWithAudit): Promise<boolean> {
    if (review.deciderStaffId === viewer.id) {
      if (!(await this.activeStaff(viewer.id))) return false;
      return this.stillInScope(viewer, review.agentStaffId);
    }
    if (viewer.role === 'ceo' && !(await this.activeStaff(review.deciderStaffId))) return true;
    return false;
  }

  private async mayTieBreak(viewer: ReviewViewer, review: ReviewWithAudit): Promise<boolean> {
    if (review.managerStaffId === viewer.id) {
      if (!(await this.activeStaff(viewer.id))) return false;
      return this.stillInScope(viewer, review.agentStaffId);
    }
    if (viewer.role === 'ceo' && !(await this.activeStaff(review.managerStaffId))) return true;
    return false;
  }

  // ------------------------------------------------------------ deciding

  private parseChange(body: unknown, direction: string | null): ParsedChange {
    const b = (body ?? {}) as Record<string, unknown>;
    if (b.decision !== 'kept' && b.decision !== 'changed') throw new BadRequestException("decision is 'kept' or 'changed'");
    const reason = this.reasonOf(b, 'reason');
    if (b.decision === 'kept') return { decision: 'kept', reason };
    try {
      const answers = parseAnswers(b.answers);
      const critical = parseCritical(b.criticalFails, b.criticalNotes);
      const result = scoreAudit(answers, critical.fails);
      if (critical.fails.includes(NOTICE_ITEM) && direction === 'inbound') throw new BadRequestException('The recording notice is for outgoing calls only');
      for (const [name, value] of Object.entries(critical.notes) as Array<[string, string | null]>) {
        if (value && containsPhoneNumber(value)) throw new BadRequestException(`Do not write a phone number in the ${name}`);
      }
      return { decision: 'changed', reason, answers, critical, result };
    } catch (e) {
      if (e instanceof QualityFormError) throw new BadRequestException(e.message);
      throw e;
    }
  }

  /** Writes the changed answers as a new revision of the audit (the first score stays in the history). */
  private async applyChange(tx: Prisma.TransactionClient, audit: ReviewWithAudit['audit'], change: ParsedChange, actor: ReviewViewer, source: 'review_auditor' | 'review_manager') {
    const first = await tx.callQualityRevision.findFirst({ where: { callQualityScoreId: audit.id }, select: { id: true } });
    if (!first) {
      await tx.callQualityRevision.create({
        data: {
          callQualityScoreId: audit.id,
          revision: audit.revision,
          answers: audit.answers === null ? Prisma.JsonNull : (audit.answers as Prisma.InputJsonValue),
          criticalFails: audit.criticalFails,
          criticalNotes: audit.criticalNotes === null ? Prisma.JsonNull : (audit.criticalNotes as Prisma.InputJsonValue),
          score: audit.score,
          changedByStaffId: audit.scoredByStaffId,
          changedByRole: audit.auditType ?? 'team_lead',
          reason: 'First audit',
          source: 'edit',
          createdAt: audit.createdAt,
        },
      });
    }
    const revision = audit.revision + 1;
    const result = change.result as ReturnType<typeof scoreAudit>;
    const critical = change.critical as ReturnType<typeof parseCritical>;
    const answers = change.answers as ReturnType<typeof parseAnswers>;
    const updated = await tx.callQualityScore.update({
      where: { id: audit.id },
      data: {
        checks: [],
        score: result.score,
        formVersion: QUALITY_FORM_VERSION,
        answers,
        criticalFails: critical.fails,
        criticalNotes: critical.notes,
        flagged: audit.flagged || result.criticalFail,
        revision,
        originalScore: audit.originalScore ?? audit.score,
      },
    });
    await tx.callQualityRevision.create({
      data: { callQualityScoreId: audit.id, revision, answers, criticalFails: critical.fails, criticalNotes: critical.notes, score: result.score, changedByStaffId: actor.id, changedByRole: actor.role, reason: change.reason, source },
    });
    return updated;
  }

  /** POST /quality/reviews/:id/decide — the person who decides: keep the score or change it, with a reason. */
  async decide(viewer: ReviewViewer, reviewId: string, body: unknown) {
    const now = this.clock.now();
    const review = await this.load(reviewId);
    await this.side(viewer, review);
    if (!(await this.mayDecide(viewer, review))) {
      if (review.deciderStaffId === viewer.id) throw new NotFoundException('That review is not available to you');
      throw new ForbiddenException('Only the person who decides this review can decide it');
    }
    if (review.status !== 'open') throw new ConflictException('This review is already decided');
    const call = await this.prisma.callRecord.findUnique({ where: { id: review.audit.callRecordId }, select: { code: true, direction: true } });
    const change = this.parseChange(body, call?.direction ?? null);
    const audit = review.audit;
    const who = await this.reviewerOf(audit);
    // A tie-break exists only while someone other than the decider can still break it (the stored value is kept for the Team Lead's step).
    const tieBreakerId = who.tieBreakerId && who.tieBreakerId !== viewer.id ? who.tieBreakerId : null;
    const source = viewer.role === 'manager' || viewer.role === 'ceo' ? 'review_manager' : 'review_auditor';
    const before = { score: audit.score, criticalFails: audit.criticalFails };
    const saved = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.callQualityReview.updateMany({
        where: { id: review.id, status: 'open' },
        data: {
          status: tieBreakerId ? 'decided' : 'closed',
          auditorDecision: change.decision,
          auditorReason: change.reason,
          auditorDecidedAt: now,
          deciderStaffId: viewer.id,
          managerStaffId: tieBreakerId,
        },
      });
      if (claimed.count === 0) throw new ConflictException('This review is already decided');
      const next = change.decision === 'changed' ? await this.applyChange(tx, audit, change, viewer, source) : audit;
      await tx.callQualityScore.update({ where: { id: audit.id }, data: { reviewStatus: change.decision } });
      const verdict = change.decision === 'kept' ? `score kept at ${next.score} / 100` : `score changed from ${audit.score} to ${next.score} / 100`;
      await tx.callQualityAuditMessage.create({
        data: { callQualityScoreId: audit.id, authorStaffId: viewer.id, authorRole: viewer.role, createdAt: now, kind: 'review_decided', text: `Review decided: ${verdict}. ${change.reason}`.slice(0, 500) },
      });
      return next;
    });
    await this.audit.log({
      actorId: viewer.id,
      action: 'quality.review_decided',
      entityType: 'call_record',
      entityCode: call?.code ?? audit.callRecordId,
      before,
      after: { auditId: audit.id, reviewId: review.id, decision: change.decision, score: saved.score, criticalFails: saved.criticalFails, revision: saved.revision, final: !tieBreakerId },
      reason: change.reason,
    });
    await this.afterDecision(review, saved, viewer, change.decision, !tieBreakerId, before.criticalFails.length > 0);
    return { id: review.id, auditId: audit.id, status: tieBreakerId ? 'decided' : 'closed', decision: change.decision, score: saved.score, final: !tieBreakerId };
  }

  private async afterDecision(review: ReviewWithAudit, saved: ReviewWithAudit['audit'], by: ReviewViewer, outcome: 'kept' | 'changed', final: boolean, hadCriticalFail: boolean) {
    const who = await this.chainOf(review.agentStaffId);
    await this.bells.onReviewDecided({
      reviewId: review.id,
      auditId: saved.id,
      agentId: review.agentStaffId,
      teamLeadId: review.teamLeadStaffId ?? who.teamLead?.id ?? null,
      authorId: saved.scoredByStaffId,
      deciderId: review.deciderStaffId ?? by.id,
      managerId: who.manager?.id ?? null,
      outcome,
      score: saved.score,
      final,
      byId: by.id,
    });
    // A change that adds or removes a critical fail turns the agent's "read your review" To-do and the coaching To-do on or off.
    if (outcome === 'changed' && hadCriticalFail !== saved.criticalFails.length > 0) {
      const [call, author] = await Promise.all([
        this.prisma.callRecord.findUnique({ where: { id: saved.callRecordId }, select: { code: true, startedAt: true, createdAt: true } }),
        this.prisma.staff.findUnique({ where: { id: saved.scoredByStaffId }, select: { name: true, role: true } }),
      ]);
      await this.bells.onAuditSaved({
        id: saved.id,
        callRecordId: saved.callRecordId,
        callCode: call?.code ?? saved.callRecordId,
        callAt: call?.startedAt ?? call?.createdAt ?? saved.createdAt,
        agentId: saved.staffId,
        auditorId: saved.scoredByStaffId,
        auditorName: author?.name ?? 'Your reviewer',
        auditorRole: author?.role ?? 'team_lead',
        score: saved.score,
        criticalFails: saved.criticalFails,
      });
    }
  }

  // ------------------------------------------------------------ the Team Lead

  private async teamLeadOf(viewer: ReviewViewer, review: ReviewWithAudit) {
    if (viewer.role !== 'team_lead') throw new ForbiddenException('Only the agent’s Team Lead can do this');
    await this.side(viewer, review);
    // The Team Lead of the agent, or a Team Lead whose own audit it is (he may agree, or ask the Manager to look again).
    if (review.agentStaffId !== viewer.id && !(await new OwnTeam(this.prisma).includesAny(viewer.id, [review.agentStaffId]))) throw new ForbiddenException('Only the agent’s Team Lead can do this');
  }

  /** POST /quality/reviews/:id/agree — the Team Lead agrees with the decision: the review is closed. */
  async agree(viewer: ReviewViewer, reviewId: string) {
    const now = this.clock.now();
    const review = await this.load(reviewId);
    await this.teamLeadOf(viewer, review);
    if (review.status !== 'decided') throw new ConflictException('There is nothing to agree to: the review is not waiting for the Team Lead');
    const claimed = await this.prisma.callQualityReview.updateMany({ where: { id: review.id, status: 'decided' }, data: { status: 'closed', teamLeadAgrees: true } });
    if (claimed.count === 0) throw new ConflictException('This review has moved on');
    const call = await this.prisma.callRecord.findUnique({ where: { id: review.audit.callRecordId }, select: { code: true } });
    await this.audit.log({ actorId: viewer.id, action: 'quality.review_agreed', entityType: 'call_record', entityCode: call?.code ?? review.audit.callRecordId, after: { auditId: review.audit.id, reviewId: review.id, at: now.toISOString() } });
    return { id: review.id, status: 'closed' };
  }

  /** POST /quality/reviews/:id/escalate `{ reason }` — within 2 working days of the decision, to the Manager (the CEO when the Manager decided first). */
  async escalate(viewer: ReviewViewer, reviewId: string, body: unknown) {
    const now = this.clock.now();
    const review = await this.load(reviewId);
    await this.teamLeadOf(viewer, review);
    const reason = this.reasonOf(body, 'reason');
    if (review.status !== 'decided' || !review.auditorDecidedAt) throw new ConflictException('This review is not waiting for the Team Lead');
    if (!review.managerStaffId) throw new ConflictException({ statusCode: 409, code: 'DECISION_FINAL', message: 'This decision is final: nobody is above the person who decided it.' });
    const until = await this.escalateUntil(review.auditorDecidedAt);
    if (now.getTime() >= until.getTime()) {
      throw new ConflictException({ statusCode: 409, code: 'ESCALATION_WINDOW_ENDED', message: 'The time to ask the Manager to look again has ended.', escalateUntil: until.toISOString() });
    }
    // The stored tie-breaker may have left or moved: the CEO takes it then.
    let tieId = review.managerStaffId;
    const stored = await this.activeStaff(tieId);
    if (!stored || !(await this.stillInScope(stored, review.agentStaffId))) tieId = (await this.activeCeo())?.id ?? tieId;
    const claimed = await this.prisma.$transaction(async (tx) => {
      const done = await tx.callQualityReview.updateMany({
        where: { id: review.id, status: 'decided' },
        data: { status: 'with_manager', escalatedAt: now, escalatedByStaffId: viewer.id, teamLeadAgrees: false, managerStaffId: tieId },
      });
      if (done.count === 0) return false;
      await tx.callQualityScore.update({ where: { id: review.audit.id }, data: { reviewStatus: 'with_manager' } });
      await tx.callQualityAuditMessage.create({ data: { callQualityScoreId: review.audit.id, authorStaffId: viewer.id, authorRole: viewer.role, createdAt: now, kind: 'escalated', text: `Asked the Manager to look again: ${reason}`.slice(0, 500) } });
      return true;
    });
    if (!claimed) throw new ConflictException('This review has moved on');
    const call = await this.prisma.callRecord.findUnique({ where: { id: review.audit.callRecordId }, select: { code: true } });
    await this.audit.log({ actorId: viewer.id, action: 'quality.review_escalated', entityType: 'call_record', entityCode: call?.code ?? review.audit.callRecordId, after: { auditId: review.audit.id, reviewId: review.id, tieBreakerId: tieId }, reason });
    await this.bells.onReviewEscalated({ reviewId: review.id, auditId: review.audit.id, agentId: review.agentStaffId, tieBreakerId: tieId, deciderId: review.deciderStaffId ?? review.auditorStaffId, byId: viewer.id });
    return { id: review.id, status: 'with_manager' };
  }

  // ------------------------------------------------------------ the tie-break

  /** POST /manager/quality/reviews/:id/decide — the Manager (the CEO when the Manager decided first): keep the result or set the final answers. */
  async tieBreak(viewer: ReviewViewer, reviewId: string, body: unknown) {
    const now = this.clock.now();
    const review = await this.load(reviewId);
    await this.side(viewer, review);
    if (!(await this.mayTieBreak(viewer, review))) {
      if (review.managerStaffId === viewer.id) throw new NotFoundException('That review is not available to you');
      throw new ForbiddenException('Only the person who breaks the tie can decide this review');
    }
    if (review.status !== 'with_manager') throw new ConflictException('This review is not waiting for the Manager');
    const call = await this.prisma.callRecord.findUnique({ where: { id: review.audit.callRecordId }, select: { code: true, direction: true } });
    const change = this.parseChange(body, call?.direction ?? null);
    const audit = review.audit;
    const before = { score: audit.score, criticalFails: audit.criticalFails };
    const finalStatus = change.decision === 'changed' ? 'changed' : (review.auditorDecision === 'changed' ? 'changed' : 'kept');
    const saved = await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.callQualityReview.updateMany({
        where: { id: review.id, status: 'with_manager' },
        data: { status: 'closed', managerDecision: change.decision, managerReason: change.reason, managerDecidedAt: now, managerStaffId: viewer.id },
      });
      if (claimed.count === 0) throw new ConflictException('This review has moved on');
      const next = change.decision === 'changed' ? await this.applyChange(tx, audit, change, viewer, 'review_manager') : audit;
      await tx.callQualityScore.update({ where: { id: audit.id }, data: { reviewStatus: finalStatus } });
      const verdict = change.decision === 'kept' ? `the earlier result stands, ${next.score} / 100` : `score changed from ${audit.score} to ${next.score} / 100`;
      await tx.callQualityAuditMessage.create({ data: { callQualityScoreId: audit.id, authorStaffId: viewer.id, authorRole: viewer.role, createdAt: now, kind: 'manager_decided', text: `Manager’s decision: ${verdict}. ${change.reason}`.slice(0, 500) } });
      return next;
    });
    await this.audit.log({
      actorId: viewer.id,
      action: 'quality.review_tiebreak_decided',
      entityType: 'call_record',
      entityCode: call?.code ?? audit.callRecordId,
      before,
      after: { auditId: audit.id, reviewId: review.id, decision: change.decision, score: saved.score, criticalFails: saved.criticalFails, revision: saved.revision },
      reason: change.reason,
    });
    await this.afterDecision(review, saved, viewer, finalStatus === 'changed' ? 'changed' : 'kept', true, before.criticalFails.length > 0);
    return { id: review.id, auditId: audit.id, status: 'closed', decision: change.decision, score: saved.score, final: true };
  }

  // ------------------------------------------------------------ reminders

  /**
   * Swept with the other bells: a review still open after 2 working days reminds its decider (a To-do), and after 4 his
   * boss (the Manager of a Quality Auditor; the CEO for a Manager). Working days leave out weekly offs and holidays.
   * A decided review clears them.
   */
  async syncWaiting(now: Date): Promise<{ opened: number; cleared: number }> {
    const since = new Date(now.getTime() - 60 * DAY_MS);
    const open = await this.prisma.callQualityReview.findMany({ where: { status: 'open', createdAt: { gte: since } }, include: { audit: { select: { id: true } } } });
    const drafts: NotificationDraft[] = [];
    if (open.length) {
      const people = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(open.flatMap((r) => [r.agentStaffId, r.deciderStaffId].filter((x): x is string => Boolean(x))))] } }, select: { id: true, name: true, role: true, status: true, reportsToId: true } });
      const byId = new Map(people.map((p) => [p.id, p]));
      const ceo = await this.activeCeo();
      for (const r of open) {
        const waited = await this.workingDaysSince(r.createdAt, now);
        if (waited < REVIEW_REMIND_DECIDER_DAYS) continue;
        const decider = r.deciderStaffId ? byId.get(r.deciderStaffId) : null;
        const agent = byId.get(r.agentStaffId);
        const who = (agent?.name ?? 'an agent').split(' ')[0];
        if (decider && decider.status === 'active') {
          drafts.push({
            recipientStaffId: decider.id,
            kind: 'quality_review_waiting',
            title: `${who}'s review has waited ${waited} working days. Please decide it.`,
            link: notificationLink(decider.role, 'quality_review_waiting', { id: r.id }),
            subjectType: AUDIT_SUBJECT,
            subjectId: r.audit.id,
          });
        }
        if (waited >= REVIEW_REMIND_BOSS_DAYS) {
          let boss = decider?.reportsToId ? await this.activeStaff(decider.reportsToId) : null;
          if (!boss && decider?.role === 'manager') boss = ceo;
          if (!boss && !decider) boss = ceo;
          if (boss && boss.id !== decider?.id) {
            drafts.push({
              recipientStaffId: boss.id,
              kind: 'quality_review_waiting',
              title: `${who}'s review has waited ${waited} working days with ${decider?.name ?? 'nobody'}. Please see that it is decided.`,
              link: notificationLink(boss.role, 'quality_review_waiting', { id: r.id }),
              subjectType: AUDIT_SUBJECT,
              subjectId: r.audit.id,
            });
          }
        }
      }
    }
    return this.notifications.reconcileKind('quality_review_waiting', drafts, () => ({ byStaffId: null, reason: 'review_decided_or_not_needed' }), now);
  }
}
