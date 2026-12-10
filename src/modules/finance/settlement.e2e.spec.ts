import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { NotificationSourcesService } from '../notification/notification-sources.service';
import { PricingService } from '../pricing/pricing.service';
import { finalPayDueOn } from './settlement-rules';

/**
 * HR wave 4 against a real database: exits (HR and the CEO), the full and final settlement (Finance prepares and
 * pays, the CEO approves), and the money rule: HR sees a status and a due date, never an amount.
 */
describe('Exits and full and final settlement (HR wave 4)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
  const MONTH = '2026-11';
  const LAST_DAY = '2026-11-13'; // a Friday, long past
  const MONTHLY = 2_600_000;

  async function makeStaff(role: string, key: string, extra: { joinedOn?: Date } = {}) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `STL-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `STL ${key} ${stamp}`,
        email: `stl-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Stl-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: extra.joinedOn ?? new Date('2026-03-01T00:00:00.000Z'),
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  /** Salary days: the working days (not a weekly off, not a holiday) and the holidays from 1 Nov to the last day. */
  async function daysWorked() {
    const policy = await app.get(PricingService).current();
    const holidays = new Set((await prisma.holiday.findMany({ where: { date: { gte: day(`${MONTH}-01`), lte: day(`${MONTH}-30`) } }, select: { date: true } })).map((h) => h.date.toISOString().slice(0, 10)));
    const working: string[] = [];
    let holidaysOn = 0;
    for (let d = 1; d <= 13; d += 1) {
      const key = `${MONTH}-${String(d).padStart(2, '0')}`;
      if (policy.weeklyOffDays.includes(day(key).getUTCDay())) continue;
      if (holidays.has(key)) holidaysOn += 1;
      else working.push(key);
    }
    return { working, holidaysOn };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead']] as const) await makeStaff(role, key);
    await makeStaff('call_agent', 'leaver'); // resigned, short of notice
    await makeStaff('field_agent', 'veteran', { joinedOn: day('2020-01-01') }); // 6 completed years
    await makeStaff('call_agent', 'control'); // stays: the sheet still has this person
    const { working } = await daysWorked();
    for (const key of ['leaver', 'veteran', 'control']) {
      await prisma.staffSalary.create({ data: { staffId: people[key].id, monthlyPaise: MONTHLY, effectiveFromMonth: '2026-01', setByStaffId: people.ceo.id } });
      await prisma.attendanceDay.createMany({ data: working.map((d) => ({ staffId: people[key].id, date: day(d), dayType: 'full', productionSeconds: 8 * 3600, closedReason: 'logout' })) });
    }
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    const codes = Object.values(people).map((p) => p.code);
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { kind: { startsWith: 'settlement_' }, subjectType: 'staff_exit' }] } }).catch(() => undefined);
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: codes } }] } });
    await prisma.staffSettlement.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffExit.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffChecklistItem.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.settlementSetting.deleteMany({});
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffSalary.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffAwayPeriod.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.statusHistory.deleteMany({ where: { subjectId: { in: staffIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  let leaverExitId = '';
  let veteranExitId = '';
  let leaverSettlementId = '';
  let veteranSettlementId = '';
  const MONEY = /paise|₹|netPaise|earnings|deductions|gratuity|recovery|paidRef/i;

  describe('who may do what', () => {
    it('HR and the CEO start an exit; Finance, Managers and Team Leads are refused; no token is 401', async () => {
      for (const key of ['finance', 'manager', 'team_lead', 'leaver']) {
        await request(server()).post('/hr/exits').set(as(key)).send({}).expect(403);
        await request(server()).get('/hr/exits').set(as(key)).expect(403);
      }
      await request(server()).get('/hr/exits').expect(401);
    });

    it('the settlement routes refuse HR, Managers, Team Leads and agents (HR never sees money)', async () => {
      for (const key of ['hr', 'manager', 'team_lead', 'leaver']) {
        await request(server()).get('/finance/settlements').set(as(key)).expect(403);
        await request(server()).get('/finance/settlements/settings').set(as(key)).expect(403);
        await request(server()).post(`/finance/exits/${people.leaver.id}/settlement`).set(as(key)).send({}).expect(403);
        await request(server()).put(`/finance/settlements/${people.leaver.id}/approve`).set(as(key)).send({}).expect(403);
        await request(server()).put(`/finance/settlements/${people.leaver.id}/paid`).set(as(key)).send({}).expect(403);
      }
      await request(server()).get('/finance/settlements').expect(401);
    });
  });

  describe('HR starts and tracks an exit', () => {
    it('checks what is sent, then records the exit and the resignation step', async () => {
      const post = (body: Record<string, unknown>) => request(server()).post('/hr/exits').set(as('hr')).send(body);
      await post({ staffId: people.ceo.id, reasonCategory: 'resignation', resignedOn: '2026-11-01', lastWorkingDay: LAST_DAY }).expect(404); // the CEO's record is not HR's
      await post({ staffId: people.leaver.id, reasonCategory: 'sick', lastWorkingDay: LAST_DAY }).expect(400); // a category, never free text
      await post({ staffId: people.leaver.id, reasonCategory: 'resignation', lastWorkingDay: LAST_DAY }).expect(400); // resignation needs its date
      await post({ staffId: people.leaver.id, reasonCategory: 'resignation', resignedOn: '2026-11-01', lastWorkingDay: '2026-01-01' }).expect(400); // before joining
      await post({ staffId: people.leaver.id, reasonCategory: 'resignation', resignedOn: '2026-11-20', lastWorkingDay: LAST_DAY }).expect(400); // resigned after leaving
      await post({ staffId: people.leaver.id, reasonCategory: 'resignation', resignedOn: '2026-11-01', lastWorkingDay: LAST_DAY, noticeDays: 30, amountPaise: 5 }).expect(400); // no money field
      const res = await post({ staffId: people.leaver.id, reasonCategory: 'resignation', resignedOn: '2026-11-01', noticeDays: 30, lastWorkingDay: LAST_DAY, noticeOutcome: 'pay_in_lieu' }).expect(201);
      leaverExitId = res.body.id;
      expect(res.body).toMatchObject({ reasonCategory: 'resignation', noticeDays: 30, lastWorkingDay: LAST_DAY, noticeOutcome: 'pay_in_lieu', status: 'in_progress', rehireMark: null });
      expect(res.body.settlement).toMatchObject({ status: 'not_started' });
      expect(res.body.settlement.dueOn).toMatch(/^2026-11-1[4-9]$/);
      await post({ staffId: people.leaver.id, reasonCategory: 'other', lastWorkingDay: LAST_DAY }).expect(409); // one open exit per person
      const step = await prisma.staffChecklistItem.findUnique({ where: { staffId_list_key: { staffId: people.leaver.id, list: 'exit', key: 'resignation_recorded' } } });
      expect(step).toMatchObject({ status: 'done' });
      expect(step?.onDate?.toISOString().slice(0, 10)).toBe(LAST_DAY);
      const veteran = await post({ staffId: people.veteran.id, reasonCategory: 'termination', lastWorkingDay: LAST_DAY, noticeDays: 0 }).expect(201);
      veteranExitId = veteran.body.id;
    });

    it('the exit is on the list and on the one-exit view with the checklist link; nothing in it is money', async () => {
      const list = await request(server()).get('/hr/exits').set(as('hr')).expect(200);
      const row = list.body.rows.find((r: { id: string }) => r.id === leaverExitId);
      expect(row).toMatchObject({ staff: { code: people.leaver.code, role: 'call_agent' }, checklistPath: `/hr/people/${people.leaver.id}/checklist/exit` });
      expect(row.checklist.required).toBeGreaterThan(0);
      const one = await request(server()).get(`/hr/exits/${leaverExitId}`).set(as('hr')).expect(200);
      expect(one.body.interviewQuestions.length).toBeGreaterThan(3);
      expect(JSON.stringify(list.body) + JSON.stringify(one.body)).not.toMatch(MONEY);
      await request(server()).get('/hr/exits').query({ status: 'weird' }).set(as('hr')).expect(400);
      await request(server()).get('/hr/exits/not-a-uuid').set(as('hr')).expect(400);
    });

    it('keeps the exit interview (fixed questions, 1 to 5, one short comment) and the rehire mark as a category', async () => {
      const put = (body: Record<string, unknown>) => request(server()).put(`/hr/exits/${leaverExitId}`).set(as('hr')).send(body);
      await put({ interview: { answers: { made_up: 3 } } }).expect(400);
      await put({ interview: { answers: { manager_support: 9 } } }).expect(400);
      await put({ interview: { answers: {}, comment: 'call me on 9876543210' } }).expect(400);
      await put({ rehireMark: 'maybe_later' }).expect(400);
      await put({ salaryPaise: 5 }).expect(400);
      const res = await put({ interview: { answers: { manager_support: 4, workload: 2 }, comment: 'Targets were too high' }, rehireMark: 'review' }).expect(200);
      expect(res.body.interview).toEqual({ answers: { manager_support: 4, workload: 2 }, comment: 'Targets were too high' });
      expect(res.body.rehireMark).toBe('review');
      const audit = await prisma.auditLog.findMany({ where: { action: 'hr.exit_updated', entityCode: people.leaver.code } });
      expect(audit.length).toBeGreaterThan(0);
      expect(JSON.stringify(audit)).not.toContain('Targets were too high');
    });

    it('the exit cannot be closed before its settlement is paid', async () => {
      await request(server()).post(`/hr/exits/${leaverExitId}/close`).set(as('hr')).expect(400);
    });
  });

  describe('the settlement: Finance prepares, the CEO approves, Finance pays', () => {
    it('Finance sees the exit with no settlement yet and a bell asks for it', async () => {
      const list = await request(server()).get('/finance/settlements').set(as('finance')).expect(200);
      const row = list.body.rows.find((r: { exitId: string }) => r.exitId === leaverExitId);
      expect(row).toMatchObject({ settlement: null, lastWorkingDay: LAST_DAY, late: true });
      // Due 2 working days after the last day (Friday 13 Nov): Saturday counts, Sunday and holidays do not.
      const policy = await app.get(PricingService).current();
      const holidays = new Set((await prisma.holiday.findMany({ select: { date: true } })).map((h) => h.date.toISOString().slice(0, 10)));
      const expectedDue = finalPayDueOn(LAST_DAY, { weeklyOffDays: policy.weeklyOffDays, holidays });
      expect(row.dueOn).toBe(expectedDue);
      expect((await request(server()).get(`/hr/exits/${leaverExitId}`).set(as('hr')).expect(200)).body.settlement.dueOn).toBe(expectedDue);
      await app.get(NotificationSourcesService).syncSettlements(new Date());
      const bells = await prisma.notification.findMany({ where: { kind: 'settlement_to_prepare', subjectId: leaverExitId, clearedAt: null } });
      expect(bells.map((b) => b.recipientStaffId)).toContain(people.finance.id);
      expect(bells.every((b) => !/₹|\d{4,}/.test((b.body ?? '').replace(/\d{4}-\d{2}-\d{2}/g, '')))).toBe(true);
    });

    it('works out the settlement: days worked, notice not served, gratuity not yet, with exact paise', async () => {
      const { working, holidaysOn } = await daysWorked();
      const earned = Math.min(MONTHLY, Math.round((MONTHLY * (working.length + holidaysOn)) / 26));
      await request(server()).post(`/finance/exits/${leaverExitId}/settlement`).set(as('finance')).send({ incentivePaise: 1.5 }).expect(400);
      await request(server()).post(`/finance/exits/${leaverExitId}/settlement`).set(as('finance')).send({ otherRecoveries: [{ label: 'x', paise: 5 }] }).expect(400);
      await request(server()).post(`/finance/exits/${leaverExitId}/settlement`).set(as('finance')).send({ wrong: 1 }).expect(400);
      const res = await request(server())
        .post(`/finance/exits/${leaverExitId}/settlement`)
        .set(as('finance'))
        .send({ bonusPaise: 100_000, advanceRecoveryPaise: 50_000, otherRecoveries: [{ label: 'Lost ID card', paise: 20_000 }] })
        .expect(200);
      leaverSettlementId = res.body.id;
      const byKey = Object.fromEntries(res.body.lines.map((l: { key: string; paise: number }) => [l.key, l.paise]));
      expect(byKey.salary_days).toBe(earned);
      // Resigned 1 Nov with 30 days' notice, left 13 Nov: 12 days served, 18 not: 2,600,000 / 30 x 18.
      expect(byKey.notice_recovery).toBe(1_560_000);
      expect(byKey.gratuity).toBe(0);
      expect(byKey.leave_pay).toBe(0);
      expect(byKey.bonus).toBe(100_000);
      expect(byKey.advance_recovery).toBe(50_000);
      expect(byKey.other_recovery_1).toBe(20_000);
      expect(res.body.earningsPaise).toBe(earned + 100_000);
      expect(res.body.deductionsPaise).toBe(1_560_000 + 50_000 + 20_000);
      expect(res.body.netPaise).toBe(earned + 100_000 - 1_630_000);
      expect(res.body).toMatchObject({ status: 'draft', salaryMonth: MONTH });
      expect(res.body.dueOn).toMatch(/^2026-11-1[4-9]$/);
      const audit = await prisma.auditLog.findFirst({ where: { action: 'settlement.prepared', entityCode: people.leaver.code } });
      expect(audit).toBeTruthy();
      // Field names only: the row never holds a figure.
      expect(JSON.stringify(audit)).not.toContain(String(res.body.netPaise));
      expect(JSON.stringify(audit)).not.toContain('1560000');
    });

    it('the veteran gets gratuity: basic x 15 / 26 x 6 completed years; nothing for notice (terminated)', async () => {
      const res = await request(server()).post(`/finance/exits/${veteranExitId}/settlement`).set(as('ceo')).send({}).expect(200);
      veteranSettlementId = res.body.id;
      const byKey = Object.fromEntries(res.body.lines.map((l: { key: string; paise: number }) => [l.key, l.paise]));
      expect(byKey.gratuity).toBe(6 * 750_000);
      expect(byKey.notice_recovery).toBeUndefined();
    });

    it('the month is on the settlement, so the salary sheet leaves the leaver off (never paid twice)', async () => {
      const sheet = await request(server()).get('/finance/salaries').query({ month: MONTH }).set(as('finance')).expect(200);
      const rows: { staffId: string }[] = sheet.body.rows ?? [];
      expect(rows.some((r) => r.staffId === people.control.id)).toBe(true);
      expect(rows.some((r) => r.staffId === people.leaver.id)).toBe(false);
      expect(rows.some((r) => r.staffId === people.veteran.id)).toBe(false);
    });

    it('HR sees "prepared" and the due date, not one figure; the CEO is asked to approve', async () => {
      const hr = await request(server()).get(`/hr/exits/${leaverExitId}`).set(as('hr')).expect(200);
      expect(hr.body.settlement.status).toBe('prepared');
      expect(JSON.stringify(hr.body)).not.toMatch(MONEY);
      const hrList = await request(server()).get('/hr/exits').set(as('hr')).expect(200);
      expect(JSON.stringify(hrList.body)).not.toMatch(MONEY);
      await app.get(NotificationSourcesService).syncSettlements(new Date());
      const ceoBell = await prisma.notification.findFirst({ where: { kind: 'settlement_needs_ceo', subjectId: leaverExitId, recipientStaffId: people.ceo.id, clearedAt: null } });
      expect(ceoBell).toBeTruthy();
      const gone = await prisma.notification.findFirst({ where: { kind: 'settlement_to_prepare', subjectId: leaverExitId, clearedAt: null } });
      expect(gone).toBeNull();
    });

    it('only the CEO approves, and only the net he saw', async () => {
      const list = await request(server()).get('/finance/settlements').set(as('ceo')).expect(200);
      const net = list.body.rows.find((r: { exitId: string }) => r.exitId === leaverExitId).settlement.netPaise;
      await request(server()).put(`/finance/settlements/${leaverSettlementId}/approve`).set(as('finance')).send({ netPaise: net }).expect(403);
      await request(server()).put(`/finance/settlements/${leaverSettlementId}/approve`).set(as('ceo')).send({}).expect(400);
      await request(server()).put(`/finance/settlements/${leaverSettlementId}/approve`).set(as('ceo')).send({ netPaise: net + 1 }).expect(409);
      const ok = await request(server()).put(`/finance/settlements/${leaverSettlementId}/approve`).set(as('ceo')).send({ netPaise: net }).expect(200);
      expect(ok.body).toMatchObject({ status: 'approved' });
      await request(server()).put(`/finance/settlements/${leaverSettlementId}/approve`).set(as('ceo')).send({ netPaise: net }).expect(409);
      // Approved is fixed: Finance cannot prepare it again, HR cannot move the dates.
      await request(server()).post(`/finance/exits/${leaverExitId}/settlement`).set(as('finance')).send({}).expect(409);
      await request(server()).put(`/hr/exits/${leaverExitId}`).set(as('hr')).send({ lastWorkingDay: '2026-11-14' }).expect(400);
      expect((await request(server()).get(`/hr/exits/${leaverExitId}`).set(as('hr')).expect(200)).body.settlement.status).toBe('approved');
    });

    it('Finance pays it with the bank reference; the same reference cannot pay another settlement', async () => {
      await app.get(NotificationSourcesService).syncSettlements(new Date());
      expect(await prisma.notification.count({ where: { kind: 'settlement_to_pay', subjectId: leaverExitId, recipientStaffId: people.finance.id, clearedAt: null } })).toBe(1);
      const paid = (body: Record<string, unknown>, key = 'finance') => request(server()).put(`/finance/settlements/${leaverSettlementId}/paid`).set(as(key)).send(body);
      await paid({ paidRef: 'ABC123456789' }, 'ceo').expect(403); // Finance records the payment
      const net = (await prisma.staffSettlement.findUniqueOrThrow({ where: { id: leaverSettlementId } })).netPaise;
      expect(net).toBeLessThan(0); // this person owes the company: nothing to pay out
      // A net owed by the person needs no bank reference; the settlement is just closed.
      const res = await paid({}).expect(200);
      expect(res.body).toMatchObject({ status: 'paid', paidRef: null });
      expect(res.body.paidOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      await paid({}).expect(409);
      const exit = await prisma.staffExit.findUniqueOrThrow({ where: { id: leaverExitId } });
      expect(exit.status).toBe('settled');
      const step = await prisma.staffChecklistItem.findUnique({ where: { staffId_list_key: { staffId: people.leaver.id, list: 'exit', key: 'final_pay_done' } } });
      expect(step?.status).toBe('done');
      await app.get(NotificationSourcesService).syncSettlements(new Date());
      expect(await prisma.notification.count({ where: { subjectId: leaverExitId, kind: { startsWith: 'settlement_' }, clearedAt: null } })).toBe(0);
    });

    it('a payable net needs a reference, in a valid shape, never used twice', async () => {
      const net = (await request(server()).get('/finance/settlements').set(as('finance')).expect(200)).body.rows.find((r: { exitId: string }) => r.exitId === veteranExitId).settlement.netPaise;
      expect(net).toBeGreaterThan(0);
      await request(server()).put(`/finance/settlements/${veteranSettlementId}/paid`).set(as('finance')).send({ paidRef: 'X' }).expect(400); // not approved yet
      await request(server()).put(`/finance/settlements/${veteranSettlementId}/approve`).set(as('ceo')).send({ netPaise: net }).expect(200);
      await request(server()).put(`/finance/settlements/${veteranSettlementId}/paid`).set(as('finance')).send({}).expect(400); // reference needed
      await request(server()).put(`/finance/settlements/${veteranSettlementId}/paid`).set(as('finance')).send({ paidRef: '12' }).expect(400); // not a UTR shape
      await request(server()).put(`/finance/settlements/${veteranSettlementId}/paid`).set(as('finance')).send({ paidRef: 'UTR9988776655', paidOn: '2999-01-01' }).expect(400); // not in the future
      const ok = await request(server()).put(`/finance/settlements/${veteranSettlementId}/paid`).set(as('finance')).send({ paidRef: `UTR${stamp}` }).expect(200);
      expect(ok.body).toMatchObject({ status: 'paid', paidRef: `UTR${stamp}` });
      const taken = await prisma.staffSettlement.findFirst({ where: { paidRef: `UTR${stamp}` } });
      expect(taken?.id).toBe(veteranSettlementId);
    });
  });

  describe('closing the exit', () => {
    it('needs the rehire mark; then the existing deactivation closes the account and the exit is closed', async () => {
      await request(server()).post(`/hr/exits/${veteranExitId}/close`).set(as('hr')).expect(400); // no rehire mark yet
      await request(server()).put(`/hr/exits/${veteranExitId}`).set(as('hr')).send({ rehireMark: 'not_eligible' }).expect(200);
      // The field agent is a call/field agent: HR's close uses the usual deactivation (sessions ended).
      const closed = await request(server()).post(`/hr/exits/${veteranExitId}/close`).set(as('hr')).expect(201);
      expect(closed.body).toMatchObject({ status: 'closed', rehireMark: 'not_eligible' });
      const staff = await prisma.staff.findUniqueOrThrow({ where: { id: people.veteran.id } });
      expect(staff.status).toBe('deactivated');
      await request(server()).post(`/hr/exits/${veteranExitId}/close`).set(as('hr')).expect(400); // already closed
      await request(server()).put(`/hr/exits/${veteranExitId}`).set(as('hr')).send({ rehireMark: 'eligible' }).expect(400); // closed is read-only
      // A new exit may be opened for the same person later (one open exit at a time, not one ever).
      const again = await request(server()).post('/hr/exits').set(as('ceo')).send({ staffId: people.veteran.id, reasonCategory: 'other', lastWorkingDay: LAST_DAY }).expect(201);
      expect(again.body.status).toBe('in_progress');
    });
  });

  describe('the settlement rules (CEO settings)', () => {
    it('Finance reads them, only the CEO writes them, and they are audited by name', async () => {
      const read = await request(server()).get('/finance/settlements/settings').set(as('finance')).expect(200);
      expect(read.body).toEqual({ gratuityQualifyingYears: 5, leavePayEnabled: false });
      await request(server()).put('/finance/settlements/settings').set(as('finance')).send({ leavePayEnabled: true }).expect(403);
      await request(server()).put('/finance/settlements/settings').set(as('ceo')).send({ gratuityQualifyingYears: 0 }).expect(400);
      await request(server()).put('/finance/settlements/settings').set(as('ceo')).send({ leavePayEnabled: 'yes' }).expect(400);
      const res = await request(server()).put('/finance/settlements/settings').set(as('ceo')).send({ gratuityQualifyingYears: 7 }).expect(200);
      expect(res.body).toEqual({ gratuityQualifyingYears: 7, leavePayEnabled: false });
      const audit = await prisma.auditLog.findFirst({ where: { action: 'settlement.settings_set', actorId: people.ceo.id } });
      expect(audit).toBeTruthy();
    });
  });
});
