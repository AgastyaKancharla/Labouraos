import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { phoneProofHash } from '../../common/number-proof/number-proof.service';
import { mobileLookupValues, parseIndianMobile } from '../../common/phone/indian-mobile';
import { shownNumber } from '../../common/phone/shown-number';
import { PrismaService } from '../../common/prisma/prisma.service';
import { managerTreeIds } from '../../common/rbac/manager-scope';
import { OwnTeam } from '../../common/rbac/own-team';
import { RECEIVED_STATUSES } from '../ceo-portal/ceo-common';
import { CONTACT_OUTCOMES } from '../contact-outcome/contact-outcomes';
import { ContactPeopleService, numberOfCall, Touches } from './contact-people.service';
import { CallRow, HistoryActor, HistoryEvent, Person, PersonRow } from './contact-history.types';

export const PERSON_PAGE = 100;
export const CALLS_PAGE = 50;
const MAX_DAYS = 92;
const TEXT_MAX = 600;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Rings of one number this close together are one missed call ("rang 4 times"). */
const RING_GAP_MS = 30 * 60 * 1000;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
/** Length bands in seconds: [from, up to). */
export const LENGTHS: Record<string, [number, number | null]> = { under1: [0, 60], '1to3': [60, 180], over3: [180, null] };

interface Scope {
  /** Whose calls and chats the viewer may read. Null = everyone (the CEO). */
  ids: Set<string> | null;
  /** Whose recordings he may play (CallService.canListen). Null = everyone's. */
  plays: Set<string> | null;
}

/** An incoming call nobody answered is listed from the missed-call list (CallbackTask), never twice. */
const REAL_CALL: Prisma.CallRecordWhereInput = {
  providerStatus: { not: 'failed' },
  OR: [{ direction: { not: 'inbound' } }, { direction: null }, { answered: true }],
};

const single = (value: unknown, name: string): string | undefined => {
  if (value === undefined || value === '') return undefined;
  if (typeof value !== 'string') throw new BadRequestException(`${name} must be one value`);
  return value;
};

/**
 * "Calls and chats" (owner, 22 Dec 2026: "how long the call went, who took the call … chat and call in one place, a kind
 * of timeline"): find anyone by name, number or code, registered or not, and read everything that happened with that
 * person, newest first; and one list of every call with who took it and how long it went.
 *
 * Read only. Who sees whom: the CEO everyone; a Manager his tree; a Team Lead his own team; a call agent the people he
 * registered, holds, called or chats with. A person nobody has dealt with yet is everyone's. No rupee amount anywhere.
 */
