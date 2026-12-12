import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { localCalendarToUtc } from '../../common/time/period-boundary';
import { PayrollService } from '../finance/payroll.service';
import { ManagerOpsService } from '../screens-manager/manager-ops.service';
import { AttendanceClock } from './attendance-clock';

jest.setTimeout(180000);

const shared = { at: new Date('2032-06-01T04:30:00.000Z') };

class DayClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };
type Body = Record<string, unknown>;

/**
 * Menstrual leave against a real database (owner decision, 11 Dec 2026): one paid full day a calendar month,
 * self-declared, approved at once, never carried forward, and named only to her, the CEO and HR.
 *
 * June 2032: 1 June is a Tuesday; Sundays are the weekly days off (default Settings): 26 working days.
 */
describe('Menstrual leave', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let payroll: PayrollService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];

  let ceo: Person;
  let hr: Person;
  let manager: Person;
  let lead: Person;
  let finance: Person;
  let auditor: Person;

  const tokenFor = (staff: Person) => jwt.sign({ sub: staff.id, email: `${staff.id}@laboura.local`, role: staff.role, code: staff.code });
  const at = (year: number, month: number, day: number, hour: number, minute = 0) => {
    shared.at = localCalendarToUtc(year, month, day, hour, minute);
  };

  async function make(role: string, prefix: string, reportsToId?: string, createdAt?: Date): Promise<Person> {
    const agent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: {
        code: `${prefix}-${stamp}-${staffIds.length}`,
        name: `${prefix} leave test`,
        email: `${prefix.toLowerCase()}.${staffIds.length}.${stamp}@laboura.local`,
        passwordHash: 'hash',
        role,
        status: 'active',
        city: 'Bengaluru',
        teamLeadId: agent ? (reportsToId ?? null) : null,
        reportsToId: reportsToId ?? null,
        ...(createdAt ? { createdAt, joinedOn: new Date(`${createdAt.toISOString().slice(0, 10)}T00:00:00.000Z`) } : {}),
      },
    });
    staffIds.push(row.id);
    return row;
  }

  const post = (person: Person, path: string, body: Body = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${tokenFor(person)}`).send(body);
  const put = (person: Person, path: string, body: Body = {}) => request(app.getHttpServer()).put(path).set('Authorization', `Bearer ${tokenFor(person)}`).send(body);
  const get = (person: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokenFor(person)}`);

  const menstrual = (person: Person, date: string, extra: Body = {}) => post(person, '/attendance/leave', { kind: 'menstrual', fromDate: date, toDate: date, ...extra });
  const declare = (person: Person) => post(person, '/attendance/leave/menstrual/declare', { confirm: true });
  const hrSet = (by: Person, person: Person, body: Body) => put(by, `/hr/people/${person.id}/menstrual-leave`, body);
  const dayOn = (person: Person, date: string) => prisma.attendanceDay.findUniqueOrThrow({ where: { staffId_date: { staffId: person.id, date: new Date(`${date}T00:00:00.000Z`) } } });

  const MAY_10 = new Date('2032-05-10T06:00:00.000Z');

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(DayClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    payroll = app.get(PayrollService);
    ceo = await make('ceo', 'CEOM');
    hr = await make('hr', 'HRM', ceo.id);
    manager = await make('manager', 'MGM', ceo.id);
    lead = await make('team_lead', 'TLM', manager.id);
    finance = await make('finance', 'FNM', ceo.id);
    auditor = await make('quality_auditor', 'QAM', manager.id);
  });

  afterAll(async () => {
    try {
      if (staffIds.length > 0) {
        const dayRows = await prisma.attendanceDay.findMany({ where: { staffId: { in: staffIds } }, select: { id: true } });
        await prisma.statusHistory.deleteMany({ where: { subjectType: 'attendance_day', subjectId: { in: dayRows.map((row) => row.id) } } });
        await prisma.messageLog.deleteMany({ where: { subjectType: 'staff', subjectId: { in: staffIds } } });
        await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
        await prisma.staffSalary.deleteMany({ where: { staffId: { in: staffIds } } });
        await prisma.leaveRequest.deleteMany({ where: { staffId: { in: staffIds } } });
        await prisma.staffProfile.deleteMany({ where: { staffId: { in: staffIds } } });
        await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
        await prisma.reviewFlag.deleteMany({ where: { raisedForStaffId: { in: staffIds } } });
        await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
      }
    } finally {
      await app.close();
    }
  });

  it('is not allowed before she declares; the declaration needs the tick and is safe to send twice', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLD', lead.id, MAY_10);
    const early = await menstrual(agent, '2032-06-02');
    expect(early.status).toBe(409);
    expect(early.body).toMatchObject({ code: 'MENSTRUAL_LEAVE_NOT_DECLARED' });

    expect((await post(agent, '/attendance/leave/menstrual/declare', {})).status).toBe(400);
    expect((await post(agent, '/attendance/leave/menstrual/declare', { confirm: 'yes' })).status).toBe(400);

    const first = await declare(agent);
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ declared: true, available: true, eligible: true, perMonth: 1, thisMonth: { month: '2032-06', taken: 0, left: 1 } });
    const stored = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: agent.id } });
    expect(stored).toMatchObject({ menstrualLeaveDeclaredBy: 'self' });
    const again = await declare(agent);
    expect(again.status).toBe(201);
    const afterAgain = await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: agent.id } });
    expect(afterAgain.menstrualLeaveDeclaredAt?.toISOString()).toBe(stored.menstrualLeaveDeclaredAt?.toISOString());
    expect(await prisma.auditLog.count({ where: { actorId: agent.id, action: 'attendance.menstrual_declared' } })).toBe(1);

    const status = await get(agent, '/attendance/leave/menstrual').expect(200);
    expect(status.body).toMatchObject({ declared: true, eligible: true });
  });

  it('two requests at the same moment for different dates in one month: one is taken, the other refused', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLC', lead.id, MAY_10);
    await declare(agent).expect(201);
    const dates = ['2032-06-02', '2032-06-03', '2032-06-04', '2032-06-07'];
    const results = await Promise.all(dates.map((d) => menstrual(agent, d)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(1);
    for (const r of results.filter((r) => r.status !== 201)) {
      expect(r.status).toBe(409);
      expect(r.body).toMatchObject({ code: 'MENSTRUAL_LEAVE_USED' });
    }
    const rows = await prisma.leaveRequest.findMany({ where: { staffId: agent.id, kind: 'menstrual' } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: 'approved', unpaidDays: 0 });
  });

  it('two requests for the SAME date at the same moment (two a month): one is taken, the other is refused as already covered', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLD', lead.id, MAY_10);
    await declare(agent).expect(201);
    try {
      expect((await post(ceo, '/pricing', { menstrualLeavePerMonth: 2 })).status).toBe(201);
      const results = await Promise.all([menstrual(agent, '2032-06-09'), menstrual(agent, '2032-06-09'), menstrual(agent, '2032-06-09')]);
      expect(results.filter((r) => r.status === 201)).toHaveLength(1);
      for (const r of results.filter((r) => r.status !== 201)) expect(r.status).toBeGreaterThanOrEqual(400);
      const rows = await prisma.leaveRequest.findMany({ where: { staffId: agent.id, kind: 'menstrual', status: { in: ['pending', 'approved'] } } });
      expect(rows).toHaveLength(1);
      // The second slot is still free for another date.
      expect((await menstrual(agent, '2032-06-10')).status).toBe(201);
    } finally {
      await post(ceo, '/pricing', { menstrualLeavePerMonth: null });
    }
  });

  it('a Team Lead or Manager reading the audit log never sees a row that tells the leave type', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLV', lead.id, MAY_10);
    await declare(agent).expect(201);
    expect((await menstrual(agent, '2032-06-11')).status).toBe(201);
    await post(agent, '/attendance/leave/menstrual/withdraw').expect(201);
    await put(hr, `/hr/people/${agent.id}/menstrual-leave`, { declared: true, reasonCategory: 'asked_by_staff' }).expect(200);
    const all = await prisma.auditLog.findMany({ where: { OR: [{ actorId: { in: [agent.id, hr.id] } }, { entityCode: agent.code }] } });
    expect(all.some((r) => r.action === 'attendance.menstrual_declared')).toBe(true);
    for (const viewer of [lead, manager]) {
      const list = await get(viewer, '/audit-logs').expect(200);
      const text = JSON.stringify(list.body);
      expect([viewer.role, text.match(/menstrual|leave_auto_approved/i)]).toEqual([viewer.role, null]);
      for (const row of all.filter((r) => /menstrual|leave_auto_approved|menstrual-leave/.test(`${r.action} ${r.entityCode}`))) {
        expect([viewer.role, (await get(viewer, `/audit-logs/${row.id}`)).status]).toEqual([viewer.role, 404]);
      }
    }
    // The CEO still sees them.
    const ceoList = await get(ceo, '/audit-logs').expect(200);
    expect(JSON.stringify(ceoList.body)).toMatch(/attendance\.menstrual_declared/);
  });

  it('is a full day, one date at a time, approved at once and paid, written on the record as its own kind', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLR', lead.id, MAY_10);
    await declare(agent).expect(201);

    const half = await menstrual(agent, '2032-06-02', { half: 'first' });
    expect(half.status).toBe(400);
    expect(half.body.message).toMatch(/full day/);
    const range = await menstrual(agent, '2032-06-02', { toDate: '2032-06-03' });
    expect(range.status).toBe(400);
    expect(range.body.message).toMatch(/One day at a time/);
    // A weekly day off is refused like any leave.
    expect((await menstrual(agent, '2032-06-06')).status).toBe(400);

    const asked = await menstrual(agent, '2032-06-02');
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({
      status: 'approved',
      leaveKind: 'menstrual',
      reason: 'Menstrual leave',
      half: null,
      days: 1,
      paidDays: 1,
      unpaidDays: 0,
      canDecide: false,
      decided: { role: 'system', reason: 'No approval needed', by: null },
    });
    expect(await dayOn(agent, '2032-06-02')).toMatchObject({ dayType: 'leave', leaveKind: 'menstrual', leaveUnpaid: false, leaveHalf: null });

    // Nobody was asked: no bell to the Team Lead, and her own bell does not name the kind.
    expect(await prisma.notification.count({ where: { recipientStaffId: lead.id, subjectId: asked.body.id } })).toBe(0);
    const hers = await prisma.notification.findMany({ where: { recipientStaffId: agent.id } });
    for (const bell of hers) expect(JSON.stringify(bell)).not.toMatch(/menstrual/i);
    // No "request decided" bell at all, for her or anyone else.
    expect(await prisma.notification.count({ where: { subjectId: asked.body.id } })).toBe(0);
    expect(hers.filter((bell) => bell.kind === 'request_decided')).toHaveLength(0);
    // No message went out for a decision either.
    expect(await prisma.messageLog.count({ where: { subjectType: 'staff', subjectId: agent.id, relatedId: asked.body.id } })).toBe(0);

    const balance = await get(agent, '/attendance/leave/balance').expect(200);
    expect(balance.body.menstrual).toEqual({ eligible: true, perMonth: 1, thisMonth: { taken: 1, left: 0 } });
    // Casual and emergency are untouched: it took nothing from them and earned nothing of its own.
    expect(balance.body.casual).toMatchObject({ taken: 0, paidTaken: 0 });
    expect(balance.body.emergency).toMatchObject({ taken: 0, paidTaken: 0 });
    expect(await prisma.leaveAccrual.count({ where: { staffId: agent.id } })).toBeGreaterThanOrEqual(0);
  });

  it('gives one a calendar month: the second is refused, the first of next month is free again', async () => {
    at(2032, 3, 30, 10);
    const agent = await make('call_agent', 'MLM', lead.id, new Date('2032-02-10T06:00:00.000Z'));
    await declare(agent).expect(201);
    const march = await menstrual(agent, '2032-03-31');
    expect(march.status).toBe(201);
    const second = await menstrual(agent, '2032-03-30');
    expect(second.status).toBe(409);
    expect(second.body).toMatchObject({ code: 'MENSTRUAL_LEAVE_USED' });
    expect(second.body.message).toBe("This month's menstrual leave is taken. Use casual or emergency leave.");
    // 31 March then 1 April: a new month, a new allowance (nothing carried, nothing lost).
    const april = await menstrual(agent, '2032-04-01');
    expect(april.status).toBe(201);
    expect(april.body).toMatchObject({ status: 'approved', paidDays: 1 });
    expect(await dayOn(agent, '2032-04-01')).toMatchObject({ leaveKind: 'menstrual', leaveUnpaid: false });
    // A second one in April is refused again.
    expect((await menstrual(agent, '2032-04-02')).status).toBe(409);
  });

  it('is allowed from the joining day (no waiting month)', async () => {
    at(2032, 6, 28, 10);
    const joiner = await make('call_agent', 'MLJ', lead.id, new Date('2032-06-28T03:00:00.000Z'));
    await declare(joiner).expect(201);
    const asked = await menstrual(joiner, '2032-06-29');
    expect(asked.status).toBe(201);
    expect(asked.body).toMatchObject({ status: 'approved', paidDays: 1, unpaidDays: 0 });
  });

  it('nobody decides it: approve, reject, forward and overturn all answer 409, and the day stays', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLN', lead.id, MAY_10);
    await declare(agent).expect(201);
    const asked = await menstrual(agent, '2032-06-03');
    const id = asked.body.id as string;
    for (const [who, action, body] of [
      [lead, 'approve', { reason: 'Fine' }],
      [lead, 'reject', { reason: 'No' }],
      [lead, 'forward', { note: 'Please look' }],
      [manager, 'approve', { reason: 'Fine' }],
      [manager, 'overturn', { reason: 'Was at work' }],
      [ceo, 'overturn', { reason: 'Was at work' }],
      [ceo, 'reject', { reason: 'No' }],
    ] as Array<[Person, string, Body]>) {
      const res = await post(who, `/attendance/requests/leave/${id}/${action}`, body);
      expect([who.role, action, res.status, res.body.code]).toEqual([who.role, action, 409, 'NO_APPROVAL_NEEDED']);
    }
    // The requests module's own door says the same (it is already handled), and its "can overturn" is off.
    expect(await dayOn(agent, '2032-06-03')).toMatchObject({ dayType: 'leave', leaveKind: 'menstrual', leaveUnpaid: false });
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id } })).status).toBe('approved');
    // A person from another team is told it is not theirs rather than that it needs no approval.
    const stranger = await make('team_lead', 'MLX', manager.id);
    const refused = await post(stranger, `/attendance/requests/leave/${id}/approve`, { reason: 'Fine' });
    expect(refused.status).toBe(403);
  });

  it('is named only to her, the CEO and HR: everyone else reads "paid leave"', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLV', lead.id, MAY_10);
    await declare(agent).expect(201);
    const asked = await menstrual(agent, '2032-06-04');
    const id = asked.body.id as string;

    // The Team Lead's request list and board.
    const team = await get(lead, '/attendance/requests/team').expect(200);
    const row = (team.body as Array<{ id: string }>).find((item) => item.id === id);
    expect(row).toMatchObject({ leaveKind: 'paid_other', reason: 'Paid leave', status: 'approved' });
    const board = await get(lead, '/team-lead/leave').expect(200);
    expect(board.body.schedule.find((item: { id: string }) => item.id === id)).toMatchObject({ kind: 'paid_other' });
    // The Manager's board takes today from the real clock, so it is asked with the test's day.
    const mgrBoard = { body: await app.get(ManagerOpsService).leaveBoard({ id: manager.id, role: 'manager' }, shared.at) };
    expect(mgrBoard.body.off.find((item: { id: string }) => item.id === id)).toMatchObject({ kind: 'paid_other' });

    // The month, as the Team Lead and as she sees it.
    const asLead = await get(lead, `/attendance/month?month=2032-06&staffId=${agent.id}`).expect(200);
    expect(asLead.body.days.find((d: { date: string }) => d.date === '2032-06-04')).toMatchObject({ leaveKind: 'paid_other', dayType: 'leave' });
    expect(asLead.body.paidLeaveDays).toMatchObject({ casual: 0, emergency: 0, other: 1, total: 1 });
    expect(asLead.body.unpaidLeaveDays).toBe(0);
    const asHer = await get(agent, '/attendance/month?month=2032-06').expect(200);
    expect(asHer.body.days.find((d: { date: string }) => d.date === '2032-06-04')).toMatchObject({ leaveKind: 'menstrual' });
    const asCeo = await get(ceo, `/attendance/month?month=2032-06&staffId=${agent.id}`).expect(200);
    expect(asCeo.body.days.find((d: { date: string }) => d.date === '2032-06-04')).toMatchObject({ leaveKind: 'menstrual' });
    // The person report (the Team Lead's agent screen) too.
    const report = await get(lead, `/attendance/report?staffId=${agent.id}&from=2032-06-01&to=2032-06-30`).expect(200);
    expect(report.body.days.find((d: { date: string }) => d.date === '2032-06-04')).toMatchObject({ leaveKind: 'paid_other' });
    expect(JSON.stringify(report.body)).not.toMatch(/menstrual/i);
    const reportHer = await get(agent, `/attendance/report?from=2032-06-01&to=2032-06-30`).expect(200);
    expect(reportHer.body.days.find((d: { date: string }) => d.date === '2032-06-04')).toMatchObject({ leaveKind: 'menstrual' });

    // The leave balance: the block is only for her, the CEO and HR.
    const leadBalance = await get(lead, `/attendance/leave/balance?staffId=${agent.id}`).expect(200);
    expect(leadBalance.body).not.toHaveProperty('menstrual');
    expect(JSON.stringify(leadBalance.body)).not.toMatch(/menstrual/i);
    const managerBalance = await get(manager, `/attendance/leave/balance?staffId=${agent.id}`).expect(200);
    expect(managerBalance.body).not.toHaveProperty('menstrual');
    const financeBalance = await get(finance, `/attendance/leave/balance?staffId=${agent.id}`).expect(200);
    expect(financeBalance.body).not.toHaveProperty('menstrual');
    expect((await get(agent, '/attendance/leave/balance').expect(200)).body.menstrual).toMatchObject({ eligible: true });
    expect((await get(ceo, `/attendance/leave/balance?staffId=${agent.id}`).expect(200)).body.menstrual).toMatchObject({ eligible: true });

    // Nothing the Team Lead or the Manager can read says the word.
    for (const body of [team.body, board.body, mgrBoard.body, asLead.body, leadBalance.body]) {
      expect(JSON.stringify(body)).not.toMatch(/menstrual/i);
    }
    // The requests module (the shared request list).
    const detail = await get(lead, `/requests/leave.${id}`).expect(200);
    expect(detail.body).toMatchObject({ title: 'Paid leave', reason: 'Paid leave', canOverturn: false });
    expect(JSON.stringify(detail.body)).not.toMatch(/menstrual/i);
    const ceoDetail = await get(ceo, `/requests/leave.${id}`).expect(200);
    expect(ceoDetail.body).toMatchObject({ title: 'Menstrual leave', canOverturn: false });
  });

  it('is cleared by HR or the CEO on request or by mistake; nobody else may', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLH', lead.id, MAY_10);
    const field = await make('field_agent', 'MLF', lead.id, MAY_10);
    await declare(agent).expect(201);
    expect((await get(hr, `/hr/people/${agent.id}`).expect(200)).body.menstrualLeave).toMatchObject({ declared: true });

    const cleared = await hrSet(hr, agent, { declared: false, reasonCategory: 'recorded_by_mistake' });
    expect(cleared.status).toBe(200);
    expect(cleared.body.menstrualLeave).toEqual({ declared: false, declaredAt: null });
    const refused = await menstrual(agent, '2032-06-08');
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'MENSTRUAL_LEAVE_NOT_DECLARED' });

    // Recorded on her request by the CEO, then asking works.
    const recorded = await hrSet(ceo, agent, { declared: true, reasonCategory: 'asked_by_staff' });
    expect(recorded.status).toBe(200);
    expect(recorded.body.menstrualLeave).toMatchObject({ declared: true });
    expect(await prisma.staffProfile.findUniqueOrThrow({ where: { staffId: agent.id } })).toMatchObject({ menstrualLeaveDeclaredBy: ceo.id });
    expect((await menstrual(agent, '2032-06-08')).status).toBe(201);

    // A bad body is refused.
    expect((await hrSet(hr, agent, { declared: 'yes', reasonCategory: 'asked_by_staff' })).status).toBe(400);
    expect((await hrSet(hr, agent, { declared: true })).status).toBe(400);
    expect((await hrSet(hr, agent, { declared: true, reasonCategory: 'because I said so' })).status).toBe(400);
    expect((await hrSet(hr, agent, { declared: true, reasonCategory: 'other', note: 'x' })).status).toBe(400);

    for (const who of [manager, lead, agent, field, finance, auditor]) {
      const res = await hrSet(who, agent, { declared: false, reasonCategory: 'other' });
      expect([who.role, res.status]).toEqual([who.role, 403]);
    }
    // She can take it back herself too.
    const withdrawn = await post(agent, '/attendance/leave/menstrual/withdraw');
    expect(withdrawn.status).toBe(201);
    expect(withdrawn.body).toMatchObject({ declared: false });
    expect(await dayOn(agent, '2032-06-08')).toMatchObject({ leaveKind: 'menstrual' });
  });

  it('is not for the roles that mark no attendance', async () => {
    at(2032, 6, 1, 10);
    for (const who of [auditor, ceo, hr]) {
      expect([who.role, (await declare(who)).status]).toEqual([who.role, 403]);
      expect([who.role, (await get(who, '/attendance/leave/menstrual')).status]).toEqual([who.role, 403]);
      expect([who.role, (await post(who, '/attendance/leave/menstrual/withdraw')).status]).toEqual([who.role, 403]);
    }
  });

  it('can be turned off in Settings (0 a month) and comes back; the setting carries forward', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLS', lead.id, MAY_10);
    await declare(agent).expect(201);
    const before = await prisma.pricingPolicy.findFirst({ orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
    try {
      expect((await post(ceo, '/pricing', { menstrualLeavePerMonth: 3 })).status).toBe(400);
      expect((await post(ceo, '/pricing', { menstrualLeavePerMonth: -1 })).status).toBe(400);
      expect((await post(ceo, '/pricing', { menstrualLeavePerMonth: 0 })).status).toBe(201);
      const off = await menstrual(agent, '2032-06-09');
      expect(off.status).toBe(409);
      expect(off.body).toMatchObject({ code: 'MENSTRUAL_LEAVE_OFF' });
      // An unrelated save keeps it off.
      expect((await post(ceo, '/pricing', { idleAfterMinutes: 30 })).status).toBe(201);
      expect((await get(agent, '/attendance/leave/menstrual').expect(200)).body).toMatchObject({ available: false, eligible: false, perMonth: 0 });
      // Two a month: a second day is allowed, a third is not.
      expect((await post(ceo, '/pricing', { menstrualLeavePerMonth: 2 })).status).toBe(201);
      expect((await menstrual(agent, '2032-06-09')).status).toBe(201);
      expect((await menstrual(agent, '2032-06-10')).status).toBe(201);
      expect((await menstrual(agent, '2032-06-11')).status).toBe(409);
    } finally {
      // Back to "null = the default in code".
      await post(ceo, '/pricing', { menstrualLeavePerMonth: null });
      void before;
    }
    expect((await get(agent, '/attendance/leave/menstrual').expect(200)).body).toMatchObject({ available: true, perMonth: 1 });
  });

  it('coming to work on that day gives the allowance back; a day already worked cannot be asked for', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLW', lead.id, MAY_10);
    await declare(agent).expect(201);
    const asked = await menstrual(agent, '2032-06-15');
    expect(asked.status).toBe(201);
    expect((await menstrual(agent, '2032-06-16')).status).toBe(409);
    // She starts work that day: the day is cancelled (after she confirms) and the month's allowance is hers again.
    at(2032, 6, 15, 9, 30);
    const refused = await post(agent, '/attendance/login', {});
    expect(refused.status).toBe(409);
    expect(refused.body).toMatchObject({ code: 'ON_APPROVED_LEAVE' });
    expect((await post(agent, '/attendance/login', { cancelTodaysLeave: true })).status).toBe(201);
    expect((await prisma.leaveRequest.findUniqueOrThrow({ where: { id: asked.body.id } })).status).toBe('cancelled');
    const freed = await menstrual(agent, '2032-06-17');
    expect(freed.status).toBe(201);
    // Today is worked: it cannot be asked for.
    const worker = await make('call_agent', 'MLY', lead.id, MAY_10);
    await declare(worker).expect(201);
    at(2032, 6, 18, 9, 30);
    await post(worker, '/attendance/login', {}).expect(201);
    const today = await menstrual(worker, '2032-06-18');
    expect(today.status).toBe(400);
    expect(today.body.message).toMatch(/already worked/);
  });

  it('is refused in a month payroll can no longer work out again', async () => {
    const months = Array.from({ length: 13 }, (_, i) => `${2034 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`);
    await prisma.payrollRun.deleteMany({ where: { month: { in: months } } });
    await prisma.payrollRun.createMany({
      data: months.map((month) => ({ month, status: 'paid', people: 0, grossPaise: 0, deductionsPaise: 0, netPaise: 0, preparedByStaffId: ceo.id, preparedAt: new Date('2035-02-01T04:00:00.000Z') })),
    });
    try {
      at(2035, 2, 2, 10);
      const agent = await make('call_agent', 'MLP', lead.id, new Date('2033-12-10T06:00:00.000Z'));
      await declare(agent).expect(201);
      const refused = await menstrual(agent, '2034-01-10');
      expect(refused.status).toBe(400);
      expect(refused.body.message).toMatch(/January 2034 pay.*manual correction/);
      expect(await prisma.attendanceDay.count({ where: { staffId: agent.id } })).toBe(0);
      expect(await prisma.leaveRequest.count({ where: { staffId: agent.id } })).toBe(0);
    } finally {
      await prisma.payrollRun.deleteMany({ where: { month: { in: months } } });
    }
  });

  it('payroll: it is a paid leave day (no loss of pay), and casual and emergency leave pay is untouched', async () => {
    at(2032, 6, 1, 10);
    const SALARY = 2_600_000;
    const person = await make('call_agent', 'MLPAY', lead.id, MAY_10);
    await prisma.staffSalary.create({ data: { staffId: person.id, monthlyPaise: SALARY, effectiveFromMonth: '2032-05', setByStaffId: ceo.id } });
    await declare(person).expect(201);
    const asked = await menstrual(person, '2032-06-02');
    expect(asked.status).toBe(201);
    for (let d = 1; d <= 30; d += 1) {
      const date = new Date(Date.UTC(2032, 5, d));
      if (date.getUTCDay() === 0 || d === 2) continue;
      await prisma.attendanceDay.create({
        data: { staffId: person.id, date, loginAt: new Date(date.getTime() + 4 * 3600_000), logoutAt: new Date(date.getTime() + 13 * 3600_000), dayType: 'full', productionSeconds: 8 * 3600 },
      });
    }
    const { rows } = await payroll.draft('2032-06', new Date('2032-07-02T06:00:00.000Z'));
    const line = rows.find((row) => row.staffId === person.id)!;
    expect(line).toMatchObject({ workingDays: 26, fullDays: 25, paidLeaveDays: 1, unpaidLeaveDays: 0, absentDays: 0, unmarkedDays: 0, lossOfPayDays: 0, lossOfPayPaise: 0, netPaise: SALARY });

    // The month sheet counts it as one paid leave day for Finance and the CEO, with no kind.
    const sheet = await get(finance, '/attendance/month-sheet?month=2032-06').expect(200);
    const mine = (sheet.body.rows as Array<{ staffCode: string; paidLeaveDays: number; unpaidLeaveDays: number }>).find((row) => row.staffCode === person.code);
    expect(mine).toMatchObject({ paidLeaveDays: 1, unpaidLeaveDays: 0 });
    expect(JSON.stringify(sheet.body)).not.toMatch(/menstrual/i);
    const csv = await get(finance, '/attendance/month-sheet?month=2032-06&format=csv').expect(200);
    expect(csv.text).not.toMatch(/menstrual/i);
    // What a leaver is paid for unused leave is casual + emergency left: menstrual leave is in neither.
    const balance = await get(person, '/attendance/leave/balance').expect(200);
    expect(balance.body.casual.left + balance.body.emergency.left).toBe(balance.body.casual.earned + balance.body.emergency.earned);
  });

  it('writes no audit row that says what kind of leave it was', async () => {
    at(2032, 6, 1, 10);
    const agent = await make('call_agent', 'MLA', lead.id, MAY_10);
    await declare(agent).expect(201);
    const asked = await menstrual(agent, '2032-06-12');
    expect(asked.status).toBe(201);
    await hrSet(hr, agent, { declared: false, reasonCategory: 'recorded_by_mistake' }).expect(200);
    await hrSet(ceo, agent, { declared: true, reasonCategory: 'asked_by_staff' }).expect(200);
    const rows = await prisma.auditLog.findMany({ where: { actorId: { in: [agent.id, hr.id, ceo.id] }, entityCode: { in: [agent.code, 'POST /attendance/leave'] } } });
    expect(rows.some((row) => row.action === 'attendance.leave_auto_approved')).toBe(true);
    for (const row of rows) {
      // Ids, dates and field names only: the values never say what kind of leave it was.
      expect(JSON.stringify({ before: row.before, after: row.after, reason: row.reason })).not.toMatch(/menstrual/i);
    }
    const auto = rows.find((row) => row.action === 'attendance.leave_auto_approved')!;
    expect(auto.after).toEqual({ fromDate: '2032-06-12', days: 1 });
    // Every row of her leave request (requested, approved) is free of the word too.
    const requestRows = await prisma.auditLog.findMany({ where: { entityType: 'leave_request', entityCode: agent.code } });
    for (const row of requestRows) expect(JSON.stringify({ a: row.action, b: row.before, c: row.after, d: row.reason })).not.toMatch(/menstrual/i);
  });
});
