import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { encryptCallRoutingPhone } from '../staff/call-routing-key';
import { teleCmiAgentMap } from './telecmi';

/** "Calling agents" (10 Dec 2026) against a real database: the CEO adds, replaces and removes TeleCMI agents on screen. */
describe('TeleCMI calling agents on screen', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`.slice(-6);
  const staffIds: string[] = [];
  const tokens: Record<string, string> = {};
  const phone = (n: number) => `98${stamp}${n}`.slice(0, 10).padEnd(10, '0');
  const as = (k: string) => ({ Authorization: `Bearer ${tokens[k]}` });
  const server = () => app.getHttpServer();
  const savedEnv = process.env.TELECMI_AGENTS;

  async function make(role: string, key: string, callingPhone?: string) {
    const staff = await prisma.staff.create({
      data: {
        code: `TCA-${key}-${stamp}`,
        name: `TCA ${key}`,
        email: `tca-${key}-${stamp}@laboura.local`,
        passwordHash: 'hash',
        role,
        status: 'active',
        callRoutingPhone: callingPhone ? encryptCallRoutingPhone(callingPhone) : null,
      },
    });
    staffIds.push(staff.id);
    tokens[key] = jwt.sign({ sub: staff.id, email: staff.email, role, code: staff.code });
    return staff;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await prisma.teleCmiAgent.deleteMany({});
    await make('ceo', 'ceo');
    await make('manager', 'manager');
    await make('call_agent', 'agent', phone(1));
  }, 120000);

  afterAll(async () => {
    await prisma.teleCmiAgent.deleteMany({});
    process.env.TELECMI_AGENTS = savedEnv;
    if (savedEnv === undefined) delete process.env.TELECMI_AGENTS;
    await prisma.auditLog.deleteMany({ where: { action: { startsWith: 'telecmi_agent.' } } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for the CEO only', async () => {
    for (const key of ['manager', 'agent']) {
      expect((await request(server()).get('/ceo/telecmi-agents').set(as(key))).status).toBe(403);
      expect((await request(server()).post('/ceo/telecmi-agents').set(as(key)).send({ callingPhone: phone(1), agentId: 'x_123' })).status).toBe(403);
    }
    expect((await request(server()).get('/ceo/telecmi-agents')).status).toBe(401);
    expect((await request(server()).get('/ceo/telecmi-agents').set(as('ceo'))).status).toBe(200);
  });

  it('adds an agent: it is used at once, shows who the phone is set for, and is audited without the full number', async () => {
    const res = await request(server()).post('/ceo/telecmi-agents').set(as('ceo')).send({ callingPhone: `+91 ${phone(1)}`, agentId: ` 5003_${stamp} ` });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ callingPhone: phone(1), agentId: `5003_${stamp}`, source: 'screen', staff: { name: 'TCA agent', role: 'call_agent' } });
    expect(teleCmiAgentMap().get(phone(1))).toBe(`5003_${stamp}`);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'telecmi_agent.added' }, orderBy: { createdAt: 'desc' } });
    expect(JSON.stringify(log)).not.toContain(phone(1));
    expect(log.entityCode).toBe(`…${phone(1).slice(-4)}`);
  });

  it('refuses bad numbers and ids and a TeleCMI user already in use; adding a phone that is already there changes its row, never doubles it', async () => {
    const post = (body: object) => request(server()).post('/ceo/telecmi-agents').set(as('ceo')).send(body);
    expect((await post({ callingPhone: '12345', agentId: 'abc_123' })).status).toBe(400);
    expect((await post({ callingPhone: '5812345678', agentId: 'abc_123' })).status).toBe(400);
    expect((await post({ callingPhone: phone(2), agentId: 'a b' })).status).toBe(400);
    expect((await post({ callingPhone: phone(2), agentId: `5003_${stamp}` })).status).toBe(409);
    expect((await post({ callingPhone: phone(1), agentId: `other_${stamp}` })).status).toBe(201);
    expect(await prisma.teleCmiAgent.count({ where: { callingPhone: phone(1) } })).toBe(1);
    expect(teleCmiAgentMap().get(phone(1))).toBe(`other_${stamp}`);
  });

  it('replaces the TeleCMI user and the phone of a row, and keeps the one-to-one rule', async () => {
    const list = await request(server()).get('/ceo/telecmi-agents').set(as('ceo'));
    const row = list.body.rows.find((r: { callingPhone: string }) => r.callingPhone === phone(1));
    const put = await request(server()).put(`/ceo/telecmi-agents/${row.id}`).set(as('ceo')).send({ callingPhone: phone(1), agentId: `5009_${stamp}` });
    expect(put.status).toBe(200);
    expect(teleCmiAgentMap().get(phone(1))).toBe(`5009_${stamp}`);
    expect((await request(server()).put(`/ceo/telecmi-agents/${row.id}`).set(as('ceo')).send({ callingPhone: phone(3), agentId: `5009_${stamp}` })).status).toBe(200);
    expect(teleCmiAgentMap().get(phone(1))).toBeUndefined();
    expect(teleCmiAgentMap().get(phone(3))).toBe(`5009_${stamp}`);
    expect((await request(server()).put('/ceo/telecmi-agents/00000000-0000-4000-8000-000000000000').set(as('ceo')).send({ callingPhone: phone(3), agentId: 'zzz_999' })).status).toBe(404);
  });

  it('shows rows from the server setting as read only, and a row on screen wins over the same phone there', async () => {
    process.env.TELECMI_AGENTS = JSON.stringify({ [phone(4)]: `srv_${stamp}`, [phone(3)]: `old_${stamp}` });
    const list = await request(server()).get('/ceo/telecmi-agents').set(as('ceo'));
    const server4 = list.body.rows.find((r: { callingPhone: string }) => r.callingPhone === phone(4));
    expect(server4).toMatchObject({ source: 'server', agentId: `srv_${stamp}` });
    expect(list.body.rows.find((r: { callingPhone: string }) => r.callingPhone === phone(3))).toMatchObject({ source: 'screen', agentId: `5009_${stamp}` });
    expect(teleCmiAgentMap().get(phone(3))).toBe(`5009_${stamp}`);
    expect(teleCmiAgentMap().get(phone(4))).toBe(`srv_${stamp}`);
    expect((await request(server()).delete(`/ceo/telecmi-agents/${server4.id}`).set(as('ceo'))).status).toBe(400);
  });

  it('removes a row, and the phone falls back to the server setting (or to no agent)', async () => {
    const list = await request(server()).get('/ceo/telecmi-agents').set(as('ceo'));
    const row = list.body.rows.find((r: { callingPhone: string; source: string }) => r.callingPhone === phone(3) && r.source === 'screen');
    expect((await request(server()).delete(`/ceo/telecmi-agents/${row.id}`).set(as('ceo'))).status).toBe(200);
    expect(teleCmiAgentMap().get(phone(3))).toBe(`old_${stamp}`);
    delete process.env.TELECMI_AGENTS;
    expect(teleCmiAgentMap().get(phone(3))).toBeUndefined();
    expect((await request(server()).delete(`/ceo/telecmi-agents/${row.id}`).set(as('ceo'))).status).toBe(404);
    expect(await prisma.auditLog.count({ where: { action: 'telecmi_agent.removed' } })).toBeGreaterThanOrEqual(1);
  });
});
