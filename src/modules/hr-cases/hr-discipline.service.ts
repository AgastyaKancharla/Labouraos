import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CHECKLIST_ROLES } from '../hr/joining-checklist';
import { caseText, momentValue, onlyKeys, uuidValue } from './case-text';
import { canAppeal, canClose, canDecide, canDecideAppeal, canReply, canSetHearing, openSteps } from './discipline-flow';
import {
  APPEAL_DECISIONS,
  DISCIPLINE_CATEGORIES,
  DISCIPLINE_CATEGORY_KEYS,
  DISCIPLINE_DECISIONS,
  DisciplineDecision,
  HEARING_NOTICE_DAYS,
  SHOW_CAUSE_REPLY_DAYS,
  addDays,
} from './hr-case-limits';

export interface CaseActor {
  id: string;
  role: string;
}

/** Who may see a discipline case about `subject`: never the subject, and HR never one about an HR person (the CEO sees all). */
export function canSeeDisciplineCase(actor: CaseActor, subject: { id: string; role: string } | undefined): boolean {
  if (!subject) return false;
  if (subject.id === actor.id) return false;
  if (subject.role === 'hr' && actor.role !== 'ceo') return false;
  return true;
}

const LIST_LIMIT = 300;

const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

interface CaseRow {
  id: string;
  staffId: string;
  category: string;
  summary: string;
  raisedByStaffId: string;
  status: string;
  showCauseIssuedAt: Date;
  replyDueAt: Date;
  replyAt: Date | null;
  replySummary: string | null;
  hearingAt: Date | null;
  hearingByStaffId: string | null;
  decision: string | null;
  decidedByStaffId: string | null;
  decidedAt: Date | null;
  decisionNote: string | null;
  appealAt: Date | null;
  appealDecision: string | null;
  appealDecidedByStaffId: string | null;
  appealDecidedAt: Date | null;
  closedAt: Date | null;
}

interface PersonRef {
  id: string;
  code: string;
  name: string;
  role: string;
}

/**
 * HR-Discipline (plan PR 25): a disciplinary case, one recorded step at a time: show cause, reply, hearing,
 * decision, appeal. HR and the CEO run it; only the CEO may record a termination or decide an appeal. A case
 * about the HR person is the CEO's alone, and nobody handles a case about themselves. Every route is given
 * `now` so the reply, hearing and appeal limits (hr-case-limits.ts, lawyer to confirm) can be tested.
 * Letters are not built: each step is only recorded. Audit rows name the case by id and the fields by name.
 */
