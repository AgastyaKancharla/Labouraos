import type { PrismaService } from '../../../common/prisma/prisma.service';
import { notBannedCaller, notBannedChat } from '../../../common/banned/banned-callers';
import { NOT_BANNED_SEEKER } from '../../../common/banned/not-banned';
import { phoneProofHash } from '../../../common/number-proof/number-proof.service';
import { FREE_TEXT_TEMPLATE } from '../../../common/whatsapp/whatsapp.interface';
import { BALANCE_PAYMENT_TYPE } from '../../../common/money/two-part-fee';
import { FIRST_HIRE_PAYMENT_TYPE } from '../../first-hire/first-hire.rules';
import { decryptDialledNumber } from '../../whatsapp-inbox/dialled-number';
import { NOT_OWNER_ACCOUNT } from '../../staff/owner-account';
import { emptyLists, type AgentCell, type AgentFacts, type AgentItem } from './agents.rules';

/** Reads what each call agent did. `from` / `to` are instants, `to` exclusive; `fromDay` / `lastDay` are the IST day keys. */
export interface AgentsRange {
  from: Date;
  to: Date;
  fromDay: string;
  lastDay: string;
}

/** When the first ring was recorded: days that end before it have no ring numbers. */
export async function ringsSince(prisma: PrismaService): Promise<Date | null> {
  const first = await prisma.agentRing.findFirst({ orderBy: { rangAt: 'asc' }, select: { rangAt: true } });
  return first?.rangAt ?? null;
}

const CONFIRMED = ['succeeded', 'completed'];
const tail = (phone: string | null | undefined) => (phone ?? '').replace(/\D/g, '').slice(-10);
const last4 = (phone: string | null | undefined) => tail(phone).slice(-4) || null;
/** A reply typed by a person: free text, never a link or template message. */
const TYPED_REPLY = { direction: 'out', kind: 'text', status: { not: 'failed' }, OR: [{ templateName: null }, { templateName: FREE_TEXT_TEMPLATE }] };

