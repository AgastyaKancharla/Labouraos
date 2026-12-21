import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { CallScorecardSummary, ScorecardService, scorecardAsOf } from '../target/scorecard.service';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import {
  PIP_MAX_DAYS,
  PIP_MAX_GOALS,
  PIP_MIN_DAYS,
  PIP_OUTCOMES,
  PROBATION_DECISIONS,
  PROBATION_MAX_EXTENSION_MONTHS,
  PROBATION_REMINDER_DAYS,
  RATING_QUESTIONS,
  REVIEW_KINDS,
  REVIEW_TEXT_MAX,
} from './performance-rules';

export interface Actor {
  id: string;
  role: string;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const AADHAAR_SHAPE = /(?<!\d)\d{4}[\s-]?\d{4}[\s-]?\d{4}(?!\d)/;
const DAY_MS = 24 * 3600_000;

function istToday(now: Date): Date {
  return new Date(`${new Date(now.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)}T00:00:00.000Z`);
}
function ymd(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}
function parseDay(value: unknown, label: string): Date {
  if (typeof value !== 'string' || !DAY.test(value)) throw new BadRequestException(`${label} must be a date (yyyy-mm-dd)`);
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new BadRequestException(`${label} is not a real date`);
  return d;
}
function oneOf<T extends string>(value: unknown, list: readonly T[], label: string): T {
  if (typeof value !== 'string' || !(list as readonly string[]).includes(value)) throw new BadRequestException(`${label} must be one of ${list.join(', ')}`);
  return value as T;
}
function onlyKeys(input: Record<string, unknown>, allowed: readonly string[]) {
  const unknown = Object.keys(input).filter((k) => !allowed.includes(k));
  if (unknown.length) throw new BadRequestException(`Cannot set: ${unknown.join(', ')}`);
}
function text(value: unknown, label: string, max = REVIEW_TEXT_MAX): string | null {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string') throw new BadRequestException(`${label} must be text`);
  const t = value.trim();
  if (!t) return null;
  if (t.length > max) throw new BadRequestException(`${label} must be at most ${max} characters`);
  if (AADHAAR_SHAPE.test(t)) throw new BadRequestException(`${label} looks like an Aadhaar number. Never type an Aadhaar number here`);
  return t;
}
function addMonths(from: Date, months: number): Date {
  const d = new Date(from.getTime());
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

export interface CheckIn {
  on: string;
  onTrack: boolean;
  note: string | null;
  byStaffId: string;
}

/**
 * Probation, reviews, improvement plans and the monthly scorecard view for HR and the CEO. No money anywhere.
 * The scorecard only gathers what already exists (attendance, call quality, the month's targets as set); nothing
 * is recomputed here. Audit rows hold field names and ids, never ratings or notes.
 */
@Injectable()
export class HrPerformanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    /** Scorecard targets everywhere (owner, 21 Dec 2026): a call agent's scorecard, counts and points only. */
    @Optional() private readonly scorecards?: ScorecardService,
  ) {}

  /** The call agent scorecards for a month: each agent's period on the month's last day (today for this month). */
  private async callScorecards(ids: string[], year: number, month: number, now: Date): Promise<Map<string, CallScorecardSummary>> {
    if (!this.scorecards || ids.length === 0) return new Map();
    const monthStart = new Date(Date.parse(`${year}-${String(month).padStart(2, '0')}-01T00:00:00+05:30`));
    if (monthStart.getTime() > now.getTime()) return new Map();
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthEnd = new Date(Date.parse(`${year}-${String(month).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}T12:00:00+05:30`));
    return this.scorecards.callSummaries(ids, { asOfYmd: scorecardAsOf(monthEnd, now), now });
  }

  /** HR never works on the CEO's own record; unknown ids are a 404. */
  private async person(staffId: string) {
    const staff = await this.prisma.staff.findFirst({ where: { id: staffId, role: { not: 'ceo' } }, select: { id: true, code: true, name: true, role: true, status: true } });
    if (!staff) throw new NotFoundException('Person not found');
    return staff;
  }

  // ------------------------------------------------------------------ probation

