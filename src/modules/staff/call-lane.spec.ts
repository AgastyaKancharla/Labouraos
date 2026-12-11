import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CALL_LANES, isCallLane } from './call-lane';

jest.setTimeout(180000);

/**
 * Call agent lane (owner decision 12 Dec 2026): only the CEO sets it, only on a
 * call agent, only 'supply' | 'matchmaker' | null, and every change is audited
 * with the field name and the two lane names only.
 */
describe('Call agent lane (PUT /staff/:id/call-lane)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const ids: string[] = [];
  let n = 0;

  async function make(role: string, extra: { reportsToId?: string; teamLeadId?: string } = {}) {
    n += 1;
    const row = await prisma.staff.create({
      data: {
        code: `CL-${role.slice(0, 2).toUpperCase()}-${stamp}-${n}`,
        name: `Lane test ${role} ${n}`,
        email: `cl-${role}-${stamp}-${n}@laboura.local`,
        passwordHash: 'hash',
        role,
        status: 'active',
        city: 'Bengaluru',
        reportsToId: extra.reportsToId ?? null,
        teamLeadId: extra.teamLeadId ?? null,
      },
    });
    ids.push(row.id);
    return row;
  }

  const token = (s: { id: string; role: string; code: string; email: string | null }) =>
    jwt.sign({ sub: s.id, email: s.email, role: s.role, code: s.code, teamLeadId: null });

  const put = (path: string, who: Parameters<typeof token>[0], body: unknown) =>
    request(app.getHttpServer()).put(path).set('Authorization', `Bearer ${token(who)}`).send(body as object);

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
  });

  afterAll(async () => {
    await prisma.auditLog.deleteMany({ where: { actorId: { in: ids } } });
    await prisma.staff.updateMany({ where: { id: { in: ids } }, data: { teamLeadId: null, reportsToId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: ids } } });
    await app.close();
  });

  it('knows exactly two lanes', () => {
    expect([...CALL_LANES]).toEqual(['supply', 'matchmaker']);
    expect(isCallLane('matchmaker')).toBe(true);
    expect(isCallLane('field')).toBe(false);
    expect(isCallLane(null)).toBe(false);
  });

  it('the CEO sets and clears a lane, and each change is audited with field names only', async () => {
    const ceo = await make('ceo');
    const agent = await make('call_agent');
    expect((await prisma.staff.findUniqueOrThrow({ where: { id: agent.id } })).callLane).toBeNull();

    const set = await put(`/staff/${agent.id}/call-lane`, ceo, { callLane: 'matchmaker' });
    expect(set.status).toBe(200);
    expect(set.body.callLane).toBe('matchmaker');
    expect((await prisma.staff.findUniqueOrThrow({ where: { id: agent.id } })).callLane).toBe('matchmaker');

    const row = await prisma.auditLog.findFirst({ where: { actorId: ceo.id, action: 'staff.call_lane_set', entityCode: agent.code } });
    expect(row).toBeTruthy();
    expect(row?.changedFields).toEqual(['callLane']);
    expect(row?.before).toEqual({ callLane: null });
    expect(row?.after).toEqual({ callLane: 'matchmaker' });

    // Same value again: no new audit row.
    expect((await put(`/staff/${agent.id}/call-lane`, ceo, { callLane: 'matchmaker' })).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { actorId: ceo.id, action: 'staff.call_lane_set', entityCode: agent.code } })).toBe(1);

    const cleared = await put(`/staff/${agent.id}/call-lane`, ceo, { callLane: null });
    expect(cleared.status).toBe(200);
    expect(cleared.body.callLane).toBeNull();
    expect(await prisma.auditLog.count({ where: { actorId: ceo.id, action: 'staff.call_lane_set', entityCode: agent.code } })).toBe(2);
  });

  it('refuses every role except the CEO with 403 and changes nothing', async () => {
    const ceo = await make('ceo');
    const manager = await make('manager', { reportsToId: ceo.id });
    const lead = await make('team_lead', { reportsToId: manager.id });
    const agent = await make('call_agent', { teamLeadId: lead.id, reportsToId: lead.id });
    const field = await make('field_agent', { teamLeadId: lead.id, reportsToId: lead.id });
    const finance = await make('finance', { reportsToId: ceo.id });
    for (const who of [manager, lead, agent, field, finance]) {
      const res = await put(`/staff/${agent.id}/call-lane`, who, { callLane: 'supply' });
      expect(res.status).toBe(403);
    }
    expect((await prisma.staff.findUniqueOrThrow({ where: { id: agent.id } })).callLane).toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'staff.call_lane_set', entityCode: agent.code } })).toBe(0);
  });

  it('refuses an unknown lane, a missing body, a non-call-agent target and an unknown account', async () => {
    const ceo = await make('ceo');
    const agent = await make('call_agent');
    const field = await make('field_agent');
    expect((await put(`/staff/${agent.id}/call-lane`, ceo, { callLane: 'field' })).status).toBe(400);
    expect((await put(`/staff/${agent.id}/call-lane`, ceo, {})).status).toBe(400);
    expect((await put(`/staff/${agent.id}/call-lane`, ceo, { callLane: 5 })).status).toBe(400);
    expect((await put(`/staff/${field.id}/call-lane`, ceo, { callLane: 'supply' })).status).toBe(400);
    expect((await put('/staff/00000000-0000-4000-8000-000000000000/call-lane', ceo, { callLane: 'supply' })).status).toBe(404);
    expect((await prisma.staff.findUniqueOrThrow({ where: { id: agent.id } })).callLane).toBeNull();
  });

  it('the database itself refuses a lane that is not supply or matchmaker', async () => {
    const agent = await make('call_agent');
    await expect(prisma.staff.update({ where: { id: agent.id }, data: { callLane: 'field' } })).rejects.toThrow();
  });

  it('the CEO team list carries each row\'s lane', async () => {
    const ceo = await make('ceo');
    const agent = await make('call_agent');
    await put(`/staff/${agent.id}/call-lane`, ceo, { callLane: 'supply' });
    const res = await request(app.getHttpServer()).get('/ceo/team').set('Authorization', `Bearer ${token(ceo)}`);
    expect(res.status).toBe(200);
    const row = (res.body.rows as { id: string; callLane: string | null }[]).find((r) => r.id === agent.id);
    expect(row?.callLane).toBe('supply');
  });
});
