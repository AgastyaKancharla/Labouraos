import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AnonymisationService } from '../../common/anonymisation/anonymisation.service';
import type { EraseBlocker, EraseSubject } from '../../common/anonymisation/erase-blockers';
import { AuditService } from '../../common/audit/audit.service';
import { PrismaService } from '../../common/prisma/prisma.service';

/**
 * "Delete profile" and "Ask to delete" (owner, 26 Dec 2026), for job seekers and businesses.
 *
 * - The CEO (and a Manager inside his own tree, checked by the existing erase routes) deletes directly:
 *   POST /job-seekers/:id/erase and /businesses/:id/erase, behind the one blocker check.
 * - A call agent, a field agent or a Team Lead cannot delete. They ASK, with a reason; the request waits in the
 *   CEO's queue (C-Privacy, beside the app's delete-my-account requests). The CEO approves (the same blocker
 *   check, then the same erase) or declines with a reason.
 *
 * Every request, approval, decline and erase is audited with the JS- / BZ- code only: never a name, a number or the
 * free note. Payments, invoices, placements and audit rows stay (the erase never touches them).
 */
export const DELETE_REASONS = {
  does_not_want_job: 'Does not want a job',
  wrong_or_duplicate: 'Wrong or duplicate profile',
  asked_us_to_delete: 'Asked us to delete',
  other: 'Other',
} as const;
export type DeleteReason = keyof typeof DELETE_REASONS;

/** The roles that may only ASK. */
export const ASKING_ROLES = ['call_agent', 'field_agent', 'team_lead'] as const;
/** The roles that delete directly (a Manager only inside his own tree: the route's guard and the erase service check that). */
export const DELETING_ROLES = ['ceo', 'manager'] as const;

const OPEN = 'open';
const NOTE_MAX = 300;
const LONG_NUMBER = /\d(?:[\s.-]?\d){9,}/;

export interface DeletionActor {
  id: string;
  role: string;
}

export interface EraseCheckView {
  kind: EraseSubject;
  id: string;
  code: string;
  /** Already deleted (nothing left to do). */
  erased: boolean;
  blocked: boolean;
  reasons: Array<Pick<EraseBlocker, 'code' | 'text'>>;
  /** delete: this login deletes directly; ask: this login asks the CEO. */
  mode: 'delete' | 'ask';
}

export interface DeletionRequestView {
  id: string;
  kind: EraseSubject;
  /** JS- or BZ- code; the queue never shows a name or a number. */
  code: string;
  reason: DeleteReason;
  reasonLabel: string;
  note: string | null;
  status: string;
  requestedBy: { id: string; name: string | null; role: string };
  askedAt: string;
  ageDays: number;
  /** Already deleted since it was asked. */
  erased: boolean;
  /** What stands in the way right now (open requests only). */
  blockers: Array<Pick<EraseBlocker, 'code' | 'text'>>;
  decidedAt: string | null;
  decisionNote: string | null;
}

function isSubject(kind: unknown): kind is EraseSubject {
  return kind === 'job_seeker' || kind === 'business';
}

function cleanText(value: unknown, field: string, { required, min = 3 }: { required: boolean; min?: number }): string | null {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) {
    if (required) throw new BadRequestException(`Write ${field}`);
    return null;
  }
  if (text.length < min) throw new BadRequestException(`Write a little more (${field})`);
  if (text.length > NOTE_MAX) throw new BadRequestException(`That is too long (at most ${NOTE_MAX} letters)`);
  if (LONG_NUMBER.test(text)) throw new BadRequestException('Leave out phone, Aadhaar and account numbers: use the JS- or BZ- code');
  return text;
}

