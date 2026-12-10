import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcrypt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

/** Training and certification against a real database. */
describe('HR training and certification', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const courseIds: string[] = [];
  const tokens: Record<string, string> = {};
  const people: Record<string, { id: string }> = {};
  let counter = 0;
  const server = () => app.getHttpServer();
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });

  async function makeStaff(role: string, key: string) {
    counter += 1;
    const staff = await prisma.staff.create({
      data: {
        code: `HRT-${role.slice(0, 3).toUpperCase()}-${stamp}-${counter}`,
        name: `HRT ${key} ${stamp}`,
        email: `hrt-${key}-${stamp}-${counter}@laboura.local`,
        passwordHash: await bcrypt.hash('Hrt-Password-1', 4),
        role,
        city: 'Bengaluru',
        status: 'active',
        joinedOn: new Date('2026-12-01T00:00:00Z'),
      },
    });
    staffIds.push(staff.id);
    people[key] = { id: staff.id };
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role: staff.role, code: staff.code, teamLeadId: null });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication({ rawBody: true });
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    for (const [role, key] of [['ceo', 'ceo'], ['hr', 'hr'], ['finance', 'finance'], ['manager', 'manager'], ['call_agent', 'agent'], ['call_agent', 'agent2'], ['field_agent', 'field']] as const) await makeStaff(role, key);
  }, 120000);

  afterAll(async () => {
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { OR: [{ actorId: { in: staffIds } }, { entityCode: { in: courseIds } }] } });
    await prisma.hrTrainingRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.hrTrainingCourse.deleteMany({ where: { id: { in: courseIds } } });
    await prisma.staffSession.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for HR and the CEO only', async () => {
    for (const key of ['finance', 'manager', 'agent', 'field']) {
      await request(server()).get('/hr/training/courses').set(as(key)).expect(403);
      await request(server()).get('/hr/training/records').set(as(key)).expect(403);
      await request(server()).post('/hr/training/assign').set(as(key)).send({}).expect(403);
    }
    await request(server()).get('/hr/training/summary').expect(401);
  });

  let course = '';
  let plain = '';
  it('creates courses with checks on the key, kind, roles and numbers', async () => {
    const body = { key: `data-protection-${stamp}`, title: 'Data protection basics', kind: 'compliance', roles: ['call_agent'], validForMonths: 12, passMarkPercent: 70 };
    await request(server()).post('/hr/training/courses').set(as('hr')).send({ ...body, key: 'Bad Key' }).expect(400);
    await request(server()).post('/hr/training/courses').set(as('hr')).send({ ...body, kind: 'fun' }).expect(400);
    await request(server()).post('/hr/training/courses').set(as('hr')).send({ ...body, roles: ['ceo'] }).expect(400);
    await request(server()).post('/hr/training/courses').set(as('hr')).send({ ...body, passMarkPercent: 150 }).expect(400);
    await request(server()).post('/hr/training/courses').set(as('hr')).send({ ...body, salary: 1 }).expect(400);
    const made = await request(server()).post('/hr/training/courses').set(as('hr')).send(body).expect(201);
    course = made.body.id;
    courseIds.push(course);
    await request(server()).post('/hr/training/courses').set(as('hr')).send(body).expect(409);
    const second = await request(server()).post('/hr/training/courses').set(as('ceo')).send({ key: `orientation-${stamp}`, title: 'Orientation day', kind: 'orientation' }).expect(201);
    plain = second.body.id;
    courseIds.push(plain);
    expect(second.body).toMatchObject({ roles: [], validForMonths: null, passMarkPercent: null });
  });

  let recordId = '';
  it('assigns to everyone in the roles, skips people who already have it open, and never assigns the CEO', async () => {
    const res = await request(server()).post('/hr/training/assign').set(as('hr')).send({ courseId: course, everyone: true }).expect(201);
    expect(res.body.assigned).toBeGreaterThanOrEqual(2);
    const again = await request(server()).post('/hr/training/assign').set(as('hr')).send({ courseId: course, staffIds: [people.agent.id] }).expect(201);
    expect(again.body).toMatchObject({ assigned: 0, skipped: 1 });
    await request(server()).post('/hr/training/assign').set(as('hr')).send({ courseId: plain, everyone: true }).expect(400);
    await request(server()).post('/hr/training/assign').set(as('hr')).send({ courseId: plain, staffIds: [people.ceo.id] }).expect(400);
    await request(server()).post('/hr/training/assign').set(as('hr')).send({ courseId: plain, staffIds: [people.field.id], dueOn: '2020-01-01' }).expect(400);
    await request(server()).post('/hr/training/assign').set(as('hr')).send({ courseId: plain, staffIds: [people.field.id], dueOn: '2099-01-01' }).expect(201);
    const records = await request(server()).get(`/hr/training/records?staffId=${people.agent.id}`).set(as('hr')).expect(200);
    expect(records.body.rows).toHaveLength(1);
    expect(records.body.rows[0]).toMatchObject({ course: 'Data protection basics', status: 'assigned', completedOn: null });
    recordId = records.body.rows[0].id;
  });

  it('completes with a score: a pass sets the expiry, a fail can be retaken', async () => {
    await request(server()).put(`/hr/training/records/${recordId}/complete`).set(as('hr')).send({}).expect(400); // pass mark needs a score
    await request(server()).put(`/hr/training/records/${recordId}/complete`).set(as('hr')).send({ scorePercent: 101 }).expect(400);
    await request(server()).put(`/hr/training/records/${recordId}/complete`).set(as('hr')).send({ scorePercent: 90, completedOn: '2099-01-01' }).expect(400);
    const failed = await request(server()).put(`/hr/training/records/${recordId}/complete`).set(as('hr')).send({ scorePercent: 50 }).expect(200);
    expect(failed.body).toMatchObject({ passed: false, status: 'failed', validUntil: null });
    await request(server()).put(`/hr/training/records/${recordId}/complete`).set(as('hr')).send({ scorePercent: 90 }).expect(409);
    await request(server()).post('/hr/training/assign').set(as('hr')).send({ courseId: course, staffIds: [people.agent.id] }).expect(201);
    const open = (await request(server()).get(`/hr/training/records?staffId=${people.agent.id}&status=assigned`).set(as('hr')).expect(200)).body.rows[0];
    const passed = await request(server()).put(`/hr/training/records/${open.id}/complete`).set(as('hr')).send({ scorePercent: 85, note: 'Classroom, batch 1' }).expect(200);
    expect(passed.body).toMatchObject({ passed: true, scorePercent: 85 });
    expect(passed.body.validUntil).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const summary = await request(server()).get('/hr/training/summary').set(as('ceo')).expect(200);
    expect(summary.body.completed).toBeGreaterThanOrEqual(1);
  });

  it('shows an expired certificate until a newer passed record replaces it', async () => {
    const old = await prisma.hrTrainingRecord.create({ data: { staffId: people.agent2.id, courseId: course, assignedOn: new Date('2024-01-01'), dueOn: new Date('2024-01-15'), completedOn: new Date('2024-01-10'), scorePercent: 80, passed: true, validUntil: new Date('2025-01-10'), assignedByStaffId: people.hr.id } });
    await prisma.hrTrainingRecord.deleteMany({ where: { staffId: people.agent2.id, completedOn: null } });
    const expired = await request(server()).get(`/hr/training/records?staffId=${people.agent2.id}&status=expired`).set(as('hr')).expect(200);
    expect(expired.body.rows.map((r: { id: string }) => r.id)).toContain(old.id);
    await prisma.hrTrainingRecord.create({ data: { staffId: people.agent2.id, courseId: course, assignedOn: new Date('2026-12-01'), dueOn: new Date('2026-12-15'), completedOn: new Date('2026-12-05'), scorePercent: 90, passed: true, validUntil: new Date('2027-12-05'), assignedByStaffId: people.hr.id } });
    const after = await request(server()).get(`/hr/training/records?staffId=${people.agent2.id}&status=expired`).set(as('hr')).expect(200);
    expect(after.body.rows).toHaveLength(0);
  });

  it('retires a course so it can no longer be assigned; audit rows carry no names or notes', async () => {
    await request(server()).put(`/hr/training/courses/${plain}`).set(as('hr')).send({ active: 'no' }).expect(400);
    await request(server()).put(`/hr/training/courses/${plain}`).set(as('hr')).send({ active: false }).expect(200);
    await request(server()).post('/hr/training/assign').set(as('hr')).send({ courseId: plain, staffIds: [people.agent.id] }).expect(404);
    expect((await request(server()).get('/hr/training/courses').set(as('hr')).expect(200)).body.rows.map((c: { id: string }) => c.id)).not.toContain(plain);
    expect((await request(server()).get('/hr/training/courses?all=1').set(as('hr')).expect(200)).body.rows.map((c: { id: string }) => c.id)).toContain(plain);
    const audits = await prisma.auditLog.findMany({ where: { actorId: { in: staffIds } } });
    expect(JSON.stringify(audits)).not.toMatch(/Classroom|Data protection basics/);
  });
});