export async function agentFacts(prisma: PrismaService, range: AgentsRange, since: Date | null): Promise<AgentFacts[]> {
  const inRange = { gte: range.from, lt: range.to };
  const staff = await prisma.staff.findMany({ where: { role: 'call_agent', ...NOT_OWNER_ACCOUNT }, select: { id: true, code: true, name: true, status: true } });
  const ids = staff.map((s) => s.id);
  const facts = new Map<string, AgentFacts>(
    staff.map((s) => [s.id, { staffId: s.id, code: s.code, name: s.name, active: s.status === 'active', pending: s.status === 'pending_invite', off: s.status === 'deactivated', loggedIn: false, callsMade: 0, typedReplies: 0, replyMinutes: [], ringsRecorded: since !== null && since < range.to, lists: emptyLists() }]),
  );
  if (!ids.length) return [];
  const add = (staffId: string | null | undefined, cell: AgentCell, item: AgentItem) => facts.get(staffId ?? '')?.lists[cell].push(item);

  const [notCaller, notChat] = await Promise.all([notBannedCaller(prisma), notBannedChat(prisma)]);
  const [days, tasks, calls, replies, seekers, businesses, seekerPays, businessPays, given, waiting] = await Promise.all([
    prisma.attendanceDay.findMany({
      where: { staffId: { in: ids }, loginAt: { not: null }, date: { gte: new Date(`${range.fromDay}T00:00:00.000Z`), lte: new Date(`${range.lastDay}T00:00:00.000Z`) } },
      select: { staffId: true },
    }),
    // Given to her in these days, and everything still waiting that nobody has tried yet ("old and new").
    prisma.callbackTask.findMany({
      where: { AND: [notCaller, { assignedToStaffId: { in: ids }, OR: [{ assignedAt: inRange }, { status: { not: 'completed' }, firstAttemptAt: null }] }] },
      orderBy: { createdAt: 'asc' },
      select: { assignedToStaffId: true, phone: true, callerName: true, jobSeekerId: true, createdAt: true, firstAttemptAt: true, jobSeeker: { select: { code: true, name: true } } },
    }),
    prisma.callRecord.findMany({
      where: { staffId: { in: ids }, createdAt: inRange, OR: [{ direction: 'outbound' }, { direction: 'inbound', answered: true }] },
      orderBy: { createdAt: 'asc' },
      select: { staffId: true, direction: true, createdAt: true, dialledPhoneLast4: true },
    }),
    prisma.whatsAppMessage.groupBy({ by: ['sentByStaffId'], where: { ...TYPED_REPLY, sentByStaffId: { in: ids }, createdAt: inRange }, _count: { _all: true } }),
    prisma.jobSeeker.findMany({
      where: { ...NOT_BANNED_SEEKER, anonymisedAt: null, registeredByStaffId: { in: ids }, createdAt: inRange },
      orderBy: { createdAt: 'asc' },
      select: { registeredByStaffId: true, code: true, name: true, phone: true, createdAt: true },
    }),
    prisma.business.findMany({
      where: { anonymisedAt: null, leadCreatedByStaffId: { in: ids }, createdAt: inRange },
      orderBy: { createdAt: 'asc' },
      select: { leadCreatedByStaffId: true, code: true, name: true, phone: true, createdAt: true },
    }),
    prisma.payment.findMany({
      where: {
        type: { in: ['activation', BALANCE_PAYMENT_TYPE] },
        status: { in: CONFIRMED },
        amount: { gt: 0 },
        jobSeeker: { is: { ...NOT_BANNED_SEEKER, registeredByStaffId: { in: ids } } },
        OR: [{ confirmedAt: inRange }, { confirmedAt: null, createdAt: inRange }],
      },
      orderBy: { createdAt: 'asc' },
      select: { jobSeekerId: true, confirmedAt: true, createdAt: true, jobSeeker: { select: { registeredByStaffId: true, code: true, name: true, phone: true } } },
    }),
    prisma.payment.findMany({
      where: {
        type: { in: [FIRST_HIRE_PAYMENT_TYPE, 'placement_fee'] },
        status: { in: CONFIRMED },
        amount: { gt: 0 },
        business: { is: { leadCreatedByStaffId: { in: ids } } },
        OR: [{ confirmedAt: inRange }, { confirmedAt: null, createdAt: inRange }],
      },
      orderBy: { createdAt: 'asc' },
      select: { businessId: true, confirmedAt: true, createdAt: true, business: { select: { leadCreatedByStaffId: true, code: true, name: true, phone: true } } },
    }),
    prisma.whatsAppConversation.findMany({
      where: { AND: [notChat, { assignedStaffId: { in: ids }, assignedAt: inRange }] },
      orderBy: { assignedAt: 'asc' },
      select: { id: true, assignedStaffId: true, assignedAt: true, phone: true, profileName: true },
    }),
    prisma.whatsAppConversation.findMany({
      where: { AND: [notChat, { assignedStaffId: { in: ids }, status: 'open', waitingSince: { not: null } }] },
      orderBy: { waitingSince: 'asc' },
      select: { assignedStaffId: true, waitingSince: true, phone: true, profileName: true },
    }),
  ]);

  const rings = await prisma.agentRing.findMany({ where: { staffId: { in: ids }, rangAt: inRange }, orderBy: { rangAt: 'asc' }, select: { staffId: true, rangAt: true, outcome: true } });
  // Owner, 30 Dec 2026: only an Active agent takes calls, so a ring in a meeting or on a break is not a call she missed.
  const away = rings.length
    ? await prisma.attendanceSegment.findMany({
        where: { staffId: { in: ids }, status: { notIn: ['available', 'on_call'] }, startedAt: { lt: range.to }, OR: [{ endedAt: null }, { endedAt: { gt: range.from } }] },
        select: { staffId: true, startedAt: true, endedAt: true },
      })
    : [];
  const wasAway = (staffId: string, at: Date) => away.some((a) => a.staffId === staffId && a.startedAt <= at && (a.endedAt === null || a.endedAt > at));
  for (const r of rings) {
    if (r.outcome !== 'answered' && wasAway(r.staffId, r.rangAt)) continue;
    const item = { code: null, name: null, last4: null, at: r.rangAt.toISOString() };
    add(r.staffId, 'rang', item);
    if (r.outcome === 'missed' || r.outcome === 'rejected') add(r.staffId, 'ring_missed', item);
  }

  for (const d of days) {
    const f = facts.get(d.staffId);
    if (f) f.loggedIn = true;
  }
  for (const c of calls) {
    const f = facts.get(c.staffId ?? '');
    if (!f) continue;
    if (c.direction === 'outbound') f.callsMade += 1;
    else add(c.staffId, 'picked', { code: null, name: null, last4: c.dialledPhoneLast4, at: c.createdAt.toISOString() });
  }
  for (const r of replies) {
    const f = facts.get(r.sentByStaffId ?? '');
    if (f) f.typedReplies = r._count._all;
  }
  for (const s of seekers) add(s.registeredByStaffId, 'job_seekers', { code: s.code, name: s.name, last4: last4(s.phone), at: s.createdAt.toISOString() });
  for (const b of businesses) add(b.leadCreatedByStaffId, 'businesses', { code: b.code, name: b.name, last4: last4(b.phone), at: b.createdAt.toISOString() });

  // People, not payments: the Rs 99 and the Rs 400 of one person count once.
  const counted = new Set<string>();
  for (const p of seekerPays) {
    if (!p.jobSeeker || counted.has(p.jobSeekerId as string)) continue;
    counted.add(p.jobSeekerId as string);
    add(p.jobSeeker.registeredByStaffId, 'pay_job_seekers', { code: p.jobSeeker.code, name: p.jobSeeker.name, last4: last4(p.jobSeeker.phone), at: (p.confirmedAt ?? p.createdAt).toISOString() });
  }
  for (const p of businessPays) {
    if (!p.business || counted.has(p.businessId as string)) continue;
    counted.add(p.businessId as string);
    add(p.business.leadCreatedByStaffId, 'pay_businesses', { code: p.business.code, name: p.business.name, last4: last4(p.business.phone), at: (p.confirmedAt ?? p.createdAt).toISOString() });
  }

  await missedPeople(prisma, tasks, facts);

  const firstReply = new Map<string, Date>();
  if (given.length) {
    const sent = await prisma.whatsAppMessage.findMany({
      where: { ...TYPED_REPLY, conversationId: { in: given.map((g) => g.id) }, sentByStaffId: { in: ids } },
      orderBy: { createdAt: 'asc' },
      select: { conversationId: true, sentByStaffId: true, createdAt: true },
    });
    const assigned = new Map(given.map((g) => [g.id, g]));
    for (const m of sent) {
      const chat = assigned.get(m.conversationId);
      if (chat && m.sentByStaffId === chat.assignedStaffId && m.createdAt >= (chat.assignedAt as Date) && !firstReply.has(m.conversationId)) firstReply.set(m.conversationId, m.createdAt);
    }
  }
  for (const chat of given) {
    const at = chat.assignedAt as Date;
    const item = { code: null, name: chat.profileName, last4: last4(chat.phone), at: at.toISOString() };
    add(chat.assignedStaffId, 'chats_given', item);
    const reply = firstReply.get(chat.id);
    if (reply) {
      add(chat.assignedStaffId, 'replied', item);
      facts.get(chat.assignedStaffId ?? '')?.replyMinutes.push((reply.getTime() - at.getTime()) / 60_000);
    }
  }
  for (const chat of waiting) add(chat.assignedStaffId, 'need_reply', { code: null, name: chat.profileName, last4: last4(chat.phone), at: (chat.waitingSince as Date).toISOString() });

  return [...facts.values()];
}

