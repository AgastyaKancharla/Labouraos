import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuditService } from '../../common/audit/audit.service';
import { mobileLookupValues, parseIndianMobile } from '../../common/phone/indian-mobile';
import { PrismaService } from '../../common/prisma/prisma.service';
import { cleanDraftData, MAX_DRAFT_BYTES } from '../registration-draft/registration-draft.rules';
import {
  CallbackKind,
  CallbackStatus,
  isCallbackKind,
  MAX_OPEN_CALLBACK_LEADS,
  parseCallBackAt,
  parseCallbackNote,
} from './callback-lead.rules';

/** One row of "Call back later" on the agent's follow-ups screen. */
export interface CallbackLeadView {
  id: string;
  kind: CallbackKind;
  name: string | null;
  /** Canonical (+91…); call agents see whole numbers (owner, 17 Dec 2026), the masking interceptor decides per role. */
  phone: string;
  /** The form as it was typed (Resume fills the registration form with it). */
  data: Prisma.JsonValue;
  note: string | null;
  callBackAt: Date;
  /** The call-back time has passed. */
  overdue: boolean;
  status: CallbackStatus;
  /** The number is already on a job seeker's record (registered since, by anyone): the lead can be marked done. */
  registered: { id: string; code: string } | null;
  createdAt: Date;
  updatedAt: Date;
}

type LeadRow = {
  id: string;
  kind: string;
  name: string | null;
  phone: string;
  data: Prisma.JsonValue;
  note: string | null;
  callBackAt: Date;
  status: string;
  createdAt: Date;
  updatedAt: Date;
};

type LeadBody = { kind?: unknown; data?: unknown; name?: unknown; mobile?: unknown; note?: unknown; callBackAt?: unknown };

/**
 * "Call back later" leads (owner, 19 Dec 2026): a half-finished registration kept with a time to call back. Every read
 * and write is of the caller's own leads only (staff id from the sign-in, never from the request): another agent's lead
 * is 404. A lead is never a job seeker: nothing here writes a JobSeeker row or counts as a registration. Audit rows carry
 * the lead id and the action only, never the typed details.
 */
