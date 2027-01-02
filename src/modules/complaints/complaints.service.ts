import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { IdService } from '../../common/id/id.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { ReportingScopeService } from '../staff/reporting-scope.service';
import { ComplaintBellsService } from './complaint-bells.service';
import {
  CATEGORIES,
  CATEGORY_LABEL,
  CHANNELS,
  COMPLAINANT_KINDS,
  ComplainantKind,
  REOPENS_TO_CEO,
  STATUS_LABEL,
  ackOverdue,
  canReopenNow,
  deadlines,
  escalationLevel,
  isOpen,
  isOverdue,
  resolveWithinHours,
  routeComplaint,
  RoutedTo,
} from './complaint-rules';

export interface ComplaintActor {
  id: string;
  role: string;
}

/** Everyone who works here may log a complaint (the Quality Auditor has no reason to). */
export const LOG_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'finance', 'hr', 'ceo'];
const IST_MS = 5.5 * 3_600_000;
const SUMMARY_MIN = 10;
const SUMMARY_MAX = 600;
const NOTE_MIN = 3;
const NOTE_MAX = 500;

function text(value: unknown, field: string, min: number, max: number): string {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (trimmed.length < min) throw new BadRequestException(`${field} needs at least ${min} characters`);
  if (trimmed.length > max) throw new BadRequestException(`${field} can be at most ${max} characters`);
  return trimmed;
}

/**
 * The complaints module (10 Dec 2026, owner: nothing after launch). One place logs, routes, tracks and closes
 * a complaint; every step is audited with codes and field names only (never the words people wrote).
 */
