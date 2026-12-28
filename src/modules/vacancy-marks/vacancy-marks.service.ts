import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { OwnTeam, businessesOwnedBy, peopleOwnedBy } from '../../common/rbac/own-team';
import { CallService } from '../call/call.service';
import { seekerScope, vacancyScope } from '../ceo-portal/record-scope';
import { ConsentClock } from '../consent/consent-clock';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { istDateValue } from '../telephony/call-agent-load';
import { loadTries, pairKey } from './vacancy-marks.read';
import { liveKeyOf, MARK_ROLES, mayUndo, StoredMarkKind, validateMark, ValidMark } from './vacancy-marks.rules';

/** "Not for this job" and "not looking now" can come back; these are the words the screens and the audit use. */
const AUDIT_RECORDED = 'vacancy_mark.recorded';
const AUDIT_LIFTED = 'vacancy_mark.lifted';
/** How far back to look for the call an agent just made, when "never call me" / "wrong number" names none. */
const RECENT_CALL_MS = 3 * 86_400_000;

type Scoped = {
  vacancy: { id: string; code: string };
  seeker: { id: string; code: string };
};

/**
 * Results of a call about one person for one vacancy (owner, 26 Dec 2026). Writes `VacancyMatchMark` rows, one audit row for
 * every mark and every undo (codes only, no phone number), and uses the EXISTING mechanisms for the rest: a call-back is a
 * `CallTask` for the agent, "never call me" and "wrong number" are the call outcome that makes the existing contact block.
 * A result never touches money and never makes a hit; the hit rules are not read or changed here.
 */
