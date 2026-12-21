import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../../app.module';
import { PrismaService } from '../../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../../common/runtime-switch/runtime-switch.service';
import { WHATSAPP_PROVIDER } from '../../../common/whatsapp/whatsapp.interface';
import { MockWhatsAppProvider } from '../../../common/whatsapp/mock-whatsapp.provider';
import { AttendanceClock } from '../../attendance/attendance-clock';
import { ContactOutcomeClock } from '../../contact-outcome/contact-outcome.clock';
import { WhatsAppInboxClock } from '../../whatsapp-inbox/whatsapp-inbox.clock';
import { WhatsAppInboxService } from '../../whatsapp-inbox/whatsapp-inbox.service';
import { MissedCallAssigner } from '../../telephony/missed-call-assigner.service';
import { InboundCallRouter } from '../../telephony/inbound-call-router.service';
import { InboxProjectorService } from '../inbox-projector.service';
import { InboxAssignService } from './inbox-assign.service';

/** Tuesday 14 Sep 2027: a date no other suite opens attendance days on. 11:00 IST; shifts 09:30 to 18:30. */
const DAY = new Date('2027-09-14T00:00:00.000Z');
const AT_1100 = new Date('2027-09-14T05:30:00.000Z');
const AT_1900 = new Date('2027-09-14T13:30:00.000Z');
const MIN = 60_000;

class FrozenClock {
  at = AT_1100;
  now(): Date {
    return this.at;
  }
}

