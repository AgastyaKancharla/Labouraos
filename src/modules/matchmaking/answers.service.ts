import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { AuditService } from '../../common/audit/audit.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CallService } from '../call/call.service';
import { ConsentClock } from '../consent/consent-clock';
import { OutcomeInput, sameIstDay, validateOutcome } from '../contact-outcome/contact-outcomes';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { istDateValue } from '../telephony/call-agent-load';
import { liveKeyOf, NOT_FOR_JOB_REASONS, NOT_LOOKING_MAX_DAYS } from '../vacancy-marks/vacancy-marks.rules';
import { DeskBoardService } from './desk-board.service';
import { deskScope, DeskScope } from './desk-scope';
import { Answer, ANSWERS, OWNER_NO_REASONS } from './matchmaking.types';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';

type Side = 'seeker' | 'business';
interface ParsedAnswer {
  vacancyId: string;
  jobSeekerId: string;
  answer: Answer;
  reason: string | null;
  note: string | null;
  acceptsSalaryPaise: number | null;
  canStartOn: Date | null;
  maybeUntil: Date | null;
}
type Next = { type: 'ask_owner' } | { type: 'call_back'; at: string } | { type: 'not_looking'; days: number } | { type: 'already_got_job' };

const POOL_VACANCY = ['open', 'draft', 'awaiting_confirmation', 'pending_tl_check'];
const DAY_MS = 86_400_000;