@Injectable()
export class HrDisciplineService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: CaseActor, filter: { status?: string; staffId?: string }, now: Date) {
    const where = { status: filter.status || undefined, staffId: filter.staffId || undefined };
    if (filter.status && !['show_cause', 'replied', 'hearing_set', 'decided', 'appealed', 'closed'].includes(filter.status)) throw new BadRequestException('Unknown status');
    const rows = await this.prisma.staffDisciplinaryCase.findMany({ where, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT });
    const people = await this.people(rows.flatMap((r) => [r.staffId, r.raisedByStaffId]));
    const visible = rows.filter((r) => this.canSee(actor, people.get(r.staffId)));
    return { total: visible.length, rows: visible.map((r) => this.view(r, people, now, actor)), categories: DISCIPLINE_CATEGORIES, decisions: DISCIPLINE_DECISIONS };
  }

  async get(actor: CaseActor, id: string, now: Date) {
    const row = await this.find(id);
    const people = await this.people([row.staffId, row.raisedByStaffId, row.hearingByStaffId ?? row.staffId]);
    if (!this.canSee(actor, people.get(row.staffId))) throw new NotFoundException('Case not found');
    return this.view(row, people, now, actor);
  }

  /** Opens a case and issues the show cause in one step; the reply is due SHOW_CAUSE_REPLY_DAYS later. */
  async open(actor: CaseActor, body: Record<string, unknown>, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['staffId', 'category', 'summary']);
    const staffId = uuidValue(input.staffId, 'Staff member');
    if (typeof input.category !== 'string' || !DISCIPLINE_CATEGORY_KEYS.includes(input.category)) throw new BadRequestException(`Category must be one of ${DISCIPLINE_CATEGORY_KEYS.join(', ')}`);
    const summary = caseText(input.summary, 'Summary', { required: true }) as string;
    const subject = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, code: true, name: true, role: true, status: true } });
    if (!subject || !(CHECKLIST_ROLES as readonly string[]).includes(subject.role) || subject.status === 'deactivated') throw new NotFoundException('Staff member not found');
    if (!this.canSee(actor, subject)) throw new ForbiddenException('This case is not yours to open');
    const created = await this.prisma.staffDisciplinaryCase.create({
      data: {
        staffId,
        category: input.category,
        summary,
        raisedByStaffId: actor.id,
        status: 'show_cause',
        showCauseIssuedAt: now,
        replyDueAt: addDays(now, SHOW_CAUSE_REPLY_DAYS),
      },
    });
    await this.audit.log({ actorId: actor.id, action: 'hr.discipline_opened', entityType: 'StaffDisciplinaryCase', entityCode: created.id, changedFields: ['category', 'summary', 'showCauseIssuedAt', 'replyDueAt'] });
    return this.get(actor, created.id, now);
  }

  /** The reply to the show cause, in short. */
  async reply(actor: CaseActor, id: string, body: Record<string, unknown>, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['summary']);
    const summary = caseText(input.summary, 'Reply', { required: false });
    const row = await this.handle(actor, id);
    if (!canReply(row)) throw new ConflictException('A reply cannot be recorded at this step');
    const changed = await this.prisma.staffDisciplinaryCase.updateMany({
      where: { id, status: 'show_cause' },
      data: { status: 'replied', replyAt: now, replySummary: summary },
    });
    if (changed.count !== 1) throw new ConflictException('The case moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'hr.discipline_replied', entityType: 'StaffDisciplinaryCase', entityCode: id, changedFields: ['status', 'replyAt', 'replySummary'] });
    return this.get(actor, id, now);
  }

  /** Sets or moves the hearing, at least HEARING_NOTICE_DAYS ahead, with an officer who is not involved. */
  async setHearing(actor: CaseActor, id: string, body: Record<string, unknown>, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['hearingAt', 'hearingByStaffId']);
    const hearingAt = momentValue(input.hearingAt, 'Hearing time');
    const row = await this.handle(actor, id);
    if (!canSetHearing(row, now)) throw new ConflictException('A hearing cannot be set at this step');
    if (hearingAt.getTime() < addDays(now, HEARING_NOTICE_DAYS).getTime()) throw new BadRequestException(`A hearing needs at least ${HEARING_NOTICE_DAYS} days of notice`);
    // The officer is named, never assumed: whoever sets the date may be the person who raised the case.
    const officerId = uuidValue(input.hearingByStaffId, 'Hearing officer');
    if (officerId === row.staffId || officerId === row.raisedByStaffId) throw new BadRequestException('The hearing officer must not be the person concerned or the person who raised the case');
    const officer = await this.prisma.staff.findUnique({ where: { id: officerId }, select: { role: true, status: true } });
    if (!officer || officer.status !== 'active' || !['hr', 'ceo', 'manager'].includes(officer.role)) throw new BadRequestException('The hearing officer must be an active HR, Manager or CEO account');
    const changed = await this.prisma.staffDisciplinaryCase.updateMany({
      where: { id, status: row.status },
      data: { status: 'hearing_set', hearingAt, hearingByStaffId: officerId },
    });
    if (changed.count !== 1) throw new ConflictException('The case moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'hr.discipline_hearing_set', entityType: 'StaffDisciplinaryCase', entityCode: id, changedFields: ['status', 'hearingAt', 'hearingByStaffId'] });
    return this.get(actor, id, now);
  }

  /** The decision. "No action" closes the case at once; a termination is the CEO's alone. */
  async decide(actor: CaseActor, id: string, body: Record<string, unknown>, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['decision', 'note']);
    const decision = input.decision;
    if (typeof decision !== 'string' || !(DISCIPLINE_DECISIONS as readonly string[]).includes(decision)) throw new BadRequestException(`Decision must be one of ${DISCIPLINE_DECISIONS.join(', ')}`);
    const note = caseText(input.note, 'Note', { required: false });
    if ((decision as DisciplineDecision) === 'termination' && actor.role !== 'ceo') throw new ForbiddenException('Only the CEO records a termination');
    const row = await this.handle(actor, id);
    if (!canDecide(row, now)) throw new ConflictException('A decision needs a hearing that has been held');
    const closes = decision === 'no_action';
    const changed = await this.prisma.staffDisciplinaryCase.updateMany({
      where: { id, status: 'hearing_set' },
      data: { status: closes ? 'closed' : 'decided', decision, decidedByStaffId: actor.id, decidedAt: now, decisionNote: note, closedAt: closes ? now : null },
    });
    if (changed.count !== 1) throw new ConflictException('The case moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'hr.discipline_decided', entityType: 'StaffDisciplinaryCase', entityCode: id, changedFields: ['status', 'decision', 'decidedByStaffId', 'decidedAt', 'decisionNote', ...(closes ? ['closedAt'] : [])] });
    return this.get(actor, id, now);
  }

  /** HR records that the staff member appealed (inside the window, against a decision that did something). */
  async appeal(actor: CaseActor, id: string, now: Date) {
    const row = await this.handle(actor, id);
    if (!canAppeal(row, now)) throw new ConflictException('This decision cannot be appealed now');
    const changed = await this.prisma.staffDisciplinaryCase.updateMany({ where: { id, status: 'decided' }, data: { status: 'appealed', appealAt: now } });
    if (changed.count !== 1) throw new ConflictException('The case moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'hr.discipline_appealed', entityType: 'StaffDisciplinaryCase', entityCode: id, changedFields: ['status', 'appealAt'] });
    return this.get(actor, id, now);
  }

  /** The appeal is decided by the CEO, and that closes the case. */
  async decideAppeal(actor: CaseActor, id: string, body: Record<string, unknown>, now: Date) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO decides an appeal');
    const input = body ?? {};
    onlyKeys(input, ['appealDecision']);
    const outcome = input.appealDecision;
    if (typeof outcome !== 'string' || !(APPEAL_DECISIONS as readonly string[]).includes(outcome)) throw new BadRequestException(`Appeal decision must be one of ${APPEAL_DECISIONS.join(', ')}`);
    const row = await this.handle(actor, id);
    if (!canDecideAppeal(row)) throw new ConflictException('There is no appeal to decide');
    const changed = await this.prisma.staffDisciplinaryCase.updateMany({
      where: { id, status: 'appealed' },
      data: { status: 'closed', appealDecision: outcome, appealDecidedByStaffId: actor.id, appealDecidedAt: now, closedAt: now },
    });
    if (changed.count !== 1) throw new ConflictException('The case moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'hr.discipline_appeal_decided', entityType: 'StaffDisciplinaryCase', entityCode: id, changedFields: ['status', 'appealDecision', 'appealDecidedByStaffId', 'appealDecidedAt', 'closedAt'] });
    return this.get(actor, id, now);
  }

  /** Closes a decided case once nobody can appeal any more. */
  async close(actor: CaseActor, id: string, now: Date) {
    const row = await this.handle(actor, id);
    if (!canClose(row, now)) throw new ConflictException('The case cannot be closed yet: the appeal window is still open');
    const changed = await this.prisma.staffDisciplinaryCase.updateMany({ where: { id, status: 'decided' }, data: { status: 'closed', closedAt: now } });
    if (changed.count !== 1) throw new ConflictException('The case moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'hr.discipline_closed', entityType: 'StaffDisciplinaryCase', entityCode: id, changedFields: ['status', 'closedAt'] });
    return this.get(actor, id, now);
  }

  // ---- helpers -----------------------------------------------------------------------------------------------

  /** HR sees no case about itself or about the HR person; the CEO sees all (the CEO is never the subject: CEO has no joining file). */
  private canSee(actor: CaseActor, subject: { id: string; role: string } | undefined): boolean {
    return canSeeDisciplineCase(actor, subject);
  }

  /** The case, for a step: it must exist and be visible to the actor. */
  private async handle(actor: CaseActor, id: string): Promise<CaseRow> {
    const row = await this.find(id);
    const subject = await this.prisma.staff.findUnique({ where: { id: row.staffId }, select: { id: true, role: true } });
    if (!this.canSee(actor, subject ?? undefined)) throw new NotFoundException('Case not found');
    return row;
  }

  private async find(id: string): Promise<CaseRow> {
    const row = await this.prisma.staffDisciplinaryCase.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Case not found');
    return row;
  }

  private async people(ids: string[]): Promise<Map<string, PersonRef>> {
    const unique = [...new Set(ids)];
    const rows = await this.prisma.staff.findMany({ where: { id: { in: unique } }, select: { id: true, code: true, name: true, role: true } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private view(row: CaseRow, people: Map<string, PersonRef>, now: Date, actor: CaseActor) {
    const ref = (id: string | null) => {
      const p = id ? people.get(id) : undefined;
      return p ? { id: p.id, code: p.code, name: p.name, role: p.role } : null;
    };
    const steps = openSteps(row, now).filter((s) => (s === 'appeal_decision' ? actor.role === 'ceo' : true));
    return {
      id: row.id,
      staff: ref(row.staffId),
      category: row.category,
      categoryLabel: DISCIPLINE_CATEGORIES.find((c) => c.key === row.category)?.label ?? row.category,
      summary: row.summary,
      raisedBy: ref(row.raisedByStaffId),
      status: row.status,
      showCauseIssuedAt: iso(row.showCauseIssuedAt),
      replyDueAt: iso(row.replyDueAt),
      replyAt: iso(row.replyAt),
      replySummary: row.replySummary,
      replyOverdue: row.status === 'show_cause' && now.getTime() > row.replyDueAt.getTime(),
      hearingAt: iso(row.hearingAt),
      hearingBy: ref(row.hearingByStaffId),
      decision: row.decision,
      decidedBy: ref(row.decidedByStaffId),
      decidedAt: iso(row.decidedAt),
      decisionNote: row.decisionNote,
      appealAt: iso(row.appealAt),
      appealDecision: row.appealDecision,
      appealDecidedAt: iso(row.appealDecidedAt),
      closedAt: iso(row.closedAt),
      openSteps: steps,
    };
  }
}
