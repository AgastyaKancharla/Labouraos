import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { momentValue, onlyKeys, uuidValue } from './case-text';
import { POSH_COMMITTEE_ROLES, POSH_INQUIRY_DAYS, POSH_OUTCOMES, addDays } from './hr-case-limits';
import { CaseActor } from './hr-discipline.service';
import { LineRow, loadLine, lineOf } from './reporting-line';

const LIST_LIMIT = 200;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

interface PoshRow {
  id: string;
  complainantStaffId: string;
  respondentStaffId: string;
  receivedAt: Date;
  inquiryDueAt: Date;
  status: string;
  outcome: string | null;
  concludedAt: Date | null;
}

/** Someone with a stake in a case never opens it: either party, or anyone in the respondent's reporting line (the CEO excepted). */
export function poshConflict(viewer: { id: string; role: string }, row: Pick<PoshRow, 'complainantStaffId' | 'respondentStaffId'>, line: readonly LineRow[]): boolean {
  if (viewer.id === row.complainantStaffId || viewer.id === row.respondentStaffId) return true;
  if (viewer.role === 'ceo') return false;
  return lineOf(line, row.respondentStaffId).has(viewer.id);
}

/**
 * POSH case log (plan PR 26, sections 4.1 and 5.4): the minimum only, with no complaint text anywhere (the
 * committee's own paper file holds that). The routes are behind `PoshCommitteeGuard`; this service adds the
 * rule that a party to a case, or anyone in the respondent's reporting line, never sees it. EVERY view,
 * list or single case, writes an audit row first, naming the case by id and nothing else: if that row cannot
 * be written nothing is returned. Writes and flag changes are audited by field name too.
 * The inquiry limit comes from hr-case-limits.ts (lawyer to confirm, Q-L8).
 */
