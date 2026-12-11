import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test, TestingModule } from '@nestjs/testing';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { HrClock } from '../hr-letters/hr-clock';
import { HrTrainingSeedService } from './hr-training-seed.service';

/** Week-1 certification (11 Dec 2026). Real database. */
describe('HR week-1 certification', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const businessIds: string[] = [];
  const callIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string; code: string }> = {};
  let counter = 0;
  // The service clock: tests move it so that "training is over" and "training is still on" are both reachable.
  let clockNow = new Date('2026-12-20T05:00:00.000Z');
  let holidayId: string | null = null;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const started = '2026-12-14';

  async function makeStaff(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({ data: { code: `CRT-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`, name: `CRT ${key} ${stamp}`, email: `crt-${key}-${stamp}-${counter}@laboura.local`, passwordHash: await bcrypt.hash('Crt-Password-1', 4), role, city: 'Bengaluru', status: 'active', joinedOn: new Date('2026-12-14T00:00:00Z') } });
    staffIds.push(staff.id);
    people[key] = { id: staff.id, code: staff.code };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(HrClock).useValue({ now: () => clockNow }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['team_lead', 'team_lead'], ['call_agent', 'agent'], ['call_agent', 'agent2'], ['call_agent', 'agent3'], ['field_agent', 'field'], ['quality_auditor', 'auditor']] as const) {
      await makeStaff(role, key);
    }
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: Object.values(people).map((p) => p.code) } }] } });
    await prisma.businessVisit.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.callQualityScore.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.hrTrainingRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.hrCertification.deleteMany({ where: { staffId: { in: staffIds } } });
    if (holidayId) await prisma.holiday.deleteMany({ where: { id: holidayId } });
    await prisma.staffChecklistItem.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for HR and the CEO only', async () => {
    for (const key of ['manager', 'team_lead', 'agent', 'field', 'finance', 'auditor']) {
      await request(server()).get('/hr/certifications').set(as(key)).expect(403);
      await request(server()).post('/hr/certifications').set(as(key)).send({}).expect(403);
      await request(server()).get('/hr/certifications/00000000-0000-4000-8000-000000000000').set(as(key)).expect(403);
      await request(server()).post('/hr/certifications/00000000-0000-4000-8000-000000000000/decide').set(as(key)).send({}).expect(403);
    }
  });

  it('seeding twice still leaves four week-1 courses', async () => {
    const seed = app.get(HrTrainingSeedService);
    await seed.seed();
    await seed.seed();
    const keys = ['ca_week1_classroom', 'ca_week1_quiz', 'fa_week1_ride_along', 'fa_week1_quiz'];
    expect(await prisma.hrTrainingCourse.count({ where: { key: { in: keys } } })).toBe(4);
  });

  it('starts week 1 with two records; a second open start is refused; only call and field agents', async () => {
    await request(server()).post('/hr/certifications').set(as('hr')).send({ staffId: people.manager.id, trainingStartsOn: started }).expect(400);
    const res = await request(server()).post('/hr/certifications').set(as('hr')).send({ staffId: people.agent.id, trainingStartsOn: started }).expect(201);
    expect(res.body).toMatchObject({ track: 'call_agent', attempt: 1, status: 'open', trainingEndsOn: '2026-12-16' });
    expect(await prisma.hrTrainingRecord.count({ where: { staffId: people.agent.id } })).toBe(2);
    await request(server()).post('/hr/certifications').set(as('hr')).send({ staffId: people.agent.id, trainingStartsOn: started }).expect(409);
  });

  it('a start on a Sunday or a holiday is refused with a clear message (Codex #403)', async () => {
    const day = '2027-03-17';
    const existing = await prisma.holiday.findUnique({ where: { date: new Date(`${day}T00:00:00Z`) } });
    if (!existing) holidayId = (await prisma.holiday.create({ data: { date: new Date(`${day}T00:00:00Z`), name: 'Cert test holiday' } })).id;
    const sunday = await request(server()).post('/hr/certifications').set(as('hr')).send({ staffId: people.agent3.id, trainingStartsOn: '2026-12-13' }).expect(400);
    expect(sunday.body.message).toMatch(/working day/);
    await request(server()).post('/hr/certifications').set(as('hr')).send({ staffId: people.agent3.id, trainingStartsOn: day }).expect(400);
    expect(await prisma.hrCertification.count({ where: { staffId: people.agent3.id } })).toBe(0);
  });

  it('Pass is refused until the last training day is over; Fail is allowed meanwhile (Codex #403)', async () => {
    const res = await request(server()).post('/hr/certifications').set(as('hr')).send({ staffId: people.agent3.id, trainingStartsOn: started }).expect(201);
    expect(res.body.trainingEndsOn).toBe('2026-12-16');
    const cert = await prisma.hrCertification.findUniqueOrThrow({ where: { id: res.body.id } });
    // Even with a completed, passing quiz and three valid calls, pass on the last training day is refused.
    await prisma.hrTrainingRecord.update({ where: { id: cert.quizRecordId as string }, data: { completedOn: new Date('2026-12-15T00:00:00Z'), scorePercent: 90, passed: true } });
    clockNow = new Date('2026-12-16T05:00:00.000Z');
    const early = await request(server()).post(`/hr/certifications/${cert.id}/decide`).set(as('hr')).send({ decision: 'passed', auditIds: [] }).expect(409);
    expect(early.body.message).toMatch(/Training is not over yet/);
    // After the last day the same request reaches the evidence checks (not the training-end check).
    clockNow = new Date('2026-12-17T05:00:00.000Z');
    const later = await request(server()).post(`/hr/certifications/${cert.id}/decide`).set(as('hr')).send({ decision: 'passed', auditIds: [] }).expect(400);
    expect(later.body.message).toMatch(/exactly 3/);
    // Fail is not held back by the training end.
    clockNow = new Date('2026-12-15T05:00:00.000Z');
    await request(server()).post(`/hr/certifications/${cert.id}/decide`).set(as('hr')).send({ decision: 'failed', note: 'Left the training early' }).expect(201);
    clockNow = new Date('2026-12-20T05:00:00.000Z');
  });

  it('a call agent passes only with the quiz passed and exactly 3 eligible audits; a failed attempt allows a new one', async () => {
    const cert = await prisma.hrCertification.findFirstOrThrow({ where: { staffId: people.agent.id, status: 'open' } });
    const url = `/hr/certifications/${cert.id}/decide`;
    const made = async (over: Record<string, unknown> = {}) => {
      counter += 1;
      const call = await prisma.callRecord.create({
        data: { code: `CR-CRT-${stamp}-${counter}`, provider: 'mock', providerCallId: `crt-${stamp}-${counter}`, staffId: people.agent.id, direction: 'outbound', providerStatus: 'completed', answered: true, durationSec: 120 },
      });
      callIds.push(call.id);
      return prisma.callQualityScore.create({ data: { callRecordId: call.id, staffId: people.agent.id, scoredByStaffId: people.team_lead.id, checks: [], score: 90, formVersion: 2, answers: {}, criticalFails: [], createdAt: new Date('2026-12-15T05:00:00Z'), ...over } });
    };
    const a1 = await made();
    const a2 = await made();
    const a3 = await made();
    const critical = await made({ criticalFails: ['X1'], score: 0 });
    const own = await made({ scoredByStaffId: people.agent.id });
    const early = await made({ createdAt: new Date('2026-12-10T05:00:00Z') });
    // No quiz yet.
    await request(server()).post(url).set(as('hr')).send({ decision: 'passed', auditIds: [a1.id, a2.id, a3.id] }).expect(409);
    // A quiz marked passed with a score under 80 (for example after the course pass mark was removed) does not count.
    await prisma.hrTrainingRecord.update({ where: { id: cert.quizRecordId as string }, data: { completedOn: new Date('2026-12-18T00:00:00Z'), scorePercent: 70, passed: true } });
    await request(server()).post(url).set(as('hr')).send({ decision: 'passed', auditIds: [a1.id, a2.id, a3.id] }).expect(409);
    await prisma.hrTrainingRecord.update({ where: { id: cert.quizRecordId as string }, data: { scorePercent: 85 } });
    await request(server()).post(url).set(as('hr')).send({ decision: 'passed', auditIds: [a1.id, a2.id] }).expect(400);
    for (const bad of [critical, own, early]) await request(server()).post(url).set(as('hr')).send({ decision: 'passed', auditIds: [a1.id, a2.id, bad.id] }).expect(400);
    await request(server()).post(url).set(as('hr')).send({ decision: 'failed' }).expect(400);
    await request(server()).post(url).set(as('hr')).send({ decision: 'passed', auditIds: [a1.id, a2.id, a3.id] }).expect(201);
    const checklist = await request(server()).get(`/hr/people/${people.agent.id}/checklist/onboarding`).set(as('hr')).expect(200);
    expect(checklist.body.steps.find((s: { key: string }) => s.key === 'week1_certified').state).toBe('done');
    const audits = await prisma.auditLog.findMany({ where: { action: 'hr.certification_decided', entityCode: cert.id } });
    expect(audits).toHaveLength(1);
    // A second agent fails and may start again.
    const second = await request(server()).post('/hr/certifications').set(as('hr')).send({ staffId: people.agent2.id, trainingStartsOn: started }).expect(201);
    await request(server()).post(`/hr/certifications/${second.body.id}/decide`).set(as('hr')).send({ decision: 'failed', note: 'Did not reach the pass mark' }).expect(201);
    const again = await request(server()).post('/hr/certifications').set(as('hr')).send({ staffId: people.agent2.id, trainingStartsOn: started }).expect(201);
    expect(again.body.attempt).toBe(2);
  });

  it('a field agent needs 2 checked visits at different shops; a GPS-suspect visit does not count', async () => {
    const res = await request(server()).post('/hr/certifications').set(as('hr')).send({ staffId: people.field.id, trainingStartsOn: started }).expect(201);
    const url = `/hr/certifications/${res.body.id}/decide`;
    const cert = await prisma.hrCertification.findUniqueOrThrow({ where: { id: res.body.id } });
    await prisma.hrTrainingRecord.update({ where: { id: cert.quizRecordId as string }, data: { completedOn: new Date('2026-12-17T00:00:00Z'), scorePercent: 90, passed: true } });
    const visit = async (businessId: string, over: Record<string, unknown> = {}) =>
      prisma.businessVisit.create({ data: { businessId, staffId: people.field.id, latitude: 12.9, longitude: 77.6, visitedAt: new Date('2026-12-15T05:00:00Z'), boardPhotoPath: 'x.jpg', proofAt: new Date(), outcomeRecordedAt: new Date(), ...over } });
    const shops: string[] = [];
    for (let i = 0; i < 2; i += 1) {
      const b = await prisma.business.create({ data: { code: `BZ-CRT-${stamp}-${i}`, name: `Cert Shop ${stamp} ${i}`, phone: `+919${stamp.slice(-8)}${i}`, ownerName: 'Owner' } });
      businessIds.push(b.id);
      shops.push(b.id);
    }
    const v1 = await visit(shops[0]);
    const v2 = await visit(shops[1]);
    const v3 = await visit(shops[0]);
    const suspect = await visit(shops[1], { gpsSuspect: true });
    await request(server()).post(url).set(as('hr')).send({ decision: 'passed', visitIds: [v1.id, suspect.id] }).expect(400);
    await request(server()).post(url).set(as('hr')).send({ decision: 'passed', visitIds: [v1.id, v3.id] }).expect(400);
    await request(server()).post(url).set(as('hr')).send({ decision: 'passed', visitIds: [v1.id, v2.id] }).expect(201);
  });
});