@Injectable()
export class VacancyMarksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly clock: ConsentClock,
    private readonly scope: ReportingScopeService,
    private readonly calls: CallService,
  ) {}

  /** Both records, only if the actor may see them (the same scope as the Matches tab). */
  private async scoped(actor: JwtPayload, vacancyRef: unknown, seekerRef: unknown): Promise<Scoped> {
    if (!(MARK_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('Results are for agents, Team Leads, Managers and the CEO');
    if (typeof vacancyRef !== 'string' || !vacancyRef.trim()) throw new BadRequestException('vacancyId is required');
    if (typeof seekerRef !== 'string' || !seekerRef.trim()) throw new BadRequestException('jobSeekerId is required');
    const vacancyWhere: Prisma.VacancyWhereInput[] = [vacancyRef.startsWith('VC-') ? { code: vacancyRef } : { id: vacancyRef }];
    const seekerWhere: Prisma.JobSeekerWhereInput[] = [seekerRef.startsWith('JS-') ? { code: seekerRef } : { id: seekerRef }, NOT_BANNED_SEEKER];
    if (actor.role === 'team_lead') {
      const team = await new OwnTeam(this.prisma).memberIds(actor.sub);
      vacancyWhere.push({ OR: [{ capturedByStaffId: { in: team } }, { business: businessesOwnedBy(team) }] });
      seekerWhere.push(peopleOwnedBy(team));
    } else if (actor.role === 'manager') {
      const tree = { staffIds: [actor.sub, ...(await this.scope.peopleUnder(actor.sub))] };
      vacancyWhere.push(vacancyScope(tree));
      seekerWhere.push(seekerScope(tree));
    }
    const [vacancy, seeker] = await Promise.all([
      this.prisma.vacancy.findFirst({ where: { AND: vacancyWhere }, select: { id: true, code: true } }),
      this.prisma.jobSeeker.findFirst({ where: { AND: seekerWhere }, select: { id: true, code: true } }),
    ]);
    if (!vacancy) throw new NotFoundException('Vacancy not found');
    if (!seeker) throw new NotFoundException('Job seeker not found');
    return { vacancy, seeker };
  }

  async record(actor: JwtPayload, input: Record<string, unknown>) {
    const now = this.clock.now();
    const valid = validateMark(input, now);
    const { vacancy, seeker } = await this.scoped(actor, input.vacancyId, input.jobSeekerId);
    if (valid.result === 'never_call' || valid.result === 'wrong_number') return this.block(actor, valid, vacancy, seeker, now);
    const kind: StoredMarkKind = valid.result;
    if (valid.callRecordId) await this.assertOwnCallAbout(actor, valid.callRecordId, seeker.id);
    const liveKey = liveKeyOf(vacancy.id, seeker.id, kind);

    // A second tap of the same result is the same result, not a second row. "Not for this job" is refused instead, so the first
    // reason is not silently replaced: undo it first.
    if (liveKey) {
      const live = await this.prisma.vacancyMatchMark.findUnique({ where: { liveKey } });
      if (live) {
        if (kind === 'not_for_job') throw new ConflictException('He is already taken off this vacancy. Undo that first to give another reason.');
        if (kind === 'interested') return this.answer(vacancy, seeker, live, now);
        // A new call-back time or a new "until" date replaces the old one.
        await this.lift(live.id, { id: actor.sub }, 'replaced', now);
      }
    }
    let mark;
    try {
      mark = await this.prisma.vacancyMatchMark.create({
        data: {
          vacancyId: vacancy.id,
          jobSeekerId: seeker.id,
          kind,
          reason: valid.reason,
          note: valid.note,
          untilDate: valid.untilDate,
          callBackAt: valid.callBackAt,
          staffId: actor.sub,
          callRecordId: valid.callRecordId,
          liveKey,
        },
      });
    } catch (e) {
      if ((e as { code?: string }).code === 'P2002') throw new ConflictException('This result was just recorded by someone else. Refresh the list.');
      throw e;
    }
    if (kind === 'call_back' && valid.callBackAt) await this.planCallBack(actor.sub, seeker.id, valid.callBackAt);
    await this.audit.log({
      actorId: actor.sub,
      action: AUDIT_RECORDED,
      entityType: 'job_seeker',
      entityCode: seeker.code,
      after: { vacancy: vacancy.code, result: kind, ...(valid.reason ? { reasonCode: valid.reason } : {}), ...(valid.untilDate ? { until: valid.untilDate.toISOString().slice(0, 10) } : {}) },
      changedFields: ['vacancyMatchMark'],
    });
    return this.answer(vacancy, seeker, mark, now);
  }

  /** "Never call me" / "wrong number": the existing call outcome, which makes the existing contact block. No mark row. */
  private async block(actor: JwtPayload, valid: ValidMark, vacancy: Scoped['vacancy'], seeker: Scoped['seeker'], now: Date) {
    const outcome = valid.result === 'never_call' ? 'do_not_call' : 'wrong_number';
    const callRecordId = valid.callRecordId ?? (await this.latestCallBy(actor.sub, seeker.id, now));
    if (!callRecordId) {
      throw new ConflictException(`Call him first: "${valid.result === 'never_call' ? 'Never call me' : 'Wrong number'}" is recorded on the call you just made.`);
    }
    await this.assertOwnCallAbout(actor, callRecordId, seeker.id);
    // The existing rules apply as they are (only the caller records it, only on an answered call).
    await this.calls.recordOutcome({ id: actor.sub, role: actor.role }, callRecordId, { agentOutcome: outcome });
    await this.audit.log({
      actorId: actor.sub,
      action: AUDIT_RECORDED,
      entityType: 'job_seeker',
      entityCode: seeker.code,
      after: { vacancy: vacancy.code, result: valid.result },
      changedFields: ['contactBlock'],
    });
    return { result: valid.result, removed: true, mark: null, tries: null };
  }

  async undo(actor: JwtPayload, markId: string, reason: unknown) {
    if (!(MARK_ROLES as readonly string[]).includes(actor.role)) throw new ForbiddenException('Results are for agents, Team Leads, Managers and the CEO');
    const now = this.clock.now();
    const mark = await this.prisma.vacancyMatchMark.findUnique({ where: { id: markId } });
    if (!mark) throw new NotFoundException('Result not found');
    if (mark.liftedAt) throw new ConflictException('This result was already undone');
    // He must be able to see both records (a Team Lead his own team, a Manager his tree).
    const { vacancy, seeker } = await this.scoped(actor, mark.vacancyId, mark.jobSeekerId);
    if (!mayUndo({ id: actor.sub, role: actor.role }, mark, now)) {
      throw new ForbiddenException('You can undo your own result on the day you made it. After that, ask your Team Lead.');
    }
    const why = typeof reason === 'string' && reason.trim() ? reason.trim().slice(0, 200) : null;
    await this.lift(mark.id, { id: actor.sub }, why, now);
    await this.audit.log({
      actorId: actor.sub,
      action: AUDIT_LIFTED,
      entityType: 'job_seeker',
      entityCode: seeker.code,
      after: { vacancy: vacancy.code, result: mark.kind, ...(mark.reason ? { reasonCode: mark.reason } : {}) },
      changedFields: ['vacancyMatchMark'],
    });
    const tries = (await loadTries(this.prisma, [vacancy.id], [seeker.id])).get(pairKey(vacancy.id, seeker.id)) ?? null;
    return { undone: true, markId: mark.id, tries };
  }

  private async lift(id: string, by: { id: string }, why: string | null, now: Date) {
    // The live key is freed, so a new live mark of the same kind can be written.
    await this.prisma.vacancyMatchMark.update({ where: { id }, data: { liftedAt: now, liftedByStaffId: by.id, liftedReason: why, liveKey: null } });
  }

  /** The call-back mechanism that already exists: a callback task on the agent's own list (same as the call outcome "Call back"). */
  private async planCallBack(staffId: string, jobSeekerId: string, at: Date) {
    const open = await this.prisma.callTask.findFirst({
      where: { staffId, subjectType: 'job_seeker', subjectId: jobSeekerId, kind: 'callback', status: 'open', sourceCallRecordId: null },
      select: { id: true },
    });
    if (open) await this.prisma.callTask.update({ where: { id: open.id }, data: { dueAt: at } });
    else await this.prisma.callTask.create({ data: { staffId, subjectType: 'job_seeker', subjectId: jobSeekerId, kind: 'callback', dueAt: at } });
  }

  private async assertOwnCallAbout(actor: JwtPayload, callRecordId: string, jobSeekerId: string) {
    const call = await this.prisma.callRecord.findUnique({ where: { id: callRecordId }, select: { staffId: true, subjectType: true, subjectId: true } });
    if (!call || call.subjectType !== 'job_seeker' || call.subjectId !== jobSeekerId) throw new BadRequestException('That call is not a call to this person');
    if (call.staffId !== actor.sub && actor.role !== 'ceo') throw new ForbiddenException('That call was made by someone else');
  }

  private async latestCallBy(staffId: string, jobSeekerId: string, now: Date): Promise<string | null> {
    const call = await this.prisma.callRecord.findFirst({
      where: { staffId, subjectType: 'job_seeker', subjectId: jobSeekerId, answered: true, createdAt: { gte: new Date(now.getTime() - RECENT_CALL_MS) } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    return call?.id ?? null;
  }

  private async answer(vacancy: Scoped['vacancy'], seeker: Scoped['seeker'], mark: { id: string; kind: string; reason: string | null; untilDate: Date | null; callBackAt: Date | null; createdAt: Date }, now: Date) {
    const tries = (await loadTries(this.prisma, [vacancy.id], [seeker.id])).get(pairKey(vacancy.id, seeker.id)) ?? null;
    return {
      result: mark.kind,
      removed: mark.kind === 'not_for_job',
      mark: { id: mark.id, kind: mark.kind, reason: mark.reason, untilDate: mark.untilDate, callBackAt: mark.callBackAt, createdAt: mark.createdAt },
      tries,
      today: istDateValue(now),
    };
  }
}
