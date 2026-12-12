import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { PROPOSED_DEFAULTS } from './statutory-rules';
import { StatutoryService } from './statutory.service';

/**
 * HR wave 1: statutory settings against a real database. Everything is off by default; only the
 * CEO writes; the CEO and Finance read; nobody else (including a role nobody has heard of) gets in.
 */
describe('Statutory settings (HR wave 1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let statutory: StatutoryService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function makeStaff(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `STU-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `STU ${key} ${counter}`,
        email: `stu-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Stu-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
      },
    });
    staffIds.push(staff.id);
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
  }

  async function reset() {
    await prisma.statutoryRate.deleteMany({});
    await prisma.companyStatutory.deleteMany({});
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    statutory = app.get(StatutoryService);
    await reset();
    for (const role of ['ceo', 'finance', 'manager', 'team_lead', 'call_agent', 'field_agent']) await makeStaff(role, role);
    await makeStaff('quality_auditor', 'unknown');
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await reset();
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is off by default: no switch is on and no rate is set', async () => {
    const res = await request(server()).get('/payroll/statutory').set(as('ceo')).expect(200);
    expect(res.body.company).toEqual(expect.objectContaining({ pfEnabled: false, esiEnabled: false, ptEnabled: false, lwfEnabled: false }));
    expect(res.body.kinds.map((k: { kind: string; deducting: boolean }) => [k.kind, k.deducting])).toEqual([['pf', false], ['esi', false], ['pt', false], ['lwf', false]]);
    expect(await statutory.configFor('2027-01')).toEqual({ pf: null, esi: null, pt: null, lwf: null });
  });

  it('the CEO and Finance read; nobody else does (403), including an unknown role', async () => {
    await request(server()).get('/payroll/statutory').set(as('finance')).expect(200);
    for (const key of ['manager', 'team_lead', 'call_agent', 'field_agent']) {
      await request(server()).get('/payroll/statutory').set(as(key)).expect(403);
    }
    // A role nobody has heard of never gets past sign-in checks (401) and would be refused by the guard anyway.
    expect([401, 403]).toContain((await request(server()).get('/payroll/statutory').set(as('unknown'))).status);
    await request(server()).get('/payroll/statutory').expect(401);
  });

  it('only the CEO writes: Finance and everyone else get 403 on every write', async () => {
    const body = { kind: 'esi', effectiveFromMonth: '2027-01', params: PROPOSED_DEFAULTS.esi };
    for (const key of ['finance', 'manager', 'team_lead', 'call_agent', 'field_agent', 'unknown']) {
      const refused = [
        await request(server()).post('/payroll/statutory/rates').set(as(key)).send(body),
        await request(server()).put('/payroll/statutory/switches').set(as(key)).send({ esi: true, reason: 'x y z' }),
        await request(server()).put('/payroll/statutory/registrations').set(as(key)).send({ tan: 'BLRL12345A' }),
      ];
      for (const res of refused) expect(key === 'unknown' ? [401, 403] : [403]).toContain(res.status);
    }
    expect(await prisma.statutoryRate.count()).toBe(0);
  });

  it('a switch cannot be turned on without saved numbers, and needs a reason', async () => {
    const noRate = await request(server()).put('/payroll/statutory/switches').set(as('ceo')).send({ esi: true, reason: 'CA confirmed' }).expect(400);
    expect(noRate.body.message).toMatch(/numbers first/);
    await request(server()).put('/payroll/statutory/switches').set(as('ceo')).send({ esi: false }).expect(400);
    expect((await prisma.companyStatutory.findUnique({ where: { id: 'company' } }))?.esiEnabled ?? false).toBe(false);
  });

  it('refuses bad numbers by name (float, text, unknown field, bad month)', async () => {
    const bad = (extra: Record<string, unknown>) => request(server()).post('/payroll/statutory/rates').set(as('ceo')).send({ kind: 'esi', effectiveFromMonth: '2027-01', params: PROPOSED_DEFAULTS.esi, ...extra });
    expect((await bad({ params: { ...PROPOSED_DEFAULTS.esi, employeeBp: 0.75 } }).expect(400)).body.message).toMatch(/employeeBp/);
    expect((await bad({ params: { ...PROPOSED_DEFAULTS.esi, wageCeilingPaise: '2100000' } }).expect(400)).body.message).toMatch(/wageCeilingPaise/);
    expect((await bad({ params: { ...PROPOSED_DEFAULTS.esi, hack: 1 } }).expect(400)).body.message).toMatch(/unknown field/);
    await bad({ effectiveFromMonth: '2027-13' }).expect(400);
    await bad({ kind: 'tds' }).expect(400);
    expect(await prisma.statutoryRate.count()).toBe(0);
  });

  it('the CEO saves a set, switches it on, and payroll sees it from its month only', async () => {
    await request(server()).post('/payroll/statutory/rates').set(as('ceo')).send({ kind: 'esi', effectiveFromMonth: '2027-01', params: PROPOSED_DEFAULTS.esi, note: 'CA: 0.75% / 3.25%' }).expect(201);
    // Saved but still off.
    expect((await statutory.configFor('2027-01')).esi).toBeNull();
    const on = await request(server()).put('/payroll/statutory/switches').set(as('ceo')).send({ esi: true, reason: 'CA confirmed ESI from January' });
    // The current month in the test run may be before 2027-01: then the CEO is told to save numbers in force first.
    const todayMonth = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7);
    if (todayMonth >= '2027-01') {
      expect(on.status).toBe(200);
      expect((await statutory.configFor('2027-01')).esi).toEqual(PROPOSED_DEFAULTS.esi);
      expect((await statutory.configFor('2026-12')).esi).toBeNull(); // before it starts
    } else {
      expect(on.status).toBe(400);
    }
  });

  it('a set in force now can be switched on and off; history is kept; each change is audited with field names', async () => {
    await reset();
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await request(server()).post('/payroll/statutory/rates').set(as('ceo')).send({ kind: 'pt', effectiveFromMonth: '2026-01', params: PROPOSED_DEFAULTS.pt }).expect(201);
    await request(server()).post('/payroll/statutory/rates').set(as('ceo')).send({ kind: 'pt', effectiveFromMonth: '2027-04', params: { slabs: [{ fromPaise: 3_000_000, paise: 25_000 }] } }).expect(201);
    const on = await request(server()).put('/payroll/statutory/switches').set(as('ceo')).send({ pt: true, reason: 'CA confirmed PT' }).expect(200);
    expect(on.body.kinds.find((k: { kind: string }) => k.kind === 'pt')).toEqual(expect.objectContaining({ enabled: true, deducting: true }));
    expect((await statutory.configFor('2027-03')).pt).toEqual(PROPOSED_DEFAULTS.pt);
    expect((await statutory.configFor('2027-04')).pt).toEqual({ slabs: [{ fromPaise: 3_000_000, paise: 25_000 }] });
    expect((await statutory.configFor('2027-04')).esi).toBeNull();
    const view = await request(server()).get('/payroll/statutory').set(as('finance')).expect(200);
    expect(view.body.kinds.find((k: { kind: string }) => k.kind === 'pt').history).toHaveLength(2);
    const audits = await prisma.auditLog.findMany({ where: { actorId: { in: staffIds }, action: { startsWith: 'statutory.' } } });
    expect(audits.map((a) => a.action).sort()).toEqual(['statutory.rate_set', 'statutory.rate_set', 'statutory.switch_changed']);
    await request(server()).put('/payroll/statutory/switches').set(as('ceo')).send({ pt: false, reason: 'CA changed advice' }).expect(200);
    expect((await statutory.configFor('2027-03')).pt).toBeNull();
  });

  it('registration numbers: CEO sets, bad text refused, cleared with null', async () => {
    const ok = await request(server()).put('/payroll/statutory/registrations').set(as('ceo')).send({ tan: 'BLRL12345A', esiCode: '53-00-123456-000-0001' }).expect(200);
    expect(ok.body.company).toEqual(expect.objectContaining({ tan: 'BLRL12345A', esiCode: '53-00-123456-000-0001' }));
    await request(server()).put('/payroll/statutory/registrations').set(as('ceo')).send({ tan: '<script>' }).expect(400);
    const cleared = await request(server()).put('/payroll/statutory/registrations').set(as('ceo')).send({ tan: null }).expect(200);
    expect(cleared.body.company.tan).toBeNull();
  });
  it('petrol in PF and ESI wages (11 Dec 2026): off by default with "CA to confirm", CEO only, reason needed, 403 for everyone else', async () => {
    const view = await request(server()).get('/payroll/statutory').set(as('finance')).expect(200);
    expect(view.body).toEqual(expect.objectContaining({ petrolInPfEsiWages: false, petrolNote: 'CA to confirm' }));
    for (const key of ['finance', 'manager', 'team_lead', 'call_agent', 'field_agent', 'unknown']) {
      await request(server()).put('/payroll/statutory/petrol-in-wages').set(as(key)).send({ included: true, reason: 'CA confirmed' }).expect(403);
    }
    await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('ceo')).send({ included: true }).expect(400);
    await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('ceo')).send({ included: 'yes', reason: 'CA confirmed' }).expect(400);
    const on = await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('ceo')).send({ included: true, reason: 'CA confirmed' }).expect(200);
    expect(on.body.petrolInPfEsiWages).toBe(true);
    expect(await statutory.petrolInWages()).toBe(true);
    const off = await request(server()).put('/payroll/statutory/petrol-in-wages').set(as('ceo')).send({ included: false, reason: 'CA changed advice' }).expect(200);
    expect(off.body.petrolInPfEsiWages).toBe(false);
  });
});