  /** Everyone still on probation, soonest end first. `withinDays` limits to those ending that soon (or overdue). */
  async probationBoard(now: Date, withinDays?: number) {
    const today = istToday(now);
    const eligible = await this.prisma.staff.findMany({ where: { role: { not: 'ceo' }, status: { not: 'deactivated' } }, select: { id: true } });
    const profiles = await this.prisma.staffProfile.findMany({
      where: { probationEndsOn: { not: null }, confirmedOn: null, staffId: { in: eligible.map((e) => e.id) } },
      select: { staffId: true, probationEndsOn: true },
      orderBy: { probationEndsOn: 'asc' },
      take: 500,
    });
    const staff = await this.prisma.staff.findMany({ where: { id: { in: profiles.map((p) => p.staffId) } }, select: { id: true, code: true, name: true, role: true, teamLead: { select: { name: true } } } });
    const reviews = await this.prisma.staffReview.findMany({ where: { staffId: { in: profiles.map((p) => p.staffId) }, kind: 'probation' }, orderBy: { createdAt: 'desc' }, select: { staffId: true, decision: true, createdAt: true } });
    const latest = new Map<string, { decision: string | null; createdAt: Date }>();
    for (const r of reviews) if (!latest.has(r.staffId)) latest.set(r.staffId, r);
    const byId = new Map(staff.map((s) => [s.id, s]));
    const rows = profiles
      .map((p) => {
        const s = byId.get(p.staffId);
        const endsOn = p.probationEndsOn as Date;
        const daysLeft = Math.round((endsOn.getTime() - today.getTime()) / DAY_MS);
        const review = latest.get(p.staffId);
        return {
          staffId: p.staffId,
          code: s?.code ?? '',
          name: s?.name ?? '',
          role: s?.role ?? '',
          teamLeadName: s?.teamLead?.name ?? null,
          probationEndsOn: ymd(endsOn),
          daysLeft,
          reminderDue: daysLeft <= PROBATION_REMINDER_DAYS,
          overdue: daysLeft < 0,
          reviewDone: Boolean(review),
          lastDecision: review?.decision ?? null,
        };
      })
      .filter((r) => withinDays === undefined || r.daysLeft <= withinDays);
    return { total: rows.length, reminderDays: PROBATION_REMINDER_DAYS, rows };
  }

  // ------------------------------------------------------------------ reviews

  private reviewView(r: { id: string; staffId: string; kind: string; period: string; ratings: unknown; strengths: string | null; improve: string | null; decision: string | null; extendedTo: Date | null; reviewerStaffId: string; sharedAt: Date | null; acknowledgedAt: Date | null; createdAt: Date }) {
    return {
      id: r.id,
      staffId: r.staffId,
      kind: r.kind,
      period: r.period,
      ratings: r.ratings as Record<string, number>,
      strengths: r.strengths,
      improve: r.improve,
      decision: r.decision,
      extendedTo: ymd(r.extendedTo),
      reviewerStaffId: r.reviewerStaffId,
      sharedAt: r.sharedAt ? r.sharedAt.toISOString() : null,
      acknowledgedAt: r.acknowledgedAt ? r.acknowledgedAt.toISOString() : null,
      createdAt: r.createdAt.toISOString(),
    };
  }

  async reviewsFor(staffId: string) {
    await this.person(staffId);
    const rows = await this.prisma.staffReview.findMany({ where: { staffId }, orderBy: { createdAt: 'desc' }, take: 100 });
    return { questions: RATING_QUESTIONS, rows: rows.map((r) => this.reviewView(r)) };
  }

  async createReview(staffId: string, body: Record<string, unknown>, actor: Actor, now: Date) {
    await this.person(staffId);
    const input = body ?? {};
    onlyKeys(input, ['kind', 'period', 'ratings', 'strengths', 'improve', 'decision', 'extendedTo']);
    const kind = oneOf(input.kind, REVIEW_KINDS, 'Kind');
    const period = text(input.period, 'Period', 40);
    if (!period) throw new BadRequestException('Period is required, for example 2026');
    const ratingsIn = input.ratings;
    if (!ratingsIn || typeof ratingsIn !== 'object' || Array.isArray(ratingsIn)) throw new BadRequestException('Ratings are required');
    const ratings: Record<string, number> = {};
    for (const [k, v] of Object.entries(ratingsIn as Record<string, unknown>)) {
      if (!(RATING_QUESTIONS as readonly string[]).includes(k)) throw new BadRequestException(`Unknown rating question: ${k}`);
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 5) throw new BadRequestException(`${k} must be a whole number from 1 to 5`);
      ratings[k] = v;
    }
    if (Object.keys(ratings).length === 0) throw new BadRequestException('Rate at least one question');
    const strengths = text(input.strengths, 'Strengths');
    const improve = text(input.improve, 'What to improve');

