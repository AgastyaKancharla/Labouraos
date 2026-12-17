import { BadRequestException, HttpStatus, Injectable, NotFoundException } from '@nestjs/common';
import { codedError } from '../../common/http/coded-error';
import { parseIndianMobile, phoneLast4 } from '../../common/phone/indian-mobile';
import { InboundCallRouter } from '../telephony/inbound-call-router.service';
import { decryptDialledNumber } from './dialled-number';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceService } from '../attendance/attendance.service';
import { teleCmiAgentMap } from '../telephony/telecmi';
import { decryptCallRoutingPhone } from '../staff/call-routing-key';
import { LeadCallActor, LeadCallService } from './lead-call.service';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import { shownNumber } from '../../common/phone/shown-number';

/** The 10 digits of a stored calling phone (same rule as the TELECMI_AGENTS map). */
const tenDigits = (phone: string): string => phone.replace(/\D/g, '').slice(-10);

/** The TeleCMI agent id is `<extension>_<app id>`; the phone's transfer takes the extension. */
export function extensionOfAgent(agentId: string): string | null {
  const ext = agentId.split('_')[0];
  return /^[A-Za-z0-9]{1,12}$/.test(ext) ? ext : null;
}

/**
 * 7 Dec: what the Call tab (dial pad, recent calls, the team to transfer to) needs on top of the calls API.
 * Own calls only; no phone number leaves the server.
 */
