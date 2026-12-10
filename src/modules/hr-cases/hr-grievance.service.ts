import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CHECKLIST_ROLES } from '../hr/joining-checklist';
import { caseText, onlyKeys, uuidValue } from './case-text';
import { GRIEVANCE_CATEGORIES, GRIEVANCE_CATEGORY_KEYS, GRIEVANCE_OUTCOMES, GRIEVANCE_RESPONSE_DAYS, addDays } from './hr-case-limits';
import { canSeeGrievance, NoGrievanceOwner, pickGrievanceOwner } from './grievance-routing';
import { LineRow, loadLine } from './reporting-line';
import { CaseActor } from './hr-discipline.service';

const LIST_LIMIT = 300;
const iso = (d: Date | null): string | null => (d ? d.toISOString() : null);

interface GrievanceRow {
  id: string;
  raisedByStaffId: string;
  aboutStaffId: string | null;
  category: string;
  summary: string;
  ownerStaffId: string;
  dueAt: Date;
  status: string;
  outcome: string | null;
  outcomeNote: string | null;
  closedAt: Date | null;
  createdAt: Date;
}

/**
 * HR-Grievances (plan PR 26): a staff complaint with an owner and a due date. The owner is chosen on the
 * server from who the complaint is about (see grievance-routing.ts) and the person complained about, and
 * anyone in their reporting line, can never open it. A staff member's own complaint is recorded here by HR
 * or the CEO on their behalf until self-service exists (plan PR 29).
 */
