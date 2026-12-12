import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { HrClock } from '../hr-letters/hr-clock';
import { REVEAL_LIMIT_PER_HOUR } from '../hr/hr-people.service';

/** Group accident insurance (11 Dec 2026). Real database. */
describe('HR group accident insurance', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const policyIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  const nowMs = Date.now();
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const dayFrom = (offset: number) => new Date(nowMs + 5.5 * 3600_000 + offset * 86_400_000).toISOString().slice(0, 10);

  async function makeStaff(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: { code: `INS-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`, name: `INS ${key} ${stamp}`, email: `ins-${key}-${stamp}-${counter}@laboura.local`, passwordHash: await bcrypt.hash('Ins-Password-1', 4), role, city: 'Bengaluru', status: 'active', joinedOn: new Date('2026-12-01T00:00:00Z') },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(HrClock).useValue({ now: () => new Date(nowMs) }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead'], ['call_agent', 'agent'], ['field_agent', 'field'], ['quality_auditor', 'auditor']] as const) {
      await makeStaff(role, key);
    }
    // Only this test's policy may be active.
    await prisma.groupInsurancePolicy.updateMany({ where: { status: 'active' }, data: { status: 'ended' } });
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: [...policyIds, ...Object.values(people).map((p) => p.code)] } }] } });
    await prisma.staffInsuranceMember.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.groupInsurancePolicy.deleteMany({ where: { id: { in: policyIds } } });
    await prisma.staffChecklistItem.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const newPolicy = { insurer: 'Test Insurer', policyNumber: 'GPA/2027-0001', sumInsuredPaise: 50_000_000, startsOn: '2027-01-01', renewsOn: '2028-01-01' };

  it('refuses every other role on every route', async () => {
    const id = people.agent.id;
    for (const key of ['manager', 'finance', 'team_lead', 'agent', 'field', 'auditor']) {
      await request(server()).get('/hr/insurance/policies').set(as(key)).expect(403);
      await request(server()).post('/hr/insurance/policies').set(as(key)).send(newPolicy).expect(403);
      await request(server()).put('/hr/insurance/policies/00000000-0000-4000-8000-000000000000').set(as(key)).send({ note: 'x' }).expect(403);
      await request(server()).get(`/hr/people/${id}/insurance`).set(as(key)).expect(403);
      await request(server()).put(`/hr/people/${id}/insurance`).set(as(key)).send({}).expect(403);
      await request(server()).post(`/hr/people/${id}/insurance/end`).set(as(key)).send({}).expect(403);
      await request(server()).post(`/hr/people/${id}/insurance/reveal`).set(as(key)).send({ field: 'nomineeName' }).expect(403);
    }
    await request(server()).post('/hr/insurance/policies').set(as('hr')).send(newPolicy).expect(403);
  });

  it('the CEO adds the policy; HR sees it without the sum insured and with the last 4 only', async () => {
    await request(server()).post('/hr/insurance/policies').set(as('ceo')).send({ ...newPolicy, sumInsuredPaise: 50_000_050 }).expect(400);
    await request(server()).post('/hr/insurance/policies').set(as('ceo')).send({ ...newPolicy, renewsOn: '2027-01-01' }).expect(400);
    const made = await request(server()).post('/hr/insurance/policies').set(as('ceo')).send({ ...newPolicy, startsOn: dayFrom(-300), renewsOn: dayFrom(30) }).expect(201);
    policyIds.push(made.body.id);
    expect(made.body.sumInsuredPaise).toBe(50_000_000);
    const forHr = await request(server()).get('/hr/insurance/policies').set(as('hr')).expect(200);
    const row = forHr.body.rows.find((r: { id: string }) => r.id === made.body.id);
    expect(row.policyNumberLast4).toBe('0001');
    expect(JSON.stringify(row)).not.toMatch(/sumInsured|Paise|50000000|GPA\/2027/);
    const forCeo = await request(server()).get('/hr/insurance/policies').set(as('ceo')).expect(200);
    expect(forCeo.body.rows.find((r: { id: string }) => r.id === made.body.id).sumInsuredPaise).toBe(50_000_000);
  });

  it('enrolling ticks the checklist step; the nominee is stored encrypted and only revealed on request', async () => {
    const id = people.agent.id;
    const before = await request(server()).get(`/hr/people/${id}/checklist/onboarding`).set(as('hr')).expect(200);
    expect(before.body.steps.find((s: { key: string }) => s.key === 'insurance_enrolled')).toMatchObject({ state: 'open', required: true });
    await request(server()).put(`/hr/people/${id}/insurance`).set(as('hr')).send({ policyId: policyIds[0], coveredFrom: '2026-12-01', nomineeName: '9876543210' }).expect(400);
    // Cover starts on the joining day (1 Dec 2026): any other day is refused.
    await request(server()).put(`/hr/people/${id}/insurance`).set(as('hr')).send({ policyId: policyIds[0], coveredFrom: '2026-12-05', nomineeName: 'Lakshmi Devi' }).expect(400);
    await request(server()).put(`/hr/people/${id}/insurance`).set(as('hr')).send({ policyId: policyIds[0], coveredFrom: '2026-12-01', nomineeName: 'Lakshmi Devi', memberRef: 'M-1234' }).expect(200);
    const row = await prisma.staffInsuranceMember.findFirstOrThrow({ where: { staffId: id } });
    expect(`${row.nomineeNameEnc}${row.memberRefEnc}`).not.toMatch(/Lakshmi|M-1234/);
    expect(row.memberRefLast4).toBe('1234');
    const after = await request(server()).get(`/hr/people/${id}/checklist/onboarding`).set(as('hr')).expect(200);
    expect(after.body.steps.find((s: { key: string }) => s.key === 'insurance_enrolled').state).toBe('done');
    const view = await request(server()).get(`/hr/people/${id}/insurance`).set(as('hr')).expect(200);
    expect(JSON.stringify(view.body)).not.toMatch(/Lakshmi|sumInsured|Paise/);
    const shown = await request(server()).post(`/hr/people/${id}/insurance/reveal`).set(as('hr')).send({ field: 'nomineeName' }).expect(201);
    expect(shown.body.value).toBe('Lakshmi Devi');
    const audits = await prisma.auditLog.findMany({ where: { OR: [{ entityCode: people.agent.code }, { actorId: people.hr.id }] } });
    expect(audits.some((a) => a.action === 'hr.insurance_revealed')).toBe(true);
    expect(JSON.stringify(audits)).not.toMatch(/Lakshmi/);
  });

  it('reveal is limited per hour', async () => {
    const id = people.agent.id;
    await prisma.auditLog.createMany({ data: Array.from({ length: REVEAL_LIMIT_PER_HOUR }, (_, i) => ({ code: `INSREV-${stamp}-${i}`, actorId: people.ceo.id, action: 'hr.insurance_revealed', entityType: 'StaffInsuranceMember', entityCode: people.agent.code, changedFields: ['nomineeName'] })) });
    await request(server()).post(`/hr/people/${id}/insurance/reveal`).set(as('ceo')).send({ field: 'nomineeName' }).expect(429);
  });

  it('counts 30 days before renewal in HR-Home and ending the cover closes it', async () => {
    const ov = await request(server()).get('/hr/overview').set(as('hr')).expect(200);
    expect(ov.body.due.insuranceRenewalDays).toBe(30);
    expect(ov.body.due.insuranceNotEnrolled).toBeGreaterThanOrEqual(1);
    await request(server()).put(`/hr/insurance/policies/${policyIds[0]}`).set(as('ceo')).send({ renewsOn: dayFrom(31) }).expect(200);
    const later = await request(server()).get('/hr/overview').set(as('hr')).expect(200);
    expect(later.body.due.insuranceRenewalDays).toBeNull();
    await request(server()).post(`/hr/people/${people.agent.id}/insurance/end`).set(as('hr')).send({ coveredTo: '2026-12-20' }).expect(201);
    await request(server()).post(`/hr/people/${people.agent.id}/insurance/end`).set(as('hr')).send({ coveredTo: '2026-12-21' }).expect(409);
  });

  it('adding a replacement policy ends the old one; people under the old policy are no longer counted as enrolled', async () => {
    await request(server()).put(`/hr/people/${people.field.id}/insurance`).set(as('hr')).send({ policyId: policyIds[0], nomineeName: 'Ravi Kumar' }).expect(200);
    const before = await request(server()).get(`/hr/people/${people.field.id}/checklist/onboarding`).set(as('hr')).expect(200);
    expect(before.body.steps.find((s: { key: string }) => s.key === 'insurance_enrolled').state).toBe('done');
    // A large amount is fine: the owner set no ceiling.
    const next = await request(server()).post('/hr/insurance/policies').set(as('ceo')).send({ ...newPolicy, policyNumber: 'GPA/2028-0002', sumInsuredPaise: 2_000_000_000 }).expect(201);
    policyIds.push(next.body.id);
    expect(await prisma.groupInsurancePolicy.count({ where: { status: 'active' } })).toBe(1);
    expect((await prisma.groupInsurancePolicy.findUniqueOrThrow({ where: { id: policyIds[0] } })).status).toBe('ended');
    const after = await request(server()).get(`/hr/people/${people.field.id}/checklist/onboarding`).set(as('hr')).expect(200);
    expect(after.body.steps.find((s: { key: string }) => s.key === 'insurance_enrolled').state).toBe('open');
    // The ended policy cannot be turned active again while another is active.
    await request(server()).put(`/hr/insurance/policies/${policyIds[0]}`).set(as('ceo')).send({ status: 'active' }).expect(409);
    // Enrol under the new policy: the step ticks again.
    await request(server()).put(`/hr/people/${people.field.id}/insurance`).set(as('hr')).send({ policyId: next.body.id, nomineeName: 'Ravi Kumar' }).expect(200);
    const again = await request(server()).get(`/hr/people/${people.field.id}/checklist/onboarding`).set(as('hr')).expect(200);
    expect(again.body.steps.find((s: { key: string }) => s.key === 'insurance_enrolled').state).toBe('done');
  });
});
