import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { LiveEventsService } from '../../common/live/live-events.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { CallClock } from '../call/call-clock';
import { openAvailableDay } from '../../test-support/available-day';
import { MissedCallAssigner } from '../telephony/missed-call-assigner.service';
import { InboundCallRouter } from '../telephony/inbound-call-router.service';
import { LeadAgent, pickLeadAgent } from '../whatsapp-inbox/lead-assignment';
import { statusForQueue } from '../call/work-queue-presence';
import { WORK_QUEUES, isWorkQueue, queueOf, takesChats, takesInboundCalls } from './work-queue';

jest.setTimeout(180000);

/** 11:30 IST on Wednesday 11 Nov 2026: inside the 09:30 shift. */
const NOW = new Date('2026-11-11T06:00:00.000Z');
const MIN = 60_000;

describe('Work queue helpers (owner decision 21 Dec 2026)', () => {
  it('knows four queues, and an unknown value counts as Calls and chats', () => {
    expect([...WORK_QUEUES]).toEqual(['chats', 'calls', 'calls_and_chats', 'outbound']);
    expect(isWorkQueue('calls')).toBe(true);
    expect(isWorkQueue('email')).toBe(false);
    expect(queueOf(undefined)).toBe('calls_and_chats');
    expect(queueOf('nonsense')).toBe('calls_and_chats');
  });

  it('who takes what', () => {
    expect(WORK_QUEUES.filter((q) => takesChats(q))).toEqual(['chats', 'calls_and_chats']);
    expect(WORK_QUEUES.filter((q) => takesInboundCalls(q))).toEqual(['calls', 'calls_and_chats']);
    expect(takesChats(undefined)).toBe(true);
    expect(takesInboundCalls(undefined)).toBe(true);
  });

  it('TeleCMI is touched only when the setting is on, only for `online`, and only for a queue that takes no calls', () => {
    delete process.env.WORK_QUEUE_TELECMI_ENFORCE;
    expect(statusForQueue('online', 'call_agent', 'chats')).toBe('online');
    process.env.WORK_QUEUE_TELECMI_ENFORCE = 'true';
    try {
      expect(statusForQueue('online', 'call_agent', 'chats')).toBe('break');
      expect(statusForQueue('online', 'call_agent', 'outbound')).toBe('break');
      expect(statusForQueue('online', 'call_agent', 'calls')).toBe('online');
      expect(statusForQueue('online', 'call_agent', 'calls_and_chats')).toBe('online');
      expect(statusForQueue('offline', 'call_agent', 'chats')).toBe('offline');
      expect(statusForQueue('break', 'call_agent', 'chats')).toBe('break');
      expect(statusForQueue('online', 'team_lead', 'chats')).toBe('online');
    } finally {
      delete process.env.WORK_QUEUE_TELECMI_ENFORCE;
    }
  });
});

describe('WhatsApp chat pick by queue', () => {
  const agent = (id: string, workQueue: string | undefined, extra: Partial<LeadAgent> = {}): LeadAgent => ({ id, code: id, teamLeadId: null, onShift: true, openItems: 0, lastAssignedAt: null, workQueue, ...extra });

  it('everyone on the default queue: same result as before (own agent keeps it)', () => {
    expect(pickLeadAgent([agent('a', undefined), agent('b', 'calls_and_chats')], ['b'])).toEqual({ staffId: 'b', reason: 'own_agent' });
  });

  it('Calls and Outbound people are never given a chat, not even their own contact: the next Chats person gets it', () => {
    const agents = [agent('a', 'calls'), agent('b', 'outbound'), agent('c', 'chats')];
    expect(pickLeadAgent(agents, ['a'])).toEqual({ staffId: 'c', reason: 'fair_share' });
    expect(pickLeadAgent(agents, ['b'])).toEqual({ staffId: 'c', reason: 'fair_share' });
  });

  it('nobody in a chat-taking queue: the chat waits', () => {
    expect(pickLeadAgent([agent('a', 'calls'), agent('b', 'outbound')], ['a'])).toBeNull();
    expect(pickLeadAgent([agent('a', 'chats', { onShift: false })], [])).toBeNull();
  });

  it('a partner lead (a phone call) goes to a calls-taking queue, never to a Chats-only person', () => {
    const agents = [agent('a', 'chats'), agent('b', 'calls')];
    expect(pickLeadAgent(agents, ['a'], { queue: 'calls' })).toEqual({ staffId: 'b', reason: 'fair_share' });
    expect(pickLeadAgent([agent('a', 'chats')], [], { queue: 'calls' })).toBeNull();
  });
});