@Injectable()
export class ProfileDeletionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly anonymisation: AnonymisationService,
  ) {}

  /** What stands in the way of deleting this profile now (the same check the erase itself makes). */
  async check(actor: DeletionActor, kind: EraseSubject, idOrCode: string): Promise<EraseCheckView> {
    const record = await this.record(kind, idOrCode);
    const mode = (DELETING_ROLES as readonly string[]).includes(actor.role) ? 'delete' : 'ask';
    if (record.anonymisedAt) return { kind, id: record.id, code: record.code, erased: true, blocked: false, reasons: [], mode };
    const result = await this.anonymisation.eraseBlockers(kind, record.id);
    return { kind, id: record.id, code: record.code, erased: false, blocked: result.blocked, reasons: result.reasons.map(({ code, text }) => ({ code, text })), mode };
  }

  /** A call agent, field agent or Team Lead asks the CEO to delete. One open request per profile. */
  async ask(actor: DeletionActor, kind: EraseSubject, idOrCode: string, body: { reason?: unknown; note?: unknown }) {
    if (!(ASKING_ROLES as readonly string[]).includes(actor.role)) {
      throw new ForbiddenException('Only a call agent, field agent or Team Lead asks to delete. The CEO and Managers delete directly.');
    }
    const reason = body?.reason;
    if (typeof reason !== 'string' || !Object.prototype.hasOwnProperty.call(DELETE_REASONS, reason)) {
      throw new BadRequestException('Choose why: does not want a job, wrong or duplicate profile, asked us to delete, or other');
    }
    const note = cleanText(body?.note, 'a few words on why', { required: reason === 'other' });
    const record = await this.record(kind, idOrCode);
    if (record.anonymisedAt) throw new ConflictException('This profile is already deleted.');

    const open = await this.prisma.profileDeletionRequest.findFirst({ where: { subjectType: kind, subjectId: record.id, status: OPEN }, select: { id: true } });
    if (open) return { id: open.id, status: OPEN, code: record.code, alreadyAsked: true };

    let created: { id: string };
    try {
      created = await this.prisma.profileDeletionRequest.create({
        data: { subjectType: kind, subjectId: record.id, subjectCode: record.code, reason, note, requestedByStaffId: actor.id, requestedByRole: actor.role },
        select: { id: true },
      });
    } catch (error) {
      // Two people asked at the same moment: the one-open-request index stopped the second.
      if ((error as { code?: string })?.code === 'P2002') {
        const again = await this.prisma.profileDeletionRequest.findFirst({ where: { subjectType: kind, subjectId: record.id, status: OPEN }, select: { id: true } });
        if (again) return { id: again.id, status: OPEN, code: record.code, alreadyAsked: true };
      }
      throw error;
    }
    await this.audit.log({
      actorId: actor.id,
      action: 'profile_deletion.requested',
      entityType: kind,
      entityCode: record.code,
      after: { status: OPEN, reason },
      changedFields: ['status', 'reason'],
    });
    return { id: created.id, status: OPEN, code: record.code, alreadyAsked: false };
  }

  /** The CEO's queue: open requests oldest first, with what stands in the way of each; `status=all` adds the last decided ones. */
  async list(actor: DeletionActor, status?: string): Promise<{ summary: { open: number }; rows: DeletionRequestView[] }> {
    this.assertCeo(actor);
    const rows = await this.prisma.profileDeletionRequest.findMany({
      where: status === 'all' ? {} : { status: OPEN },
      orderBy: status === 'all' ? { createdAt: 'desc' } : { createdAt: 'asc' },
      take: 100,
    });
    const staff = await this.prisma.staff.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.requestedByStaffId))] } },
      select: { id: true, name: true },
    });
    const names = new Map(staff.map((s) => [s.id, s.name]));
    const views: DeletionRequestView[] = [];
    for (const r of rows) views.push(await this.view(r, names.get(r.requestedByStaffId) ?? null));
    return { summary: { open: views.filter((v) => v.status === OPEN).length }, rows: views };
  }

  /** Approve: the one blocker check, then the same erase as the direct route. A blocked profile stays asked, with the reasons. */
  async approve(actor: DeletionActor, id: string) {
    this.assertCeo(actor);
    const request = await this.openRequest(id);
    const kind = request.subjectType as EraseSubject;
    // 409 ERASE_BLOCKED with every reason; the request stays open.
    await this.anonymisation.assertCanErase(kind, request.subjectId);
    await this.anonymisation.anonymise(kind, request.subjectId, 'DPDP erasure request', actor.id);
    await this.decide(request.id, 'approved', actor.id, null);
    await this.audit.log({
      actorId: actor.id,
      action: 'profile_deletion.approved',
      entityType: kind,
      entityCode: request.subjectCode,
      before: { status: OPEN },
      after: { status: 'approved', reason: request.reason },
      changedFields: ['status'],
    });
    return { id: request.id, status: 'approved', code: request.subjectCode };
  }

  /** Decline: a reason is required and goes back to the person who asked. */
  async decline(actor: DeletionActor, id: string, body: { note?: unknown }) {
    this.assertCeo(actor);
    const note = cleanText(body?.note, 'why it is declined', { required: true });
    const request = await this.openRequest(id);
    const done = await this.decide(request.id, 'declined', actor.id, note);
    if (!done) throw new ConflictException('Someone else already decided this request.');
    await this.audit.log({
      actorId: actor.id,
      action: 'profile_deletion.declined',
      entityType: request.subjectType,
      entityCode: request.subjectCode,
      before: { status: OPEN },
      after: { status: 'declined', reason: request.reason },
      changedFields: ['status'],
    });
    return { id: request.id, status: 'declined', code: request.subjectCode };
  }

  // ─── Parts ────────────────────────────────────────────────────────────

  private assertCeo(actor: DeletionActor): void {
    if (actor.role !== 'ceo') throw new ForbiddenException('Only the CEO decides on a request to delete a profile');
  }

  private async openRequest(id: string) {
    const request = await this.prisma.profileDeletionRequest.findUnique({ where: { id } });
    if (!request) throw new NotFoundException('Request not found');
    if (request.status !== OPEN) throw new ConflictException('This request is already decided.');
    return request;
  }

  /** Conditional, so two decisions at the same moment cannot both win. */
  private async decide(id: string, status: 'approved' | 'declined', staffId: string, note: string | null): Promise<boolean> {
    const result = await this.prisma.profileDeletionRequest.updateMany({
      where: { id, status: OPEN },
      data: { status, decidedByStaffId: staffId, decidedAt: new Date(), decisionNote: note },
    });
    return result.count === 1;
  }

  private async record(kind: EraseSubject, idOrCode: string): Promise<{ id: string; code: string; anonymisedAt: Date | null }> {
    if (!isSubject(kind)) throw new BadRequestException('Kind must be job_seeker or business');
    const select = { id: true, code: true, anonymisedAt: true } as const;
    const found = kind === 'job_seeker'
      ? (await this.prisma.jobSeeker.findUnique({ where: { id: idOrCode }, select })) ?? (await this.prisma.jobSeeker.findUnique({ where: { code: idOrCode }, select }))
      : (await this.prisma.business.findUnique({ where: { id: idOrCode }, select })) ?? (await this.prisma.business.findUnique({ where: { code: idOrCode }, select }));
    if (!found) throw new NotFoundException(kind === 'job_seeker' ? 'Job seeker not found' : 'Business not found');
    return found;
  }

  private async view(r: { id: string; subjectType: string; subjectId: string; subjectCode: string; reason: string; note: string | null; status: string; requestedByStaffId: string; requestedByRole: string; createdAt: Date; decidedAt: Date | null; decisionNote: string | null }, requestedByName: string | null): Promise<DeletionRequestView> {
    const kind = r.subjectType as EraseSubject;
    let erased = false;
    let blockers: DeletionRequestView['blockers'] = [];
    try {
      const record = await this.record(kind, r.subjectId);
      erased = Boolean(record.anonymisedAt);
      if (r.status === OPEN && !erased) blockers = (await this.anonymisation.eraseBlockers(kind, record.id)).reasons.map(({ code, text }) => ({ code, text }));
    } catch {
      erased = false;
    }
    return {
      id: r.id,
      kind,
      code: r.subjectCode,
      reason: r.reason as DeleteReason,
      reasonLabel: DELETE_REASONS[r.reason as DeleteReason] ?? r.reason,
      note: r.note,
      status: r.status,
      requestedBy: { id: r.requestedByStaffId, name: requestedByName, role: r.requestedByRole },
      askedAt: r.createdAt.toISOString(),
      ageDays: Math.max(0, Math.floor((Date.now() - r.createdAt.getTime()) / 86_400_000)),
      erased,
      blockers,
      decidedAt: r.decidedAt ? r.decidedAt.toISOString() : null,
      decisionNote: r.decisionNote,
    };
  }
}
