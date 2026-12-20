import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { collectControllers, walkRoutes } from '../../test-support/route-walk';

/**
 * Owner decision 15 Dec 2026: HR sees a person's pay on the offer and appointment letters only. This sweeps every GET
 * route that admits HR with a person's salary, petrol allowance and joiner pay in the database, and shows that no
 * answer carries any of those amounts, except the two answers that are meant to (the joiner rows, and a person's letters).
 */
describe('HR is money-blind on every route except the joiner rows and a person\'s letters', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  // Letters, not the raw clock: a millisecond stamp like 1797776187650 holds the sentinel "18765" and put a false
  // "money" hit on every route that lists these staff codes (CI, 20 Dec 2026).
  const stamp = Date.now().toString(36).replace(/[0-9]/g, (d) => 'abcdefghij'[Number(d)]!);
  const ids: string[] = [];
  let hrToken = '';
  let personId = '';
  const SALARY = 7_654_300;
  const PETROL = 3_210_000;
  const JOINER = [1_234_500, 1_876_500];
  /** Every way those amounts could be written: raw paise, and rupees with and without a comma. */
  const SENTINELS = ['7654300', '76,543', '76543', '3210000', '32,100', '32100', '1234500', '12,345', '12345', '1876500', '18,765', '18765'];
  const EXPECTED_WITH_MONEY = ['GET /hr/joiners/', 'GET /hr/people/:id/letters'];
  // (the letters route is listed so the sweep is known to have reached it)

  async function make(role: string, key: string) {
    const staff = await prisma.staff.create({
      data: { code: `MS-${role.slice(0, 3).toUpperCase()}-${stamp}-${key}`, name: `MS ${key} ${stamp}`, email: `ms-${key}-${stamp}@laboura.local`, passwordHash: await bcrypt.hash('Ms-Password-1', 4), role, city: 'Bengaluru', status: 'active', joinedOn: new Date('2026-12-01T00:00:00Z') },
    });
    ids.push(staff.id);
    return staff;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    const jwt = app.get(JwtService);
    const hr = await make('hr', 'hr');
    const ceo = await make('ceo', 'ceo');
    const person = await make('call_agent', 'person');
    personId = person.id;
    hrToken = jwt.sign({ sub: hr.id, email: hr.email, role: 'hr', code: hr.code, teamLeadId: null });
    await prisma.staffSalary.create({ data: { staffId: person.id, monthlyPaise: SALARY, effectiveFromMonth: '2026-12', setByStaffId: ceo.id } });
    await prisma.staffAllowance.create({ data: { staffId: person.id, kind: 'petrol', monthlyPaise: PETROL, effectiveFromMonth: '2026-12', setByStaffId: ceo.id } });
    await prisma.hrJoinerRequest.create({ data: { name: person.name, role: 'call_agent', joinedOn: new Date('2026-12-21T00:00:00Z'), requestedByStaffId: hr.id, status: 'login_created', staffId: person.id, probationPaise: JOINER[0], confirmedPaise: JOINER[1], paySet: true } });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.hrJoinerRequest.deleteMany({ where: { OR: [{ staffId: { in: ids } }, { requestedByStaffId: { in: ids } }] } });
    await prisma.staffAllowance.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staffSalary.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: ids } }, { entityCode: { startsWith: `MS-` } }] } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staffProfile.deleteMany({ where: { staffId: { in: ids } } });
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  const routes = () =>
    collectControllers(AppModule)
      .flatMap(walkRoutes)
      .filter((r) => !r.isPublic && r.method === 'GET' && r.roles.includes('hr'))
      .filter((r) => !r.label.includes('/file') && !r.label.includes('/scan') && !r.label.includes('/csv') && !r.label.includes('/live/'));

  it('no HR route answers with a salary, a petrol allowance or a joiner pay, except the two meant to', async () => {
    const checked: string[] = [];
    const withMoney: string[] = [];
    for (const route of routes()) {
      const path = route.label.replace(/^GET /, '');
      // A route with an id of something else (a case, a review, a course) cannot be called without that thing: skip it.
      const params: string[] = path.match(/:\w+/g) ?? [];
      if (params.some((p) => p !== ':id' && p !== ':list')) continue;
      const personRoute = path.startsWith('/hr/people/') || path.startsWith('/hr/performance/people/');
      if (params.includes(':id') && !personRoute) continue;
      const url = path.replace(':id', personId).replace(':list', 'onboarding');
      const res = await request(app.getHttpServer()).get(url).set({ Authorization: `Bearer ${hrToken}` });
      checked.push(route.label);
      if (res.status !== 200) continue;
      const text = JSON.stringify(res.body);
      if (SENTINELS.some((s) => text.includes(s))) withMoney.push(route.label);
    }
    expect(checked.length).toBeGreaterThan(20);
    expect(checked).toEqual(expect.arrayContaining(EXPECTED_WITH_MONEY));
    // The joiner rows carry the joiner pay. A person's letters carry an amount only inside an offer or appointment letter
    // (proved in hr-letters.e2e.spec.ts); this person has none, so only the joiner rows answer with money here.
    expect(withMoney).toEqual(['GET /hr/joiners/']);
  }, 120_000);

  it('what HR reads on the joiner rows is the joiner pay and nothing of the salary or the petrol', async () => {
    const res = await request(app.getHttpServer()).get('/hr/joiners').set({ Authorization: `Bearer ${hrToken}` }).expect(200);
    const text = JSON.stringify(res.body);
    expect(text).toContain('1234500');
    for (const s of ['7654300', '76,543', '3210000', '32,100']) expect(text).not.toContain(s);
  });
});