@Injectable()
export class CallTabService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leadCalls: LeadCallService,
    private readonly attendance: AttendanceService,
    private readonly router: InboundCallRouter,
    private readonly clock: WhatsAppInboxClock,
  ) {}

  dial(actor: LeadCallActor, phone: string) {
    return this.leadCalls.dial(actor, phone, this.clock.now());
  }

  /**
   * The signed-in person's call log (16 Dec 2026), newest first, last 14 days, like a phone's: calls he dialled (`dialled`), incoming
   * calls he answered (`received`) and missed incoming calls handed to him (`missed`, the CallbackTask rows assigned to him).
   * A person on a record comes back with the name; any other number comes back as its last 4 digits only. The full number
   * never leaves the server: "Call again" and "Register" go through the routes below, which look it up here.
   */
  async recent(actor: LeadCallActor) {
    const since = new Date(this.clock.now().getTime() - 14 * 24 * 60 * 60_000);
    const [rows, missed] = await Promise.all([
      this.prisma.callRecord.findMany({
        where: {
          staffId: actor.id,
          createdAt: { gte: since },
          providerStatus: { not: 'failed' },
          // An incoming call that was not answered is a missed call, listed from the missed-call list (CallbackTask) below.
          OR: [{ direction: { not: 'inbound' } }, { direction: null }, { answered: true }],
        },
        orderBy: { createdAt: 'desc' },
        take: 80,
        select: {
          id: true, code: true, direction: true, providerStatus: true, answered: true, durationSec: true,
          startedAt: true, createdAt: true, subjectType: true, subjectId: true, agentOutcome: true,
          dialledPhoneEncrypted: true, dialledPhoneLast4: true, recordingStoragePath: true, recordingDeletedAt: true,
        },
      }),
      this.prisma.callbackTask.findMany({
        where: { assignedToStaffId: actor.id, createdAt: { gte: since } },
        orderBy: { createdAt: 'desc' },
        take: 80,
        select: { id: true, phone: true, callerName: true, createdAt: true, jobSeeker: { select: { id: true, name: true, code: true } } },
      }),
    ]);
    const ids = (type: string) => [...new Set(rows.filter((r) => r.subjectType === type && r.subjectId).map((r) => r.subjectId as string))];
    const pick = async (model: 'jobSeeker' | 'business' | 'referral', type: string) => {
      const found = ids(type);
      if (found.length === 0) return new Map<string, { name: string; code: string; phone: string | null }>();
      const people = await (this.prisma[model] as unknown as { findMany(args: unknown): Promise<{ id: string; name: string; code: string; phone: string | null }[]> }).findMany({
        where: { id: { in: found } },
        select: { id: true, name: true, code: true, phone: true },
      });
      return new Map(people.map((p) => [p.id, { name: p.name, code: p.code, phone: p.phone }]));
    };
    const [seekers, businesses, partners] = await Promise.all([
      pick('jobSeeker', 'job_seeker'),
      pick('business', 'business'),
      pick('referral', 'referral'),
    ]);
    const lookup: Record<string, Map<string, { name: string; code: string; phone: string | null }>> = { job_seeker: seekers, business: businesses, referral: partners };
    const calls = await Promise.all(rows.map(async (r) => {
      const who = r.subjectType && r.subjectId ? lookup[r.subjectType]?.get(r.subjectId) ?? null : null;
      const inbound = r.direction === 'inbound';
      const noRecord = !(r.subjectType && r.subjectId);
      const kept = Boolean(r.dialledPhoneEncrypted);
      let keptNumber: string | null = null;
      if (r.dialledPhoneEncrypted) {
        try {
          keptNumber = decryptDialledNumber(r.dialledPhoneEncrypted);
        } catch {
          keptNumber = null;
        }
      }
      // A number kept on a call with no person: it may belong to a record through its WhatsApp number (or was registered since).
      let found: Awaited<ReturnType<LeadCallService['personOnNumber']>> = null;
      if (noRecord && r.dialledPhoneEncrypted) {
        try {
          found = keptNumber ? await this.leadCalls.personOnNumber(keptNumber) : null;
        } catch {
          found = null;
        }
      }
      return {
        id: r.id,
        kind: inbound ? ('received' as const) : ('dialled' as const),
        code: r.code as string | null,
        direction: inbound ? ('inbound' as const) : ('outbound' as const),
        status: r.providerStatus,
        answered: r.answered,
        durationSec: r.durationSec,
        at: (r.startedAt ?? r.createdAt).toISOString(),
        subjectType: r.subjectType ?? found?.type ?? null,
        subjectId: r.subjectId ?? found?.id ?? null,
        name: who?.name ?? found?.name ?? null,
        personCode: who?.code ?? found?.code ?? null,
        outcome: r.agentOutcome,
        last4: noRecord && !found ? r.dialledPhoneLast4 : null,
        // Owner, 17 Dec 2026: the whole number (the masking interceptor cuts it for roles that may not see it).
        phone: who?.phone ? shownNumber(who.phone) : keptNumber ? shownNumber(keptNumber) : null,
        // "Call again" works for a person on a record (through the record) and for a new number the server kept.
        canRedial: noRecord && !found ? kept : true,
        canRegister: noRecord && kept && !found,
        // Owner, 16 Dec 2026: a ▶ Play button on every recorded call in the agent's own history.
        hasRecording: Boolean(r.recordingStoragePath) && !r.recordingDeletedAt,
      };
    }));
    const callers = new Map<string, Awaited<ReturnType<InboundCallRouter['identify']>>>();
    const missedRows = [];
    for (const m of missed) {
      if (!callers.has(m.phone)) callers.set(m.phone, await this.router.identify(m.phone));
      let caller: { type: string; id: string; code: string; name: string } | null = callers.get(m.phone) ?? null;
      // The same phone fields "Register" checks (phone and WhatsApp number), so a row is never offered Register for a known person.
      if (!caller && !m.jobSeeker) caller = await this.leadCalls.personOnNumber(m.phone);
      const name = caller?.name ?? m.jobSeeker?.name ?? null;
      missedRows.push({
        id: m.id,
        kind: 'missed' as const,
        code: null as string | null,
        direction: 'inbound' as const,
        status: 'missed',
        answered: false,
        durationSec: null as number | null,
        at: m.createdAt.toISOString(),
        subjectType: caller?.type ?? (m.jobSeeker ? 'job_seeker' : null),
        subjectId: caller?.id ?? m.jobSeeker?.id ?? null,
        name,
        personCode: caller?.code ?? m.jobSeeker?.code ?? null,
        outcome: null as string | null,
        last4: name ? null : phoneLast4(m.phone) || null,
        phone: shownNumber(m.phone),
        canRedial: true,
        canRegister: !name,
        hasRecording: false,
      });
    }
    return [...calls, ...missedRows]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, 80);
  }

  /** The call-log row's number, only for the person who owns the call (anyone else gets 404, as for a row that does not exist). */
  private async numberOfCall(actor: LeadCallActor, callRecordId: string) {
    const row = await this.prisma.callRecord.findFirst({
      where: { id: callRecordId, staffId: actor.id },
      select: { subjectType: true, subjectId: true, dialledPhoneEncrypted: true },
    });
    if (!row) throw new NotFoundException('Call not found');
    if (row.subjectType && row.subjectId) return { known: { subjectType: row.subjectType, subjectId: row.subjectId }, phone: null };
    if (!row.dialledPhoneEncrypted) {
      throw codedError(HttpStatus.CONFLICT, 'NUMBER_NOT_KEPT', 'This number was not kept. Type it on the dial pad.');
    }
    try {
      return { known: null, phone: decryptDialledNumber(row.dialledPhoneEncrypted) };
    } catch {
      throw codedError(HttpStatus.CONFLICT, 'NUMBER_NOT_KEPT', 'This number was not kept. Type it on the dial pad.');
    }
  }

  /** The number of a missed call handed to this person; someone else's (or a missing) one is a 404. */
  private async numberOfMissed(actor: LeadCallActor, callbackTaskId: string): Promise<string> {
    const task = await this.prisma.callbackTask.findFirst({ where: { id: callbackTaskId, assignedToStaffId: actor.id }, select: { phone: true } });
    if (!task) throw new NotFoundException('Missed call not found');
    return task.phone;
  }

  /** "Call again" on a call-log row: the same checks and call as the dial pad, with the number the server kept. */
  async redial(actor: LeadCallActor, callRecordId: string) {
    const found = await this.numberOfCall(actor, callRecordId);
    if (found.known) return { known: true as const, ...found.known, matches: 1 };
    return this.leadCalls.dialNumber(actor, found.phone as string, this.clock.now());
  }

  /** "Call again" on a missed call handed to this person. */
  async callMissed(actor: LeadCallActor, callbackTaskId: string) {
    const phone = await this.numberOfMissed(actor, callbackTaskId);
    const parsed = parseIndianMobile(phone);
    if (!parsed) throw new BadRequestException('This number cannot be called from here');
    return this.leadCalls.dialNumber(actor, parsed, this.clock.now());
  }

  /** "Register" on a call-log row: a registration prefill reference, never the number. */
  async prefillOfCall(actor: LeadCallActor, callRecordId: string) {
    const found = await this.numberOfCall(actor, callRecordId);
    if (found.known) {
      throw codedError(HttpStatus.CONFLICT, 'USE_RECORD_CALL', 'This person is already in Laboura.', found.known);
    }
    return this.leadCalls.prefillFor(actor, found.phone as string, this.clock.now());
  }

  async prefillOfMissed(actor: LeadCallActor, callbackTaskId: string) {
    return this.leadCalls.prefillFor(actor, await this.numberOfMissed(actor, callbackTaskId), this.clock.now());
  }

  /**
   * The office staff a call can be handed to: everyone with a calling phone that has a TeleCMI user (so they have a browser
   * phone), not the asker. `extension` is what the phone dials for a hand-over; `free` is Available now.
   */
  async team(actor: LeadCallActor) {
    const agents = teleCmiAgentMap();
    const staff = await this.prisma.staff.findMany({
      where: { id: { not: actor.id }, status: 'active', role: { in: ['call_agent', 'team_lead', 'manager', 'ceo'] }, callRoutingPhone: { not: null } },
      select: { id: true, name: true, role: true, callRoutingPhone: true },
      orderBy: { name: 'asc' },
    });
    const out: { id: string; name: string; role: string; extension: string; free: boolean }[] = [];
    for (const s of staff) {
      let phone: string;
      try {
        phone = tenDigits(decryptCallRoutingPhone(s.callRoutingPhone!));
      } catch {
        continue;
      }
      const agentId = agents.get(phone);
      const extension = agentId ? extensionOfAgent(agentId) : null;
      if (!extension) continue;
      out.push({ id: s.id, name: s.name, role: s.role, extension, free: await this.attendance.isAvailable(s.id) });
    }
    return out;
  }
}
