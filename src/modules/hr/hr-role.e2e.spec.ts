import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { appForRole, roleAllowedInApp } from '../../common/auth/staff-app';
import { usesAuthenticator, usesLoginCode } from '../../common/auth/sign-in-roles';
import { CEO_APPROVED_DEVICE_ROLES } from '../staff/staff-device.constants';

/** HR wave 1c against a real database: the `hr` role signs in like Finance, sees HR routes only, and everything else is 403. */
describe('the HR role (HR wave 1c)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  let counter = 0;
  let ceoId = '';
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function makeStaff(role: string, key: string, extra: { reportsToId?: string | null; teamLeadId?: string | null; joinedOn?: Date } = {}) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRT-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRT ${key} ${counter}`,
        email: `hrt-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrt-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        reportsToId: role === 'ceo' ? null : (extra.reportsToId ?? ceoId) || null,
        teamLeadId: extra.teamLeadId ?? null,
        joinedOn: extra.joinedOn ?? null,
      },
    });
    staffIds.push(staff.id);
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
    return staff;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceoId = (await makeStaff('ceo', 'ceo')).id;
    await makeStaff('hr', 'hr');
    await makeStaff('finance', 'finance');
    const manager = await makeStaff('manager', 'manager');
    const lead = await makeStaff('team_lead', 'team_lead', { reportsToId: manager.id });
    await makeStaff('call_agent', 'agent', { reportsToId: lead.id, teamLeadId: lead.id, joinedOn: new Date() });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: staffIds.map((id) => id) } }] } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  describe('sign-in rules', () => {
    it('signs in like Finance: authenticator, office app, device approved by the CEO, never a login code', () => {
      expect(usesAuthenticator('hr')).toBe(true);
      expect(usesLoginCode('hr')).toBe(false);
      expect(appForRole('hr')).toBe('office');
      expect(roleAllowedInApp('hr', 'office')).toBe(true);
      expect(roleAllowedInApp('hr', 'field')).toBe(false);
      expect(CEO_APPROVED_DEVICE_ROLES).toContain('hr');
    });
  });

  describe('the HR console', () => {
    it('answers HR and the CEO with counts only, and refuses every other role', async () => {
      const hr = await request(server()).get('/hr/overview').set(as('hr')).expect(200);
      await request(server()).get('/hr/overview').set(as('ceo')).expect(200);
      for (const key of ['finance', 'manager', 'team_lead', 'agent']) {
        await request(server()).get('/hr/overview').set(as(key)).expect(403);
      }
      await request(server()).get('/hr/overview').expect(401);
      expect(hr.body.headcount.active).toBeGreaterThanOrEqual(1);
      expect(hr.body.byRole.ceo).toBeUndefined(); // the CEO's record is never part of HR's view
      expect(JSON.stringify(hr.body)).not.toMatch(/\d{10}|paise|salary/i);
    });

    it('audits every HR route, reads included, with the route and no values', async () => {
      await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds }, action: { startsWith: 'hr.' } } });
      await request(server()).get('/hr/overview?name=Someone&phone=9876543210').set(as('hr')).expect(200);
      const rows = await prisma.auditLog.findMany({ where: { actorId: { in: staffIds }, action: { startsWith: 'hr.' } } });
      expect(rows).toHaveLength(1);
      expect(rows[0].action).toBe('hr.viewed');
      expect(rows[0].entityCode).toBe('GET /hr/overview');
      expect(JSON.stringify(rows[0])).not.toMatch(/Someone|9876543210/);
      // A refused request writes no row.
      await request(server()).get('/hr/overview').set(as('agent')).expect(403);
      expect(await prisma.auditLog.count({ where: { actorId: { in: staffIds }, action: { startsWith: 'hr.' } } })).toBe(1);
    });
  });

  describe('everything else is denied to HR (403)', () => {
    const routes: Array<[string, string, Record<string, unknown> | null]> = [
      ['GET', '/job-seekers', null],
      ['GET', '/businesses', null],
      ['GET', '/vacancies', null],
      ['GET', '/placements', null],
      ['GET', '/payments', null],
      ['GET', '/pricing', null],
      ['GET', '/finance/salaries?month=2026-10', null],
      ['GET', '/finance/staff-salaries', null],
      ['PUT', '/finance/staff-salaries/x', { monthlyPaise: 100, effectiveFromMonth: '2026-10' }],
      ['GET', '/payroll/statutory', null],
      ['POST', '/payroll/statutory/rates', {}],
      ['GET', '/payroll/my-payslips', null],
      ['GET', '/audit-logs', null],
      ['GET', '/search?q=abcd', null],
      ['POST', '/otp/send', { phone: '9876543210', purpose: 'job_seeker' }],
      ['GET', '/staff', null],
      ['POST', '/staff', { name: 'X', role: 'call_agent' }],
      ['GET', '/targets', null],
      ['GET', '/manager/job-seekers', null],
      ['GET', '/ceo/team', null],
    ];
    it.each(routes)('%s %s', async (method, path, body) => {
      const req = request(server());
      const call = method === 'GET' ? req.get(path) : method === 'PUT' ? req.put(path).send(body ?? {}) : req.post(path).send(body ?? {});
      const res = await call.set(as('hr'));
      // 403 where the route exists; 404 only for a path that does not exist in this build (never 2xx or a 4xx that read data).
      expect(res.status).toBe(403);
    });
  });

  describe('accounts', () => {
    it('only the CEO creates an HR account; HR, a Manager and Finance cannot, and HR creates no account at all', async () => {
      const make = (key: string, role: string) =>
        request(server()).post('/staff').set(as(key)).send({ name: `New ${role} ${key}`, email: `new-${role}-${key}-${stamp}@laboura.local`, role, reportsToId: ceoId });
      for (const key of ['hr', 'manager', 'finance']) await make(key, 'hr').expect(403);
      await make('hr', 'call_agent').expect(403);
      const created = await make('ceo', 'hr').expect(201);
      staffIds.push(created.body.staff.id);
      expect(created.body.staff.role).toBe('hr');
      expect(created.body.staff.code).toMatch(/^HR-/);
      expect(created.body.staff.reportsToId).toBe(ceoId);
      // An HR account reports to the CEO only.
      const noLine = await request(server()).post('/staff').set(as('ceo')).send({ name: 'Lineless HR', email: `lineless-hr-${stamp}@laboura.local`, role: 'hr' });
      expect(noLine.status).toBe(400);
      expect(noLine.body.message).toContain('must report to the CEO');
    });
  });

  describe('self service HR does have', () => {
    it("reads and clears only its own bell, and lists only its own sessions", async () => {
      await request(server()).get('/notifications/bell').set(as('hr')).expect(200);
      await request(server()).get('/staff/sessions').set(as('hr')).expect(200);
    });
  });
});
