import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';

/** Wednesday 21 April 2027, 11:00 IST. */
const NOW = new Date('2027-04-21T05:30:00.000Z');
const MIN = 60_000;

class MovingClock {
  at = NOW;
  now(): Date {
    return this.at;
  }
}

/** The key names of every object in an answer, to prove no rupee or phone-number field exists on the board. */
function keysOf(value: unknown, into = new Set<string>()): Set<string> {
  if (Array.isArray(value)) value.forEach((v) => keysOf(v, into));
  else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      into.add(k);
      keysOf(v, into);
    }
  }
  return into;
}

describe('Flood board v0 (21 Dec 2026): GET /inbox/board and the oldest-first Waiting filter', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const clock = new MovingClock();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const phones: string[] = [];
  const callIds: string[] = [];
  let n = 0;

  type S = { id: string; role: string; code: string };
  let ceo: S;
  let manager: S;
  let otherManager: S;
  let tl: S;
  let otherTl: S;
  let agentA: S;
  let agentB: S;
  let otherAgent: S;
  let agent: S;

  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  const api = () => request(app.getHttpServer());
  const digits = () => `78${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;

  async function makeStaff(role: string, boss?: S): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `FB-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`,
        name: `Board ${role} ${i}`,
        email: `fb-${role}-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Board-Password-1', 4),
        role,
        status: 'active',
        teamLeadId: boss && (role === 'call_agent' || role === 'field_agent') ? boss.id : null,
        reportsToId: boss?.id ?? null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }

  /** An open chat. `waitMin` = minutes it has waited (null: answered, not waiting). */
  async function chat(ten: string, holder: S | null, waitMin: number | null) {
    phones.push(`+91${ten}`);
    return prisma.whatsAppConversation.create({
      data: {
        phone: `+91${ten}`,
        status: 'open',
        assignedStaffId: holder?.id ?? null,
        waitingSince: waitMin === null ? null : new Date(NOW.getTime() - waitMin * MIN),
        lastMessageAt: new Date(NOW.getTime() - (waitMin ?? 1) * MIN),
      },
    });
  }

  /** One missed call (ring). */
  async function ring(ten: string, holder: S | null, agoMin: number, status = holder ? 'assigned' : 'pending') {
    const callId = `fb-${stamp}-${(n += 1)}`;
    callIds.push(callId);
    return prisma.callbackTask.create({
      data: {
        callId,
        phone: ten,
        status,
        assignedToStaffId: holder?.id ?? null,
        createdAt: new Date(NOW.getTime() - agoMin * MIN),
        completedAt: status === 'completed' ? NOW : null,
      },
    });
  }

  const ids = { bothPhone: '', answeredPhone: '' };
  /** What each viewer's board showed before the fixture: other suites leave their own waiting chats and missed calls in the shared database. */
  const base: Record<string, any> = {}; // eslint-disable-line @typescript-eslint/no-explicit-any
  const board = async (s: S) => (await api().get('/inbox/board').set('Authorization', bearer(s)).expect(200)).body;
  const advance = () => (clock.at = new Date(clock.at.getTime() + 31_000));

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WhatsAppInboxClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await makeStaff('ceo');
    manager = await makeStaff('manager', ceo);
    otherManager = await makeStaff('manager', ceo);
    tl = await makeStaff('team_lead', manager);
    otherTl = await makeStaff('team_lead', otherManager);
    agentA = await makeStaff('call_agent', tl);
    agentB = await makeStaff('call_agent', tl);
    otherAgent = await makeStaff('call_agent', otherTl);
    agent = agentA;
    base.tl = await board(tl);
    base.manager = await board(manager);
    base.otherManager = await board(otherManager);
    base.ceo = await board(ceo);
    advance();

    // Chats: A holds two waiting (60 and 120 minutes) and one answered; B one waiting; nobody one waiting; the other team's agent one waiting.
    ids.bothPhone = digits();
    await chat(ids.bothPhone, agentA, 120);
    await chat(digits(), agentA, 60);
    await chat(digits(), agentA, null);
    await chat(digits(), agentB, 30);
    await chat(digits(), null, 10);
    await chat(digits(), otherAgent, 200);

    // Missed calls: the first number also has a waiting chat (both lists); A holds it with two rings.
    await ring(ids.bothPhone, agentA, 150);
    await ring(ids.bothPhone, agentA, 90);
    // Nobody holds this one; it never got a chat.
    await ring(digits(), null, 45);
    // Held by B.
    await ring(digits(), agentB, 20);
    // Answered in chat: an agent reply went out after the call (a chat that is not waiting).
    ids.answeredPhone = digits();
    const answeredChat = await chat(ids.answeredPhone, agentA, null);
    await prisma.whatsAppMessage.create({
      data: { conversationId: answeredChat.id, direction: 'out', kind: 'text', body: 'Hello', status: 'delivered', sentByStaffId: agentA.id, createdAt: new Date(NOW.getTime() - 5 * MIN) },
    });
    await ring(ids.answeredPhone, agentA, 70);
    // The other team's agent holds one; a called-back one counts nowhere.
    await ring(digits(), otherAgent, 300);
    await ring(digits(), agentA, 400, 'completed');
  }, 120000);

  afterAll(async () => {
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    await prisma.callbackTask.deleteMany({ where: { callId: { in: callIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('the Team Lead sees the team and the pile only: counts equal the chat list and the missed-call list', async () => {
    const b = await board(tl);
    // Chats: A 2 waiting + B 1 + the unassigned 1 (the other team's chat is not theirs).
    expect(b.chats.waiting - base.tl.chats.waiting).toBe(4);
    expect(b.chats.unassigned - base.tl.chats.unassigned).toBe(1);
    expect(b.chats.oldestWaitMinutes).toBeGreaterThanOrEqual(120);
    // Missed calls: both-number (A), unassigned, B's, the answered-in-chat one (A) = 4 people; 5 rings; the other team's is hidden.
    const d = (now: number, was: number) => now - was;
    expect(d(b.missedCalls.peopleWaiting, base.tl.missedCalls.peopleWaiting)).toBe(4);
    expect(d(b.missedCalls.rings, base.tl.missedCalls.rings)).toBe(5);
    expect(d(b.missedCalls.answeredByChat, base.tl.missedCalls.answeredByChat)).toBe(1);
    expect(d(b.missedCalls.neverCalledBack, base.tl.missedCalls.neverCalledBack)).toBe(3);
    expect(d(b.missedCalls.unassigned, base.tl.missedCalls.unassigned)).toBe(1);
    expect(b.missedCalls.oldestWaitMinutes).toBeGreaterThanOrEqual(150);
    expect(d(b.inBothLists, base.tl.inBothLists)).toBe(1);
    expect(d(b.unassigned, base.tl.unassigned)).toBe(2);

    // The same numbers as the lists the Team Lead already has.
    const chats = await api().get('/whatsapp/conversations?status=open&filter=waiting&limit=100').set('Authorization', bearer(tl)).expect(200);
    expect(chats.body.rows).toHaveLength(b.chats.waiting);
    const missed = await api().get('/telephony/missed-calls').set('Authorization', bearer(tl)).expect(200);
    expect(missed.body.counts.nobody + missed.body.counts.with_agent).toBe(b.missedCalls.peopleWaiting);
    expect(missed.body.rings.nobody + missed.body.rings.with_agent).toBe(b.missedCalls.rings);

    // Who holds how many: A 4 open chats + 2 missed people (both-number, answered-in-chat) = 6; B 1 + 1 = 2. The other team's agent is not listed.
    const a = b.agents.find((x: { id: string }) => x.id === agentA.id);
    const bb = b.agents.find((x: { id: string }) => x.id === agentB.id);
    expect(a).toMatchObject({ chatsWaiting: 2, missedCallsWaiting: 2, holds: 6, overCap: false });
    expect(bb).toMatchObject({ chatsWaiting: 1, missedCallsWaiting: 1, holds: 2 });
    expect(b.agents.some((x: { id: string }) => x.id === otherAgent.id)).toBe(false);
    expect(b.agents[0].id).toBe(agentA.id);
  });

  it('the Manager sees his tree and the CEO sees everyone', async () => {
    advance();
    const m = await board(manager);
    expect(m.chats.waiting - base.manager.chats.waiting).toBe(4);
    expect(m.missedCalls.peopleWaiting - base.manager.missedCalls.peopleWaiting).toBe(4);
    const other = await board(otherManager);
    expect(other.chats.waiting - base.otherManager.chats.waiting).toBe(1 + 1); // the other team's chat and the unassigned one
    expect(other.missedCalls.peopleWaiting - base.otherManager.missedCalls.peopleWaiting).toBe(2); // theirs and the unassigned one
    const c = await board(ceo);
    expect(c.chats.waiting - base.ceo.chats.waiting).toBe(5);
    expect(c.chats.oldestWaitMinutes).toBeGreaterThanOrEqual(200);
    expect(c.missedCalls.peopleWaiting - base.ceo.missedCalls.peopleWaiting).toBe(5);
    expect(c.agents.some((x: { id: string }) => x.id === otherAgent.id)).toBe(true);
  });

  it('has counts only: no rupee, no phone number and no customer name anywhere in the answer', async () => {
    const b = await board(ceo);
    const keys = [...keysOf(b)];
    expect(keys.filter((k) => /rupee|paise|amount|price|fee|salary|payment|money|phone|mobile|whatsapp|number|name$/i.test(k) && k !== 'name')).toEqual([]);
    const text = JSON.stringify(b);
    expect(text).not.toMatch(/₹|\+91|\b[6-9]\d{9}\b/);
  });

  it('is cached for 30 seconds per viewer and refreshes after', async () => {
    advance();
    const before = await board(tl);
    await chat(digits(), null, 5);
    expect((await board(tl)).chats.waiting).toBe(before.chats.waiting); // cached
    advance();
    expect((await board(tl)).chats.waiting).toBe(before.chats.waiting + 1);
  });

  it('is only for the Team Lead, Manager and CEO', async () => {
    await api().get('/inbox/board').set('Authorization', bearer(agent)).expect(403);
    await api().get('/inbox/board').expect(401);
  });

  it('the Waiting filter lists the longest-waiting chat first and pages in that order', async () => {
    const first = await api().get('/whatsapp/conversations?status=open&filter=waiting&limit=2').set('Authorization', bearer(tl)).expect(200);
    const rowsOf = (body: { rows?: unknown[] }) => body.rows as Array<{ waitingSince: string }>;
    const rows = rowsOf(first.body);
    expect(rows).toHaveLength(2);
    const since = rows.map((r) => r.waitingSince);
    expect([...since].sort()).toEqual(since);
    expect(first.body.nextCursor).toBeTruthy();
    const second = await api().get(`/whatsapp/conversations?status=open&filter=waiting&limit=2&cursor=${first.body.nextCursor}`).set('Authorization', bearer(tl)).expect(200);
    const next = rowsOf(second.body).map((r) => r.waitingSince);
    expect(next[0]! >= since[1]!).toBe(true);
    const all = await api().get('/whatsapp/conversations?status=open&filter=waiting&limit=100').set('Authorization', bearer(tl)).expect(200);
    const sorted = rowsOf(all.body).map((r) => r.waitingSince);
    expect([...sorted].sort()).toEqual(sorted);
  });

  it('the missed-call list puts the newest call first, with or without a date filter (owner, 24 Dec 2026)', async () => {
    const newestFirst = (xs: string[]) => [...xs].sort().reverse();
    const plain = await api().get('/telephony/missed-calls').set('Authorization', bearer(tl)).expect(200);
    const lasts = plain.body.rows.map((r: { lastCalledAt: string }) => r.lastCalledAt);
    expect(newestFirst(lasts)).toEqual(lasts);
    const day = '2027-04-21';
    const filtered = await api().get(`/telephony/missed-calls?status=waiting&from=${day}&to=${day}`).set('Authorization', bearer(tl)).expect(200);
    const f = filtered.body.rows.map((r: { lastCalledAt: string }) => r.lastCalledAt);
    expect(newestFirst(f)).toEqual(f);
  });
});
