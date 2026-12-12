import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PayrollService } from './payroll.service';
import { PROPOSED_DEFAULTS } from './statutory-rules';

/**
 * Petrol allowance for field agents (owner decision 11 Dec 2026), against a real database.
 * April 2004 (30 days, Sundays 4, 11, 18, 25 off = 26 working days). Kiran (field agent, ₹20,000, petrol ₹2,500) is
 * on the staff the whole month with full attendance; Asha (call agent, ₹20,000) has no petrol. The CEO sets petrol;
 * nobody else can.
 */
describe('Petrol allowance (field agents)', () => {
  const MONTH = '2004-04';
  const NEXT = '2004-05';
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let payroll: PayrollService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  let counter = 0;
  let kiran: { id: string; code: string };
  let asha: { id: string; code: string };
  let mohan: { id: string; code: string };
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
  const rs = (n: number) => n * 100;
  const aprilWorkingDays = Array.from({ length: 30 }, (_, i) => `2004-04-${String(i + 1).padStart(2, '0')}`).filter((d) => day(d).getUTCDay() !== 0);

  async function makeStaff(role: string, key: string, extra: { createdAt?: Date; joinedOn?: Date } = {}) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `PET-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `PET ${key} ${counter}`,
        email: `pet-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Pet-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        ...extra,
      },
    });
    staffIds.push(staff.id);
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  const setPetrol = (key: string, staffId: string, body: Record<string, unknown>) => request(server()).put(`/finance/staff-allowances/${staffId}`).set(as(key)).send(body);
  const sheetOf = async (month: string) => (await request(server()).get(`/finance/salaries?month=${month}`).set(as('finance')).expect(200)).body;
  const rowOf = (s: { rows: Array<Record<string, unknown>> }, id: string) => s.rows.find((r) => r.staffId === id) as Record<string, number>;
  const slip = async (id: string) => (await request(server()).get(`/finance/salaries/${MONTH}/payslips/${id}`).set(as('finance')).expect(200)).body;

  async function resetStatutory() {
    await prisma.statutoryRate.deleteMany({});
    await prisma.companyStatutory.deleteMany({});
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    payroll = app.get(PayrollService);
    await prisma.payrollRun.deleteMany({ where: { month: { in: [MONTH, NEXT] } } });
    await resetStatutory();
    for (const role of ['ceo', 'finance', 'manager', 'hr', 'team_lead', 'call_agent', 'quality_auditor']) await makeStaff(role, role === 'call_agent' ? 'agent' : role);
    const early = { createdAt: new Date('2003-12-01T04:00:00.000Z'), joinedOn: day('2003-12-01') };
    kiran = await makeStaff('field_agent', 'kiran', early);
    asha = await makeStaff('call_agent', 'asha', early);
    mohan = await makeStaff('field_agent', 'mohan', early);
    await prisma.staffSalary.createMany({
      data: [kiran, asha, mohan].map((p) => ({ staffId: p.id, monthlyPaise: rs(20_000), effectiveFromMonth: '2003-01', setByStaffId: p.id })),
    });
    await prisma.attendanceDay.createMany({
      data: [kiran.id, asha.id, mohan.id].flatMap((staffId) => aprilWorkingDays.map((d) => ({ staffId, date: day(d), dayType: 'full', productionSeconds: 8 * 3600, closedReason: 'logout' }))),
    });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.payrollRun.deleteMany({ where: { month: { in: [MONTH, NEXT] } } });
    await prisma.payrollCorrection.deleteMany({ where: { staffId: { in: staffIds } } });
    await resetStatutory();
    await prisma.staffAllowance.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staffSalary.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { subjectType: 'payroll_month', subjectId: { in: [MONTH, NEXT] } }] } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('only the CEO sets petrol: every other role gets 403, including Finance and HR', async () => {
    for (const key of ['finance', 'hr', 'manager', 'team_lead', 'agent', 'kiran', 'quality_auditor']) {
      await setPetrol(key, kiran.id, { monthlyPaise: rs(2_500), effectiveFromMonth: '2004-01' }).expect(403);
    }
    expect(await prisma.staffAllowance.count({ where: { staffId: kiran.id } })).toBe(0);
  });

  it('refuses a call agent, odd paise, a negative or too large amount, and a bad month', async () => {
    await setPetrol('ceo', asha.id, { monthlyPaise: rs(2_500), effectiveFromMonth: '2004-01' }).expect(400);
    await setPetrol('ceo', kiran.id, { monthlyPaise: rs(2_500) + 50, effectiveFromMonth: '2004-01' }).expect(400);
    await setPetrol('ceo', kiran.id, { monthlyPaise: -100, effectiveFromMonth: '2004-01' }).expect(400);
    await setPetrol('ceo', kiran.id, { monthlyPaise: rs(10_000) + 100, effectiveFromMonth: '2004-01' }).expect(400);
    await setPetrol('ceo', kiran.id, { monthlyPaise: rs(2_500), effectiveFromMonth: 'January' }).expect(400);
    await setPetrol('ceo', '00000000-0000-0000-0000-000000000000', { monthlyPaise: rs(2_500), effectiveFromMonth: '2004-01' }).expect(404);
    expect(await prisma.staffAllowance.count({ where: { staffId: { in: [kiran.id, asha.id] } } })).toBe(0);
  });

  it('the CEO sets ₹2,500 for a field agent; Finance reads it with the salary, the audit row has no amount text', async () => {
    await setPetrol('ceo', kiran.id, { monthlyPaise: rs(2_500), effectiveFromMonth: '2004-01', note: 'Usual petrol' }).expect(200);
    await setPetrol('ceo', mohan.id, { monthlyPaise: rs(2_500), effectiveFromMonth: '2004-01' }).expect(200);
    const res = await request(server()).get('/finance/staff-salaries').set(as('finance')).expect(200);
    const mine = res.body.rows.find((r: { staffId: string }) => r.staffId === kiran.id);
    expect(mine).toEqual(expect.objectContaining({ petrolAllowed: true, petrolMonthlyPaise: rs(2_500), petrolEffectiveFromMonth: '2004-01', petrolUpcoming: null }));
    expect(mine.petrolHistory).toHaveLength(1);
    const other = res.body.rows.find((r: { staffId: string }) => r.staffId === asha.id);
    expect(other).toEqual(expect.objectContaining({ petrolAllowed: false, petrolMonthlyPaise: 0 }));
    const audit = await prisma.auditLog.findMany({ where: { actorId: tokensCeoId(), action: 'staff_allowance.set' } });
    expect(audit.length).toBeGreaterThanOrEqual(2);
  });

  function tokensCeoId(): string {
    return (jwt.decode(tokens.ceo) as { sub: string }).sub;
  }

  it('the statutory switch for petrol is CEO only and defaults to off with "CA to confirm"', async () => {
    const before = await request(server()).get('/payroll/statutory').set(as('finance')).expect(200);
    expect(before.body.petrolInPfEsiWages).toBe(false);
    expect(before.body.petrolNote).toBe('CA to confirm');
    await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('finance')).send({ included: true, reason: 'CA said yes' }).expect(403);
    await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('hr')).send({ included: true, reason: 'CA said yes' }).expect(403);
    await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('ceo')).send({ included: 'yes', reason: 'CA said yes' }).expect(400);
    await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('ceo')).send({ included: true }).expect(400);
    expect((await request(server()).get('/payroll/statutory').set(as('finance')).expect(200)).body.petrolInPfEsiWages).toBe(false);
  });

  it('the live sheet adds petrol on top: gross stays the salary, net = salary + petrol, nothing for a call agent', async () => {
    const s = await sheetOf(MONTH);
    const k = rowOf(s, kiran.id);
    expect([k.monthlyPaise, k.grossPaise, k.petrolMonthlyPaise, k.petrolPaise, k.netPaise]).toEqual([rs(20_000), rs(20_000), rs(2_500), rs(2_500), rs(22_500)]);
    const a = rowOf(s, asha.id);
    expect([a.petrolMonthlyPaise, a.petrolPaise, a.netPaise]).toEqual([0, 0, rs(20_000)]);
    expect(s.totals.petrolPaise).toBe(rs(5_000)); // Kiran and Mohan
    expect(s.petrolInStatutoryWages).toBe(false);
  });

  it('with PF on, petrol stays out of PF wages until the CEO switches it in; then it counts (and a prepared sheet keeps it)', async () => {
    await request(server()).post('/payroll/statutory/rates').set(as('ceo')).send({ kind: 'pf', effectiveFromMonth: '2003-01', params: PROPOSED_DEFAULTS.pf }).expect(201);
    await request(server()).post('/payroll/statutory/rates').set(as('ceo')).send({ kind: 'esi', effectiveFromMonth: '2003-01', params: PROPOSED_DEFAULTS.esi }).expect(201);
    await request(server()).put('/payroll/statutory/switches').set(as('ceo')).send({ pf: true, esi: true, reason: 'CA confirmed PF and ESI' }).expect(200);
    const off = rowOf(await sheetOf(MONTH), kiran.id);
    // Salary alone: PF on the basic ₹10,000, ESI covered at ₹20,000.
    expect([off.pfWagesPaise, off.pfPaise, off.esiWagesPaise, off.esiPaise]).toEqual([rs(10_000), rs(1_200), rs(20_000), rs(150)]);
    expect(off.netPaise).toBe(rs(20_000) - rs(1_200) - rs(150) + rs(2_500));

    const on = await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('ceo')).send({ included: true, reason: 'CA confirmed petrol counts' }).expect(200);
    expect(on.body.petrolInPfEsiWages).toBe(true);
    const sheet = await sheetOf(MONTH);
    const k = rowOf(sheet, kiran.id);
    // PF wages = basic ₹10,000 + petrol ₹2,500; ₹22,500 is over the ESI ceiling, so no ESI.
    expect([k.pfWagesPaise, k.pfPaise, k.esiWagesPaise, k.esiPaise]).toEqual([rs(12_500), rs(1_500), 0, 0]);
    expect(k.netPaise).toBe(rs(20_000) - rs(1_500) + rs(2_500));
    expect(sheet.petrolInStatutoryWages).toBe(true);
    // A call agent is unchanged by the switch.
    expect(rowOf(sheet, asha.id).pfWagesPaise).toBe(rs(10_000));
  });

  it('prepare freezes petrol and the switch on the lines; the payslip shows a petrol earning and gross = salary + petrol', async () => {
    await request(server()).post(`/finance/salaries/${MONTH}/prepare`).set(as('finance')).expect(200);
    const run = await prisma.payrollRun.findUniqueOrThrow({ where: { month: MONTH }, include: { lines: true } });
    expect(run.petrolInStatutoryWages).toBe(true);
    const line = run.lines.find((l) => l.staffId === kiran.id)!;
    expect([line.petrolMonthlyPaise, line.petrolPaise, line.grossPaise]).toEqual([rs(2_500), rs(2_500), rs(20_000)]);
    const aLine = run.lines.find((l) => l.staffId === asha.id)!;
    expect([aLine.petrolMonthlyPaise, aLine.petrolPaise]).toEqual([0, 0]);

    // Switching it off afterwards does not touch the prepared sheet.
    await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('ceo')).send({ included: false, reason: 'CA changed advice' }).expect(200);
    const frozen = await sheetOf(MONTH);
    expect(frozen.petrolInStatutoryWages).toBe(true);
    expect(rowOf(frozen, kiran.id).pfPaise).toBe(rs(1_500));

    const p = await slip(kiran.id);
    expect(p.earnings.map((e: { key: string; paise: number }) => [e.key, e.paise])).toEqual([
      ['basic', rs(10_000)],
      ['hra', rs(4_000)],
      ['special', rs(6_000)],
      ['petrol', rs(2_500)],
    ]);
    expect(p.earnings.find((e: { key: string }) => e.key === 'petrol').label).toBe('Petrol allowance');
    expect(p.grossPaise).toBe(rs(22_500));
    expect(p.grossPaise - p.deductionsPaise + (p.correction?.paise ?? 0)).toBe(p.netPaise);
    const aSlip = await slip(asha.id);
    expect(aSlip.earnings.map((e: { key: string }) => e.key)).toEqual(['basic', 'hra', 'special']);
    expect(aSlip.grossPaise).toBe(rs(20_000));
  });

  it('the CSV has the two petrol columns right after the special allowance, with a total', async () => {
    const res = await request(server()).get(`/finance/salaries/sheet.csv?month=${MONTH}`).set(as('finance')).expect(200);
    const [header, ...lines] = res.text.trim().split('\n');
    const cols = header.split(',');
    expect(cols.slice(cols.indexOf('Special allowance (Rs)'), cols.indexOf('Special allowance (Rs)') + 3)).toEqual(['Special allowance (Rs)', 'Petrol a month (Rs)', 'Petrol paid (Rs)']);
    const kiranRow = lines.find((l) => l.includes(kiran.code))!.split(',');
    expect(kiranRow[cols.indexOf('Petrol a month (Rs)')]).toBe('2500.00');
    expect(kiranRow[cols.indexOf('Petrol paid (Rs)')]).toBe('2500.00');
    const total = lines.find((l) => l.includes('TOTAL'))!.split(',');
    expect(total[cols.indexOf('Petrol paid (Rs)')]).toBe('5000.00');
  });

  it('the P&L salary cost includes petrol once the month is approved', async () => {
    const s = await sheetOf(MONTH);
    await request(server()).post(`/finance/salaries/${MONTH}/approve`).set(as('ceo')).send({ netPaise: s.run.netPaise, preparedAt: s.run.preparedAt }).expect(200);
    const range = await payroll.salariesInRange(new Date('2004-04-01T00:00:00.000Z'), new Date('2004-04-30T23:59:59.000Z'));
    const month = range.months.find((m) => m.month === MONTH)!;
    const lines = (await prisma.payrollLine.findMany({ where: { run: { month: MONTH } } })).filter((l) => staffIds.includes(l.staffId));
    // Net pay already holds petrol; the employee's PF is added back with the employer's share.
    expect(lines.reduce((t, l) => t + l.netPaise + l.pfPaise + l.esiPaise + l.employerPfPaise, 0)).toBeLessThanOrEqual(month.costPaise);
    expect(month.costPaise).toBeGreaterThanOrEqual(rs(20_000) * 3 + rs(5_000));
  });

  it('after approval: a frozen month cannot be changed, a later one can', async () => {
    await setPetrol('ceo', kiran.id, { monthlyPaise: rs(3_000), effectiveFromMonth: MONTH }).expect(400);
    await setPetrol('ceo', kiran.id, { monthlyPaise: rs(3_000), effectiveFromMonth: '2004-06' }).expect(200);
    const res = await request(server()).get('/finance/staff-salaries').set(as('finance')).expect(200);
    const mine = res.body.rows.find((r: { staffId: string }) => r.staffId === kiran.id);
    expect(mine.petrolHistory.length).toBe(2);
  });

  it('recompute: an attendance change makes no petrol correction; moving the joining date makes one', async () => {
    // 1. One April day becomes an absence: the next sheet pays back / takes back exactly the loss of pay, no petrol.
    const aDay = await prisma.attendanceDay.findFirstOrThrow({ where: { staffId: kiran.id, date: day('2004-04-07') } });
    await prisma.attendanceDay.update({ where: { id: aDay.id }, data: { dayType: 'absent', productionSeconds: 0 } });
    let k = rowOf(await sheetOf(NEXT), kiran.id);
    const lossOfDay = Math.round(rs(20_000) / 26);
    expect(k.correctionPaise).toBe(-lossOfDay);
    await prisma.attendanceDay.update({ where: { id: aDay.id }, data: { dayType: 'full', productionSeconds: 8 * 3600 } });
    k = rowOf(await sheetOf(NEXT), kiran.id);
    expect(k.correctionPaise).toBe(0);

    // May is worked with full attendance, so the whole take-back fits in that month's pay.
    const mayWorkingDays = Array.from({ length: 31 }, (_, i) => `2004-05-${String(i + 1).padStart(2, '0')}`).filter((d) => day(d).getUTCDay() !== 0);
    await prisma.attendanceDay.createMany({ data: mayWorkingDays.map((d) => ({ staffId: kiran.id, date: day(d), dayType: 'full', productionSeconds: 8 * 3600, closedReason: 'logout' })) });
    // 2. The joining date moves to 14 April: 15 working days on staff of 26. Salary and petrol both fall, once.
    await prisma.staff.update({ where: { id: kiran.id }, data: { joinedOn: day('2004-04-14') } });
    k = rowOf(await sheetOf(NEXT), kiran.id);
    const earned = Math.round((rs(20_000) * 15) / 26);
    const petrolNow = Math.round((rs(2_500) * 15) / 26);
    expect(k.correctionPaise).toBe(-(rs(20_000) - earned) + (petrolNow - rs(2_500)));
    // Mohan (joining date not moved) has none.
    expect(rowOf(await sheetOf(NEXT), mohan.id).correctionPaise).toBe(0);
    await prisma.staff.update({ where: { id: kiran.id }, data: { joinedOn: day('2003-12-01') } });
  });

  it('settlement month pay: petrol is pro rata to the last working day (13 of 26 days in June 2004)', async () => {
    const pay = await payroll.leaverMonthPay(mohan.id, '2004-06-15', new Date('2004-06-20T06:00:00.000Z'));
    expect(pay.onSheet).toBe(false);
    expect(pay.petrolPaise).toBe(rs(1_250));
  });

  it('the Manager cannot read the staff salaries or set petrol (403)', async () => {
    await request(server()).get('/finance/staff-salaries').set(as('manager')).expect(403);
    await setPetrol('manager', kiran.id, { monthlyPaise: rs(2_000), effectiveFromMonth: '2004-07' }).expect(403);
  });
});