@Injectable()
export class CallbackLeadService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** The clock (tests move it). */
  protected now(): Date {
    return new Date();
  }

  private view(row: LeadRow, now: Date, registered: CallbackLeadView['registered']): CallbackLeadView {
    return {
      id: row.id,
      kind: row.kind as CallbackKind,
      name: row.name,
      phone: row.phone,
      data: row.data,
      note: row.note,
      callBackAt: row.callBackAt,
      overdue: row.status === 'open' && row.callBackAt.getTime() <= now.getTime(),
      status: row.status as CallbackStatus,
      registered,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /** My open leads, the soonest call-back first (overdue ones are therefore at the top). */
  async mine(staffId: string): Promise<CallbackLeadView[]> {
    const now = this.now();
    const rows = await this.prisma.callbackLead.findMany({
      where: { staffId, status: 'open' },
      orderBy: [{ callBackAt: 'asc' }, { createdAt: 'asc' }],
      take: MAX_OPEN_CALLBACK_LEADS,
    });
    const registered = await this.registeredOn(rows.map((r) => r.phone));
    return rows.map((row) => this.view(row, now, registered.get(row.phone) ?? null));
  }

  async create(staffId: string, body: LeadBody): Promise<CallbackLeadView> {
    if (!isCallbackKind(body?.kind)) throw new BadRequestException('kind must be job_seeker');
    const now = this.now();
    const phone = this.requirePhone(body.mobile);
    const data = this.formData(body.data);
    const name = this.nameOf(body.name);
    const note = this.noteOf(body.note);
    const callBackAt = this.callBackAtOf(body.callBackAt, now);
    const open = await this.prisma.callbackLead.count({ where: { staffId, status: 'open' } });
    if (open >= MAX_OPEN_CALLBACK_LEADS) throw new ConflictException('Too many open call-back leads: finish or drop some first');
    const row = await this.prisma.callbackLead.create({
      data: { staffId, kind: body.kind, name, phone, data, note, callBackAt, status: 'open' },
    });
    await this.log(staffId, 'callback_lead.created', row.id, 'open');
    const registered = await this.registeredOn([row.phone]);
    return this.view(row, now, registered.get(row.phone) ?? null);
  }

  /**
   * Reschedule, change the note, or save the form again (Call back later on a resumed lead). Only an open lead of the
   * caller's own; anything else is 404.
   */
  async update(staffId: string, id: string, body: LeadBody): Promise<CallbackLeadView> {
    const now = this.now();
    const lead = await this.ownOpen(staffId, id);
    const callBackAt = body.callBackAt === undefined ? undefined : this.callBackAtOf(body.callBackAt, now);
    const note = body.note === undefined ? undefined : this.noteOf(body.note);
    const data = body.data === undefined ? undefined : this.formData(body.data);
    const name = body.name === undefined ? undefined : this.nameOf(body.name);
    const phone = body.mobile === undefined ? undefined : this.requirePhone(body.mobile);
    const { count } = await this.prisma.callbackLead.updateMany({
      where: { id: lead.id, staffId, status: 'open' },
      data: { callBackAt, note, data, name, phone },
    });
    if (count !== 1) throw new NotFoundException('Call-back lead not found');
    await this.log(staffId, callBackAt ? 'callback_lead.rescheduled' : 'callback_lead.updated', lead.id, 'open');
    const row = await this.prisma.callbackLead.findUniqueOrThrow({ where: { id: lead.id } });
    const registered = await this.registeredOn([row.phone]);
    return this.view(row, now, registered.get(row.phone) ?? null);
  }

  /** Registered (or otherwise finished): closed, with the job seeker it became when given. */
  async done(staffId: string, id: string, body: { jobSeekerId?: unknown }): Promise<{ id: string; status: 'done'; jobSeekerId: string | null }> {
    const lead = await this.ownOpen(staffId, id);
    let jobSeekerId: string | null = null;
    if (body?.jobSeekerId !== undefined && body.jobSeekerId !== null) {
      if (typeof body.jobSeekerId !== 'string' || !body.jobSeekerId.trim()) throw new BadRequestException('jobSeekerId must be text');
      const seeker = await this.prisma.jobSeeker.findUnique({ where: { id: body.jobSeekerId }, select: { id: true } });
      if (!seeker) throw new BadRequestException('That job seeker was not found');
      jobSeekerId = seeker.id;
    }
    const { count } = await this.prisma.callbackLead.updateMany({
      where: { id: lead.id, staffId, status: 'open' },
      data: { status: 'done', doneAt: this.now(), jobSeekerId },
    });
    if (count !== 1) throw new NotFoundException('Call-back lead not found');
    await this.log(staffId, 'callback_lead.done', lead.id, 'done', jobSeekerId);
    return { id: lead.id, status: 'done', jobSeekerId };
  }

  /** Not interested after all, wrong number…: closed without a registration. */
  async drop(staffId: string, id: string): Promise<{ id: string; status: 'dropped' }> {
    const lead = await this.ownOpen(staffId, id);
    const { count } = await this.prisma.callbackLead.updateMany({
      where: { id: lead.id, staffId, status: 'open' },
      data: { status: 'dropped', doneAt: this.now() },
    });
    if (count !== 1) throw new NotFoundException('Call-back lead not found');
    await this.log(staffId, 'callback_lead.dropped', lead.id, 'dropped');
    return { id: lead.id, status: 'dropped' };
  }

  /** The caller's own open lead, else 404 (another agent's lead, a closed one and an unknown id all answer the same). */
  private async ownOpen(staffId: string, id: string): Promise<{ id: string }> {
    if (typeof id !== 'string' || !id) throw new NotFoundException('Call-back lead not found');
    const lead = await this.prisma.callbackLead.findFirst({ where: { id, staffId, status: 'open' }, select: { id: true } });
    if (!lead) throw new NotFoundException('Call-back lead not found');
    return lead;
  }

  /** Numbers already on a job seeker's record → that job seeker (the agent can mark the lead done). */
  private async registeredOn(phones: string[]): Promise<Map<string, { id: string; code: string }>> {
    const out = new Map<string, { id: string; code: string }>();
    const unique = [...new Set(phones)];
    if (unique.length === 0) return out;
    const values = unique.flatMap((p) => mobileLookupValues(p));
    const seekers = await this.prisma.jobSeeker.findMany({
      where: { phone: { in: values } },
      select: { id: true, code: true, phone: true },
    });
    for (const s of seekers) {
      const canonical = parseIndianMobile(s.phone);
      if (canonical && !out.has(canonical)) out.set(canonical, { id: s.id, code: s.code });
    }
    return out;
  }

  private requirePhone(value: unknown): string {
    const phone = typeof value === 'string' || typeof value === 'number' ? parseIndianMobile(value) : null;
    if (!phone) throw new BadRequestException('Type the 10-digit mobile number first');
    return phone;
  }

  private formData(value: unknown): Prisma.InputJsonValue {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new BadRequestException('data must be the form');
    const data = cleanDraftData(value) ?? {};
    if (Buffer.byteLength(JSON.stringify(data), 'utf8') > MAX_DRAFT_BYTES) throw new BadRequestException('The form is too large to save');
    return data;
  }

  private nameOf(value: unknown): string | null {
    return typeof value === 'string' && value.trim() ? value.trim().slice(0, 120) : null;
  }

  private noteOf(value: unknown): string | null {
    const note = parseCallbackNote(value);
    if (note && typeof note === 'object') throw new BadRequestException(note.error);
    return note;
  }

  private callBackAtOf(value: unknown, now: Date): Date {
    const at = parseCallBackAt(value, now);
    if (typeof at === 'string') throw new BadRequestException(at);
    return at;
  }

  /** Ids and the action only: never the name, number, note or form. */
  private async log(staffId: string, action: string, id: string, status: CallbackStatus, jobSeekerId?: string | null) {
    await this.audit.log({
      actorId: staffId,
      action,
      entityType: 'callback_lead',
      entityCode: id,
      after: jobSeekerId ? { status, jobSeekerId } : { status },
    });
  }
}