@Injectable()
export class PoshService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: CaseActor, now: Date) {
    const [rows, line] = await Promise.all([this.prisma.poshCase.findMany({ orderBy: { receivedAt: 'desc' }, take: LIST_LIMIT }), loadLine(this.prisma)]);
    const visible = rows.filter((r) => !poshConflict(actor, r, line));
    // The view is logged before anything is returned; a failure here stops the answer.
    await this.audit.log({ actorId: actor.id, action: 'posh.list_viewed', entityType: 'PoshCase', entityCode: 'list' });
    const people = await this.people(visible.flatMap((r) => [r.complainantStaffId, r.respondentStaffId]));
    return { total: visible.length, rows: visible.map((r) => this.view(r, people, now)) };
  }

  async get(actor: CaseActor, id: string, now: Date) {
    const row = await this.visible(actor, id);
    await this.audit.log({ actorId: actor.id, action: 'posh.viewed', entityType: 'PoshCase', entityCode: row.id });
    const people = await this.people([row.complainantStaffId, row.respondentStaffId]);
    return this.view(row, people, now);
  }

  /** Records that a complaint was received. No text of it is kept here. */
  async receive(actor: CaseActor, body: Record<string, unknown>, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['complainantStaffId', 'respondentStaffId', 'receivedAt']);
    const complainantId = uuidValue(input.complainantStaffId, 'Complainant');
    const respondentId = uuidValue(input.respondentStaffId, 'Respondent');
    if (complainantId === respondentId) throw new BadRequestException('The complainant and the respondent must be different people');
    const receivedAt = input.receivedAt === undefined || input.receivedAt === null || input.receivedAt === '' ? now : momentValue(input.receivedAt, 'Received at');
    if (receivedAt.getTime() > now.getTime()) throw new BadRequestException('A complaint cannot be received in the future');
    const [line, found] = await Promise.all([
      loadLine(this.prisma),
      this.prisma.staff.findMany({ where: { id: { in: [complainantId, respondentId] } }, select: { id: true } }),
    ]);
    if (found.length !== 2) throw new NotFoundException('Staff member not found');
    if (poshConflict(actor, { complainantStaffId: complainantId, respondentStaffId: respondentId }, line)) throw new ForbiddenException('You cannot record a case you are a party to or that concerns your own reporting line');
    const created = await this.prisma.poshCase.create({
      data: { complainantStaffId: complainantId, respondentStaffId: respondentId, receivedAt, inquiryDueAt: addDays(receivedAt, POSH_INQUIRY_DAYS), status: 'received', createdByStaffId: actor.id },
    });
    await this.audit.log({ actorId: actor.id, action: 'posh.received', entityType: 'PoshCase', entityCode: created.id, changedFields: ['complainantStaffId', 'respondentStaffId', 'receivedAt', 'inquiryDueAt'] });
    return this.get(actor, created.id, now);
  }

  async startInquiry(actor: CaseActor, id: string, now: Date) {
    const row = await this.visible(actor, id);
    if (row.status !== 'received') throw new ConflictException('The inquiry has already started');
    const changed = await this.prisma.poshCase.updateMany({ where: { id, status: 'received' }, data: { status: 'inquiry' } });
    if (changed.count !== 1) throw new ConflictException('The case moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'posh.inquiry_started', entityType: 'PoshCase', entityCode: id, changedFields: ['status'] });
    return this.get(actor, id, now);
  }

  async conclude(actor: CaseActor, id: string, body: Record<string, unknown>, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['outcome']);
    if (typeof input.outcome !== 'string' || !(POSH_OUTCOMES as readonly string[]).includes(input.outcome)) throw new BadRequestException(`Outcome must be one of ${POSH_OUTCOMES.join(', ')}`);
    const row = await this.visible(actor, id);
    if (row.status !== 'inquiry') throw new ConflictException('Only a case under inquiry can be concluded');
    const changed = await this.prisma.poshCase.updateMany({ where: { id, status: 'inquiry' }, data: { status: 'concluded', outcome: input.outcome, concludedAt: now } });
    if (changed.count !== 1) throw new ConflictException('The case moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'posh.concluded', entityType: 'PoshCase', entityCode: id, changedFields: ['status', 'outcome', 'concludedAt'] });
    return this.get(actor, id, now);
  }

  // ---- the Internal Committee flag (CEO only) ------------------------------------------------------------------

  async members(actor: CaseActor) {
    await this.audit.log({ actorId: actor.id, action: 'posh.committee_viewed', entityType: 'PoshCase', entityCode: 'committee' });
    const rows = await this.prisma.staff.findMany({ where: { poshCommittee: true }, select: { id: true, code: true, name: true, role: true, status: true }, orderBy: { code: 'asc' } });
    return { rows };
  }

  async setMember(actor: CaseActor, staffId: string, body: Record<string, unknown>) {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO sets the Internal Committee');
    const input = body ?? {};
    onlyKeys(input, ['member']);
    if (typeof input.member !== 'boolean') throw new BadRequestException('member must be true or false');
    const staff = await this.prisma.staff.findUnique({ where: { id: staffId }, select: { id: true, code: true, role: true, status: true, poshCommittee: true } });
    if (!staff) throw new NotFoundException('Staff member not found');
    if (input.member && (staff.status !== 'active' || !POSH_COMMITTEE_ROLES.includes(staff.role))) throw new BadRequestException(`Only an active ${POSH_COMMITTEE_ROLES.join(' or ')} account can join the Internal Committee`);
    await this.prisma.staff.update({ where: { id: staffId }, data: { poshCommittee: input.member } });
    await this.audit.log({ actorId: actor.id, action: 'posh.committee_changed', entityType: 'Staff', entityCode: staff.code, changedFields: ['poshCommittee'] });
    return { id: staff.id, code: staff.code, poshCommittee: input.member };
  }

  // ---- helpers ------------------------------------------------------------------------------------------------

  /** A case the actor may work on: a case that does not exist and one the actor must not see answer the same 404. */
  private async visible(actor: CaseActor, id: string): Promise<PoshRow> {
    const row = await this.prisma.poshCase.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Case not found');
    const line = await loadLine(this.prisma);
    if (poshConflict(actor, row, line)) throw new NotFoundException('Case not found');
    return row;
  }

  private async people(ids: string[]) {
    const rows = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, code: true, name: true, role: true } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private view(row: PoshRow, people: Map<string, { id: string; code: string; name: string; role: string }>, now: Date) {
    const ref = (id: string) => people.get(id) ?? null;
    return {
      id: row.id,
      complainant: ref(row.complainantStaffId),
      respondent: ref(row.respondentStaffId),
      receivedAt: iso(row.receivedAt),
      inquiryDueAt: iso(row.inquiryDueAt),
      overdue: row.status !== 'concluded' && now.getTime() > row.inquiryDueAt.getTime(),
      status: row.status,
      outcome: row.outcome,
      concludedAt: iso(row.concludedAt),
    };
  }
}