/** The one hand-out engine (inbox_assign): cap, order, queues, sticky return, and nothing changes while the switch is off. */
describe('One hand-out engine (behind inbox_assign)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let inbox: WhatsAppInboxService;
  let missed: MissedCallAssigner;
  let router: InboundCallRouter;
  let projector: InboxProjectorService;
  let engine: InboxAssignService;
  let switches: RuntimeSwitchService;
  const clock = new FrozenClock();
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  type S = { id: string; role: string; code: string };
  const bearer = (s: S) => `Bearer ${jwt.sign({ sub: s.id, role: s.role, code: s.code, email: null })}`;
  let tl: S;
  let a1: S;
  let a2: S;
  let chatsOnly: S;
  let callsOnly: S;
  let outbound: S;

  async function makeStaff(role: string, workQueue = 'calls_and_chats', boss?: S): Promise<S> {
    const i = staffIds.length;
    const s = await prisma.staff.create({
      data: {
        code: `IA-${role.slice(0, 3).toUpperCase()}-${stamp}-${i}`, name: `Assign ${role} ${i}`, email: `ia-${stamp}-${i}@laboura.local`,
        passwordHash: await bcrypt.hash('Assign-Password-1', 4), role, status: 'active', workQueue,
        teamLeadId: boss && role === 'call_agent' ? boss.id : null, reportsToId: boss?.id ?? null,
        shiftStart: role === 'call_agent' ? '09:30' : null, shiftEnd: role === 'call_agent' ? '18:30' : null,
      },
    });
    staffIds.push(s.id);
    return { id: s.id, role: s.role, code: s.code };
  }
  const login = (s: S) => prisma.attendanceDay.create({ data: { staffId: s.id, date: DAY, loginAt: new Date('2027-09-14T04:00:00.000Z'), dayType: 'open' } });
  const logoutAll = () => prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
  const setSwitch = async (key: string, value: string) => {
    await prisma.runtimeSwitch.upsert({ where: { key }, create: { key, value }, update: { value } });
    (switches as unknown as { cache: Map<string, unknown> }).cache.clear();
  };
  const digitsOf = (phone: string) => phone.slice(3);

  async function chat(over: { band?: 50 | 60 | 80; waitingMinutes?: number; assignedStaffId?: string | null; assignmentReason?: string | null } = {}) {
    const phone = `+919${stamp.slice(-5)}${String((n += 1)).padStart(4, '0')}`;
    phones.push(phone);
    const at = new Date(clock.now().getTime() - (over.waitingMinutes ?? 10) * MIN);
    const bot = over.band === 80 ? { botStep: 'call_me', botAnswers: { ended: 'call_me' } } : over.band === 60 ? { botStep: 'done' } : {};
    return prisma.whatsAppConversation.create({
      data: {
        phone, status: 'open', openedAt: at, lastInboundAt: at, lastMessageAt: at, waitingSince: at,
        assignedStaffId: over.assignedStaffId ?? null, assignedAt: over.assignedStaffId ? at : null, assignmentReason: over.assignmentReason ?? null,
        ...bot,
      },
    });
  }
  async function missedCall(minutes = 10) {
    const phone = `+919${stamp.slice(-5)}${String((n += 1)).padStart(4, '0')}`;
    phones.push(phone);
    return prisma.callbackTask.create({ data: { callId: `ia-${stamp}-${n}`, phone, status: 'pending', createdAt: new Date(clock.now().getTime() - minutes * MIN) } });
  }
  const project = () => projector.projectMany(phones.map(digitsOf), clock.now());
  const itemOf = (phone: string) => prisma.inboxItem.findUniqueOrThrow({ where: { phone: digitsOf(phone) } });
  const chatOf = (id: string) => prisma.whatsAppConversation.findUniqueOrThrow({ where: { id } });

  async function wipe() {
    const convs = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones } }, select: { id: true } });
    await prisma.whatsAppMessage.deleteMany({ where: { conversationId: { in: convs.map((c) => c.id) } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convs.map((c) => c.id) } } });
    await prisma.callbackTask.deleteMany({ where: { phone: { in: phones } } });
    await prisma.inboxItem.deleteMany({ where: { phone: { in: phones.map(digitsOf) } } });
    phones.length = 0;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(WHATSAPP_PROVIDER)
      .useValue(new MockWhatsAppProvider())
      .overrideProvider(WhatsAppInboxClock)
      .useValue(clock)
      .overrideProvider(AttendanceClock)
      .useValue(clock)
      .overrideProvider(ContactOutcomeClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    inbox = app.get(WhatsAppInboxService);
    missed = app.get(MissedCallAssigner);
    router = app.get(InboundCallRouter);
    projector = app.get(InboxProjectorService);
    engine = app.get(InboxAssignService);
    switches = app.get(RuntimeSwitchService);
    tl = await makeStaff('team_lead');
    a1 = await makeStaff('call_agent', 'calls_and_chats', tl);
    a2 = await makeStaff('call_agent', 'calls_and_chats', tl);
    chatsOnly = await makeStaff('call_agent', 'chats', tl);
    callsOnly = await makeStaff('call_agent', 'calls', tl);
    outbound = await makeStaff('call_agent', 'outbound', tl);
  }, 120000);

  beforeEach(async () => {
    clock.at = AT_1100;
    await setSwitch('inbox_items', 'shadow');
    await setSwitch('inbox_assign', 'on');
  });

  afterEach(async () => {
    await wipe();
    await logoutAll();
  });

  afterAll(async () => {
    await prisma.runtimeSwitch.deleteMany({ where: { key: { in: ['inbox_items', 'inbox_assign'] } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { actorId: 'system', entityCode: { startsWith: 'inbox-assign-2027-09-14' } }] } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('switch OFF: the engine gives nothing and the old hand-out works exactly as before (fair share, in turn)', async () => {
    await setSwitch('inbox_assign', 'off');
    await login(a1);
    await login(a2);
    const c1 = await chat();
    const c2 = await chat();
    const t1 = await missedCall();
    await project();
    expect(await engine.handOut(clock.now())).toEqual({ ran: false, given: 0 });
    await inbox.sweep(clock.now());
    const given = [(await chatOf(c1.id)), (await chatOf(c2.id))];
    expect(given.every((c) => c.assignmentReason === 'fair_share')).toBe(true);
    expect(new Set(given.map((c) => c.assignedStaffId))).toEqual(new Set([a1.id, a2.id]));
    expect(await missed.assignWaiting(clock.now())).toBeGreaterThanOrEqual(1);
    expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: t1.id } })).assignmentReason).toMatch(/^(in_turn|morning_share|own_agent|same_caller)$/);
  });

  it('inbox_assign on but the inbox table not filled (inbox_items off): the old way still hands out, nobody is left without work', async () => {
    await setSwitch('inbox_items', 'off');
    await login(a1);
    const c1 = await chat();
    await inbox.sweep(clock.now());
    expect((await chatOf(c1.id)).assignmentReason).toBe('fair_share');
    expect(await engine.handOut(clock.now())).toEqual({ ran: false, given: 0 });
  });

  it('switch ON: the old engines hand out nothing new (chats, missed calls, morning share, unnamed live call)', async () => {
    await login(a1);
    await login(a2);
    const c1 = await chat();
    const t1 = await missedCall();
    await inbox.sweep(clock.now());
    expect((await chatOf(c1.id)).assignedStaffId).toBeNull();
    expect(await missed.assignWaiting(clock.now())).toBe(0);
    expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: t1.id } })).assignedToStaffId).toBeNull();
    // Live ringing: the agent the calling company names stays; nobody else is picked, so an unanswered call waits in the pile.
    expect(await router.pickAgent({}, null, '')).toBeNull();
    // No "closed office" auto reply while agents are working (the chat only waits for the engine).
    expect(await prisma.whatsAppMessage.count({ where: { conversationId: c1.id, kind: 'auto' } })).toBe(0);
  });

  it('40 people, 2 agents: 15 each in priority order, 10 wait; answering one pulls the next; mirror columns and audit rows are written', async () => {
    await login(a1);
    await login(a2);
    const asked: string[] = [];
    const done: string[] = [];
    const plain: Array<{ id: string; phone: string; minutes: number }> = [];
    for (let i = 0; i < 10; i += 1) asked.push((await chat({ band: 80, waitingMinutes: 5 + i })).phone);
    for (let i = 0; i < 10; i += 1) done.push((await chat({ band: 60, waitingMinutes: 5 + i })).phone);
    for (let i = 0; i < 20; i += 1) {
      const minutes = 20 + i; // older = bigger
      const c = await chat({ band: 50, waitingMinutes: minutes });
      plain.push({ id: c.id, phone: c.phone, minutes });
    }
    await project();
    const result = await engine.handOut(clock.now());
    expect(result).toEqual({ ran: true, given: 30 });
    const held = await prisma.whatsAppConversation.groupBy({ by: ['assignedStaffId'], where: { phone: { in: phones }, assignedStaffId: { not: null } }, _count: { _all: true } });
    expect(held.map((h) => h._count._all).sort()).toEqual([15, 15]);
    // The 30 given are the 10 asked-for-a-call, the 10 bot-finished and the 10 longest-waiting plain ones.
    const givenPhones = (await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones }, assignedStaffId: { not: null } }, select: { phone: true } })).map((c) => c.phone);
    const oldestPlain = [...plain].sort((x, y) => y.minutes - x.minutes).slice(0, 10).map((p) => p.phone);
    expect(new Set(givenPhones)).toEqual(new Set([...asked, ...done, ...oldestPlain]));
    const waiting = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones }, assignedStaffId: null }, select: { phone: true } });
    expect(waiting).toHaveLength(10);
    // Mirror column, reason, live audit.
    const one = await prisma.whatsAppConversation.findFirstOrThrow({ where: { phone: asked[0] } });
    expect(one.assignmentReason).toBe('inbox_assign');
    expect(await itemOf(asked[0])).toMatchObject({ ownerStaffId: one.assignedStaffId, ownerReason: 'inbox_assign', priority: 80 });
    expect(await prisma.auditLog.count({ where: { actorId: 'system', action: 'whatsapp.conversation_assigned', entityCode: one.id } })).toBe(1);
    // Everybody is full: another tick gives nothing.
    expect(await engine.handOut(clock.now())).toEqual({ ran: true, given: 0 });
    // A1 answers one: the chat leaves his to-do, the next in the pile comes to him.
    const mine = await prisma.whatsAppConversation.findFirstOrThrow({ where: { phone: { in: phones }, assignedStaffId: a1.id } });
    await prisma.whatsAppMessage.create({ data: { conversationId: mine.id, direction: 'out', kind: 'text', body: 'Hello', status: 'sent', sentByStaffId: a1.id, createdAt: clock.now() } });
    await prisma.whatsAppConversation.update({ where: { id: mine.id }, data: { waitingSince: null, lastOutboundAt: clock.now() } });
    await projector.project(digitsOf(mine.phone));
    expect(await engine.handOut(clock.now())).toEqual({ ran: true, given: 1 });
    const next = await prisma.whatsAppConversation.findMany({ where: { phone: { in: phones }, assignedStaffId: a1.id, assignmentReason: 'inbox_assign' } });
    // The answered chat stays with him (done, not to-do); his to-do is back at the cap of 15, not above it.
    expect(next).toHaveLength(16);
    expect(await prisma.inboxItem.count({ where: { ownerStaffId: a1.id, ownerReason: 'inbox_assign', state: { in: ['new', 'waiting_us', 'tried', 'call_back'] } } })).toBe(15);
  }, 120000);

  it('queues: a missed call goes to Calls, a chat to Chats, Outbound gets nothing; Calls and chats takes both, call first', async () => {
    await login(chatsOnly);
    await login(callsOnly);
    await login(outbound);
    const c = await chat();
    const t = await missedCall();
    await project();
    expect((await engine.handOut(clock.now())).given).toBe(2);
    expect((await chatOf(c.id)).assignedStaffId).toBe(chatsOnly.id);
    expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: t.id } })).assignedToStaffId).toBe(callsOnly.id);
    expect(await prisma.whatsAppConversation.count({ where: { assignedStaffId: outbound.id } })).toBe(0);
    expect(await prisma.callbackTask.count({ where: { assignedToStaffId: outbound.id } })).toBe(0);
    expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: t.id } })).assignmentReason).toBe('inbox_assign');
    expect(await prisma.auditLog.count({ where: { actorId: 'system', action: 'missed_call.handed_out', entityCode: { startsWith: 'inbox-assign-2027-09-14' } } })).toBeGreaterThanOrEqual(1);
    expect(await itemOf(t.phone)).toMatchObject({ ownerStaffId: callsOnly.id, ownerReason: 'inbox_assign' });
    // A Calls and chats agent working alone takes both, the call first (cap 1 would show the order; here both fit).
    await logoutAll();
    await wipe();
    await login(a1);
    const c2 = await chat({ waitingMinutes: 100 });
    const t2 = await missedCall(5);
    await project();
    expect((await engine.handOut(clock.now())).given).toBe(2);
    expect((await chatOf(c2.id)).assignedStaffId).toBe(a1.id);
    expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: t2.id } })).assignedToStaffId).toBe(a1.id);
  });

  it('only Outbound people working: everything waits', async () => {
    await login(outbound);
    const c = await chat();
    const t = await missedCall();
    await project();
    expect(await engine.handOut(clock.now())).toEqual({ ran: true, given: 0 });
    expect((await chatOf(c.id)).assignedStaffId).toBeNull();
    expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: t.id } })).assignedToStaffId).toBeNull();
  });

  it('nobody working: everything waits', async () => {
    const c = await chat();
    await project();
    expect(await engine.handOut(clock.now())).toEqual({ ran: true, given: 0 });
    expect((await chatOf(c.id)).assignedStaffId).toBeNull();
  });

  it('sticky return: the person goes back to the agent who last wrote to him, not to the one with fewer', async () => {
    await login(a1);
    await login(a2);
    // A2 already holds one (so A1 holds fewer), and A2 spoke to this person yesterday.
    const own = await chat({ assignedStaffId: a2.id, assignmentReason: 'inbox_assign' });
    const back = await chat({ waitingMinutes: 30 });
    await prisma.whatsAppMessage.create({ data: { conversationId: back.id, direction: 'out', kind: 'text', body: 'Hi', status: 'sent', sentByStaffId: a2.id, createdAt: new Date(clock.now().getTime() - 24 * 60 * MIN) } });
    await project();
    expect(await itemOf(own.phone)).toMatchObject({ ownerStaffId: a2.id });
    expect((await engine.handOut(clock.now())).given).toBe(1);
    expect((await chatOf(back.id)).assignedStaffId).toBe(a2.id);
  });

  it('the shift ends with the chat and the missed call untouched: both return to the pile; ones he answered stay', async () => {
    await login(a1);
    const c = await chat();
    const answered = await chat();
    const t = await missedCall();
    await project();
    expect((await engine.handOut(clock.now())).given).toBe(3);
    await prisma.whatsAppMessage.create({ data: { conversationId: answered.id, direction: 'out', kind: 'text', body: 'Hello', status: 'sent', sentByStaffId: a1.id, createdAt: new Date(clock.now().getTime() + MIN) } });
    clock.at = AT_1900;
    await inbox.sweep(clock.now());
    expect(await missed.returnFromOffShift(clock.now())).toBe(1);
    expect((await chatOf(c.id)).assignedStaffId).toBeNull();
    expect((await chatOf(answered.id)).assignedStaffId).toBe(a1.id);
    const task = await prisma.callbackTask.findUniqueOrThrow({ where: { id: t.id } });
    expect(task).toMatchObject({ assignedToStaffId: null, status: 'pending' });
    await project();
    expect(await itemOf(c.phone)).toMatchObject({ ownerStaffId: null });
    // After hours the engine gives nothing (nobody is working).
    expect((await engine.handOut(clock.now())).given).toBe(0);
  });

  it('a deactivated agent: his untouched chat and missed call return to the pile', async () => {
    await login(a1);
    await login(a2);
    const c = await chat();
    const t = await missedCall();
    await project();
    await engine.handOut(clock.now());
    const holder = (await chatOf(c.id)).assignedStaffId as string;
    expect(holder).toBeTruthy();
    const whoHasCall = (await prisma.callbackTask.findUniqueOrThrow({ where: { id: t.id } })).assignedToStaffId as string;
    await prisma.staff.updateMany({ where: { id: { in: [holder, whoHasCall] } }, data: { status: 'inactive' } });
    try {
      await inbox.sweep(clock.now());
      await missed.returnFromOffShift(clock.now());
      expect((await chatOf(c.id)).assignedStaffId).toBeNull();
      expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: t.id } })).assignedToStaffId).toBeNull();
      await project();
      expect(await itemOf(c.phone)).toMatchObject({ ownerStaffId: null });
    } finally {
      await prisma.staff.updateMany({ where: { id: { in: [holder, whoHasCall] } }, data: { status: 'active' } });
    }
  });

  it('only a Team Lead, Manager or the CEO may take a lead from an agent; another agent may not', async () => {
    await login(a1);
    await login(a2);
    const c = await chat();
    await project();
    await engine.handOut(clock.now());
    const holderId = (await chatOf(c.id)).assignedStaffId as string;
    const other = holderId === a1.id ? a2 : a1;
    await request(app.getHttpServer()).post(`/whatsapp/conversations/${c.id}/take`).set('Authorization', bearer(other)).send({}).expect(404);
    expect((await chatOf(c.id)).assignedStaffId).toBe(holderId);
    await request(app.getHttpServer()).post(`/whatsapp/conversations/${c.id}/assign`).set('Authorization', bearer(other)).send({ staffId: other.id }).expect(403);
    await request(app.getHttpServer()).post(`/whatsapp/conversations/${c.id}/assign`).set('Authorization', bearer(tl)).send({ staffId: other.id }).expect(200);
    expect(await chatOf(c.id)).toMatchObject({ assignedStaffId: other.id, assignmentReason: 'manual' });
  });
});
