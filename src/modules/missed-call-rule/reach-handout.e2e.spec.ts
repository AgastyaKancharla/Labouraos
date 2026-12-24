import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { CallClock } from '../call/call-clock';
import { openAvailableDay } from '../../test-support/available-day';
import { MissedCallAssigner } from '../telephony/missed-call-assigner.service';

/** The real hand-out (assignWaiting) with the switch reach_rule ON. Wednesday 11 Nov 2026, 11:30 IST, agents logged in. */
const NOW = new Date('2026-11-11T06:00:00.000Z');
const MIN = 60_000;
const at = (minutesBefore: number) => new Date(NOW.getTime() - minutesBefore * MIN);

describe('reach_rule: the real hand-out', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const clock = { at: NOW, now: () => clock.at };
  const stamp = String(Date.now());
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const phones: string[] = [];
  let n = 0;
  let agentA: { id: string };
  let agentB: { id: string };
  let holding: { id: string };
  let ceoId = '';
  const ten = () => {
    const t = `77${stamp.slice(-6)}${String((n += 1)).padStart(2, '0')}`;
    phones.push(`+91${t}`);
    return t;
  };
  async function staff(role: string, code: string) {
    const s = await prisma.staff.create({ data: { code, name: `Handout ${code}`, email: `ho-${code}-${stamp}@laboura.local`, passwordHash: await bcrypt.hash('Handout-Password-1', 4), role, status: 'active' } });
    staffIds.push(s.id);
    return s;
  }
  const task = (t: string, minutesBefore: number, extra: Record<string, unknown> = {}) => {
    n += 1;
    return prisma.callbackTask.create({ data: { callId: `ho-${stamp}-${n}`, phone: `+91${t}`, status: 'pending', createdAt: at(minutesBefore), ...extra } });
  };
  const chat = (t: string, ownerId: string) => prisma.whatsAppConversation.create({ data: { phone: `+91${t}`, assignedStaffId: ownerId, lastMessageAt: at(30) } });
  const msg = (conversationId: string, direction: 'in' | 'out', minutesBefore: number, extra: Record<string, unknown> = {}) =>
    prisma.whatsAppMessage.create({ data: { conversationId, direction, kind: 'text', body: 'x', status: direction === 'in' ? 'received' : 'sent', createdAt: at(minutesBefore), ...extra } });
  const get = (id: string) => prisma.callbackTask.findUniqueOrThrow({ where: { id } });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useValue(clock).overrideProvider(CallClock).useValue(clock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    ceoId = (await staff('ceo', `HO-CEO-${stamp}`)).id;
    agentA = await staff('call_agent', `HO-A-${stamp}`);
    agentB = await staff('call_agent', `HO-B-${stamp}`);
    holding = (await prisma.staff.findUnique({ where: { code: 'CA-00005' } })) ?? (await staff('call_agent', 'CA-00005'));
    for (const id of [agentA.id, agentB.id, holding.id]) await openAvailableDay(app, id);
    await prisma.callbackTask.updateMany({ where: { status: { in: ['pending', 'assigned'] } }, data: { status: 'completed' } });
    await app.get(RuntimeSwitchService).set({ id: ceoId, role: 'ceo' }, 'reach_rule', 'on', 'hand-out test');
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.runtimeSwitch.deleteMany({ where: { key: 'reach_rule' } });
    await prisma.callbackTask.deleteMany({ where: { OR: [{ phone: { in: phones } }, { callId: { startsWith: `ho-${stamp}` } }] } });
    await prisma.callRequest.deleteMany({ where: { note: `ho-${stamp}` } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { in: phones } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.attendanceSegment.deleteMany({ where: { day: { staffId: { in: [...staffIds, holding.id] } } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: [...staffIds, holding.id] } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { action: 'missed_call.handed_out', actorId: 'system' }] } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds }, code: { not: 'CA-00005' } } });
    await app.close();
  });

  it('hands the pile out by priority then score, skips live chats, keeps the first speaker, and never gives CA-00005 anything', async () => {
    // Order: a business (P1) rang later than a plain caller (P3); the plain one rang more recently than a 2-ring caller (P2).
    const plain = ten();
    const plainTask = await task(plain, 20);
    const bizTen = ten();
    const biz = await prisma.business.create({ data: { code: `HO-B-${stamp}`, name: 'Handout Biz', phone: `+91${bizTen}`, businessType: 'restaurant', locality: 'JP Nagar' } as never });
    businessIds.push(biz.id);
    const bizTask = await task(bizTen, 5);
    const twice = ten();
    await task(twice, 25);
    const twiceTask = await task(twice, 24);

    // Sticky owner: three people whose first call back was by agent B (earlier, closed rings), ringing again now.
    const sticky: string[] = [];
    for (let i = 0; i < 3; i += 1) {
      const t = ten();
      await task(t, 3000, { status: 'completed', assignedToStaffId: agentB.id, assignedAt: at(2990), firstAttemptAt: at(2980), completedAt: at(2980) });
      sticky.push((await task(t, 10)).id);
    }

    // A person who wrote and whose chat is held by A and alive: skipped.
    const alive = ten();
    const aliveTask = await task(alive, 90);
    const ac = await chat(alive, agentA.id);
    await msg(ac.id, 'in', 60);
    // ...rang twice after our staff message (chat still alive): joins the pile.
    const rang = ten();
    await task(rang, 300);
    const ringTask1 = await task(rang, 100);
    const ringTask2 = await task(rang, 90);
    const rc = await chat(rang, agentA.id);
    await msg(rc.id, 'out', 200, { sentByStaffId: agentA.id });
    // ...asked for a call (open CallRequest): joins the pile.
    const asked = ten();
    const askedTask = await task(asked, 80);
    const qc = await chat(asked, agentA.id);
    await msg(qc.id, 'in', 70);
    await prisma.callRequest.create({ data: { conversationId: qc.id, phone: `+91${asked}`, note: `ho-${stamp}`, requestedByStaffId: agentA.id } });

    const given = await app.get(MissedCallAssigner).assignWaiting(NOW);
    expect(given).toBeGreaterThanOrEqual(8);

    // priority first: the business before the 2-ring caller, before the plain caller
    const [b, tw, pl] = await Promise.all([get(bizTask.id), get(twiceTask.id), get(plainTask.id)]);
    expect(b.assignedAt!.getTime()).toBeLessThan(tw.assignedAt!.getTime());
    expect(tw.assignedAt!.getTime()).toBeLessThan(pl.assignedAt!.getTime());
    // sticky owner: all three stay with B, for the reason same_caller
    for (const id of sticky) expect(await get(id)).toMatchObject({ assignedToStaffId: agentB.id, assignmentReason: 'same_caller' });
    // a live chat held by an agent: not given out
    expect(await get(aliveTask.id)).toMatchObject({ assignedToStaffId: null, status: 'pending' });
    // rang twice after our message, or asked for a call: given out
    expect((await get(ringTask1.id)).assignedToStaffId).not.toBeNull();
    expect((await get(ringTask2.id)).assignedToStaffId).not.toBeNull();
    expect((await get(askedTask.id)).assignedToStaffId).not.toBeNull();
    // CA-00005 gets nothing
    expect(await prisma.callbackTask.count({ where: { assignedToStaffId: holding.id, createdAt: { gte: at(4000) }, callId: { startsWith: `ho-${stamp}` } } })).toBe(0);
  });
});