    let decision: string | null = null;
    let extendedTo: Date | null = null;
    if (kind === 'probation') {
      decision = oneOf(input.decision, PROBATION_DECISIONS, 'Decision');
    } else if (input.decision !== undefined && input.decision !== null) {
      throw new BadRequestException('Only a probation review carries a decision');
    }
    const today = istToday(now);
    const profile = await this.prisma.staffProfile.findUnique({ where: { staffId }, select: { probationEndsOn: true, confirmedOn: true } });
    if (decision) {
      if (!profile?.probationEndsOn) throw new BadRequestException('Set the probation end date on the person first');
      if (profile.confirmedOn) throw new ConflictException('This person is already confirmed');
    }
    if (decision === 'extend') {
      extendedTo = parseDay(input.extendedTo, 'New probation end date');
      const ends = profile?.probationEndsOn as Date;
      if (extendedTo.getTime() <= ends.getTime()) throw new BadRequestException('The new end date must be after the current one');
      if (extendedTo.getTime() > addMonths(ends, PROBATION_MAX_EXTENSION_MONTHS).getTime()) throw new BadRequestException(`Probation can be extended by at most ${PROBATION_MAX_EXTENSION_MONTHS} months`);
    } else if (input.extendedTo !== undefined && input.extendedTo !== null) {
      throw new BadRequestException('A new end date is only for an extension');
    }