interface Task {
  assignedToStaffId: string | null;
  phone: string;
  callerName: string | null;
  jobSeekerId: string | null;
  createdAt: Date;
  firstAttemptAt: Date | null;
  jobSeeker: { code: string; name: string } | null;
}

/**
 * Block 1: people (last 10 digits) whose missed calls were given to her. "Picked up" = she (or anyone for her list) tried and an
 * answered call from us to that person exists at or after the first of those rings.
 */
async function missedPeople(prisma: PrismaService, tasks: Task[], facts: Map<string, AgentFacts>): Promise<void> {
  const people = new Map<string, { staffId: string; first: Task; named: Task; called: boolean }>();
  for (const t of tasks) {
    const staffId = t.assignedToStaffId as string;
    const key = `${staffId}|${tail(t.phone) || t.phone}`;
    const person = people.get(key);
    if (!person) people.set(key, { staffId, first: t, named: t, called: t.firstAttemptAt !== null });
    else {
      person.called ||= t.firstAttemptAt !== null;
      if (t.jobSeekerId && !person.named.jobSeekerId) person.named = t;
    }
  }
  const tried = [...people.values()].filter((p) => p.called);
  const reached = tried.length ? await answeredSince(prisma, new Date(Math.min(...tried.map((p) => p.first.createdAt.getTime())))) : null;
  for (const p of people.values()) {
    const f = facts.get(p.staffId);
    if (!f) continue;
    const t = p.named;
    const item: AgentItem = { code: t.jobSeeker?.code ?? null, name: t.jobSeeker?.name ?? t.callerName, last4: last4(t.phone), at: p.first.createdAt.toISOString() };
    f.lists.given.push(item);
    if (!p.called) {
      f.lists.not_called_yet.push(item);
      continue;
    }
    f.lists.called.push(item);
    const answeredAt = Math.max(
      (t.jobSeekerId && reached?.bySubject.get(t.jobSeekerId)) || 0,
      reached?.byHash.get(phoneProofHash(t.phone)) ?? 0,
      reached?.byTail.get(tail(t.phone)) ?? 0,
    );
    f.lists[answeredAt >= p.first.createdAt.getTime() ? 'picked_up' : 'not_picked_up'].push(item);
  }
}

