import { shownNumber } from '../../common/phone/shown-number';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditThreadService } from './audit-thread.service';
import { QualityBellsService } from './quality-bells.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { istDayKey, istStartOfDay } from '../ceo-portal/ceo-common';
import {
  AUDIT_TYPES,
  AUDIT_TYPE_LABELS,
  Answer,
  AuditType,
  CRITICAL_ITEMS,
  QUALITY_GROUPS,
  QUALITY_PASS_MARK,
  QUALITY_QUESTIONS,
  QualityFormError,
  bandOf,
  auditTypeOf,
  maskPhonesInText,
  parseAnswers,
  qualityForm,
  scoreAudit,
} from '../screens-team-lead/quality';
import { addDays, monthStartKey, nextMonthKey, weekStartKey } from '../screens-team-lead/quality-periods';
import { loadQualitySettings } from '../screens-team-lead/quality-settings';
import { digestOf, digestText, mostMissedOf } from './quality-digest';

const HOUR_MS = 3600 * 1000;
const PAGE_SIZE = 50;
const WEEKS_SHOWN = 8;
const MONTH_KEY = /^\d{4}-(0[1-9]|1[0-2])$/;
const OPEN_REVIEW = ['open', 'with_manager'];
const DONE_REVIEW = ['decided', 'closed'];

export type AuditStatus = 'new' | 'read' | 'under_review' | 'final';

export interface MeActor {
  id: string;
  role: string;
}

/** Light facts about one audit, enough for every average, status and list row. */
interface AuditFacts {
  id: string;
  callRecordId: string;
  score: number;
  criticalFails: string[];
  auditType: string | null;
  scoredByStaffId: string;
  createdAt: Date;
  sharedAt: Date;
  firstSeenAt: Date | null;
  acknowledgedAt: Date | null;
  reviewStatus: string | null;
  answers: Prisma.JsonValue;
  formVersion: number | null;
  isRecheck: boolean;
  review: { status: string } | null;
}

function single(value: unknown, name: string): string | undefined {
  if (value === undefined || value === null || value === '') return undefined;
  if (typeof value !== 'string') throw new BadRequestException(`${name} must be text`);
  return value;
}

function average(scores: number[]): number | null {
  return scores.length ? Math.round(scores.reduce((sum, s) => sum + s, 0) / scores.length) : null;
}

/** Where a person is in his own audit's story (plan 1, step 3). */
export function statusOf(a: Pick<AuditFacts, 'firstSeenAt' | 'reviewStatus' | 'review'>): AuditStatus {
  if (a.review && OPEN_REVIEW.includes(a.review.status)) return 'under_review';
  if ((a.review && DONE_REVIEW.includes(a.review.status)) || a.reviewStatus === 'kept' || a.reviewStatus === 'changed') return 'final';
  return a.firstSeenAt ? 'read' : 'new';
}

/**
 * "My quality" (audit feedback to agents, 9 Dec 2026 plan, PR 2): an agent sees the score and the comments of every
 * audit of his own calls, and nothing else. Everything is read for `staffId = the signed-in person` and for audits
 * already shared (`sharedAt` set and passed); another person's audit, or one not shared yet, is 404 (it never says
 * which). No other agent's score, no team average, no ranking. No export. Phone numbers are last 4 digits; free text
 * the agent or his call note holds is masked again before it is shown.
 */