@Injectable()
export class ContactHistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly people: ContactPeopleService,
  ) {}

  private async scopeOf(actor: HistoryActor): Promise<Scope> {
    if (actor.role === 'ceo') return { ids: null, plays: null };
    if (actor.role === 'call_agent') {
      const own = new Set([actor.id]);
      return { ids: own, plays: own };
    }
    if (actor.role === 'team_lead') {
      const team = new Set(await new OwnTeam(this.prisma).memberIds(actor.id));
      return { ids: team, plays: team };
    }
    if (actor.role === 'manager') {
      const tree = await managerTreeIds(this.prisma, actor.id);
      // An owner's own call agent login is a Manager's to see, like in the WhatsApp tab; its recordings stay the CEO's.
      const owners = await this.prisma.staff.findMany({ where: { isOwnerAccount: true }, select: { id: true } });
      return { ids: new Set([...tree, ...owners.map((o) => o.id)]), plays: new Set(tree) };
    }
    throw new ForbiddenException('Not allowed');
  }

  private canSee(scope: Scope, touches: Touches | undefined): boolean {
    if (scope.ids === null) return true;
    if (!touches || touches.staffIds.size === 0) return true;
    return [...touches.staffIds].some((id) => scope.ids!.has(id));
  }

  private canPlay(scope: Scope, actor: HistoryActor, staffId: string | null): boolean {
    if (scope.plays === null) return true;
    if (!staffId) return actor.role === 'manager';
    return scope.plays.has(staffId);
  }

  private async names(ids: Array<string | null | undefined>): Promise<Map<string, string>> {
    const wanted = [...new Set(ids.filter((id): id is string => Boolean(id)))];
    if (wanted.length === 0) return new Map();
    const rows = await this.prisma.staff.findMany({ where: { id: { in: wanted } }, select: { id: true, name: true } });
    return new Map(rows.map((r) => [r.id, r.name]));
  }

  // ------------------------------------------------------------------ find a person

  async find(actor: HistoryActor, raw: string | undefined): Promise<{ query: string; people: PersonRow[] }> {
    const scope = await this.scopeOf(actor);
    const query = (single(raw, 'q') ?? '').trim();
    if (!query) return { query, people: [] };
    const found = await this.people.search(actor, query);
    const touches = await this.people.touches(found);
    const seen = found.filter((p) => this.canSee(scope, touches.get(p.ref)));
    const names = await this.names(seen.flatMap((p) => [...(touches.get(p.ref)?.staffIds ?? [])]));
    const rows = seen.map((p): PersonRow => {
      const t = touches.get(p.ref)!;
      return {
        ref: p.ref,
        kind: p.kind,
        name: p.name,
        code: p.code,
        phone: p.phones[0] ? shownNumber(p.phones[0]) : null,
        calls: t.calls,
        missed: t.missed,
        hasChat: t.chat !== null,
        lastAt: (t.lastAt ?? p.registeredAt)?.toISOString() ?? null,
        handlers: [...t.staffIds].map((id) => names.get(id)).filter((n): n is string => Boolean(n)),
      };
    });
    rows.sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''));
    return { query, people: rows };
  }

  // ------------------------------------------------------------------ one person, everything

  async person(actor: HistoryActor, ref: string, beforeRaw?: string) {
    const scope = await this.scopeOf(actor);
    const before = this.moment(beforeRaw);
    const person = typeof ref === 'string' ? await this.people.byRef(ref) : null;
    if (!person) throw new NotFoundException('Not found');
    const touches = (await this.people.touches([person])).get(person.ref)!;
    if (!this.canSee(scope, touches)) throw new NotFoundException('Not found');

    const chatOwner = touches.chat?.assignedStaffId ?? null;
    // Same rule as the WhatsApp tab: a chat is read by its agent and his seniors; with nobody yet, by everyone here.
    const chatOpen = touches.chat !== null && (scope.ids === null || chatOwner === null || scope.ids.has(chatOwner));
    const { events, hasMore, olderBefore } = await this.events(actor, scope, person, chatOpen ? touches.chat!.id : null, before);
    const names = await this.names([chatOwner, ...person.owners, person.registeredBy]);
    return {
      person: {
        ref: person.ref,
        kind: person.kind,
        id: person.id,
        code: person.code,
        name: person.name,
        status: person.status,
        phone: person.phones[0] ? shownNumber(person.phones[0]) : null,
        otherPhones: person.phones.slice(1).map((p) => ({ phone: shownNumber(p) })),
        registeredAt: person.registeredAt?.toISOString() ?? null,
        registeredBy: person.registeredBy ? names.get(person.registeredBy) ?? null : null,
        chat: touches.chat ? { id: chatOpen ? touches.chat.id : null, with: chatOwner ? names.get(chatOwner) ?? null : null, readable: chatOpen } : null,
      },
      summary: before ? null : await this.summary(person, touches),
      events,
      hasMore,
      olderBefore,
    };
  }

  private async callWhere(person: Person): Promise<Prisma.CallRecordWhereInput> {
    const kept = await this.people.incomingOf(person.phones);
    const or: Prisma.CallRecordWhereInput[] = [
      { customerPhoneHash: { in: person.phones.map((p) => phoneProofHash(p)) } },
      { id: { in: [...kept.map((k) => k.call.id), ...(person.onlyCallId ? [person.onlyCallId] : [])] } },
    ];
    if (person.id) or.push({ subjectType: person.kind, subjectId: person.id });
    return { AND: [REAL_CALL, { OR: or }] };
  }

  private async summary(person: Person, touches: Touches) {
    const where = await this.callWhere(person);
    const [calls, answered, longest] = await Promise.all([
      this.prisma.callRecord.count({ where }),
      this.prisma.callRecord.aggregate({ where: { AND: [where, { answered: true }] }, _count: true, _sum: { durationSec: true } }),
      this.prisma.callRecord.findFirst({ where: { AND: [where, { answered: true, durationSec: { not: null } }] }, orderBy: { durationSec: 'desc' }, select: { durationSec: true } }),
    ]);
    return { calls, answered: answered._count, talkSec: answered._sum.durationSec ?? 0, longestSec: longest?.durationSec ?? null, missed: touches.missed, lastAt: touches.lastAt?.toISOString() ?? null };
  }

  private async events(actor: HistoryActor, scope: Scope, person: Person, chatId: string | null, before: Date | null) {
    const take = PERSON_PAGE + 1;
    const older = before ? { lt: before } : undefined;
    const when = older ? { createdAt: older } : {};
    const newest = { orderBy: { createdAt: 'desc' as const }, take };
    const lookup = person.phones.flatMap((p) => mobileLookupValues(p));
    const hashes = person.phones.map((p) => phoneProofHash(p));
    const subject = person.id ? { subjectType: person.kind as string, subjectId: person.id } : null;
    const callWhere = await this.callWhere(person);

    const [messages, tasks, calls, outcomes, logs, links, payments, interviews, ownPhone] = await Promise.all([
      chatId ? this.prisma.whatsAppMessage.findMany({ where: { conversationId: chatId, ...when }, ...newest }) : [],
      lookup.length ? this.prisma.callbackTask.findMany({ where: { phone: { in: lookup }, ...when }, ...newest }) : [],
      this.prisma.callRecord.findMany({ where: { AND: [callWhere, when] }, ...newest }),
      this.prisma.contactOutcome.findMany({ where: { OR: [{ phoneHash: { in: hashes } }, ...(chatId ? [{ conversationId: chatId }] : []), ...(subject ? [subject] : [])], ...when }, ...newest }),
      // App and phone notices are not a contact with the person; WhatsApp and SMS are.
      subject ? this.prisma.messageLog.findMany({ where: { ...subject, channel: { in: ['whatsapp', 'sms'] }, NOT: { template: { startsWith: 'whatsapp_' } }, ...when }, orderBy: { createdAt: 'desc' }, take: take * 5 }) : [],
      // Only links a person made: the reminders make their own and are listed as messages.
      subject ? this.prisma.publicLink.findMany({ where: { ...subject, createdByStaffId: { not: null }, ...when }, ...newest }) : [],
      subject ? this.prisma.payment.findMany({ where: { ...subject, type: { in: ['activation', 'reactivation', 'first_hire_fee'] }, ...when }, select: { id: true, type: true, status: true, createdAt: true, confirmedAt: true, paidAt: true }, ...newest }) : [],
      person.kind === 'job_seeker' || person.kind === 'business'
        ? this.prisma.interview.findMany({
            where: { ...(person.kind === 'job_seeker' ? { jobSeekerId: person.id! } : { businessId: person.id! }), ...when },
            select: { id: true, status: true, slotStartsAt: true, createdAt: true, proposedByStaffId: true, business: { select: { name: true } }, jobSeeker: { select: { name: true } } },
            ...newest,
          })
        : [],
      person.kind === 'job_seeker' ? this.prisma.fieldDialpadCall.findMany({ where: { jobSeekerId: person.id!, ...when }, ...newest }) : [],
    ]);
    const names = await this.names([
      ...messages.map((m) => m.sentByStaffId),
      ...tasks.map((t) => t.assignedToStaffId),
      ...calls.map((c) => c.staffId),
      ...outcomes.map((o) => o.staffId),
      ...links.map((l) => l.createdByStaffId),
      ...interviews.map((i) => i.proposedByStaffId),
      ...ownPhone.map((c) => c.staffId),
      person.registeredBy,
    ]);
    const nameOf = (id: string | null | undefined) => (id ? names.get(id) ?? null : null);

    const all: Array<{ sort: Date; event: HistoryEvent }> = [];
    const push = (sort: Date, event: HistoryEvent) => all.push({ sort, event });
    const inChat = new Set(messages.map((m) => m.providerMessageId).filter(Boolean));

    for (const m of messages) {
      push(m.createdAt, {
        kind: 'message', id: m.id, at: m.createdAt.toISOString(), direction: m.direction === 'in' ? 'in' : 'out',
        by: m.direction === 'in' ? 'customer' : m.sentByStaffId ? 'person' : m.kind === 'bot' ? 'bot' : 'auto',
        staffName: nameOf(m.sentByStaffId), text: (m.body ?? '').slice(0, TEXT_MAX), media: m.mediaType, failed: m.status === 'failed',
      });
    }
    for (const group of this.foldRings(tasks)) {
      const last = group[0];
      push(last.createdAt, {
        kind: 'missed', id: last.id, at: last.createdAt.toISOString(), rings: group.length, firstAt: group[group.length - 1].createdAt.toISOString(),
        status: last.status, staffName: nameOf(last.assignedToStaffId), calledBackAt: group.map((g) => g.firstAttemptAt).find(Boolean)?.toISOString() ?? null,
      });
    }
    for (const c of calls) {
      const recorded = Boolean(c.recordingStoragePath) && !c.recordingDeletedAt;
      const inbound = c.direction === 'inbound';
      push(c.createdAt, {
        kind: 'call', id: c.id, at: (c.startedAt ?? c.createdAt).toISOString(), direction: inbound ? 'in' : 'out', answered: c.answered, durationSec: c.durationSec, staffName: nameOf(c.staffId),
        canPlay: recorded && this.canPlay(scope, actor, c.staffId),
        noRecording: recorded || !c.answered ? null : c.recordingDeletedAt ? 'Recording deleted after 1 year' : inbound ? 'Incoming calls are not recorded' : 'No recording',
        ownPhone: false,
      });
    }
    for (const c of ownPhone) {
      push(c.createdAt, { kind: 'call', id: c.id, at: c.startedAt.toISOString(), direction: 'out', answered: c.madeCall === true, durationSec: null, staffName: nameOf(c.staffId), canPlay: false, noRecording: null, ownPhone: true });
    }
    for (const o of outcomes) {
      push(o.createdAt, { kind: 'outcome', id: o.id, at: o.createdAt.toISOString(), label: CONTACT_OUTCOMES.find((d) => d.code === o.outcome)?.label ?? o.outcome, staffName: nameOf(o.staffId), note: o.note });
    }
    for (const group of this.foldLogs(logs.filter((l) => !l.providerMessageId || !inChat.has(l.providerMessageId)))) {
      const last = group[0];
      push(last.createdAt, { kind: 'sent', id: last.id, at: last.createdAt.toISOString(), channel: last.channel, template: last.template, status: last.status, times: group.length });
    }
    for (const l of links) {
      push(l.createdAt, { kind: 'link', id: l.id, at: l.createdAt.toISOString(), purpose: l.purpose, staffName: nameOf(l.createdByStaffId), opened: l.openedAt !== null, done: l.usedAt !== null });
    }
    for (const p of payments) {
      const received = RECEIVED_STATUSES.includes(p.status);
      push(p.createdAt, { kind: 'payment', id: p.id, at: ((received ? p.confirmedAt ?? p.paidAt : null) ?? p.createdAt).toISOString(), type: p.type, state: received ? 'received' : ['failed', 'rejected', 'cancelled', 'expired', 'reversed'].includes(p.status) ? 'failed' : 'waiting' });
    }
    for (const i of interviews) {
      push(i.createdAt, { kind: 'interview', id: i.id, at: i.createdAt.toISOString(), with: person.kind === 'job_seeker' ? i.business.name : i.jobSeeker.name, status: i.status, slotAt: i.slotStartsAt.toISOString(), staffName: nameOf(i.proposedByStaffId) });
    }
    if (person.registeredAt && (!before || person.registeredAt < before)) {
      push(person.registeredAt, { kind: 'registered', id: person.ref, at: person.registeredAt.toISOString(), staffName: nameOf(person.registeredBy), code: person.code });
    }

    all.sort((a, b) => b.sort.getTime() - a.sort.getTime() || b.event.id.localeCompare(a.event.id));
    const page = all.slice(0, PERSON_PAGE);
    const hasMore = all.length > page.length;
    return { events: page.map((p) => p.event), hasMore, olderBefore: hasMore ? page[page.length - 1].sort.toISOString() : null };
  }

  /** Newest first in, newest first out: rings of the same number close together become one. */
  private foldRings<T extends { phone: string; createdAt: Date }>(tasks: T[]): T[][] {
    const groups: T[][] = [];
    const open = new Map<string, T[]>();
    for (const t of tasks) {
      const key = parseIndianMobile(t.phone) ?? t.phone;
      const group = open.get(key);
      if (group && group[group.length - 1].createdAt.getTime() - t.createdAt.getTime() <= RING_GAP_MS) {
        group.push(t);
        continue;
      }
      const fresh = [t];
      open.set(key, fresh);
      groups.push(fresh);
    }
    return groups;
  }

  /** The same automatic message with the same result again and again (a reminder that keeps failing) is one line with a count. */
  private foldLogs<T extends { template: string; channel: string; status: string }>(logs: T[]): T[][] {
    const groups = new Map<string, T[]>();
    const out: T[][] = [];
    for (const l of logs) {
      const key = `${l.channel}|${l.template}|${l.status}`;
      const group = l.status === 'failed' ? groups.get(key) : undefined;
      if (group) {
        group.push(l);
        continue;
      }
      const fresh = [l];
      groups.set(key, fresh);
      out.push(fresh);
    }
    return out;
  }

  // ------------------------------------------------------------------ every call

  /**
   * Every call and missed call the viewer may see, newest first: who it was with, who took it, how long, ▶.
   * Filters: from / to (IST days, inclusive), agent, in / out / missed, answered, length.
   */
  async calls(actor: HistoryActor, q: Record<string, unknown>) {
    const scope = await this.scopeOf(actor);
    const { start, end, from, to } = this.range(q);
    const staffId = single(q.staffId, 'staffId');
    const direction = single(q.direction, 'direction');
    const answered = single(q.answered, 'answered');
    const length = single(q.length, 'length');
    const before = this.moment(single(q.before, 'before'));
    if (direction && !['in', 'out', 'missed'].includes(direction)) throw new BadRequestException('direction is in, out or missed');
    if (answered && !['yes', 'no'].includes(answered)) throw new BadRequestException('answered is yes or no');
    if (length && !LENGTHS[length]) throw new BadRequestException(`length is ${Object.keys(LENGTHS).join(', ')}`);
    if (staffId && scope.ids !== null && !scope.ids.has(staffId)) throw new NotFoundException('Not found');

    const and: Prisma.CallRecordWhereInput[] = [REAL_CALL];
    if (staffId) and.push({ staffId });
    else if (scope.ids !== null) and.push({ staffId: { in: [...scope.ids] } });
    if (direction === 'in') and.push({ direction: 'inbound' });
    if (direction === 'out') and.push({ OR: [{ direction: { not: 'inbound' } }, { direction: null }] });
    if (answered) and.push({ answered: answered === 'yes' });
    if (length) {
      const [min, max] = LENGTHS[length];
      and.push({ answered: true, durationSec: max === null ? { gte: min } : { gte: min, lt: max } });
    }
    const wantCalls = direction !== 'missed';
    // A missed call has no length and was never answered, so those filters leave it out.
    const wantMissed = (!direction || direction === 'missed') && answered !== 'yes' && !length;
    const span = { gte: start, lt: end };
    const callWhere: Prisma.CallRecordWhereInput = { createdAt: span, AND: and };
    const taskWhere: Prisma.CallbackTaskWhereInput = {
      createdAt: span,
      // Missed calls nobody holds yet are everyone's to see, like the missed-call boards.
      ...(staffId ? { assignedToStaffId: staffId } : scope.ids === null ? {} : { OR: [{ assignedToStaffId: { in: [...scope.ids] } }, { assignedToStaffId: null }] }),
    };
    const older = before ? { createdAt: { lt: before } } : {};
    const [calls, tasks, total, talk, missed, agents] = await Promise.all([
      wantCalls ? this.prisma.callRecord.findMany({ where: { AND: [callWhere, older] }, orderBy: { createdAt: 'desc' }, take: CALLS_PAGE + 1 }) : [],
      wantMissed ? this.prisma.callbackTask.findMany({ where: { AND: [taskWhere, older] }, orderBy: { createdAt: 'desc' }, take: CALLS_PAGE + 1 }) : [],
      before || !wantCalls ? 0 : this.prisma.callRecord.count({ where: callWhere }),
      before || !wantCalls ? null : this.prisma.callRecord.aggregate({ where: { AND: [callWhere, { answered: true }] }, _count: true, _sum: { durationSec: true } }),
      before || !wantMissed ? 0 : this.prisma.callbackTask.count({ where: taskWhere }),
      before ? null : this.agents(scope),
    ]);

    // Cut both lists at the same moment, so a page never skips a call of the shorter one.
    const cut = [...calls.map((c) => c.createdAt), ...tasks.map((t) => t.createdAt)].sort((a, b) => b.getTime() - a.getTime()).slice(0, CALLS_PAGE);
    const hasMore = calls.length + tasks.length > cut.length;
    const last = cut[cut.length - 1];
    const shownCalls = calls.filter((c) => last && c.createdAt >= last);
    const shownTasks = tasks.filter((t) => last && t.createdAt >= last);
    const rows = await this.rows(actor, scope, shownCalls, shownTasks);
    return {
      from,
      to,
      summary: before ? null : { calls: total, answered: talk?._count ?? 0, talkSec: talk?._sum.durationSec ?? 0, missed },
      agents,
      rows,
      hasMore,
      olderBefore: hasMore && last ? last.toISOString() : null,
    };
  }

  private async rows(
    actor: HistoryActor,
    scope: Scope,
    calls: Prisma.CallRecordGetPayload<object>[],
    tasks: Prisma.CallbackTaskGetPayload<object>[],
  ): Promise<CallRow[]> {
    const bySubject = new Map<string, Person>();
    for (const type of ['job_seeker', 'business', 'referral'] as const) {
      const ids = [...new Set(calls.filter((c) => c.subjectType === type && c.subjectId).map((c) => c.subjectId as string))];
      if (ids.length) for (const p of await this.people.records(type, { id: { in: ids } }, ids.length)) bySubject.set(`${type}:${p.id}`, p);
    }
    const numbers = new Map(calls.map((c) => [c.id, numberOfCall(c)]));
    const known = await this.people.byPhones([...[...numbers.values()].filter((n): n is string => n !== null), ...tasks.map((t) => t.phone)]);
    const staff = await this.names([...calls.map((c) => c.staffId), ...tasks.map((t) => t.assignedToStaffId)]);
    const staffOf = (id: string | null) => (id && staff.has(id) ? { id, name: staff.get(id)! } : null);
    const out: Array<{ sort: Date; row: CallRow }> = [];
    for (const c of calls) {
      const number = numbers.get(c.id) ?? null;
      const person = bySubject.get(`${c.subjectType}:${c.subjectId}`) ?? (number ? known.get(number) : undefined);
      const phone = person?.phones[0] ?? number;
      const recorded = Boolean(c.recordingStoragePath) && !c.recordingDeletedAt;
      out.push({
        sort: c.createdAt,
        row: {
          id: c.id, kind: c.direction === 'inbound' ? 'in' : 'out', at: (c.startedAt ?? c.createdAt).toISOString(), answered: c.answered, durationSec: c.durationSec, staff: staffOf(c.staffId),
          name: person?.name ?? null, code: person?.code ?? null, personKind: person?.kind ?? 'new', phone: phone ? shownNumber(phone) : c.dialledPhoneLast4, ref: person?.ref ?? `ca-${c.id}`,
          outcome: c.agentOutcome, canPlay: recorded && this.canPlay(scope, actor, c.staffId), rings: 1,
        },
      });
    }
    for (const group of this.foldRings(tasks)) {
      const t = group[0];
      const number = parseIndianMobile(t.phone);
      const person = number ? known.get(number) : undefined;
      out.push({
        sort: t.createdAt,
        row: {
          id: t.id, kind: 'missed', at: t.createdAt.toISOString(), answered: false, durationSec: null, staff: staffOf(t.assignedToStaffId),
          name: person?.name ?? t.callerName, code: person?.code ?? null, personKind: person?.kind ?? 'new', phone: shownNumber(t.phone), ref: person?.ref ?? `mc-${t.id}`,
          outcome: t.status === 'completed' ? 'called_back' : 'not_called_back', canPlay: false, rings: group.length,
        },
      });
    }
    return out.sort((a, b) => b.sort.getTime() - a.sort.getTime()).map((r) => r.row);
  }

  /** The people to pick in "Agent": who makes or takes calls and is still working here. */
  private async agents(scope: Scope): Promise<Array<{ id: string; name: string }>> {
    return this.prisma.staff.findMany({
      where: { status: 'active', role: { in: ['call_agent', 'team_lead', 'manager', 'ceo'] }, ...(scope.ids === null ? {} : { id: { in: [...scope.ids] } }) },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
  }

  private range(q: Record<string, unknown>) {
    const today = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
    const from = single(q.from, 'from') ?? today;
    const to = single(q.to, 'to') ?? today;
    if (!DAY_KEY.test(from) || !DAY_KEY.test(to)) throw new BadRequestException('from and to are dates like 2026-12-22');
    const start = new Date(`${from}T00:00:00+05:30`);
    const end = new Date(new Date(`${to}T00:00:00+05:30`).getTime() + DAY_MS);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) throw new BadRequestException('from and to must be real dates');
    if (end <= start) throw new BadRequestException('"to" is before "from"');
    if ((end.getTime() - start.getTime()) / DAY_MS > MAX_DAYS) throw new BadRequestException(`Pick at most ${MAX_DAYS} days`);
    return { from, to, start, end };
  }

  private moment(value: string | undefined): Date | null {
    if (!value) return null;
    const at = new Date(value);
    if (Number.isNaN(at.getTime())) throw new BadRequestException('Bad "before"');
    return at;
  }
}