/**
 * The latest answered call from us to each person since `since`, found by the record dialled, by the number's keyed hash and by
 * the number itself (the hash is saved only while number proof is on).
 */
async function answeredSince(prisma: PrismaService, since: Date) {
  const calls = await prisma.callRecord.findMany({
    where: { direction: 'outbound', answered: true, createdAt: { gte: since } },
    select: { createdAt: true, answeredAt: true, subjectType: true, subjectId: true, customerPhoneHash: true, dialledPhoneEncrypted: true },
  });
  const idsOf = (type: string) => [...new Set(calls.filter((c) => c.subjectType === type && c.subjectId).map((c) => c.subjectId as string))];
  const [seekers, businesses] = await Promise.all([
    prisma.jobSeeker.findMany({ where: { id: { in: idsOf('job_seeker') } }, select: { id: true, phone: true } }),
    prisma.business.findMany({ where: { id: { in: idsOf('business') } }, select: { id: true, phone: true } }),
  ]);
  const phoneOf = new Map([...seekers, ...businesses].map((r) => [r.id, r.phone]));
  const bySubject = new Map<string, number>();
  const byHash = new Map<string, number>();
  const byTail = new Map<string, number>();
  const note = (map: Map<string, number>, key: string | null | undefined, at: number) => {
    if (key) map.set(key, Math.max(at, map.get(key) ?? 0));
  };
  for (const c of calls) {
    const at = (c.answeredAt ?? c.createdAt).getTime();
    note(bySubject, c.subjectId, at);
    note(byHash, c.customerPhoneHash, at);
    let dialled: string | null = null;
    if (c.dialledPhoneEncrypted) {
      try {
        dialled = decryptDialledNumber(c.dialledPhoneEncrypted);
      } catch {
        dialled = null; // sealed with a key this server no longer has: the record's own number decides
      }
    }
    note(byTail, tail(dialled ?? phoneOf.get(c.subjectId ?? '')), at);
  }
  return { bySubject, byHash, byTail };
}
