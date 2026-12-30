import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RuntimeSwitchService } from '../../common/runtime-switch/runtime-switch.service';
import { openAvailableDay } from '../../test-support/available-day';
import { AttendanceClock } from '../attendance/attendance-clock';
import { MissedCallAssigner } from './missed-call-assigner.service';

jest.setTimeout(180000);

/** Wednesday 11 Nov 2026. Company shift 9:30 AM to 6:30 PM IST. */
const ist = (hhmm: string, day = 11) => new Date(`2026-11-${String(day).padStart(2, '0')}T${hhmm}:00.000+05:30`);

describe('The daily share of missed calls (owner, 30 Dec 2026)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let assigner: MissedCallAssigner;
  let cap: string;
  const stamp = `${Date.now()}`.slice(-6);
  const agents: string[] = [];
  let others: string[] = [];
  let owner: string;
  const made: string[] = [];
  let n = 0;

  const rang = async (phoneNo: number, createdAt: Date, data: Record<string, unknown> = {}) => {
    n += 1;
    const row = await prisma.callbackTask.create({ data: { callId: `ds-${stamp}-${n}`, phone: `+919${stamp}${String(phoneNo).padStart(3, '0')}`, status: 'pending', createdAt, ...data } });
    made.push(row.id);
    return row;
  };
  const held = async (staffId: string) => new Set((await prisma.callbackTask.findMany({ where: { id: { in: made }, assignedToStaffId: staffId, status: 'assigned' } })).map((t) => t.phone.slice(-3)));

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useValue({ now: () => ist('09:31') }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    assigner = app.get(MissedCallAssigner);
    const real = app.get(RuntimeSwitchService);
    const value = real.value.bind(real);
    jest.spyOn(real, 'value').mockImplementation(async (key: string) => (key === 'missed_calls_a_day' ? cap : value(key)));
    // Nobody else is working in this test.
    others = (await prisma.staff.findMany({ where: { role: 'call_agent', status: 'active' }, select: { id: true } })).map((s) => s.id);
    await prisma.staff.updateMany({ where: { id: { in: others } }, data: { status: 'deactivated' } });
    for (const k of ['A', 'B']) {
      const s = await prisma.staff.create({ data: { code: `DS-${k}-${stamp}`, name: `Share ${k}`, role: 'call_agent', passwordHash: 'x', status: 'active' } });
      agents.push(s.id);
      await openAvailableDay(app, s.id);
    }
    owner = (await prisma.staff.create({ data: { code: `DS-O-${stamp}`, name: 'Share Owner', role: 'call_agent', passwordHash: 'x', status: 'active', isOwnerAccount: true } })).id;
  });
  beforeEach(async () => {
    cap = '3';
    await prisma.callbackTask.updateMany({ where: { status: { in: ['pending', 'assigned'] } }, data: { status: 'completed' } });
  });
  afterEach(async () => {
    await prisma.callbackTask.deleteMany({ where: { id: { in: made.splice(0) } } });
  });
  afterAll(async () => {
    const ids = [...agents, owner];
    await prisma.attendanceSegment.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await prisma.staff.updateMany({ where: { id: { in: others } }, data: { status: 'active' } });
    jest.restoreAllMocks();
    await app.close();
  });

  it('gives each agent at most the daily number of people, last night first, and no more later that day', async () => {
    for (let i = 0; i < 4; i += 1) await rang(i, ist('12:00', 9)); // two days ago
    for (let i = 10; i < 14; i += 1) {
      await rang(i, ist('20:00', 10)); // last evening, each rang twice
      await rang(i, ist('20:05', 10));
    }
    await assigner.sweep(ist('09:35'));
    const [a, b] = await Promise.all(agents.map(held));
    expect([a.size, b.size]).toEqual([3, 3]);
    for (const p of ['010', '011', '012', '013']) expect(a.has(p) !== b.has(p)).toBe(true);
    // One finished: still no refill the same day.
    await prisma.callbackTask.updateMany({ where: { id: { in: made }, assignedToStaffId: agents[0] }, data: { status: 'completed', firstAttemptAt: ist('10:00') } });
    await assigner.sweep(ist('11:00'));
    expect((await held(agents[0])).size).toBe(0);
    expect(await prisma.callbackTask.count({ where: { id: { in: made }, status: 'pending' } })).toBe(2);
  });

  it('a call missed during the shift is given at once, also to agents who have their full share', async () => {
    for (let i = 0; i < 8; i += 1) await rang(i, ist('20:00', 10));
    await assigner.sweep(ist('09:35'));
    await rang(50, ist('11:00'));
    await rang(51, ist('11:01'));
    // One from the pile rings again: his older call goes with the new one.
    const waiting = await prisma.callbackTask.findFirstOrThrow({ where: { id: { in: made }, status: 'pending', createdAt: { lt: ist('09:30') } } });
    await rang(Number(waiting.phone.slice(-3)), ist('11:02'));
    await assigner.assignWaiting(ist('11:03'));
    const all = new Set([...(await held(agents[0])), ...(await held(agents[1]))]);
    for (const p of ['050', '051', waiting.phone.slice(-3)]) expect(all.has(p)).toBe(true);
    expect(await prisma.callbackTask.count({ where: { id: { in: made }, status: 'pending' } })).toBe(1);
  });

  it('at the end of the shift everything not called goes back, also what was given by hand; the owner account keeps its list', async () => {
    const byHand = await rang(1, ist('12:00', 9), { status: 'assigned', assignedToStaffId: agents[0], assignedAt: ist('08:26'), assignmentReason: 'manual' });
    const tried = await rang(2, ist('12:00', 9), { status: 'completed', assignedToStaffId: agents[0], assignedAt: ist('08:26'), assignmentReason: 'manual', firstAttemptAt: ist('12:00') });
    const owners = await rang(3, ist('12:00', 9), { status: 'assigned', assignedToStaffId: owner, assignedAt: ist('12:00', 9), assignmentReason: 'manual' });
    const row = (id: string) => prisma.callbackTask.findUniqueOrThrow({ where: { id } });
    await assigner.sweep(ist('18:00'));
    expect((await row(byHand.id)).assignedToStaffId).toBe(agents[0]);
    await assigner.sweep(ist('18:31'));
    expect(await row(byHand.id)).toMatchObject({ status: 'pending', assignedToStaffId: null });
    expect((await row(tried.id)).status).toBe('completed');
    expect((await row(owners.id)).assignedToStaffId).toBe(owner);
    // Given by hand in the evening for tomorrow: it stays for its agent.
    const tomorrow = await rang(4, ist('19:00'), { status: 'assigned', assignedToStaffId: agents[1], assignedAt: ist('20:00'), assignmentReason: 'manual' });
    await assigner.sweep(ist('20:05'));
    expect((await row(tomorrow.id)).assignedToStaffId).toBe(agents[1]);
  });

  it('before 9:30 the first to log in gets only an equal share while there is less than enough for both', async () => {
    await prisma.attendanceDay.updateMany({ where: { staffId: agents[1] }, data: { logoutAt: ist('09:32') } });
    try {
      for (let i = 0; i < 4; i += 1) await rang(i, ist('20:00', 10));
      await assigner.assignWaiting(ist('09:20'));
      expect((await held(agents[0])).size).toBe(2);
    } finally {
      await prisma.attendanceDay.updateMany({ where: { staffId: agents[1] }, data: { logoutAt: null } });
    }
  });

  it('switched off: the old way, everybody is handed out during the shift', async () => {
    cap = 'off';
    for (let i = 0; i < 8; i += 1) await rang(i, ist('20:00', 10));
    await assigner.assignWaiting(ist('11:00'));
    expect(await prisma.callbackTask.count({ where: { id: { in: made }, status: 'pending' } })).toBe(0);
  });
});
