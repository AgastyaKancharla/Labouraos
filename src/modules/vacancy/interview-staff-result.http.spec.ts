import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';

jest.setTimeout(180000);

/** The two matchmaker routes answer by role before they look at any interview. */
describe('POST /interviews/:id/staff-result (roles)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const ids: string[] = [];

  async function make(role: string) {
    const row = await prisma.staff.create({
      data: { code: `SR-${role.slice(0, 2).toUpperCase()}-${stamp}-${ids.length}`, name: `Result ${role}`, email: `sr-${role}-${stamp}-${ids.length}@laboura.local`, passwordHash: 'hash', role, status: 'active', city: 'Bengaluru' },
    });
    ids.push(row.id);
    return jwt.sign({ sub: row.id, email: row.email, role, code: row.code, teamLeadId: null });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it.each(['/staff-result', '/staff-result/otp'])('%s: field agents, Finance and the Quality Auditor are refused with 403', async (suffix) => {
    for (const role of ['field_agent', 'finance', 'quality_auditor']) {
      const token = await make(role);
      const res = await request(app.getHttpServer()).post(`/interviews/00000000-0000-4000-8000-000000000000${suffix}`).set('Authorization', `Bearer ${token}`).send({ decision: 'not_selected', reason: 'skills' });
      expect([role, res.status]).toEqual([role, 403]);
    }
  });

  it.each(['/staff-result', '/staff-result/otp'])('%s: a call agent gets 404 for an interview that does not exist and 401 without a sign-in', async (suffix) => {
    const token = await make('call_agent');
    const res = await request(app.getHttpServer()).post(`/interviews/00000000-0000-4000-8000-000000000000${suffix}`).set('Authorization', `Bearer ${token}`).send({ decision: 'not_selected', reason: 'skills' });
    expect(res.status).toBe(404);
    expect((await request(app.getHttpServer()).post(`/interviews/x${suffix}`).send({})).status).toBe(401);
  });
});