describe('Work queues: PUT/GET, routing, return to pile', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let live: LiveEventsService;
  const clock = { at: NOW, now: () => clock.at };
  const stamp = `${Date.now()}`;
  const ids: string[] = [];
  const phones: string[] = [];
  let n = 0;

  async function make(role: string, extra: { reportsToId?: string; teamLeadId?: string } = {}) {
    n += 1;
    const row = await prisma.staff.create({
      data: {
        code: `WQ-${role.slice(0, 2).toUpperCase()}-${stamp}-${n}`,
        name: `Queue test ${role} ${n}`,
        email: `wq-${role}-${stamp}-${n}@laboura.local`,
        passwordHash: 'hash',
        role,
        status: 'active',
        city: 'Bengaluru',
        reportsToId: extra.reportsToId ?? null,
        teamLeadId: extra.teamLeadId ?? null,
      },
    });
    ids.push(row.id);
    return row;
  }

  const token = (s: { id: string; role: string; code: string; email: string | null }) =>
    jwt.sign({ sub: s.id, email: s.email, role: s.role, code: s.code, teamLeadId: null });
  const put = (path: string, who: Parameters<typeof token>[0], body: unknown) =>
    request(app.getHttpServer()).put(path).set('Authorization', `Bearer ${token(who)}`).send(body as object);
  const get = (path: string, who: Parameters<typeof token>[0]) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(who)}`);
  const queueOfRow = async (id: string) => (await prisma.staff.findUniqueOrThrow({ where: { id } })).workQueue;

  let ceo: Awaited<ReturnType<typeof make>>;
  let manager: Awaited<ReturnType<typeof make>>;
  let otherManager: Awaited<ReturnType<typeof make>>;
  let lead: Awaited<ReturnType<typeof make>>;
  let otherLead: Awaited<ReturnType<typeof make>>;
  let hr: Awaited<ReturnType<typeof make>>;
  let agentA: Awaited<ReturnType<typeof make>>;
  let agentB: Awaited<ReturnType<typeof make>>;
  let outsider: Awaited<ReturnType<typeof make>>;

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AttendanceClock)
      .useValue(clock)
      .overrideProvider(CallClock)
      .useValue(clock)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    live = app.get(LiveEventsService);
    ceo = await make('ceo');
    manager = await make('manager', { reportsToId: ceo.id });
    otherManager = await make('manager', { reportsToId: ceo.id });
    lead = await make('team_lead', { reportsToId: manager.id });
    otherLead = await make('team_lead', { reportsToId: otherManager.id });
    hr = await make('hr', { reportsToId: ceo.id });
    agentA = await make('call_agent', { teamLeadId: lead.id, reportsToId: lead.id });
    agentB = await make('call_agent', { teamLeadId: lead.id, reportsToId: lead.id });
    outsider = await make('call_agent', { teamLeadId: otherLead.id, reportsToId: otherLead.id });
  }, 120000);

  afterEach(async () => {
    clock.at = NOW;
    await prisma.callbackTask.deleteMany({ where: { OR: [{ phone: { in: phones } }, { assignedToStaffId: { in: ids } }] } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: ids } } });
    await prisma.staff.updateMany({ where: { id: { in: ids } }, data: { workQueue: 'calls_and_chats', workQueueChangedAt: null } });
  });

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { action: 'missed_call.handed_out', actorId: 'system' }] } });
    await prisma.attendanceSegment.deleteMany({ where: { day: { staffId: { in: ids } } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staff.updateMany({ where: { id: { in: ids } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('every account starts in Calls and chats, and the database refuses a bad queue', async () => {
    expect(await queueOfRow(agentA.id)).toBe('calls_and_chats');
    await expect(prisma.staff.update({ where: { id: agentA.id }, data: { workQueue: 'email' } })).rejects.toThrow();
  });

  it('the CEO changes a queue; it is audited and the agent hears work_queue_changed; same value again changes nothing', async () => {
    const heard: Array<{ staffId: string; type: string }> = [];
    const spy = jest.spyOn(live, 'publish').mockImplementation(((staffId: string, type: string) => {
      heard.push({ staffId, type });
    }) as never);
    try {
      const res = await put(`/staff/${agentA.id}/work-queue`, ceo, { workQueue: 'chats' });
      expect(res.status).toBe(200);
      expect(res.body.workQueue).toBe('chats');
      expect(await queueOfRow(agentA.id)).toBe('chats');
      expect((await prisma.staff.findUniqueOrThrow({ where: { id: agentA.id } })).workQueueChangedAt).not.toBeNull();
      expect(heard).toContainEqual({ staffId: agentA.id, type: 'work_queue_changed' });
      const row = await prisma.auditLog.findFirst({ where: { actorId: ceo.id, action: 'staff.work_queue_set', entityCode: agentA.code } });
      expect(row?.before).toEqual({ workQueue: 'calls_and_chats' });
      expect(row?.changedFields).toEqual(['workQueue']);
      expect((await put(`/staff/${agentA.id}/work-queue`, ceo, { workQueue: 'chats' })).status).toBe(200);
      expect(await prisma.auditLog.count({ where: { actorId: ceo.id, action: 'staff.work_queue_set', entityCode: agentA.code } })).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('a Manager changes only agents in his own tree; Team Lead, HR, agents and finance are refused', async () => {
    expect((await put(`/staff/${agentA.id}/work-queue`, manager, { workQueue: 'outbound' })).status).toBe(200);
    expect(await queueOfRow(agentA.id)).toBe('outbound');
    expect((await put(`/staff/${outsider.id}/work-queue`, manager, { workQueue: 'outbound' })).status).toBe(403);
    expect(await queueOfRow(outsider.id)).toBe('calls_and_chats');
    for (const who of [lead, hr, agentB]) {
      expect((await put(`/staff/${agentB.id}/work-queue`, who, { workQueue: 'calls' })).status).toBe(403);
    }
    expect(await queueOfRow(agentB.id)).toBe('calls_and_chats');
  });

  it('refuses an unknown queue, a missing body, a non-call-agent and an unknown account', async () => {
    expect((await put(`/staff/${agentA.id}/work-queue`, ceo, { workQueue: 'email' })).status).toBe(400);
    expect((await put(`/staff/${agentA.id}/work-queue`, ceo, {})).status).toBe(400);
    expect((await put(`/staff/${lead.id}/work-queue`, ceo, { workQueue: 'calls' })).status).toBe(400);
    expect((await put('/staff/00000000-0000-4000-8000-000000000000/work-queue', ceo, { workQueue: 'calls' })).status).toBe(404);
  });

  it('GET /staff/work-queues: CEO sees every agent, a Manager only his tree, Team Lead and HR are refused; no money fields', async () => {
    await put(`/staff/${agentA.id}/work-queue`, ceo, { workQueue: 'chats' });
    const all = await get('/staff/work-queues', ceo);
    expect(all.status).toBe(200);
    const found = (all.body.agents as Array<{ id: string; workQueue: string }>).filter((a) => ids.includes(a.id));
    expect(found.map((a) => a.id).sort()).toEqual([agentA.id, agentB.id, outsider.id].sort());
    expect(found.find((a) => a.id === agentA.id)?.workQueue).toBe('chats');
    expect(all.body.summary.chats.people).toBeGreaterThanOrEqual(1);
    const mine = await get('/staff/work-queues', manager);
    expect(mine.status).toBe(200);
    const mineIds = (mine.body.agents as Array<{ id: string }>).map((a) => a.id);
    expect(mineIds).toEqual(expect.arrayContaining([agentA.id, agentB.id]));
    expect(mineIds).not.toContain(outsider.id);
    expect(JSON.stringify(all.body)).not.toMatch(/salary|incentive|rupee|amount/i);
    expect((await get('/staff/work-queues', lead)).status).toBe(403);
    expect((await get('/staff/work-queues', hr)).status).toBe(403);
  });

  it('the queue shows on every place the owner asked for: Team & Access rows, Manager staff list, Team Lead and Manager agent profiles, live board, the agent\'s own Home', async () => {
    await put(`/staff/${agentA.id}/work-queue`, ceo, { workQueue: 'outbound' });
    const team = await get('/ceo/team', ceo);
    expect((team.body.rows as Array<{ id: string; workQueue: string | null }>).find((r) => r.id === agentA.id)?.workQueue).toBe('outbound');
    expect((team.body.rows as Array<{ id: string; workQueue: string | null }>).find((r) => r.id === lead.id)?.workQueue).toBeNull();
    const staff = await get('/manager/staff', manager);
    expect((staff.body.rows as Array<{ id: string; workQueue: string | null }>).find((r) => r.id === agentA.id)?.workQueue).toBe('outbound');
    const mgAgent = await get(`/manager/agents/${agentA.id}`, manager);
    expect(mgAgent.status).toBe(200);
    expect(mgAgent.body.workQueue).toBe('outbound');
    const tlAgent = await get(`/team-lead/agents/${agentA.id}`, lead);
    expect(tlAgent.status).toBe(200);
    expect(tlAgent.body.workQueue).toBe('outbound');
    await openAvailableDay(app, agentA.id);
    const live = await get('/attendance/live', ceo);
    expect((live.body.people as Array<{ staff: { id: string; workQueue?: string | null } }>).find((p) => p.staff.id === agentA.id)?.staff.workQueue).toBe('outbound');
    const home = await get('/call-work/home', agentA);
    expect(home.status).toBe(200);
    expect(home.body.workQueue).toBe('outbound');
  });

  it('missed calls: Chats and Outbound people are never picked; with only them working the call waits and Team Leads get the small bell', async () => {
    await openAvailableDay(app, agentA.id);
    await openAvailableDay(app, agentB.id);
    const assigner = app.get(MissedCallAssigner);
    await prisma.callbackTask.updateMany({ where: { status: { in: ['pending', 'assigned'] } }, data: { status: 'completed' } });
    const call = async (digits: string) => {
      const phone = `+9188${stamp.slice(-8)}${digits}`.slice(0, 13);
      phones.push(phone);
      return prisma.callbackTask.create({ data: { callId: `wq-${stamp}-${digits}`, phone, status: 'pending', createdAt: new Date(NOW.getTime() - 3 * MIN) } });
    };
    await prisma.staff.update({ where: { id: agentA.id }, data: { workQueue: 'chats' } });
    const first = await call('01');
    const second = await call('02');
    expect(await assigner.assignWaiting(NOW)).toBe(2);
    for (const task of await prisma.callbackTask.findMany({ where: { id: { in: [first.id, second.id] } } })) expect(task.assignedToStaffId).toBe(agentB.id);

    // The router: his own caller does not get through to a Chats person either.
    expect(await app.get(InboundCallRouter).pickAgent({}, null)).toBe(agentB.id);

    // Only Chats/Outbound people working: the call waits, and the Team Lead gets the small bell.
    await prisma.callbackTask.updateMany({ where: { id: { in: [first.id, second.id] } }, data: { status: 'completed' } });
    await prisma.staff.update({ where: { id: agentB.id }, data: { workQueue: 'outbound' } });
    const third = await call('03');
    expect(await assigner.assignWaiting(NOW)).toBe(0);
    expect(await prisma.callbackTask.findUniqueOrThrow({ where: { id: third.id } })).toMatchObject({ assignedToStaffId: null, status: 'pending' });
    expect(await app.get(InboundCallRouter).pickAgent({}, null)).toBeNull();
    const rung = await assigner.ringEmptyQueueBell(NOW);
    expect(rung).toEqual({ calls: true, chats: false });
    const bells = await prisma.notification.findMany({ where: { kind: 'work_queue_empty', recipientStaffId: lead.id, clearedAt: null } });
    expect(bells.map((b) => b.title)).toEqual(['Nobody is in the Calls queue now']);

    // Someone is back in the Calls queue: the call is handed out and the bell clears.
    await put(`/staff/${agentB.id}/work-queue`, ceo, { workQueue: 'calls' });
    expect(await assigner.assignWaiting(NOW)).toBe(1);
    expect((await assigner.ringEmptyQueueBell(NOW)).calls).toBe(false);
    expect(await prisma.notification.count({ where: { kind: 'work_queue_empty', recipientStaffId: lead.id, clearedAt: null } })).toBe(0);
  });

  it('moving an agent: untouched software-given chats and missed calls go back to the pile; started, taken and assigned ones stay', async () => {
    const phone = (suffix: string) => {
      const p = `+9177${stamp.slice(-7)}${suffix}`;
      phones.push(p);
      return p;
    };
    const untouchedCall = await prisma.callbackTask.create({ data: { callId: `wq-u-${stamp}`, phone: phone('11'), status: 'assigned', assignedToStaffId: agentA.id, assignedAt: NOW, assignmentReason: 'in_turn' } });
    const startedCall = await prisma.callbackTask.create({ data: { callId: `wq-s-${stamp}`, phone: phone('12'), status: 'assigned', assignedToStaffId: agentA.id, assignedAt: NOW, assignmentReason: 'in_turn', firstAttemptAt: NOW } });
    const manualCall = await prisma.callbackTask.create({ data: { callId: `wq-m-${stamp}`, phone: phone('13'), status: 'assigned', assignedToStaffId: agentA.id, assignedAt: NOW, assignmentReason: 'manual' } });
    const untouchedChat = await prisma.whatsAppConversation.create({ data: { phone: phone('21'), assignedStaffId: agentA.id, assignedAt: NOW, assignmentReason: 'own_agent' } });
    const repliedChat = await prisma.whatsAppConversation.create({ data: { phone: phone('22'), assignedStaffId: agentA.id, assignedAt: NOW, assignmentReason: 'fair_share' } });
    await prisma.whatsAppMessage.create({ data: { conversationId: repliedChat.id, direction: 'out', kind: 'text', status: 'sent', body: 'Hello', sentByStaffId: agentA.id, createdAt: new Date(NOW.getTime() + MIN) } });
    const takenChat = await prisma.whatsAppConversation.create({ data: { phone: phone('23'), assignedStaffId: agentA.id, assignedAt: NOW, assignmentReason: 'taken' } });

    // Calls and chats -> Chats: calls go back, chats stay.
    await put(`/staff/${agentA.id}/work-queue`, ceo, { workQueue: 'chats' });
    expect(await prisma.callbackTask.findUniqueOrThrow({ where: { id: untouchedCall.id } })).toMatchObject({ assignedToStaffId: null, status: 'pending', assignmentReason: null });
    expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: startedCall.id } })).assignedToStaffId).toBe(agentA.id);
    expect((await prisma.callbackTask.findUniqueOrThrow({ where: { id: manualCall.id } })).assignedToStaffId).toBe(agentA.id);
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: untouchedChat.id } })).assignedStaffId).toBe(agentA.id);

    // Chats -> Outbound: untouched chats go back; replied and taken ones stay.
    await put(`/staff/${agentA.id}/work-queue`, ceo, { workQueue: 'outbound' });
    expect(await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: untouchedChat.id } })).toMatchObject({ assignedStaffId: null, assignmentReason: null });
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: repliedChat.id } })).assignedStaffId).toBe(agentA.id);
    expect((await prisma.whatsAppConversation.findUniqueOrThrow({ where: { id: takenChat.id } })).assignedStaffId).toBe(agentA.id);
  });
});