const text = (value: unknown, name: string): string => {
  if (typeof value !== 'string' || !value.trim()) throw new BadRequestException(`${name} is required`);
  return value.trim();
};
function day(value: unknown, name: string): Date | null {
  if (value === undefined || value === null || value === '') return null;
  const at = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00.000Z`) : null;
  if (!at || Number.isNaN(at.getTime())) throw new BadRequestException(`${name} must be a date (YYYY-MM-DD)`);
  return at;
}
/** 10:00 AM IST on a calendar day: when a "maybe, will tell by" is called back. */
const morningOf = (date: Date) => new Date(date.getTime() + (4 * 60 + 30) * 60_000);

function parseNext(raw: unknown): Next {
  const next = typeof raw === 'string' ? { type: raw } : (raw as { type?: unknown; at?: unknown; days?: unknown } | null | undefined);
  if (next?.type === 'ask_owner' || next?.type === 'already_got_job') return { type: next.type };
  if (next?.type === 'call_back') return { type: 'call_back', at: text((next as { at?: unknown }).at, 'next.at') };
  if (next?.type === 'not_looking') return { type: 'not_looking', days: (next as { days?: number }).days as number };
  throw new BadRequestException('next must be ask_owner, call_back, not_looking or already_got_job');
}

/**
 * The answers of one call from the desk (owner, 28 Dec 2026). Several answers share one answered call, and the job answers ARE
 * that call's outcome: the one ContactOutcome row of the call is written from them (a second save corrects the same row), so
 * the agent fills one box and the reports count the call once.
 */
@Injectable()
export class MatchAnswersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ConsentClock,
    private readonly reporting: ReportingScopeService,
    private readonly calls: CallService,
    private readonly boards: DeskBoardService,
  ) {}

  async seekerAnswers(actor: JwtPayload, body: Record<string, unknown>) {
    const scope = await deskScope(this.prisma, this.reporting, actor);
    const now = this.clock.now();
    const callRecordId = text(body.callRecordId, 'callRecordId');
    const seeker = await this.prisma.jobSeeker.findFirst({
      where: { AND: [scope.seeker, NOT_BANNED_SEEKER, { id: text(body.jobSeekerId, 'jobSeekerId') }] },
      select: { id: true, code: true, travelDistanceKm: true },
    });
    if (!seeker) throw new NotFoundException('Job seeker not found');
    await this.assertAnsweredCall(actor, callRecordId, 'job_seeker', seeker.id, now);
    const next = parseNext(body.next);
    const answers = this.parse(body.answers, 'seeker', seeker.id, now);
    if (next.type === 'ask_owner' && !answers.length) throw new BadRequestException('Give his answer for at least one job');

    const outcome = this.seekerOutcome(next, answers);
    validateOutcome(outcome, now);
    const lowerTravelKm = body.lowerTravelKm;
    if (lowerTravelKm !== undefined && lowerTravelKm !== null) {
      if (!Number.isInteger(lowerTravelKm) || (lowerTravelKm as number) < 1 || (seeker.travelDistanceKm !== null && (lowerTravelKm as number) >= seeker.travelDistanceKm)) {
        throw new BadRequestException('lowerTravelKm must be a whole number of km below his present limit');
      }
    }
    const pairs = await this.check(actor, scope, 'seeker', callRecordId, answers);
    // "Not looking" is kept against one vacancy (the mark's shape) and hides him from every list.
    let hideOn: string | null = null;
    if (next.type === 'not_looking' || next.type === 'already_got_job') {
      hideOn = answers[0]?.vacancyId ?? (await this.boards.board(actor)).fits.get(seeker.id)?.[0]?.vacancy.id
        ?? (await this.prisma.vacancyMatchMark.findFirst({ where: { jobSeekerId: seeker.id, callRecordId, kind: 'not_looking' }, select: { vacancyId: true } }))?.vacancyId
        ?? null;
      if (!hideOn) throw new BadRequestException('He fits no open job now: record the call with the normal outcome list');
    }

    await this.save(actor, 'seeker', callRecordId, pairs, now);

    // Marks of an earlier save of this same call that the correction no longer wants.
    await this.prisma.vacancyMatchMark.updateMany({
      where: { jobSeekerId: seeker.id, callRecordId, kind: 'not_looking', liftedAt: null },
      data: { liftedAt: now, liftedByStaffId: actor.sub, liftedReason: 'corrected', liveKey: null },
    });
    if (hideOn) {
      const days = next.type === 'not_looking' ? next.days : NOT_LOOKING_MAX_DAYS;
      const liveKey = liveKeyOf(hideOn, seeker.id, 'not_looking')!;
      await this.prisma.vacancyMatchMark.updateMany({ where: { liveKey }, data: { liftedAt: now, liftedByStaffId: actor.sub, liftedReason: 'replaced', liveKey: null } });
      await this.prisma.vacancyMatchMark.create({
        data: {
          vacancyId: hideOn, jobSeekerId: seeker.id, kind: 'not_looking', reason: next.type === 'already_got_job' ? 'got_job' : 'later',
          untilDate: istDateValue(new Date(now.getTime() + days * DAY_MS)), staffId: actor.sub, callRecordId, liveKey,
        },
      });
    }
    if (typeof lowerTravelKm === 'number') {
      await this.prisma.jobSeeker.update({ where: { id: seeker.id }, data: { travelDistanceKm: lowerTravelKm } });
      await this.audit.log({
        actorId: actor.sub, action: 'job_seeker.travel_distance_lowered', entityType: 'job_seeker', entityCode: seeker.code,
        before: { travelDistanceKm: seeker.travelDistanceKm }, after: { travelDistanceKm: lowerTravelKm }, changedFields: ['travelDistanceKm'],
      });
    }
    await this.writeOutcome(actor, callRecordId, outcome, 'job_seeker', seeker.id, answers);
    await this.audit.log({
      actorId: actor.sub, action: 'matchmaking.seeker_answered', entityType: 'job_seeker', entityCode: seeker.code,
      after: { answers: pairs.map((p) => ({ vacancy: p.vacancyCode, answer: p.answer, reason: p.reason })), next: next.type },
      changedFields: ['matchInterest'],
    });
    return { callRecordId, outcome: outcome.outcome, answers: answers.map((a) => ({ vacancyId: a.vacancyId, answer: a.answer, reason: a.reason })) };
  }

  async ownerAnswers(actor: JwtPayload, body: Record<string, unknown>) {
    const scope = await deskScope(this.prisma, this.reporting, actor);
    const now = this.clock.now();
    const callRecordId = text(body.callRecordId, 'callRecordId');
    const business = await this.prisma.business.findFirst({ where: { AND: [scope.business, { id: text(body.businessId, 'businessId') }] }, select: { id: true, code: true } });
    if (!business) throw new NotFoundException('Business not found');
    await this.assertAnsweredCall(actor, callRecordId, 'business', business.id, now);
    const answers = this.parse(body.answers, 'business', null, now);
    if (!answers.length) throw new BadRequestException('Give the owner’s answer for at least one person');
    const pairs = await this.check(actor, scope, 'business', callRecordId, answers, business.id);

    const yes = answers.some((a) => a.answer === 'yes');
    const later = answers.find((a) => a.answer === 'maybe');
    let outcome: OutcomeInput;
    if (yes) outcome = { outcome: 'said_yes_to_job' };
    else if (later) {
      const at = typeof body.callBackAt === 'string' ? body.callBackAt : later.maybeUntil ? morningOf(later.maybeUntil).toISOString() : null;
      if (!at) throw new BadRequestException('Say when to call the owner back');
      outcome = { outcome: 'call_back', followUpAt: at };
    } else outcome = { outcome: 'question_answered' };
    validateOutcome(outcome, now);

    await this.save(actor, 'business', callRecordId, pairs, now);
    await this.writeOutcome(actor, callRecordId, outcome, 'business', business.id, answers);
    await this.audit.log({
      actorId: actor.sub, action: 'matchmaking.owner_answered', entityType: 'business', entityCode: business.code,
      after: { answers: pairs.map((p) => ({ vacancy: p.vacancyCode, jobSeeker: p.seekerCode, answer: p.answer, reason: p.reason })) },
      changedFields: ['matchInterest'],
    });
    return { callRecordId, outcome: outcome.outcome, answers: answers.map((a) => ({ vacancyId: a.vacancyId, jobSeekerId: a.jobSeekerId, answer: a.answer, reason: a.reason })) };
  }

  // ----- checks -----

  private async assertAnsweredCall(actor: JwtPayload, callRecordId: string, subjectType: string, subjectId: string, now: Date) {
    const call = await this.prisma.callRecord.findUnique({ where: { id: callRecordId }, select: { staffId: true, answered: true, subjectType: true, subjectId: true } });
    if (!call || call.subjectType !== subjectType || call.subjectId !== subjectId) throw new BadRequestException('That call is not a call to this record');
    if (call.staffId !== actor.sub) throw new ForbiddenException('That call was made by someone else');
    if (!call.answered) throw new BadRequestException('Answers can be saved only on an answered call');
    const earlier = await this.prisma.contactOutcome.findUnique({ where: { callRecordId }, select: { createdAt: true, staffId: true } });
    if (earlier && earlier.staffId === actor.sub && !sameIstDay(earlier.createdAt, now)) {
      throw new ForbiddenException('You can change your own outcome only on the day you recorded it. Ask your Team Lead.');
    }
  }

  private parse(raw: unknown, side: Side, seekerId: string | null, now: Date): ParsedAnswer[] {
    if (raw === undefined || raw === null) return [];
    if (!Array.isArray(raw) || raw.length > 50) throw new BadRequestException('answers must be a list of at most 50');
    const reasons: readonly string[] = side === 'seeker' ? NOT_FOR_JOB_REASONS : OWNER_NO_REASONS;
    const seen = new Set<string>();
    return raw.map((item: Record<string, unknown>) => {
      const answer = item?.answer as Answer;
      if (!(ANSWERS as readonly string[]).includes(answer)) throw new BadRequestException('answer must be yes, maybe or no');
      const vacancyId = text(item.vacancyId, 'vacancyId');
      const jobSeekerId = seekerId ?? text(item.jobSeekerId, 'jobSeekerId');
      if (seen.has(`${vacancyId}|${jobSeekerId}`)) throw new BadRequestException('One answer for each job');
      seen.add(`${vacancyId}|${jobSeekerId}`);
      let reason: string | null = null;
      if (answer === 'no') {
        if (typeof item.reason !== 'string' || !reasons.includes(item.reason)) throw new BadRequestException(`reason must be one of: ${reasons.join(', ')}`);
        reason = item.reason;
      }
      const note = typeof item.note === 'string' ? item.note.trim().slice(0, 200) : null;
      if (note && /\d(?:[\s.-]?\d){7,}/.test(note)) throw new BadRequestException('note must not hold a phone number');
      const salary = item.acceptsSalaryPaise;
      if (salary !== undefined && salary !== null && (!Number.isSafeInteger(salary) || (salary as number) <= 0)) {
        throw new BadRequestException('acceptsSalaryPaise must be a positive whole number of paise');
      }
      const maybeUntil = answer === 'maybe' ? day(item.maybeUntil, 'maybeUntil') : null;
      if (maybeUntil && maybeUntil.getTime() <= istDateValue(now).getTime()) throw new BadRequestException('maybeUntil must be a day after today');
      return {
        vacancyId, jobSeekerId, answer, reason, note: note || null,
        acceptsSalaryPaise: answer === 'yes' ? (salary as number | undefined) ?? null : null,
        canStartOn: answer === 'yes' ? day(item.canStartOn, 'canStartOn') : null,
        maybeUntil,
      };
    });
  }

  /** Every pair is inside the actor's sight, and no answer quietly undoes what the other side or a colleague decided. */
  private async check(actor: JwtPayload, scope: DeskScope, side: Side, callRecordId: string, answers: ParsedAnswer[], businessId?: string) {
    const out: Array<ParsedAnswer & { vacancyCode: string; seekerCode: string; businessId: string; liftMarkId: string | null }> = [];
    for (const a of answers) {
      const [vacancy, seeker] = await Promise.all([
        this.prisma.vacancy.findFirst({
          where: { AND: [side === 'seeker' ? scope.vacancy : {}, { id: a.vacancyId, status: { in: POOL_VACANCY }, ...(businessId ? { businessId } : {}) }] },
          select: { id: true, code: true, businessId: true },
        }),
        this.prisma.jobSeeker.findFirst({ where: { AND: [scope.seeker, NOT_BANNED_SEEKER, { id: a.jobSeekerId }] }, select: { id: true, code: true } }),
      ]);
      if (!vacancy) throw new NotFoundException('Vacancy not found');
      if (!seeker) throw new NotFoundException('Job seeker not found');
      const [interest, mark] = await Promise.all([
        this.prisma.matchInterest.findUnique({ where: { vacancyId_jobSeekerId: { vacancyId: vacancy.id, jobSeekerId: seeker.id } }, select: { status: true, closedReason: true } }),
        this.prisma.vacancyMatchMark.findUnique({ where: { liveKey: liveKeyOf(vacancy.id, seeker.id, 'not_for_job')! }, select: { id: true, callRecordId: true } }),
      ]);
      if (interest?.status === 'booked') throw new ConflictException('An interview is already booked for this job: use the interview buttons');
      const sameSide = Boolean(interest?.closedReason?.startsWith(`${side}:`));
      const mine = mark !== null && (mark.callRecordId === callRecordId || sameSide);
      if (mark && !mine && a.answer !== 'no') throw new ConflictException('He was taken off this vacancy. Undo that first.');
      out.push({ ...a, vacancyCode: vacancy.code, seekerCode: seeker.code, businessId: vacancy.businessId, liftMarkId: mine ? mark!.id : null });
    }
    void actor;
    return out;
  }

  // ----- writing -----

  private async save(actor: JwtPayload, side: Side, callRecordId: string, pairs: Awaited<ReturnType<MatchAnswersService['check']>>, now: Date) {
    await this.prisma.$transaction(async (tx) => {
      for (const p of pairs) {
        const pair = { vacancyId_jobSeekerId: { vacancyId: p.vacancyId, jobSeekerId: p.jobSeekerId } };
        const before = await tx.matchInterest.upsert({
          where: pair,
          create: { vacancyId: p.vacancyId, jobSeekerId: p.jobSeekerId, businessId: p.businessId, ref: randomBytes(18).toString('base64url') },
          update: {},
        });
        if (p.liftMarkId) {
          await tx.vacancyMatchMark.update({ where: { id: p.liftMarkId }, data: { liftedAt: now, liftedByStaffId: actor.sub, liftedReason: 'corrected', liveKey: null } });
        }
        // Owner, 28 Dec 2026: a "no" on the matching call removes him from THIS vacancy only and is NEVER a hit: the call only
        // asks. An offer starts when an interview is booked. No code here may record a hit.
        const saidYes = p.answer === 'yes';
        const mineSaidAt = saidYes ? (side === 'seeker' ? before.seekerSaidAt : before.businessSaidAt) ?? now : null;
        const seekerSaidAt = side === 'seeker' ? mineSaidAt : before.seekerSaidAt;
        const businessSaidAt = side === 'business' ? mineSaidAt : before.businessSaidAt;
        const status = p.answer === 'no' ? 'closed' : seekerSaidAt && businessSaidAt ? 'both_yes' : 'open';
        const closedReason = p.answer === 'no' ? `${side}:${p.reason}` : null;
        // A "no" ends a link made by hand: a later booking is checked by the normal rules again.
        if (p.answer === 'no') await tx.matchInterest.update({ where: pair, data: { source: null, linkedByStaffId: null, linkedAt: null } });
        if (side === 'seeker') {
          await tx.matchInterest.update({
            where: pair,
            data: {
              seekerSaidAt, seekerSaidBy: actor.sub, seekerCallRecordId: callRecordId, seekerAnswer: p.answer, status, closedReason,
              acceptsSalaryPaise: p.acceptsSalaryPaise, canStartOn: p.canStartOn, maybeUntil: p.maybeUntil,
            },
          });
        } else {
          await tx.matchInterest.update({
            where: pair,
            data: { businessSaidAt, businessSaidBy: actor.sub, businessCallRecordId: callRecordId, businessAnswer: p.answer, status, closedReason },
          });
        }
        if (p.answer === 'no' && !p.liftMarkId) {
          const liveKey = liveKeyOf(p.vacancyId, p.jobSeekerId, 'not_for_job')!;
          const live = await tx.vacancyMatchMark.findUnique({ where: { liveKey }, select: { id: true } });
          if (live) continue;
        }
        if (p.answer === 'no') {
          await tx.vacancyMatchMark.create({
            data: {
              vacancyId: p.vacancyId, jobSeekerId: p.jobSeekerId, kind: 'not_for_job', reason: p.reason, note: p.note,
              staffId: actor.sub, callRecordId, liveKey: liveKeyOf(p.vacancyId, p.jobSeekerId, 'not_for_job'),
            },
          });
        }
      }
    });
  }

  private seekerOutcome(next: Next, answers: ParsedAnswer[]): OutcomeInput {
    if (next.type === 'call_back') return { outcome: 'call_back', followUpAt: next.at };
    if (next.type === 'not_looking') return { outcome: 'not_looking_now', days: next.days };
    if (next.type === 'already_got_job') return { outcome: 'already_got_job' };
    if (answers.some((a) => a.answer === 'yes')) return { outcome: 'said_yes_to_job' };
    const maybe = answers.find((a) => a.answer === 'maybe');
    if (!maybe) return { outcome: 'question_answered' };
    if (!maybe.maybeUntil) throw new BadRequestException('Say when he will tell (maybeUntil)');
    return { outcome: 'call_back', followUpAt: morningOf(maybe.maybeUntil).toISOString() };
  }

  /** The call's ONE outcome, through the same path as every other call (one row per call; a second save corrects it). */
  private async writeOutcome(actor: JwtPayload, callRecordId: string, outcome: OutcomeInput, subjectType: string, subjectId: string, answers: ParsedAnswer[]) {
    await this.calls.recordOutcome({ id: actor.sub, role: actor.role }, callRecordId, {
      outcome: outcome.outcome as string,
      followUpAt: outcome.followUpAt as string | undefined,
      days: outcome.days as number | undefined,
    });
    // A call-back planned by an earlier save of this call that the correction dropped.
    if (outcome.outcome !== 'call_back') {
      await this.prisma.callTask.updateMany({ where: { sourceCallRecordId: callRecordId, kind: 'callback', status: 'open' }, data: { status: 'cancelled' } });
    }
    // "Maybe" beside a yes: the call-back of that answer is its own task.
    const maybes = outcome.outcome === 'call_back' ? [] : answers.filter((a) => a.answer === 'maybe' && a.maybeUntil);
    const first = maybes.map((a) => a.maybeUntil!).sort((a, b) => a.getTime() - b.getTime())[0];
    if (first) {
      const open = await this.prisma.callTask.findFirst({ where: { staffId: actor.sub, subjectType, subjectId, kind: 'callback', status: 'open', sourceCallRecordId: null }, select: { id: true } });
      if (open) await this.prisma.callTask.update({ where: { id: open.id }, data: { dueAt: morningOf(first) } });
      else await this.prisma.callTask.create({ data: { staffId: actor.sub, subjectType, subjectId, kind: 'callback', dueAt: morningOf(first) } });
    }
  }
}