@Injectable()
export class ComplaintsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ids: IdService,
    private readonly audit: AuditService,
    private readonly scope: ReportingScopeService,
    private readonly bells: ComplaintBellsService,
  ) {}

  // ------------------------------------------------------------------ who sees and who acts

  /** The rows this person may read. The CEO everything; a Team Lead and Manager their own line; Finance and HR what is routed to them; an agent only what they logged. */
  async visibleWhere(actor: ComplaintActor): Promise<Prisma.ComplaintWhereInput> {
    if (actor.role === 'ceo') return {};
    if (actor.role === 'finance') return { routedTo: 'finance' };
    if (actor.role === 'hr') return { routedTo: 'hr' };
    if (actor.role === 'team_lead' || actor.role === 'manager') {
      const under = await this.scope.peopleUnder(actor.id);
      const line = [actor.id, ...under];
      return { routedTo: 'team_lead', OR: [{ ownerStaffId: { in: line } }, { loggedByStaffId: { in: line } }] };
    }
    return { loggedByStaffId: actor.id };
  }

  private async canAct(actor: ComplaintActor, row: { routedTo: string; ownerStaffId: string | null }): Promise<boolean> {
    if (actor.role === 'ceo') return true;
    if (row.routedTo === 'finance') return actor.role === 'finance';
    if (row.routedTo === 'hr') return actor.role === 'hr';
    if (row.routedTo === 'team_lead') {
      if (row.ownerStaffId === actor.id) return actor.role === 'team_lead' || actor.role === 'manager';
      if (actor.role === 'manager' && row.ownerStaffId) return this.scope.personIsUnder(actor.id, row.ownerStaffId);
    }
    return false;
  }

  private async load(id: string, actor: ComplaintActor) {
    const row = await this.prisma.complaint.findFirst({ where: { AND: [{ OR: [{ id }, { code: id }] }, await this.visibleWhere(actor)] } });
    if (!row) throw new NotFoundException('Complaint not found');
    return row;
  }

  private async loadForAction(id: string, actor: ComplaintActor) {
    const row = await this.load(id, actor);
    if (!(await this.canAct(actor, row))) throw new ForbiddenException('This complaint is with someone else');
    return row;
  }

  // ------------------------------------------------------------------ log

  async log(
    actor: ComplaintActor,
    body: { complainantKind?: unknown; complainantCode?: unknown; category?: unknown; channel?: unknown; summary?: unknown },
    now: Date = new Date(),
  ) {
    if (!LOG_ROLES.includes(actor.role)) throw new ForbiddenException('Your role does not log complaints');
    const kind = String(body.complainantKind ?? '') as ComplainantKind;
    if (!(COMPLAINANT_KINDS as readonly string[]).includes(kind)) throw new BadRequestException('Say who complained: job seeker, business, partner, staff or other');
    const category = String(body.category ?? '');
    if (!CATEGORIES.includes(category)) throw new BadRequestException('Pick what the complaint is about');
    const channel = String(body.channel ?? '');
    if (!(CHANNELS as readonly string[]).includes(channel)) throw new BadRequestException('Say how it reached us: call, WhatsApp, app, field, letter or other');
    const summary = text(body.summary, 'The complaint', SUMMARY_MIN, SUMMARY_MAX);
    const who = await this.complainant(kind, body.complainantCode);
    const logger = await this.prisma.staff.findUniqueOrThrow({ where: { id: actor.id }, select: { city: true } });

    let routedTo: RoutedTo = routeComplaint(kind, category);
    let ownerStaffId: string | null = null;
    if (routedTo === 'team_lead') {
      ownerStaffId = await this.firstHandler(actor);
      if (!ownerStaffId) routedTo = 'ceo';
    }
    const { ackDueAt, dueAt } = deadlines(category, now);
    const code = await this.ids.generateCode('complaint');
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.complaint.create({
        data: {
          code, complainantKind: kind, complainantId: who.id, complainantCode: who.code, category, channel, summary,
          routedTo, ownerStaffId, loggedByStaffId: actor.id, status: 'new', ackDueAt, dueAt,
        },
      });
      await tx.complaintEvent.create({ data: { complaintId: row.id, kind: 'logged', byStaffId: actor.id, note: null } });
      return row;
    });
    await this.audit.log({
      actorId: actor.id, action: 'complaint.logged', entityType: 'complaint', entityCode: created.code, city: logger.city,
      after: { category, routedTo, channel, complainantKind: kind, complainantCode: who.code },
    });
    await this.bells.sync(created.id, now);
    return this.rowOf(created, actor, now, await this.names([created.ownerStaffId]));
  }

  /** The Team Lead who handles a complaint logged by this person; a Team Lead's own go to his Manager. */
  private async firstHandler(logger: ComplaintActor): Promise<string | null> {
    if (logger.role === 'team_lead') return (await this.scope.chainOf(logger.id)).manager?.id ?? null;
    if (logger.role === 'manager') return logger.id;
    if (logger.role === 'call_agent' || logger.role === 'field_agent') {
      const chain = await this.scope.chainOf(logger.id);
      return chain.teamLead?.id ?? chain.manager?.id ?? null;
    }
    return null;
  }

  private async complainant(kind: ComplainantKind, raw: unknown): Promise<{ id: string | null; code: string | null }> {
    const code = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
    if (!code) return { id: null, code: null };
    const found =
      kind === 'job_seeker' ? await this.prisma.jobSeeker.findUnique({ where: { code }, select: { id: true, code: true } })
      : kind === 'business' ? await this.prisma.business.findUnique({ where: { code }, select: { id: true, code: true } })
      : kind === 'partner' ? await this.prisma.referral.findUnique({ where: { code }, select: { id: true, code: true } })
      : kind === 'staff' ? await this.prisma.staff.findUnique({ where: { code }, select: { id: true, code: true } })
      : null;
    if (!found) throw new BadRequestException(`No ${kind.replace('_', ' ')} with the code ${code}`);
    return { id: found.id, code: found.code };
  }

  // ------------------------------------------------------------------ from the Laboura app (docs/customer-app-api.md §30.7)

  /**
   * A complaint the customer wrote in the app. The same routes and deadlines as one staff log; the first handler is the Team Lead of
   * the agent who looks after this person (`agentId`), and with none the CEO. Audited with codes only, never the words.
   */
  async logFromApp(
    from: { accountId: string; profileId: string; kind: 'job_seeker' | 'business' | 'partner'; id: string; code: string; city: string | null; agentId: string | null },
    category: string,
    summary: string,
    now: Date = new Date(),
  ) {
    let routedTo: RoutedTo = routeComplaint(from.kind, category);
    let ownerStaffId: string | null = null;
    if (routedTo === 'team_lead') {
      const agent = from.agentId ? await this.prisma.staff.findFirst({ where: { id: from.agentId, status: 'active' }, select: { id: true, role: true } }) : null;
      ownerStaffId = agent ? await this.firstHandler(agent) : null;
      if (!ownerStaffId) routedTo = 'ceo';
    }
    const code = await this.ids.generateCode('complaint');
    const actorId = `customer:${from.accountId}`;
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await tx.complaint.create({
        data: {
          code, complainantKind: from.kind, complainantId: from.id, complainantCode: from.code, category, channel: 'app', summary,
          routedTo, ownerStaffId, loggedByStaffId: actorId, customerProfileId: from.profileId, status: 'new', ...deadlines(category, now),
        },
      });
      await tx.complaintEvent.create({ data: { complaintId: row.id, kind: 'logged', byStaffId: null, note: null } });
      return row;
    });
    await this.audit.log({ actorId, action: 'complaint.logged', entityType: 'complaint', entityCode: created.code, city: from.city ?? undefined, after: { category, routedTo, channel: 'app', complainantKind: from.kind, complainantCode: from.code } });
    await this.bells.sync(created.id, now);
    return created;
  }

  /** The customer's next words: more to tell, "not solved" (within the 7 days, as for staff) or "solved". */
  async customerSays(complaintId: string, accountId: string, says: 'more' | 'not_solved' | 'solved', note: string | null, now: Date = new Date()) {
    const row = await this.prisma.complaint.findUniqueOrThrow({ where: { id: complaintId } });
    const actorId = `customer:${accountId}`;
    if (says === 'not_solved') {
      if (!canReopenNow(row, now)) throw new ConflictException('A complaint can be reopened for 7 days after it was resolved');
      await this.reopenRow(row, note ?? 'The customer says it is not solved', null, actorId, now);
    } else if (says === 'solved') {
      if (row.status !== 'resolved') throw new ConflictException('Only an answered complaint can be closed');
      await this.prisma.complaint.updateMany({ where: { id: row.id, status: 'resolved' }, data: { status: 'closed', closedAt: now } });
      await this.prisma.complaintEvent.create({ data: { complaintId: row.id, kind: 'closed', byStaffId: null, note: 'The customer says it is solved' } });
      await this.audit.log({ actorId, action: 'complaint.closed', entityType: 'complaint', entityCode: row.code, after: { status: 'closed' } });
    } else {
      if (!isOpen(row.status)) throw new ConflictException('This complaint is already resolved');
      await this.prisma.complaint.updateMany({ where: { id: row.id, status: 'waiting_for_customer' }, data: { status: 'in_progress' } });
      await this.prisma.complaintEvent.create({ data: { complaintId: row.id, kind: 'note', byStaffId: null, note: `The customer adds: ${note ?? ''}` } });
      await this.audit.log({ actorId, action: 'complaint.customer_added', entityType: 'complaint', entityCode: row.code, after: { status: row.status } });
    }
    await this.bells.sync(row.id, now);
  }

  // ------------------------------------------------------------------ read

  private async rowOf(row: ComplaintRow, actor: ComplaintActor, now: Date, names?: Map<string, string>) {
    const acts = await this.canAct(actor, row);
    return {
      id: row.id,
      code: row.code,
      complainantKind: row.complainantKind,
      complainantCode: row.complainantCode,
      category: row.category,
      categoryLabel: CATEGORY_LABEL[row.category] ?? row.category,
      channel: row.channel,
      summary: row.summary,
      routedTo: row.routedTo,
      ownerName: row.ownerStaffId ? names?.get(row.ownerStaffId) ?? null : null,
      status: row.status,
      statusLabel: STATUS_LABEL[row.status] ?? row.status,
      createdAt: row.createdAt.toISOString(),
      ackDueAt: row.ackDueAt.toISOString(),
      acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
      dueAt: row.dueAt.toISOString(),
      overdue: isOverdue(row, now),
      ackOverdue: ackOverdue(row, now),
      escalationLevel: escalationLevel(row, now),
      reopenCount: row.reopenCount,
      outcome: row.outcome,
      resolvedAt: row.resolvedAt?.toISOString() ?? null,
      canAct: acts,
      canReopen: (acts || row.loggedByStaffId === actor.id) && canReopenNow(row, now),
      mine: row.ownerStaffId === actor.id,
    };
  }

  private async names(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (wanted.length === 0) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true, code: true } });
    return new Map(rows.map((r) => [r.id, `${r.name} (${r.code})`]));
  }

  /** Open ones first, the most overdue on top; then the latest closed. */
  async list(actor: ComplaintActor, filter: { status?: string; routedTo?: string; q?: string } = {}, now: Date = new Date()) {
    const visible = await this.visibleWhere(actor);
    const where: Prisma.ComplaintWhereInput[] = [visible];
    if (filter.status === 'open') where.push({ status: { in: ['new', 'in_progress', 'waiting_for_customer', 'reopened'] } });
    else if (filter.status && STATUS_LABEL[filter.status]) where.push({ status: filter.status });
    if (filter.routedTo && ['team_lead', 'finance', 'ceo', 'hr'].includes(filter.routedTo)) where.push({ routedTo: filter.routedTo });
    const q = filter.q?.trim();
    if (q) where.push({ OR: [{ code: { contains: q, mode: 'insensitive' } }, { complainantCode: { contains: q, mode: 'insensitive' } }] });
    const rows = await this.prisma.complaint.findMany({ where: { AND: where }, orderBy: { createdAt: 'desc' }, take: 300 });
    const names = await this.names(rows.map((r) => r.ownerStaffId));
    const out = await Promise.all(rows.map((r) => this.rowOf(r, actor, now, names)));
    out.sort((a, b) => {
      const openA = isOpen(a.status) ? 0 : 1;
      const openB = isOpen(b.status) ? 0 : 1;
      if (openA !== openB) return openA - openB;
      if (openA === 0) return a.dueAt.localeCompare(b.dueAt);
      return b.createdAt.localeCompare(a.createdAt);
    });
    return { rows: out };
  }

  async summary(actor: ComplaintActor, now: Date = new Date()) {
    const { rows } = await this.list(actor, { status: 'open' }, now);
    return {
      open: rows.length,
      overdue: rows.filter((r) => r.overdue).length,
      toAcknowledge: rows.filter((r) => r.canAct && !r.acknowledgedAt).length,
      escalated: rows.filter((r) => r.escalationLevel > 0).length,
    };
  }

  async detail(id: string, actor: ComplaintActor, now: Date = new Date()) {
    const row = await this.load(id, actor);
    const events = await this.prisma.complaintEvent.findMany({ where: { complaintId: row.id }, orderBy: { createdAt: 'asc' } });
    const names = await this.names([row.ownerStaffId, row.loggedByStaffId, row.closedByStaffId, ...events.map((e) => e.byStaffId)]);
    const base = await this.rowOf(row, actor, now, names);
    const involved = base.canAct || row.loggedByStaffId === actor.id;
    return {
      ...base,
      loggedBy: names.get(row.loggedByStaffId) ?? null,
      closedBy: row.closedByStaffId ? names.get(row.closedByStaffId) ?? null : null,
      events: events.map((e) => ({
        id: e.id,
        kind: e.kind,
        by: e.byStaffId ? names.get(e.byStaffId) ?? null : null,
        note: involved ? e.note : null,
        at: e.createdAt.toISOString(),
      })),
    };
  }

  // ------------------------------------------------------------------ act

  private async step(
    actor: ComplaintActor,
    row: ComplaintRow,
    event: { kind: string; note?: string | null },
    write: (tx: Prisma.TransactionClient) => Promise<unknown>,
    audit: { action: string; after: Record<string, unknown> },
    now: Date,
  ) {
    await this.prisma.$transaction(async (tx) => {
      await write(tx);
      await tx.complaintEvent.create({ data: { complaintId: row.id, kind: event.kind, byStaffId: actor.id, note: event.note ?? null } });
    });
    await this.audit.log({ actorId: actor.id, action: audit.action, entityType: 'complaint', entityCode: row.code, after: audit.after });
    await this.bells.sync(row.id, now);
    return this.afterChange(row.id, actor, now);
  }

  /** The detail, or (when the change moved it out of this person's sight, like a reroute) the row alone. */
  private async afterChange(id: string, actor: ComplaintActor, now: Date) {
    try {
      return await this.detail(id, actor, now);
    } catch (error) {
      if (!(error instanceof NotFoundException)) throw error;
      const row = await this.prisma.complaint.findUniqueOrThrow({ where: { id } });
      return this.rowOf(row, actor, now);
    }
  }

  async acknowledge(id: string, actor: ComplaintActor, now: Date = new Date()) {
    const row = await this.loadForAction(id, actor);
    if (!isOpen(row.status)) throw new ConflictException('This complaint is already resolved');
    if (row.acknowledgedAt) throw new ConflictException('Already acknowledged');
    return this.step(actor, row, { kind: 'acknowledged' }, (tx) => tx.complaint.update({ where: { id: row.id }, data: { acknowledgedAt: now, status: row.status === 'new' ? 'in_progress' : row.status } }), { action: 'complaint.acknowledged', after: { status: 'in_progress' } }, now);
  }

  async note(id: string, actor: ComplaintActor, body: { note?: unknown }, now: Date = new Date()) {
    const row = await this.loadForAction(id, actor);
    const note = text(body.note, 'The note', NOTE_MIN, NOTE_MAX);
    return this.step(actor, row, { kind: 'note', note }, (tx) => tx.complaint.update({ where: { id: row.id }, data: { acknowledgedAt: row.acknowledgedAt ?? now, status: row.status === 'new' ? 'in_progress' : row.status } }), { action: 'complaint.noted', after: { status: row.status } }, now);
  }

  async setStatus(id: string, actor: ComplaintActor, body: { status?: unknown; note?: unknown }, now: Date = new Date()) {
    const row = await this.loadForAction(id, actor);
    const status = String(body.status ?? '');
    if (status !== 'in_progress' && status !== 'waiting_for_customer') throw new BadRequestException('Status must be in_progress or waiting_for_customer');
    if (!isOpen(row.status)) throw new ConflictException('This complaint is already resolved');
    const note = body.note === undefined || body.note === '' ? null : text(body.note, 'The note', NOTE_MIN, NOTE_MAX);
    return this.step(actor, row, { kind: 'status', note }, (tx) => tx.complaint.update({ where: { id: row.id }, data: { status, acknowledgedAt: row.acknowledgedAt ?? now } }), { action: 'complaint.status_changed', after: { status } }, now);
  }

  async resolve(id: string, actor: ComplaintActor, body: { outcome?: unknown }, now: Date = new Date()) {
    const row = await this.loadForAction(id, actor);
    if (!isOpen(row.status)) throw new ConflictException('This complaint is already resolved');
    const outcome = text(body.outcome, 'The outcome', 10, NOTE_MAX);
    return this.step(actor, row, { kind: 'resolved', note: outcome }, (tx) => tx.complaint.update({ where: { id: row.id }, data: { status: 'resolved', outcome, resolvedAt: now, acknowledgedAt: row.acknowledgedAt ?? now } }), { action: 'complaint.resolved', after: { status: 'resolved' } }, now);
  }

  async close(id: string, actor: ComplaintActor, now: Date = new Date()) {
    const row = await this.loadForAction(id, actor);
    if (row.status !== 'resolved') throw new ConflictException('Only a resolved complaint can be closed');
    return this.step(actor, row, { kind: 'closed' }, (tx) => tx.complaint.update({ where: { id: row.id }, data: { status: 'closed', closedAt: now, closedByStaffId: actor.id } }), { action: 'complaint.closed', after: { status: 'closed' } }, now);
  }

  async reopen(id: string, actor: ComplaintActor, body: { note?: unknown }, now: Date = new Date()) {
    const row = await this.load(id, actor);
    const acts = await this.canAct(actor, row);
    if (!acts && row.loggedByStaffId !== actor.id) throw new ForbiddenException('This complaint is with someone else');
    if (!canReopenNow(row, now)) throw new ConflictException('A complaint can be reopened for 7 days after it was resolved');
    const note = text(body.note, 'What is still not solved', NOTE_MIN, NOTE_MAX);
    await this.reopenRow(row, note, actor.id, actor.id, now);
    await this.bells.sync(row.id, now);
    return this.afterChange(row.id, actor, now);
  }

  /** `byStaffId` null: the customer in the Laboura app. */
  private async reopenRow(row: ComplaintRow, note: string, byStaffId: string | null, actorId: string, now: Date): Promise<void> {
    const count = row.reopenCount + 1;
    const toCeo = count >= REOPENS_TO_CEO;
    const window = resolveWithinHours(row.category) * 3_600_000;
    await this.prisma.$transaction(async (tx) => {
      await tx.complaint.update({
        where: { id: row.id },
        data: {
          status: 'reopened', reopenCount: count, lastReopenedAt: now, resolvedAt: null, closedAt: null, outcome: null,
          dueAt: new Date(now.getTime() + window), ackDueAt: new Date(now.getTime() + 24 * 3_600_000), acknowledgedAt: null,
          routedTo: toCeo ? 'ceo' : row.routedTo, ownerStaffId: toCeo ? null : row.ownerStaffId,
        },
      });
      await tx.complaintEvent.create({ data: { complaintId: row.id, kind: 'reopened', byStaffId, note } });
      if (toCeo && row.routedTo !== 'ceo') await tx.complaintEvent.create({ data: { complaintId: row.id, kind: 'rerouted', byStaffId, note: 'Reopened twice: with the CEO' } });
    });
    await this.audit.log({ actorId, action: 'complaint.reopened', entityType: 'complaint', entityCode: row.code, after: { reopenCount: count, routedTo: toCeo ? 'ceo' : row.routedTo } });
  }

  async reroute(id: string, actor: ComplaintActor, body: { to?: unknown; note?: unknown }, now: Date = new Date()) {
    const row = await this.loadForAction(id, actor);
    if (!isOpen(row.status)) throw new ConflictException('This complaint is already resolved');
    const to = String(body.to ?? '') as RoutedTo;
    if (!['team_lead', 'finance', 'ceo', 'hr'].includes(to)) throw new BadRequestException('Send it to the Team Lead, Finance, the CEO or HR');
    if (to === row.routedTo) throw new ConflictException('It is already with them');
    const note = text(body.note, 'Why it moves', NOTE_MIN, NOTE_MAX);
    let owner: string | null = null;
    if (to === 'team_lead') {
      const logger = await this.prisma.staff.findUnique({ where: { id: row.loggedByStaffId }, select: { id: true, role: true } });
      owner = logger ? await this.firstHandler({ id: logger.id, role: logger.role }) : null;
      if (!owner) throw new BadRequestException('No Team Lead or Manager is set for the person who logged it');
    }
    return this.step(actor, row, { kind: 'rerouted', note }, (tx) => tx.complaint.update({ where: { id: row.id }, data: { routedTo: to, ownerStaffId: owner } }), { action: 'complaint.rerouted', after: { routedTo: to } }, now);
  }

  // ------------------------------------------------------------------ report

  /** The CEO's month: how many came in, by what, how fast they closed, what is overdue now. */
  async report(actor: ComplaintActor, month: string | undefined, now: Date = new Date()) {
    if (actor.role !== 'ceo') throw new ForbiddenException('The complaints report is for the CEO');
    const asked = month ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month) : null;
    if (month && !asked) throw new BadRequestException('month must look like 2026-12');
    const m = asked ?? /^(\d{4})-(\d{2})$/.exec(new Date(now.getTime() + IST_MS).toISOString().slice(0, 7))!;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const from = new Date(Date.UTC(y, mo - 1, 1) - IST_MS);
    const to = new Date(Date.UTC(y, mo, 1) - IST_MS);
    const came = await this.prisma.complaint.findMany({ where: { createdAt: { gte: from, lt: to } } });
    const open = await this.prisma.complaint.findMany({ where: { status: { in: ['new', 'in_progress', 'waiting_for_customer', 'reopened'] } } });
    const byCategory: Record<string, number> = {};
    for (const c of came) byCategory[c.category] = (byCategory[c.category] ?? 0) + 1;
    const solved = came.filter((c) => c.resolvedAt);
    const days = solved.length ? solved.reduce((sum, c) => sum + (c.resolvedAt!.getTime() - c.createdAt.getTime()), 0) / solved.length / 86_400_000 : null;
    return {
      month: `${m[1]}-${m[2]}`,
      came: came.length,
      resolved: solved.length,
      averageDaysToResolve: days === null ? null : Math.round(days * 10) / 10,
      reopened: came.filter((c) => c.reopenCount > 0).length,
      overdueNow: open.filter((c) => isOverdue(c, now)).length,
      openNow: open.length,
      byCategory: Object.entries(byCategory)
        .map(([category, count]) => ({ category, label: CATEGORY_LABEL[category] ?? category, count }))
        .sort((a, b) => b.count - a.count),
    };
  }
}

type ComplaintRow = Awaited<ReturnType<PrismaService['complaint']['findUniqueOrThrow']>>;