@Injectable()
export class HrGrievanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: CaseActor, filter: { status?: string }, now: Date) {
    if (filter.status && !['open', 'in_progress', 'closed'].includes(filter.status)) throw new BadRequestException('Unknown status');
    const [rows, line] = await Promise.all([
      this.prisma.staffGrievance.findMany({ where: { status: filter.status || undefined }, orderBy: { createdAt: 'desc' }, take: LIST_LIMIT }),
      loadLine(this.prisma),
    ]);
    const byId = new Map(line.map((l) => [l.id, l]));
    const visible = rows.filter((r) => canSeeGrievance(actor, r.aboutStaffId ? (byId.get(r.aboutStaffId) ?? null) : null, line, r.ownerStaffId));
    const people = await this.people(visible.flatMap((r) => [r.raisedByStaffId, r.ownerStaffId, ...(r.aboutStaffId ? [r.aboutStaffId] : [])]));
    return { total: visible.length, rows: visible.map((r) => this.view(r, people, now)), categories: GRIEVANCE_CATEGORIES, outcomes: GRIEVANCE_OUTCOMES };
  }

  async get(actor: CaseActor, id: string, now: Date) {
    const row = await this.visible(actor, id);
    const people = await this.people([row.raisedByStaffId, row.ownerStaffId, ...(row.aboutStaffId ? [row.aboutStaffId] : [])]);
    return this.view(row, people, now);
  }

  /** Records a complaint. The owner comes from the routing rule, never from the request. */
  async raise(actor: CaseActor, body: Record<string, unknown>, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['raisedByStaffId', 'aboutStaffId', 'category', 'summary']);
    const raisedBy = uuidValue(input.raisedByStaffId, 'Raised by');
    const aboutId = input.aboutStaffId === undefined || input.aboutStaffId === null || input.aboutStaffId === '' ? null : uuidValue(input.aboutStaffId, 'About');
    if (typeof input.category !== 'string' || !GRIEVANCE_CATEGORY_KEYS.includes(input.category)) throw new BadRequestException(`Category must be one of ${GRIEVANCE_CATEGORY_KEYS.join(', ')}`);
    const summary = caseText(input.summary, 'Summary', { required: true }) as string;
    if (aboutId === raisedBy) throw new BadRequestException('A complaint cannot be about the person who raised it');
    const line = await loadLine(this.prisma);
    const raiser = line.find((l) => l.id === raisedBy);
    if (!raiser || raiser.status === 'deactivated' || !(CHECKLIST_ROLES as readonly string[]).includes(raiser.role)) throw new NotFoundException('Staff member not found');
    const about: LineRow | null = aboutId ? (line.find((l) => l.id === aboutId) ?? null) : null;
    if (aboutId && !about) throw new NotFoundException('Staff member not found');
    // The person recording it must be allowed to open the complaint it creates (not about them, not their line).
    if (about && actor.id === about.id) throw new ForbiddenException('You cannot record a complaint about yourself');
    const counts = await this.prisma.staffGrievance.groupBy({ by: ['ownerStaffId'], where: { status: { not: 'closed' } }, _count: { _all: true } });
    let ownerId: string;
    try {
      ownerId = pickGrievanceOwner({ about, raisedByStaffId: raisedBy, staff: line, openCounts: new Map(counts.map((c) => [c.ownerStaffId, c._count._all])) });
    } catch (error) {
      if (error instanceof NoGrievanceOwner) throw new ConflictException('No one can take this complaint without a conflict. The CEO must arrange it');
      throw error;
    }
    const created = await this.prisma.staffGrievance.create({
      data: {
        raisedByStaffId: raisedBy,
        aboutStaffId: aboutId,
        category: input.category,
        summary,
        ownerStaffId: ownerId,
        dueAt: addDays(now, GRIEVANCE_RESPONSE_DAYS),
        status: 'open',
        createdByStaffId: actor.id,
      },
    });
    await this.audit.log({ actorId: actor.id, action: 'hr.grievance_raised', entityType: 'StaffGrievance', entityCode: created.id, changedFields: ['category', 'summary', 'ownerStaffId', 'dueAt'] });
    // The person who recorded it may not be allowed to read it back (it may be routed to the CEO).
    return this.get(actor, created.id, now).catch((error: unknown) => {
      if (error instanceof NotFoundException) return { id: created.id, routed: true };
      throw error;
    });
  }

  /** The owner starts work on it. */
  async start(actor: CaseActor, id: string, now: Date) {
    const row = await this.ownerOrCeo(actor, id);
    if (row.status !== 'open') throw new ConflictException('This complaint is already being handled');
    const changed = await this.prisma.staffGrievance.updateMany({ where: { id, status: 'open' }, data: { status: 'in_progress' } });
    if (changed.count !== 1) throw new ConflictException('The complaint moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'hr.grievance_started', entityType: 'StaffGrievance', entityCode: id, changedFields: ['status'] });
    return this.get(actor, id, now);
  }

  /** The owner closes it with an outcome from the fixed list and a short note. */
  async close(actor: CaseActor, id: string, body: Record<string, unknown>, now: Date) {
    const input = body ?? {};
    onlyKeys(input, ['outcome', 'note']);
    if (typeof input.outcome !== 'string' || !(GRIEVANCE_OUTCOMES as readonly string[]).includes(input.outcome)) throw new BadRequestException(`Outcome must be one of ${GRIEVANCE_OUTCOMES.join(', ')}`);
    const note = caseText(input.note, 'Note', { required: false });
    const row = await this.ownerOrCeo(actor, id);
    if (row.status === 'closed') throw new ConflictException('This complaint is already closed');
    const changed = await this.prisma.staffGrievance.updateMany({
      where: { id, status: { not: 'closed' } },
      data: { status: 'closed', outcome: input.outcome, outcomeNote: note, closedAt: now },
    });
    if (changed.count !== 1) throw new ConflictException('The complaint moved on; reload it');
    await this.audit.log({ actorId: actor.id, action: 'hr.grievance_closed', entityType: 'StaffGrievance', entityCode: id, changedFields: ['status', 'outcome', 'outcomeNote', 'closedAt'] });
    return this.get(actor, id, now);
  }

  // ---- helpers -----------------------------------------------------------------------------------------------

  private async visible(actor: CaseActor, id: string): Promise<GrievanceRow> {
    const row = await this.prisma.staffGrievance.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Complaint not found');
    const line = await loadLine(this.prisma);
    const about = row.aboutStaffId ? (line.find((l) => l.id === row.aboutStaffId) ?? null) : null;
    if (!canSeeGrievance(actor, about, line, row.ownerStaffId)) throw new NotFoundException('Complaint not found');
    return row;
  }

  /** Only the owner, or a CEO who may see it, works a complaint. */
  private async ownerOrCeo(actor: CaseActor, id: string): Promise<GrievanceRow> {
    const row = await this.visible(actor, id);
    if (row.ownerStaffId !== actor.id && actor.role !== 'ceo') throw new ForbiddenException('Only the owner of this complaint works on it');
    return row;
  }

  private async people(ids: string[]) {
    const rows = await this.prisma.staff.findMany({ where: { id: { in: [...new Set(ids)] } }, select: { id: true, code: true, name: true, role: true } });
    return new Map(rows.map((r) => [r.id, r]));
  }

  private view(row: GrievanceRow, people: Map<string, { id: string; code: string; name: string; role: string }>, now: Date) {
    const ref = (id: string | null) => (id && people.get(id)) || null;
    return {
      id: row.id,
      raisedBy: ref(row.raisedByStaffId),
      about: ref(row.aboutStaffId),
      category: row.category,
      categoryLabel: GRIEVANCE_CATEGORIES.find((c) => c.key === row.category)?.label ?? row.category,
      summary: row.summary,
      owner: ref(row.ownerStaffId),
      dueAt: iso(row.dueAt),
      overdue: row.status !== 'closed' && now.getTime() > row.dueAt.getTime(),
      status: row.status,
      outcome: row.outcome,
      outcomeNote: row.outcomeNote,
      closedAt: iso(row.closedAt),
      createdAt: iso(row.createdAt),
    };
  }
}
