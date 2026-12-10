import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

jest.setTimeout(120000);

/** 10 Dec 2026: a call to an unknown number is linked to the person the agent registered from it. */
describe('POST /calls/:id/subject', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const staffIds: string[] = [];
  const callIds: string[] = [];
  const seekerIds: string[] = [];
  const businessIds: string[] = [];
  const tokens: Record<string, string> = {};
  const ids: Record<string, string> = {};

  async function staff(key: string, role: string) {
    const row = await prisma.staff.create({
      data: { code: `LS-${key}-${tag}`, name: `LS ${key}`, email: `ls_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'hash', role, status: 'active' },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }
  async function call(key: string, staffId: string, extra: { subjectType?: string; subjectId?: string } = {}) {
    const row = await prisma.callRecord.create({
      data: { code: `CR-LS-${key}-${tag}`, provider: 'mock_telephony', providerCallId: `ls_${key}_${tag}`, providerStatus: 'completed', answered: true, staffId, ...extra },
    });
    callIds.push(row.id);
    ids[key] = row.id;
  }
  async function seeker(key: string, registeredByStaffId: string | null, createdAt?: Date) {
    const row = await prisma.jobSeeker.create({
      data: {
        code: `JS-LS-${key}-${tag}`,
        name: `Seeker ${key}`,
        phone: `+9198${Math.floor(10000000 + Math.random() * 89999999)}`,
        trades: { create: { trade: 'Electrician', isPrimary: true } },
        minSalary: 1000000,
        maxSalary: 2000000,
        status: 'active',
        preferredCallWindowStart: '10:00',
        preferredCallWindowEnd: '18:00',
        registeredByStaffId,
        createdAt: createdAt ?? new Date(),
      },
    });
    seekerIds.push(row.id);
    ids[key] = row.id;
    return row;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('CAA', 'call_agent');
    await staff('CAB', 'call_agent');
    await staff('TL', 'team_lead');
  });

  afterAll(async () => {
    await prisma.callRecord.deleteMany({ where: { id: { in: callIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekerIds } } });
    await prisma.business.deleteMany({ where: { id: { in: businessIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const post = (path: string, token: string, body: object = {}) =>
    request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token}`).send(body);

  it('links the call to a job seeker the agent just registered, and audits it', async () => {
    await call('c1', ids.CAA);
    const mine = await seeker('mine', ids.CAA);
    const res = await post(`/calls/${ids.c1}/subject`, tokens.CAA, { subjectType: 'job_seeker', subjectId: mine.code });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ subjectType: 'job_seeker', subjectId: mine.id, subjectCode: mine.code });
    const saved = await prisma.callRecord.findUniqueOrThrow({ where: { id: ids.c1 } });
    expect(saved.subjectType).toBe('job_seeker');
    expect(saved.subjectId).toBe(mine.id);
    const audit = await prisma.auditLog.findFirst({ where: { actorId: ids.CAA, action: 'call.subject_linked', entityCode: `CR-LS-c1-${tag}` } });
    expect(audit).not.toBeNull();
    // Once it has a person it cannot be linked again.
    expect((await post(`/calls/${ids.c1}/subject`, tokens.CAA, { subjectType: 'job_seeker', subjectId: mine.code })).status).toBe(400);
  });

  it('links a business the agent captured as a lead', async () => {
    await call('c2', ids.CAA);
    const business = await prisma.business.create({ data: { code: `BZ-LS-${tag}`, name: 'LS Cafe', phone: `+9197${Math.floor(10000000 + Math.random() * 89999999)}`, leadCreatedByStaffId: ids.CAA } });
    businessIds.push(business.id);
    const res = await post(`/calls/${ids.c2}/subject`, tokens.CAA, { subjectType: 'business', subjectId: business.id });
    expect(res.status).toBe(201);
    expect(res.body.subjectCode).toBe(business.code);
  });

  it('refuses a record someone else registered, one older than 2 hours, and one that does not exist: all 404', async () => {
    await call('c3', ids.CAA);
    const theirs = await seeker('theirs', ids.CAB);
    const old = await seeker('old', ids.CAA, new Date(Date.now() - 3 * 60 * 60 * 1000));
    // Another agent's record: 404, so codes cannot be probed.
    expect((await post(`/calls/${ids.c3}/subject`, tokens.CAA, { subjectType: 'job_seeker', subjectId: theirs.code })).status).toBe(404);
    expect((await post(`/calls/${ids.c3}/subject`, tokens.CAA, { subjectType: 'job_seeker', subjectId: old.code })).status).toBe(404);
    expect((await post(`/calls/${ids.c3}/subject`, tokens.CAA, { subjectType: 'job_seeker', subjectId: 'JS-NOPE' })).status).toBe(404);
    expect((await prisma.callRecord.findUniqueOrThrow({ where: { id: ids.c3 } })).subjectId).toBeNull();
  });

  it('refuses bad input, and another agent’s call or a Team Lead who did not make it', async () => {
    await call('c4', ids.CAA);
    const mine = await seeker('mine4', ids.CAA);
    expect((await post(`/calls/${ids.c4}/subject`, tokens.CAA, { subjectType: 'vacancy', subjectId: mine.code })).status).toBe(400);
    expect((await post(`/calls/${ids.c4}/subject`, tokens.CAA, { subjectType: 'job_seeker' })).status).toBe(400);
    expect((await post(`/calls/${ids.c4}/subject`, tokens.CAB, { subjectType: 'job_seeker', subjectId: mine.code })).status).toBe(403);
    expect((await post(`/calls/${ids.c4}/subject`, tokens.TL, { subjectType: 'job_seeker', subjectId: mine.code })).status).toBe(403);
    expect((await post(`/calls/${randomUUID()}/subject`, tokens.CAA, { subjectType: 'job_seeker', subjectId: mine.code })).status).toBe(404);
  });

  it('a call that already has a person keeps it', async () => {
    const mine = await seeker('mine5', ids.CAA);
    const other = await seeker('other5', ids.CAA);
    await call('c5', ids.CAA, { subjectType: 'job_seeker', subjectId: other.id });
    expect((await post(`/calls/${ids.c5}/subject`, tokens.CAA, { subjectType: 'job_seeker', subjectId: mine.code })).status).toBe(400);
    expect((await prisma.callRecord.findUniqueOrThrow({ where: { id: ids.c5 } })).subjectId).toBe(other.id);
  });
});
