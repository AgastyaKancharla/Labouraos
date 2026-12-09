import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PROPOSED_DEFAULTS } from './statutory-rules';

/**
 * HR wave 1b: statutory lines on the salary sheet, against a real database.
 * February 2004 (29 days, Sundays 1, 8, 15, 22, 29 off): two people on the staff the whole month with full
 * attendance. Asha ₹20,000, Bala ₹30,000. Nothing is deducted until the CEO has saved numbers and switched a
 * deduction on; a prepared sheet keeps what it was prepared with.
 */
describe('Payroll statutory deductions (HR wave 1b)', () => {
  const MONTH = '2004-02';
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  let counter = 0;
  let asha: { id: string; code: string };
  let bala: { id: string; code: string };
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const day = (d: string) => new Date(`${d}T00:00:00.000Z`);
  const rs = (n: number) => n * 100;
  const febWorkingDays = Array.from({ length: 29 }, (_, i) => `2004-02-${String(i + 1).padStart(2, '0')}`).filter((d) => day(d).getUTCDay() !== 0);

  async function makeStaff(role: string, key: string, extra: { createdAt?: Date; joinedOn?: Date } = {}) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `PST-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `PST ${key} ${counter}`,
        email: `pst-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Pst-Password-1', 4),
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

  const prepare = async () => (await request(server()).post(`/finance/salaries/${MONTH}/prepare`).set(as('finance')).expect(200)).body;
  const sheet = async () => (await request(server()).get(`/finance/salaries?month=${MONTH}`).set(as('finance')).expect(200)).body;
  const rowOf = (s: { rows: Array<Record<string, number | string>> }, id: string) => s.rows.find((r) => r.staffId === id) as unknown as Record<string, number>;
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
    await prisma.payrollRun.deleteMany({ where: { month: MONTH } });
    await resetStatutory();
    await makeStaff('ceo', 'ceo');
    await makeStaff('finance', 'finance');
    await makeStaff('manager', 'manager');
    asha = await makeStaff('call_agent', 'asha', { createdAt: new Date('2003-12-01T04:00:00.000Z'), joinedOn: day('2003-12-01') });
    bala = await makeStaff('call_agent', 'bala', { createdAt: new Date('2003-12-01T04:00:00.000Z'), joinedOn: day('2003-12-01') });
    await prisma.staffSalary.createMany({
      data: [
        { staffId: asha.id, monthlyPaise: rs(20_000), effectiveFromMonth: '2003-01', setByStaffId: asha.id },
        { staffId: bala.id, monthlyPaise: rs(30_000), effectiveFromMonth: '2003-01', setByStaffId: bala.id },
      ],
    });
    await prisma.attendanceDay.createMany({
      data: [asha.id, bala.id].flatMap((staffId) => febWorkingDays.map((d) => ({ staffId, date: day(d), dayType: 'full', productionSeconds: 8 * 3600, closedReason: 'logout' }))),
    });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.payrollRun.deleteMany({ where: { month: MONTH } });
    await prisma.payrollCorrection.deleteMany({ where: { staffId: { in: staffIds } } });
    await resetStatutory();
    await prisma.staffSalary.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { subjectType: 'payroll_month', subjectId: MONTH }] } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('deducts nothing by default: no switch, no numbers, the old "added after registration" lines', async () => {
    await prepare();
    const s = await sheet();
    expect(s.statutory.note).toBe('Added after company registration');
    for (const id of [asha.id, bala.id]) {
      const r = rowOf(s, id);
      expect(r.pfPaise + r.esiPaise + r.professionalTaxPaise + r.lwfPaise + r.employerPfPaise + r.employerEsiPaise + r.employerLwfPaise).toBe(0);
    }
    expect(rowOf(s, asha.id).netPaise).toBe(rs(20_000));
    expect((await prisma.payrollRun.findUniqueOrThrow({ where: { month: MONTH } })).statutoryApplied).toEqual([]);
    const p = await slip(asha.id);
    expect(p.deductions.find((d: { key: string }) => d.key === 'pf')).toEqual(expect.objectContaining({ paise: 0, note: 'Added after company registration' }));
    expect(p.employerContributions).toEqual([]);
  });

  it('saving numbers alone changes nothing; switching on applies them to the next prepared sheet', async () => {
    const save = (kind: string, params: unknown) => request(server()).post('/payroll/statutory/rates').set(as('ceo')).send({ kind, effectiveFromMonth: '2003-01', params }).expect(201);
    await save('pf', PROPOSED_DEFAULTS.pf);
    await save('esi', PROPOSED_DEFAULTS.esi);
    await save('pt', PROPOSED_DEFAULTS.pt);
    await save('lwf', { employeePaise: rs(50), employerPaise: rs(100), months: [2] });
    await prepare();
    expect(rowOf(await sheet(), asha.id).pfPaise).toBe(0);

    await request(server()).put('/payroll/statutory/switches').set(as('ceo')).send({ pf: true, esi: true, pt: true, lwf: true, reason: 'CA confirmed all four' }).expect(200);
    await prepare();
    const s = await sheet();
    const a = rowOf(s, asha.id);
    const b = rowOf(s, bala.id);

    // Asha ₹20,000: PF on basic ₹10,000 = ₹1,200; ESI 0.75% = ₹150; no PT; LWF ₹50.
    expect([a.pfPaise, a.esiPaise, a.professionalTaxPaise, a.lwfPaise]).toEqual([rs(1_200), rs(150), 0, rs(50)]);
    expect(a.deductionsPaise).toBe(rs(1_400));
    expect(a.netPaise).toBe(rs(20_000) - rs(1_400));
    expect([a.employerPfPaise, a.employerEsiPaise, a.employerLwfPaise]).toEqual([rs(1_300), rs(650), rs(100)]);
    expect([a.pfWagesPaise, a.esiWagesPaise]).toEqual([rs(10_000), rs(20_000)]);
    // Bala ₹30,000: PF on basic ₹15,000 = ₹1,800; above the ESI ceiling; February PT ₹300; LWF ₹50.
    expect([b.pfPaise, b.esiPaise, b.professionalTaxPaise, b.lwfPaise]).toEqual([rs(1_800), 0, rs(300), rs(50)]);
    expect(b.netPaise).toBe(rs(30_000) - rs(2_150));

    expect(s.totals.deductionsPaise).toBe(rs(1_400) + rs(2_150));
    expect(s.statutory.lines.map((l: { key: string; paise: number; deducting: boolean }) => [l.key, l.paise, l.deducting])).toEqual([
      ['pf', rs(3_000), true],
      ['esi', rs(150), true],
      ['professional_tax', rs(300), true],
      ['lwf', rs(100), true],
    ]);
    expect(s.statutory.employer).toEqual({ pfPaise: rs(1_300) + b.employerPfPaise, esiPaise: rs(650), lwfPaise: rs(200) });
    expect((await prisma.payrollRun.findUniqueOrThrow({ where: { month: MONTH } })).statutoryApplied).toEqual(['pf', 'esi', 'pt', 'lwf']);

    const p = await slip(asha.id);
    expect(p.deductions.filter((d: { key: string }) => ['pf', 'esi', 'professional_tax', 'lwf'].includes(d.key)).map((d: { key: string; paise: number; note: string | null }) => [d.key, d.paise, d.note])).toEqual([
      ['pf', rs(1_200), null],
      ['esi', rs(150), null],
      ['professional_tax', 0, null], // switched on, does not apply to this person: ₹0, no "after registration" note
      ['lwf', rs(50), null],
    ]);
    expect(p.employerContributions.map((e: { key: string }) => e.key)).toEqual(['employer_pf', 'employer_esi', 'employer_lwf']);
    expect(p.netPaise).toBe(a.netPaise);
  });

  it('the CSV carries the new columns and the totals still add up', async () => {
    const res = await request(server()).get(`/finance/reports/salary-sheet.csv?month=${MONTH}`).set(as('finance')).expect(200);
    const [header, ...lines] = res.text.trim().split('\n');
    expect(header).toContain('LWF (Rs),Employer PF (Rs),Employer ESI (Rs),Employer LWF (Rs)');
    expect(lines.length).toBe(3); // two people and the total row
  });

  it('a prepared sheet keeps what it was prepared with; switching off applies from the next preparation', async () => {
    await request(server()).put('/payroll/statutory/switches').set(as('ceo')).send({ pf: false, reason: 'CA changed advice' }).expect(200);
    expect(rowOf(await sheet(), asha.id).pfPaise).toBe(rs(1_200)); // frozen
    await prepare();
    const s = await sheet();
    expect(rowOf(s, asha.id).pfPaise).toBe(0);
    expect(rowOf(s, asha.id).esiPaise).toBe(rs(150));
    expect((await prisma.payrollRun.findUniqueOrThrow({ where: { month: MONTH } })).statutoryApplied).toEqual(['esi', 'pt', 'lwf']);
  });

  it('the Manager cannot read the sheet or the payslip (no money, 403)', async () => {
    await request(server()).get(`/finance/salaries?month=${MONTH}`).set(as('manager')).expect(403);
    await request(server()).get(`/finance/salaries/${MONTH}/payslips/${asha.id}`).set(as('manager')).expect(403);
  });
});