@Injectable()
export class MyQualityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly clock: AttendanceClock,
    private readonly audit: AuditService,
    private readonly bells: QualityBellsService,
    private readonly threads: AuditThreadService,
  ) {}

  private sharedWhere(actor: MeActor, now: Date): Prisma.CallQualityScoreWhereInput {
    return { staffId: actor.id, sharedAt: { not: null, lte: now } };
  }

  private facts(rows: Array<Omit<AuditFacts, 'sharedAt'> & { sharedAt: Date | null }>): AuditFacts[] {
    return rows.filter((r): r is AuditFacts => r.sharedAt !== null);
  }

  private readonly factSelect = {
    id: true,
    callRecordId: true,
    score: true,
    criticalFails: true,
    auditType: true,
    scoredByStaffId: true,
    createdAt: true,
    sharedAt: true,
    firstSeenAt: true,
    acknowledgedAt: true,
    reviewStatus: true,
    answers: true,
    formVersion: true,
    isRecheck: true,
    review: { select: { status: true } },
  } as const;

  private async auditorNames(ids: string[]): Promise<Map<string, { id: string; name: string; role: string }>> {
    const unique = [...new Set(ids)];
    if (!unique.length) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: unique } }, select: { id: true, name: true, role: true } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private typeOf(a: { auditType: string | null }, auditor: { role: string } | undefined): AuditType | null {
    return (a.auditType ?? auditTypeOf(auditor?.role ?? '')) as AuditType | null;
  }

  /** Average and count per audit type, and overall: every audit counts once, a critical fail counts as 0 (its score is 0). */
  private summaryOf(rows: AuditFacts[], auditors: Map<string, { role: string }>) {
    const byType = AUDIT_TYPES.map((type) => {
      const mine = rows.filter((r) => this.typeOf(r, auditors.get(r.scoredByStaffId)) === type);
      return { auditType: type, label: AUDIT_TYPE_LABELS[type], average: average(mine.map((r) => r.score)), count: mine.length };
    }).filter((t) => t.count > 0);
    return {
      average: average(rows.map((r) => r.score)),
      count: rows.length,
      criticalFails: rows.filter((r) => r.criticalFails.length > 0).length,
      passMark: QUALITY_PASS_MARK,
      byType,
    };
  }

  /** The questions he missed most (No or Partly) in these audits, most first. */
  private mostMissed(rows: AuditFacts[]) {
    return mostMissedOf(rows);
  }

  /** "Rajesh" for a person (first name only), the shop's name for a business: never a number. */
  private async subjectLabels(calls: Array<{ subjectType: string | null; subjectId: string | null }>): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const ids = (type: string) => calls.filter((c) => c.subjectType === type && c.subjectId).map((c) => c.subjectId as string);
    const seekers = ids('job_seeker');
    const businesses = ids('business');
    const partners = ids('referral');
    if (seekers.length) for (const s of await this.prisma.jobSeeker.findMany({ where: { id: { in: seekers } }, select: { id: true, name: true } })) out.set(`job_seeker:${s.id}`, s.name.split(' ')[0]);
    if (partners.length) for (const p of await this.prisma.referral.findMany({ where: { id: { in: partners } }, select: { id: true, name: true } })) out.set(`referral:${p.id}`, p.name.split(' ')[0]);
    if (businesses.length) for (const b of await this.prisma.business.findMany({ where: { id: { in: businesses } }, select: { id: true, name: true } })) out.set(`business:${b.id}`, b.name);
    return out;
  }

  private async phoneLast4s(calls: Array<{ subjectType: string | null; subjectId: string | null }>, whole = false): Promise<Map<string, string | null>> {
    const out = new Map<string, string | null>();
    const last4 = (phone: string | null | undefined) => {
      if (whole) return phone ?? null;
      const digits = (phone ?? '').replace(/\D/g, '');
      return digits.length >= 4 ? digits.slice(-4) : null;
    };
    const ids = (type: string) => calls.filter((c) => c.subjectType === type && c.subjectId).map((c) => c.subjectId as string);
    const seekers = ids('job_seeker');
    const businesses = ids('business');
    const partners = ids('referral');
    if (seekers.length) for (const s of await this.prisma.jobSeeker.findMany({ where: { id: { in: seekers } }, select: { id: true, phone: true } })) out.set(`job_seeker:${s.id}`, last4(s.phone));
    if (businesses.length) for (const b of await this.prisma.business.findMany({ where: { id: { in: businesses } }, select: { id: true, phone: true } })) out.set(`business:${b.id}`, last4(b.phone));
    if (partners.length) for (const p of await this.prisma.referral.findMany({ where: { id: { in: partners } }, select: { id: true, phone: true } })) out.set(`referral:${p.id}`, last4(p.phone));
    return out;
  }

  // -------------------------------------------------------------- GET /me/quality

  /**
   * His shared audits (newest first, 50 a page), this week's and this month's averages (one line per audit type and
   * one overall average), the last 8 weeks, the points he misses most, and counts by status. `?month=2026-12` shows one
   * month; `?summary=1` leaves the list out (the Home card).
   */
  async list(actor: MeActor, query: Record<string, unknown>) {
    const now = this.clock.now();
    const today = istDayKey(now);
    const monthParam = single(query.month, 'month');
    if (monthParam && !MONTH_KEY.test(monthParam)) throw new BadRequestException('month is like 2026-12');
    const summaryOnly = single(query.summary, 'summary') === '1';
    const page = Math.max(1, Number.parseInt(single(query.page, 'page') ?? '1', 10) || 1);

    const monthFrom = monthParam ? `${monthParam}-01` : monthStartKey(today);
    const weekFrom = weekStartKey(today);
    const eightWeeksFrom = addDays(weekFrom, -7 * (WEEKS_SHOWN - 1));
    // The Monday digest and the monthly one sit at the top of the page: last week and last month, whatever month is picked.
    const lastWeekFrom = addDays(weekFrom, -7);
    const lastMonthFrom = monthStartKey(addDays(monthStartKey(today), -1));
    const earliest = [monthFrom, eightWeeksFrom, weekFrom, lastWeekFrom, lastMonthFrom].sort()[0];
    // The summaries read from the earliest day any of them needs; the list reads the month asked for (or everything).
    const recent = this.facts(await this.prisma.callQualityScore.findMany({ where: { ...this.sharedWhere(actor, now), createdAt: { gte: istStartOfDay(earliest) } }, select: this.factSelect }));
    const listed = this.facts(
      monthParam
        ? await this.prisma.callQualityScore.findMany({ where: { ...this.sharedWhere(actor, now), createdAt: { gte: istStartOfDay(monthFrom), lt: istStartOfDay(nextMonthKey(monthFrom)) } }, select: this.factSelect })
        : await this.prisma.callQualityScore.findMany({ where: this.sharedWhere(actor, now), select: this.factSelect }),
    );
    const names = await this.auditorNames([...recent, ...listed].map((r) => r.scoredByStaffId));
    const inRange = (rows: AuditFacts[], from: string, to: string) => rows.filter((r) => r.createdAt >= istStartOfDay(from) && r.createdAt < istStartOfDay(to));
    const weekRows = inRange(recent, weekFrom, addDays(weekFrom, 7));
    const monthRows = inRange(recent, monthFrom, nextMonthKey(monthFrom));
    const weeks = Array.from({ length: WEEKS_SHOWN }, (_, i) => {
      const from = addDays(weekFrom, -7 * (WEEKS_SHOWN - 1 - i));
      const rows = inRange(recent, from, addDays(from, 7));
      return { weekStart: from, average: average(rows.map((r) => r.score)), count: rows.length };
    });
    const counts = { new: 0, read: 0, under_review: 0, final: 0 } as Record<AuditStatus, number>;
    for (const r of listed) counts[statusOf(r)] += 1;
    const settings = await loadQualitySettings(this.prisma, now);
    // Messages he has not opened yet, on every audit of his (not only the month listed).
    const allIds = (await this.prisma.callQualityScore.findMany({ where: this.sharedWhere(actor, now), select: { id: true } })).map((r) => r.id);
    const unread = await this.threads.unreadFor(actor.id, allIds);
    const unreadTotal = [...unread.values()].reduce((sum, count) => sum + count, 0);

    const lastWeekRows = inRange(recent, lastWeekFrom, weekFrom);
    const lastMonthRows = inRange(recent, lastMonthFrom, monthStartKey(today));
    const lastWeek = digestOf(lastWeekRows);
    const lastMonth = digestOf(lastMonthRows);
    const summary = {
      passMark: QUALITY_PASS_MARK,
      lastWeek: { from: lastWeekFrom, to: addDays(weekFrom, -1), ...lastWeek, text: digestText('week', lastWeek) },
      lastMonth: { from: lastMonthFrom, label: lastMonthFrom.slice(0, 7), ...lastMonth, text: digestText('month', lastMonth) },
      week: { from: weekFrom, ...this.summaryOf(weekRows, names) },
      month: { from: monthFrom, label: monthFrom.slice(0, 7), ...this.summaryOf(monthRows, names) },
      lastWeeks: weeks,
      mostMissed: this.mostMissed(monthRows),
      counts,
      needsAttention: listed.filter((r) => r.criticalFails.length > 0 && !r.acknowledgedAt).length,
      newCount: counts.new,
      unreadMessages: unreadTotal,
    };
    if (summaryOnly) return { summary };
    // The page itself (not the Home card) is where the Monday and monthly summary bells point.
    await this.bells.onSummariesOpened(actor.id);

    const sorted = [...listed].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.id.localeCompare(b.id));
    const pageRows = sorted.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const calls = pageRows.length
      ? await this.prisma.callRecord.findMany({ where: { id: { in: pageRows.map((r) => r.callRecordId) } }, select: { id: true, code: true, direction: true, startedAt: true, createdAt: true, subjectType: true, subjectId: true } })
      : [];
    const labels = await this.subjectLabels(calls);
    return {
      summary,
      page,
      pageSize: PAGE_SIZE,
      total: sorted.length,
      audits: pageRows.map((r) => {
        const call = calls.find((c) => c.id === r.callRecordId);
        const auditor = names.get(r.scoredByStaffId);
        const type = this.typeOf(r, auditor);
        const reviewUntil = new Date(r.sharedAt.getTime() + settings.reviewFlagHours * HOUR_MS);
        return {
          id: r.id,
          callCode: call?.code ?? null,
          callAt: (call?.startedAt ?? call?.createdAt)?.toISOString() ?? null,
          direction: call?.direction ?? null,
          with: call ? (labels.get(`${call.subjectType}:${call.subjectId}`) ?? null) : null,
          score: r.score,
          criticalFail: r.criticalFails.length > 0,
          band: this.bandFor(r),
          auditType: type,
          auditLabel: type ? AUDIT_TYPE_LABELS[type] : null,
          by: auditor ? { name: auditor.name, role: auditor.role } : null,
          status: statusOf(r),
          acknowledged: r.acknowledgedAt !== null,
          needsAcknowledge: r.criticalFails.length > 0 && r.acknowledgedAt === null,
          unreadMessages: unread.get(r.id) ?? 0,
          isRecheck: r.isRecheck,
          sharedAt: r.sharedAt.toISOString(),
          createdAt: r.createdAt.toISOString(),
          reviewOpenUntil: reviewUntil.toISOString(),
        };
      }),
    };
  }

  /** The band of an audit: v2 audits are banded on the score before a critical fail; old six-tick scores on the score. */
  private bandFor(r: Pick<AuditFacts, 'score' | 'criticalFails' | 'answers' | 'formVersion'>) {
    if (r.criticalFails.length > 0) return bandOf(0, true);
    if (r.formVersion === 2 && r.answers && typeof r.answers === 'object' && !Array.isArray(r.answers)) {
      try {
        return scoreAudit(parseAnswers(r.answers), []).band;
      } catch (e) {
        if (!(e instanceof QualityFormError)) throw e;
      }
    }
    return bandOf(r.score, false);
  }

  // -------------------------------------------------------------- GET /me/quality/:auditId

  private async ownShared(actor: MeActor, auditId: string, now: Date) {
    const audit = await this.prisma.callQualityScore.findFirst({
      where: { id: auditId, ...this.sharedWhere(actor, now) },
      include: { review: true },
    });
    // Another agent's audit, one not shared yet and one that does not exist all look the same: 404.
    if (!audit) throw new NotFoundException('That review is not yours');
    return audit;
  }

  async detail(actor: MeActor, auditId: string) {
    const now = this.clock.now();
    let audit = await this.ownShared(actor, auditId, now);
    if (!audit.firstSeenAt) {
      // First time he opens it (the 48-hour flag window counts from `sharedAt`, not from here).
      const marked = await this.prisma.callQualityScore.updateMany({ where: { id: audit.id, firstSeenAt: null }, data: { firstSeenAt: now } });
      if (marked.count > 0) {
        const call = await this.prisma.callRecord.findUnique({ where: { id: audit.callRecordId }, select: { code: true } });
        await this.audit.log({ actorId: actor.id, action: 'quality.audit_read', entityType: 'call_record', entityCode: call?.code ?? audit.callRecordId, after: { auditType: audit.auditType, revision: audit.revision } });
      }
      audit = { ...audit, firstSeenAt: audit.firstSeenAt ?? now };
      await this.bells.onOpened(actor.id, audit.id);
    }
    const [call, auditor, revisions, notes, settings] = await Promise.all([
      this.prisma.callRecord.findUniqueOrThrow({ where: { id: audit.callRecordId } }),
      this.prisma.staff.findUnique({ where: { id: audit.scoredByStaffId }, select: { id: true, name: true, role: true } }),
      this.prisma.callQualityRevision.findMany({ where: { callQualityScoreId: audit.id }, orderBy: { revision: 'asc' }, select: { revision: true, score: true, source: true, createdAt: true } }),
      this.prisma.staffCoachingNote.findMany({ where: { staffId: actor.id, kind: 'quality_coaching', callQualityScoreId: audit.id }, orderBy: { createdAt: 'asc' } }),
      loadQualitySettings(this.prisma, now),
    ]);
    const labels = await this.subjectLabels([call]);
    const phones = await this.phoneLast4s([call]);
    const fullPhones = await this.phoneLast4s([call], true);
    const authors = await this.auditorNames(notes.map((n) => n.authorStaffId));
    const type = this.typeOf(audit, auditor ?? undefined);
    const answers = audit.formVersion === 2 && audit.answers && typeof audit.answers === 'object' && !Array.isArray(audit.answers) ? (audit.answers as Record<string, Answer>) : null;
    const criticalNotes = (audit.criticalNotes && typeof audit.criticalNotes === 'object' && !Array.isArray(audit.criticalNotes) ? audit.criticalNotes : {}) as Record<string, string>;
    const groups = answers
      ? QUALITY_GROUPS.map((g) => {
          const qs = QUALITY_QUESTIONS.filter((q) => q.group === g.key && answers[q.key] !== 'na');
          const earned = qs.reduce((sum, q) => sum + (answers[q.key] === 'yes' ? q.points : answers[q.key] === 'partly' ? q.points / 2 : 0), 0);
          return { key: g.key, label: g.label, points: g.points, earned, possible: qs.reduce((sum, q) => sum + q.points, 0) };
        })
      : null;
    const recorded = Boolean(call.recordingStoragePath) && !call.recordingDeletedAt;
    const reviewUntil = new Date((audit.sharedAt as Date).getTime() + settings.reviewFlagHours * HOUR_MS);
    const review = audit.review;
    // The chat on this audit; opening the audit marks it read for him and clears his message bell.
    const thread = await this.threads.view(actor, audit, now);
    return {
      form: qualityForm(),
      audit: {
        id: audit.id,
        callId: call.id,
        score: audit.score,
        band: this.bandFor(audit),
        criticalFail: audit.criticalFails.length > 0,
        formVersion: audit.formVersion,
        answers,
        groups,
        /** Old six-tick audits (before 9 Dec 2026) have no per-question answers. */
        oldChecks: audit.formVersion === null ? audit.checks : null,
        criticalFails: audit.criticalFails.map((key) => ({ key, label: CRITICAL_ITEMS.find((c) => c.key === key)?.label ?? key, note: maskPhonesInText(criticalNotes[key]) })),
        whatWentWell: maskPhonesInText(audit.strengths),
        whatToDoDifferently: maskPhonesInText(audit.note),
        coachingAction: audit.coachingAction,
        followUpOn: audit.followUpOn?.toISOString() ?? null,
        by: auditor ? { name: auditor.name, role: auditor.role } : null,
        auditType: type,
        auditLabel: type ? AUDIT_TYPE_LABELS[type] : null,
        isRecheck: audit.isRecheck,
        status: statusOf(audit),
        needsAcknowledge: audit.criticalFails.length > 0 && audit.acknowledgedAt === null,
        acknowledgedAt: audit.acknowledgedAt?.toISOString() ?? null,
        sharedAt: (audit.sharedAt as Date).toISOString(),
        createdAt: audit.createdAt.toISOString(),
        revision: audit.revision,
        originalScore: audit.originalScore,
        /** Scores only: when the score changed and to what (the first score stays visible). */
        revisions: revisions.map((r) => ({ revision: r.revision, score: r.score, source: r.source, at: r.createdAt.toISOString() })),
        reviewOpenUntil: reviewUntil.toISOString(),
        reviewWindowOpen: review === null && now.getTime() < reviewUntil.getTime(),
        review: review
          ? {
              status: review.status,
              reason: maskPhonesInText(review.reason),
              auditorDecision: review.auditorDecision,
              auditorReason: maskPhonesInText(review.auditorReason),
              managerDecision: review.managerDecision,
              managerReason: maskPhonesInText(review.managerReason),
              createdAt: review.createdAt.toISOString(),
            }
          : null,
        coachingNotes: notes.map((n) => ({ id: n.id, text: maskPhonesInText(n.text), by: authors.get(n.authorStaffId)?.name ?? null, at: n.createdAt.toISOString() })),
      },
      call: {
        code: call.code,
        at: (call.startedAt ?? call.createdAt).toISOString(),
        direction: call.direction,
        callType: call.subjectType,
        with: labels.get(`${call.subjectType}:${call.subjectId}`) ?? null,
        phoneLast4: phones.get(`${call.subjectType}:${call.subjectId}`) ?? null,
        phone: fullPhones.get(`${call.subjectType}:${call.subjectId}`) ? shownNumber(fullPhones.get(`${call.subjectType}:${call.subjectId}`)) : null,
        durationSec: call.durationSec,
        outcome: call.agentOutcome,
        /** His own note on the call, with any phone number hidden. */
        note: maskPhonesInText(call.agentOutcomeReason),
        hasRecording: recorded,
        // A call agent plays his own audited call (GET /calls/:id/recording, logged every time); Laboura Field has no player yet.
        canPlay: recorded && (actor.role === 'call_agent' || actor.role === 'field_agent'),
        noRecordingReason: recorded ? null : call.recordingDeletedAt ? 'Recording deleted after 1 year' : call.direction === 'inbound' ? 'Incoming calls are not recorded' : 'No recording',
      },
      thread,
    };
  }

  // -------------------------------------------------------------- POST /me/quality/:auditId/acknowledge

  /** "I have read this". Sets the time once; a repeat changes nothing. Required only for a critical fail. */
  async acknowledge(actor: MeActor, auditId: string) {
    const now = this.clock.now();
    const audit = await this.ownShared(actor, auditId, now);
    if (audit.acknowledgedAt) {
      await this.bells.onAcknowledged(actor.id, audit.id);
      return { id: audit.id, acknowledgedAt: audit.acknowledgedAt.toISOString(), already: true };
    }
    const done = await this.prisma.callQualityScore.updateMany({
      where: { id: audit.id, acknowledgedAt: null },
      data: { acknowledgedAt: now, firstSeenAt: audit.firstSeenAt ?? now },
    });
    if (done.count > 0) {
      const call = await this.prisma.callRecord.findUnique({ where: { id: audit.callRecordId }, select: { code: true } });
      await this.audit.log({ actorId: actor.id, action: 'quality.audit_acknowledged', entityType: 'call_record', entityCode: call?.code ?? audit.callRecordId, after: { auditType: audit.auditType, criticalFail: audit.criticalFails.length > 0 } });
    }
    await this.bells.onAcknowledged(actor.id, audit.id);
    const fresh = await this.prisma.callQualityScore.findUniqueOrThrow({ where: { id: audit.id }, select: { id: true, acknowledgedAt: true } });
    return { id: fresh.id, acknowledgedAt: fresh.acknowledgedAt?.toISOString() ?? null, already: done.count === 0 };
  }
}
