import { BadRequestException, HttpStatus, Injectable, NotFoundException, Optional, ServiceUnavailableException } from '@nestjs/common';
import { NOT_BANNED_SEEKER } from '../../common/banned/not-banned';
import { notBannedCaller } from '../../common/banned/banned-callers';
import { AuditService } from '../../common/audit/audit.service';
import { callsBlocked } from '../call/contact-block';
import { ConsentService } from '../consent/consent.service';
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
import { pendingOutcomeCalls } from '../contact-outcome/pending-outcome';
import { CONTACT_OUTCOMES } from '../contact-outcome/contact-outcomes';
import { FINAL_CALL_STATUSES } from '../call/call-status';
import { nextRetryAt } from '../call/call-retry-time';

/** Dialled/received calls kept in the list (last 14 days); the filter chips say "80+" when this is reached. */
export const RECENT_CALLS_CAP = 200;
/** People per page of missed calls. */
export const MISSED_PAGE = 50;
/** Missed rings read for the Call page's per-person history. */
export const MISSED_LOG_CAP = 300;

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
    @Optional() private readonly audit?: AuditService,
    @Optional() private readonly consent?: ConsentService,
  ) {}

  /**
   * Owner, 19 Dec 2026: "Add business to call" on a vacancy and "Add job seeker" on a business call. The browser phone
   * needs the number to dial the third person (job seeker on hold, the agent talks to them, then "Join all three"), so
   * this is the one Call-tab answer that carries a whole number: for a job seeker or business the agent may call, never
   * one marked "do not call", and every answer is audited first (last 4 digits only). For a vacancy the number is its
   * branch's contact person, else the business's own number.
   */
  async addToCall(actor: LeadCallActor, input: { subjectType: string; subjectId: string; vacancyId?: string | null }) {
    const { subjectType, subjectId } = input;
    let phone: string;
    let label: string;
    let entityType: 'JobSeeker' | 'Business';
    let entityCode: string;
    if (subjectType === 'job_seeker') {
      const seeker = await this.prisma.jobSeeker.findFirst({
        where: { OR: [{ id: subjectId }, { code: subjectId }], anonymisedAt: null, ...NOT_BANNED_SEEKER },
        select: { id: true, code: true, name: true, phone: true },
      });
      if (!seeker) throw new NotFoundException('Job seeker not found');
      if (await callsBlocked(this.prisma, { subjectType: 'job_seeker', subjectId: seeker.id })) {
        throw codedError(HttpStatus.FORBIDDEN, 'DO_NOT_CALL', 'This person asked not to be called (do not call). A Team Lead can lift it.');
      }
      // Review on #492: the call is recorded, so a job seeker joins it only with his call-recording consent (as POST /calls).
      // Fail closed when the consent service is missing.
      if (!this.consent || !(await this.consent.hasConsent('job_seeker', seeker.id, 'call_recording'))) {
        throw codedError(HttpStatus.FORBIDDEN, 'CONSENT_REQUIRED', 'This job seeker has not agreed to recorded calls yet. Call him on his own first.');
      }
      phone = seeker.phone;
      label = `${seeker.name} · ${seeker.code}`;
      entityType = 'JobSeeker';
      entityCode = seeker.code;
    } else if (subjectType === 'business') {
      const business = await this.prisma.business.findFirst({
        where: { OR: [{ id: subjectId }, { code: subjectId }], anonymisedAt: null },
        select: { id: true, code: true, name: true, phone: true },
      });
      if (!business) throw new NotFoundException('Business not found');
      if (await callsBlocked(this.prisma, { subjectType: 'business', subjectId: business.id })) {
        throw codedError(HttpStatus.FORBIDDEN, 'DO_NOT_CALL', 'This business asked not to be called (do not call). A Team Lead can lift it.');
      }
      phone = business.phone;
      if (input.vacancyId) {
        const vacancy = await this.prisma.vacancy.findFirst({
          where: { id: input.vacancyId, businessId: business.id },
          select: { branch: { select: { contactPersonPhone: true } } },
        });
        if (!vacancy) throw new NotFoundException('Vacancy not found');
        if (vacancy.branch?.contactPersonPhone) phone = vacancy.branch.contactPersonPhone;
      }
      label = `${business.name} · ${business.code}`;
      entityType = 'Business';
      entityCode = business.code;
    } else {
      throw new BadRequestException('subjectType must be job_seeker or business');
    }
    const ten = tenDigits(phone);
    if (!/^[6-9]\d{9}$/.test(ten)) throw codedError(HttpStatus.CONFLICT, 'NO_MOBILE', 'There is no mobile number on this record to add.');
    // Fail closed: the number is never given out unless its showing is recorded.
    if (!this.audit) throw new ServiceUnavailableException('Could not add them to the call. Try again.');
    await this.audit.log({
      actorId: actor.id, action: 'pii.full_phone_viewed', entityType, entityCode,
      after: { last4: ten.slice(-4), screen: 'add_to_call' },
      reason: 'Number given to the browser phone to add this person to a live call (owner decision, 19 Dec 2026)',
    });
    return { dialTarget: `91${ten}`, label, shownNumber: shownNumber(ten) };
  }

  dial(actor: LeadCallActor, phone: string) {
    return this.leadCalls.dial(actor, phone, this.clock.now());
  }

  /**
   * The signed-in person's call log (16 Dec 2026), newest first, last 14 days, like a phone's: calls he dialled (`dialled`), incoming
   * calls he answered (`received`) and missed incoming calls handed to him (`missed`, the CallbackTask rows assigned to him).
   * A person on a record comes back with the name; any other number comes back as its last 4 digits only. The full number
   * never leaves the server: "Call again" and "Register" go through the routes below, which look it up here.
   */
  async recent(actor: LeadCallActor, opts: { withMissed?: boolean } = {}) {
    const withMissed = opts.withMissed !== false;
    const since = new Date(this.clock.now().getTime() - 14 * 24 * 60 * 60_000);
    const [rows, missedPage] = await Promise.all([
      this.prisma.callRecord.findMany({
        where: {
          staffId: actor.id,
          createdAt: { gte: since },
          providerStatus: { not: 'failed' },
          // An incoming call that was not answered is a missed call, listed from the missed-call list (CallbackTask) below.
          OR: [{ direction: { not: 'inbound' } }, { direction: null }, { answered: true }],
        },
        orderBy: { createdAt: 'desc' },
        take: RECENT_CALLS_CAP,
        select: {
          id: true, code: true, direction: true, providerStatus: true, answered: true, durationSec: true,
          startedAt: true, createdAt: true, subjectType: true, subjectId: true, agentOutcome: true,
          dialledPhoneEncrypted: true, dialledPhoneLast4: true, recordingStoragePath: true, recordingDeletedAt: true,
          purpose: true, endedAt: true,
        },
      }),
      withMissed ? this.missedPeople(actor, 0, MISSED_PAGE) : Promise.resolve({ rows: [], total: 0, hasMore: false }),
    ]);
    // Owner, 21 Dec 2026: answered calls that still owe an outcome get an "Add outcome" button in the history, so an agent who
    // missed the outcome box can save it later (the same rule as the next-call block, so the button clears the block).
    const owed = new Set((await pendingOutcomeCalls(this.prisma, [actor.id])).map((c) => c.callRecordId));
    // The Call page (28 Dec 2026): every answered call says which outcome it has, or that it has none yet.
    const saved = await this.prisma.contactOutcome.findMany({
      where: { callRecordId: { in: rows.map((r) => r.id) } },
      select: { callRecordId: true, outcome: true },
    });
    const savedLabel = new Map(saved.map((o) => [o.callRecordId, CONTACT_OUTCOMES.find((c) => c.code === o.outcome)?.label ?? o.outcome]));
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
    // The same number is looked up once, however often it was called.
    const people = new Map<string, ReturnType<LeadCallService['personOnNumber']>>();
    const personOn = (number: string) => {
      if (!people.has(number)) people.set(number, this.leadCalls.personOnNumber(number));
      return people.get(number)!;
    };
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
          found = keptNumber ? await personOn(keptNumber) : null;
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
        needsOutcome: owed.has(r.id),
        // An offer call keeps its own answer on the call row (no ContactOutcome): that counts as added too.
        outcomeLabel: savedLabel.get(r.id) ?? (r.agentOutcome ? r.agentOutcome.replace(/_/g, ' ') : null),
        // Answered and over, with nothing saved. A phone interview has its own result screen.
        outcomeDue:
          r.answered &&
          !savedLabel.has(r.id) &&
          !r.agentOutcome &&
          r.purpose !== 'phone_interview' &&
          (Boolean(r.endedAt) || (FINAL_CALL_STATUSES as readonly string[]).includes(r.providerStatus)),
        // When an unanswered dialled call is due again (the calling system's own rule).
        retryAt: !inbound && !r.answered ? nextRetryAt(r.startedAt ?? r.createdAt).toISOString() : null,
      };
    }));
    return [...calls, ...missedPage.rows]
      .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
      .slice(0, RECENT_CALLS_CAP + MISSED_PAGE);
  }

  /**
   * 23 Dec 2026: every open missed call handed to this person, ONE row per person (last 10 digits of the number), newest ring
   * first, in pages. The Call page used to cut the whole list at 80 calls, hiding hundreds of people. `total` is the true
   * number of people, for the filter chip. Own tasks only (`assignedToStaffId`); finished ones are not listed.
   */
  async missedPeople(actor: LeadCallActor, offset = 0, limit = MISSED_PAGE) {
    const tasks = await this.prisma.callbackTask.findMany({
      // 23 Dec 2026: a banned person's missed calls are not listed.
      where: { assignedToStaffId: actor.id, status: { not: 'completed' }, ...(await notBannedCaller(this.prisma)) },
      orderBy: { createdAt: 'desc' },
      select: { id: true, phone: true, createdAt: true, jobSeeker: { select: { id: true, name: true, code: true } } },
    });
    const seen = new Set<string>();
    const people = [];
    for (const m of tasks) {
      const key = tenDigits(m.phone) || m.id;
      if (seen.has(key)) continue;
      seen.add(key);
      people.push(m);
    }
    const start = Math.max(0, Math.floor(offset) || 0);
    const size = Math.min(Math.max(1, Math.floor(limit) || MISSED_PAGE), 100);
    const page = people.slice(start, start + size);
    const rows = await this.missedRows(page);
    return { rows, total: people.length, hasMore: start + size < people.length };
  }

  /**
   * The Call page's history of a person (28 Dec 2026): EVERY missed ring of the last 14 days handed to this person, one row
   * per ring, newest first, each with when it was returned (null = still waiting). Own tasks only.
   */
  async missedLog(actor: LeadCallActor) {
    const since = new Date(this.clock.now().getTime() - 14 * 24 * 60 * 60_000);
    const tasks = await this.prisma.callbackTask.findMany({
      where: { assignedToStaffId: actor.id, createdAt: { gte: since }, ...(await notBannedCaller(this.prisma)) },
      orderBy: { createdAt: 'desc' },
      take: MISSED_LOG_CAP,
      select: { id: true, phone: true, status: true, createdAt: true, completedAt: true, jobSeeker: { select: { id: true, name: true, code: true } } },
    });
    const rows = await this.missedRows(tasks);
    return rows.map((row, i) => ({
      ...row,
      calledBackAt: tasks[i].status === 'completed' ? (tasks[i].completedAt ?? tasks[i].createdAt).toISOString() : null,
    }));
  }

  /** Call-log rows for missed-call tasks: who it is, and the number as this viewer may see it. */
  private async missedRows(page: { id: string; phone: string; createdAt: Date; jobSeeker: { id: string; name: string; code: string } | null }[]) {
    const callers = new Map<string, Awaited<ReturnType<InboundCallRouter['identify']>>>();
    const rows = [];
    for (const m of page) {
      if (!callers.has(m.phone)) callers.set(m.phone, await this.router.identify(m.phone));
      let caller: { type: string; id: string; code: string; name: string } | null = callers.get(m.phone) ?? null;
      // The same phone fields "Register" checks (phone and WhatsApp number), so a row is never offered Register for a known person.
      if (!caller && !m.jobSeeker) caller = await this.leadCalls.personOnNumber(m.phone);
      const name = caller?.name ?? m.jobSeeker?.name ?? null;
      rows.push({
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
    return rows;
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