    const row = await this.prisma.$transaction(async (tx) => {
      const created = await tx.staffReview.create({
        data: { staffId, kind, period, ratings, strengths, improve, decision, extendedTo, reviewerStaffId: actor.id },
      });
      if (decision === 'confirm') await tx.staffProfile.update({ where: { staffId }, data: { confirmedOn: today, updatedByStaffId: actor.id } });
      if (decision === 'extend' && extendedTo) await tx.staffProfile.update({ where: { staffId }, data: { probationEndsOn: extendedTo, updatedByStaffId: actor.id } });
      return created;
    });
    await this.audit.log({ actorId: actor.id, action: 'hr.review_written', entityType: 'StaffReview', entityCode: row.id, changedFields: decision ? ['kind', 'ratings', 'decision'] : ['kind', 'ratings'] });
    return this.reviewView(row);
  }

  /** HR releases the review to the person (they see it, and acknowledge, in their own app later). */
  async shareReview(reviewId: string, actor: Actor, now: Date) {
    const review = await this.prisma.staffReview.findUnique({ where: { id: reviewId } });
    if (!review) throw new NotFoundException('Review not found');
    await this.person(review.staffId);
    if (review.sharedAt) return this.reviewView(review);
    const updated = await this.prisma.staffReview.update({ where: { id: reviewId }, data: { sharedAt: now } });
    await this.audit.log({ actorId: actor.id, action: 'hr.review_shared', entityType: 'StaffReview', entityCode: reviewId, changedFields: ['sharedAt'] });
    return this.reviewView(updated);
  }

  // ------------------------------------------------------------------ improvement plans

  private pipView(p: { id: string; staffId: string; startsOn: Date; endsOn: Date; goals: unknown; checkIns: unknown; ownerStaffId: string; outcome: string | null; closedAt: Date | null; createdAt: Date }) {
    return {
      id: p.id,
      staffId: p.staffId,
      startsOn: ymd(p.startsOn),
      endsOn: ymd(p.endsOn),
      goals: p.goals as Array<{ text: string }>,
      checkIns: p.checkIns as CheckIn[],
      ownerStaffId: p.ownerStaffId,
      outcome: p.outcome,
      closedAt: p.closedAt ? p.closedAt.toISOString() : null,
      createdAt: p.createdAt.toISOString(),
    };
  }

  async pipsFor(staffId: string) {
    await this.person(staffId);
    const rows = await this.prisma.staffPip.findMany({ where: { staffId }, orderBy: { startsOn: 'desc' }, take: 50 });
    return { limits: { minDays: PIP_MIN_DAYS, maxDays: PIP_MAX_DAYS, maxGoals: PIP_MAX_GOALS }, rows: rows.map((r) => this.pipView(r)) };
  }

  async createPip(staffId: string, body: Record<string, unknown>, actor: Actor) {
    await this.person(staffId);
    const input = body ?? {};
    onlyKeys(input, ['startsOn', 'endsOn', 'goals', 'ownerStaffId']);
    const startsOn = parseDay(input.startsOn, 'Start date');
    const endsOn = parseDay(input.endsOn, 'End date');
    const days = Math.round((endsOn.getTime() - startsOn.getTime()) / DAY_MS);
    if (days < PIP_MIN_DAYS || days > PIP_MAX_DAYS) throw new BadRequestException(`A plan runs ${PIP_MIN_DAYS} to ${PIP_MAX_DAYS} days`);
    if (!Array.isArray(input.goals) || input.goals.length < 1 || input.goals.length > PIP_MAX_GOALS) throw new BadRequestException(`Give 1 to ${PIP_MAX_GOALS} goals`);
    const goals = input.goals.map((g, i) => {
      const t = text(g, `Goal ${i + 1}`, 200);
      if (!t) throw new BadRequestException(`Goal ${i + 1} is empty`);
      return { text: t };
    });
    const ownerStaffId = typeof input.ownerStaffId === 'string' ? input.ownerStaffId : actor.id;
    const owner = await this.prisma.staff.findFirst({ where: { id: ownerStaffId, status: { not: 'deactivated' } }, select: { id: true } });
    if (!owner) throw new BadRequestException('Owner not found');
    const running = await this.prisma.staffPip.count({ where: { staffId, outcome: null } });
    if (running > 0) throw new ConflictException('This person already has a plan running');
    const row = await this.prisma.staffPip.create({ data: { staffId, startsOn, endsOn, goals, checkIns: [], ownerStaffId, createdByStaffId: actor.id } });
    await this.audit.log({ actorId: actor.id, action: 'hr.pip_started', entityType: 'StaffPip', entityCode: row.id, changedFields: ['startsOn', 'endsOn', 'goals'] });
    return this.pipView(row);
  }

  async addCheckIn(pipId: string, body: Record<string, unknown>, actor: Actor, now: Date) {
    const pip = await this.prisma.staffPip.findUnique({ where: { id: pipId } });
    if (!pip) throw new NotFoundException('Plan not found');
    await this.person(pip.staffId);
    if (pip.outcome) throw new ConflictException('This plan is closed');
    const input = body ?? {};
    onlyKeys(input, ['on', 'onTrack', 'note']);
    const on = input.on === undefined ? istToday(now) : parseDay(input.on, 'Date');
    if (on.getTime() < pip.startsOn.getTime() || on.getTime() > pip.endsOn.getTime()) throw new BadRequestException('A check-in must fall inside the plan dates');
    if (typeof input.onTrack !== 'boolean') throw new BadRequestException('Say whether the person is on track');
    const note = text(input.note, 'Note', 300);
    const checkIns = [...(pip.checkIns as unknown as CheckIn[]), { on: ymd(on) as string, onTrack: input.onTrack, note, byStaffId: actor.id }];
    const updated = await this.prisma.staffPip.update({ where: { id: pipId }, data: { checkIns: checkIns as unknown as object[] } });
    await this.audit.log({ actorId: actor.id, action: 'hr.pip_check_in', entityType: 'StaffPip', entityCode: pipId, changedFields: ['checkIns'] });
    return this.pipView(updated);
  }

  async closePip(pipId: string, body: Record<string, unknown>, actor: Actor, now: Date) {
    const pip = await this.prisma.staffPip.findUnique({ where: { id: pipId } });
    if (!pip) throw new NotFoundException('Plan not found');
    await this.person(pip.staffId);
    if (pip.outcome) throw new ConflictException('This plan is already closed');
    const input = body ?? {};
    onlyKeys(input, ['outcome', 'endsOn']);
    const outcome = oneOf(input.outcome, PIP_OUTCOMES, 'Outcome');
    // Exit is the CEO's decision (company policy: HR runs the case, the CEO decides).
    if (outcome === 'exit' && actor.role !== 'ceo') throw new BadRequestException('Only the CEO can close a plan with an exit');
    let endsOn = pip.endsOn;
    if (outcome === 'extended') {
      endsOn = parseDay(input.endsOn, 'New end date');
      const total = Math.round((endsOn.getTime() - pip.startsOn.getTime()) / DAY_MS);
      if (endsOn.getTime() <= pip.endsOn.getTime() || total > PIP_MAX_DAYS) throw new BadRequestException(`The new end date must be later, and the whole plan at most ${PIP_MAX_DAYS} days`);
    }
    const updated =
      outcome === 'extended'
        ? await this.prisma.staffPip.update({ where: { id: pipId }, data: { endsOn } })
        : await this.prisma.staffPip.update({ where: { id: pipId }, data: { outcome, closedAt: now } });
    await this.audit.log({ actorId: actor.id, action: 'hr.pip_closed', entityType: 'StaffPip', entityCode: pipId, changedFields: ['outcome'] });
    return this.pipView(updated);
  }

  // ------------------------------------------------------------------ monthly scorecard (a view, nothing new computed)

  private monthRange(year: number, month: number) {
    if (!Number.isInteger(year) || year < 2024 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) throw new BadRequestException('Give a real year and month');
    const from = new Date(Date.UTC(year, month - 1, 1));
    const to = new Date(Date.UTC(year, month, 1));
    return { from, to };
  }

  async scorecard(staffId: string, year: number, month: number, now: Date = new Date()) {
    const staff = await this.person(staffId);
    const { from, to } = this.monthRange(year, month);
    const call = staff.role === 'call_agent' ? ((await this.callScorecards([staffId], year, month, now)).get(staffId) ?? null) : null;
    const [days, quality, target] = await Promise.all([
      this.prisma.attendanceDay.findMany({ where: { staffId, date: { gte: from, lt: to } }, select: { dayType: true, lateMinutes: true } }),
      this.prisma.callQualityScore.findMany({ where: { staffId, createdAt: { gte: from, lt: to } }, select: { score: true, criticalFails: true } }),
      this.prisma.target.findUnique({ where: { staffId_year_month: { staffId, year, month } } }),
    ]);
    const count = (t: string) => days.filter((d) => d.dayType === t).length;
    const scores = quality.map((q) => q.score);
    return {
      person: { id: staff.id, code: staff.code, name: staff.name, role: staff.role },
      year,
      month,
      attendance: { full: count('full'), half: count('half'), absent: count('absent'), leave: count('leave'), lateDays: days.filter((d) => d.lateMinutes > 0).length, lateMinutes: days.reduce((a, d) => a + d.lateMinutes, 0) },
      quality: { audits: scores.length, average: scores.length ? Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 10) / 10 : null, criticalFails: quality.filter((q) => q.criticalFails.length > 0).length },
      // Owner, 21 Dec 2026: a call agent's targets are his scorecard (probation week or month after it), shown with
      // what he did against them; the old monthly target row is not read for call agents.
      callScorecard: call,
      targetsSet: staff.role !== 'call_agent' && target
        ? {
            candidatesActivated: target.candidatesActivated,
            refundRate: target.refundRate,
            vacanciesCaptured: target.vacanciesCaptured,
            placementsClosed: target.placementsClosed,
            replacementsInside15Days: target.replacementsInside15Days,
            repeatBusinesses: target.repeatBusinesses,
          }
        : null,
    };
  }

  /** The whole team in one table for a month: attendance and quality only (targets are on the person's card). */
  async scorecardBoard(year: number, month: number, now: Date = new Date()) {
    const { from, to } = this.monthRange(year, month);
    const people = await this.prisma.staff.findMany({ where: { role: { in: ['call_agent', 'field_agent', 'team_lead'] }, status: 'active', isOwnerAccount: false }, select: { id: true, code: true, name: true, role: true }, orderBy: { name: 'asc' }, take: 300 });
    const ids = people.map((p) => p.id);
    const [att, qual] = await Promise.all([
      this.prisma.attendanceDay.groupBy({ by: ['staffId', 'dayType'], where: { staffId: { in: ids }, date: { gte: from, lt: to } }, _count: { _all: true }, _sum: { lateMinutes: true } }),
      this.prisma.callQualityScore.groupBy({ by: ['staffId'], where: { staffId: { in: ids }, createdAt: { gte: from, lt: to } }, _count: { _all: true }, _avg: { score: true } }),
    ]);
    const cards = await this.callScorecards(people.filter((p) => p.role === 'call_agent').map((p) => p.id), year, month, now);
    const rows = people.map((p) => {
      const card = cards.get(p.id);
      const mine = att.filter((a) => a.staffId === p.id);
      const n = (t: string) => mine.find((a) => a.dayType === t)?._count._all ?? 0;
      const q = qual.find((x) => x.staffId === p.id);
      return {
        id: p.id,
        code: p.code,
        name: p.name,
        role: p.role,
        daysWorked: n('full') + n('half'),
        absent: n('absent'),
        leave: n('leave'),
        lateMinutes: mine.reduce((a, m) => a + (m._sum.lateMinutes ?? 0), 0),
        audits: q?._count._all ?? 0,
        qualityAverage: q?._avg.score != null ? Math.round(q._avg.score * 10) / 10 : null,
        // Call agents: scorecard points against the points target of the period (no money).
        scorecard: card ? { period: card.periodLabel, points: card.points, pointsTarget: card.pointsTarget, rag: card.rag } : null,
      };
    });
    return { year, month, total: rows.length, rows };
  }
}
