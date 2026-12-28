import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import * as openWork from './open-work';

/** A switched-off call agent's open work moves to the person picked (owner, 28 Dec 2026), against a real database. */
describe('Move open work', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const stem = String(Math.floor(1000 + Math.random() * 8999));
  let n = 0;
  const phone = () => `+9186${stem}${String(1000 + (n += 1))}`;
  const staffIds: string[] = [];
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};

  async function staff(key: string, role: string, extra: Record<string, unknown> = {}) {
    const row = await prisma.staff.create({ data: { code: `OW-${key}-${tag}`, name: `OW ${key} ${tag}`, email: `ow_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active', ...extra } });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email });
  }
  const as = (key: string) => ({ Authorization: `Bearer ${tokens[key]}` });
  const http = () => request(app.getHttpServer());

  /** One of everything open, and finished things that must stay where they are. */
  async function workFor(key: string) {
    const staffId = ids[key];
    for (const status of ['assigned', 'pending', 'completed']) await prisma.callbackTask.create({ data: { callId: `ow_${tag}_${(n += 1)}`, phone: phone(), assignedToStaffId: staffId, status } });
    for (const status of ['open', 'done']) await prisma.callTask.create({ data: { staffId, subjectType: 'job_seeker', subjectId: `ow_${tag}_${(n += 1)}`, kind: 'callback', dueAt: new Date(), status } });
    for (const status of ['pending', 'done']) await prisma.followUpTask.create({ data: { code: `FU-OW-${tag}-${(n += 1)}`, kind: 'refund_check', subjectType: 'job_seeker', subjectId: `ow_${tag}`, dueAt: new Date(), assignedStaffId: staffId, status } });
    await prisma.callbackLead.create({ data: { staffId, kind: 'job_seeker', phone: phone(), data: {}, callBackAt: new Date() } });
    for (const status of ['open', 'closed']) await prisma.whatsAppConversation.create({ data: { phone: phone(), assignedStaffId: staffId, status } });
  }
  const WORK = { missedCalls: 2, callTasks: 1, followUps: 1, callbackLeads: 1, chats: 1, partnerLeads: 0, signups: 0 };
  const NONE = { missedCalls: 0, callTasks: 0, followUps: 0, callbackLeads: 0, chats: 0, partnerLeads: 0, signups: 0 };

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('CEO', 'ceo');
    for (const [key, role] of [['MGR', 'manager'], ['TL', 'team_lead'], ['HR', 'hr']]) await staff(key, role);
    for (const key of ['FROM', 'LIVE', 'TO']) await staff(key, 'call_agent');
    await staff('PARKED', 'call_agent', { isOwnerAccount: true });
    await staff('NEW', 'call_agent', { status: 'pending_invite' });
    await workFor('FROM');
    await workFor('LIVE');
  }, 120000);

  afterAll(async () => {
    const mine = { in: staffIds };
    await prisma.callbackTask.deleteMany({ where: { callId: { startsWith: `ow_${tag}` } } });
    await prisma.callTask.deleteMany({ where: { staffId: mine } });
    await prisma.followUpTask.deleteMany({ where: { code: { startsWith: `FU-OW-${tag}` } } });
    await prisma.callbackLead.deleteMany({ where: { staffId: mine } });
    await prisma.whatsAppConversation.deleteMany({ where: { phone: { startsWith: `+9186${stem}` } } });
    await prisma.auditLog.deleteMany({ where: { actorId: mine } });
    await prisma.staff.deleteMany({ where: { id: mine } });
    await app.close();
  });

  it('counts what is open, and offers active call agents only (the owner account as the parked list)', async () => {
    const body = (await http().get(`/staff/${ids.FROM}/open-work`).set(as('CEO')).expect(200)).body;
    expect(body.counts).toEqual(WORK);
    expect(body.total).toBe(6);
    const offered = body.takers.filter((t: { id: string }) => staffIds.includes(t.id));
    expect(offered.map((t: { id: string }) => t.id).sort()).toEqual([ids.LIVE, ids.TO, ids.PARKED].sort());
    expect(offered.find((t: { id: string }) => t.id === ids.PARKED).parked).toBe(true);
    for (const who of ['TL', 'HR', 'TO']) await http().get(`/staff/${ids.FROM}/open-work`).set(as(who)).expect(403);
  });

  it('refuses a taker who cannot work, and then nothing changes (not even the switch-off)', async () => {
    for (const taker of ['NEW', 'FROM', 'TL']) await http().post(`/staff/${ids.FROM}/deactivate`).set(as('CEO')).send({ moveToStaffId: ids[taker] }).expect(400);
    expect((await prisma.staff.findUnique({ where: { id: ids.FROM } }))?.status).toBe('active');
    expect(await openWork.openWorkCounts(prisma, ids.FROM)).toEqual(WORK);
  });

  it('is one transaction: a failure part-way leaves the work and the login as they were', async () => {
    const real = openWork.moveOpenWork;
    const spy = jest.spyOn(openWork, 'moveOpenWork').mockImplementationOnce(async (tx, input) => {
      await real(tx, input);
      throw new Error('stopped after moving');
    });
    await http().post(`/staff/${ids.FROM}/deactivate`).set(as('CEO')).send({ moveToStaffId: ids.TO }).expect(500);
    spy.mockRestore();
    expect((await prisma.staff.findUnique({ where: { id: ids.FROM } }))?.status).toBe('active');
    expect(await openWork.openWorkCounts(prisma, ids.FROM)).toEqual(WORK);
  });

  it('deactivating with a choice moves only the open work and audits counts, no numbers', async () => {
    const body = (await http().post(`/staff/${ids.FROM}/deactivate`).set(as('CEO')).send({ moveToStaffId: ids.TO }).expect(200)).body;
    expect(body.moved).toEqual(WORK);
    expect(await openWork.openWorkCounts(prisma, ids.FROM)).toEqual(NONE);
    expect(await openWork.openWorkCounts(prisma, ids.TO)).toEqual(WORK);
    // Finished work stays with the person who did it.
    expect(await prisma.callbackTask.count({ where: { assignedToStaffId: ids.FROM, status: 'completed' } })).toBe(1);
    expect(await prisma.whatsAppConversation.count({ where: { assignedStaffId: ids.FROM, status: 'closed' } })).toBe(1);
    const audit = await prisma.auditLog.findFirst({ where: { actorId: ids.CEO, action: 'staff.open_work_moved' } });
    expect(audit).not.toBeNull();
    expect(JSON.stringify(audit)).toContain(`OW-TO-${tag}`);
    expect(JSON.stringify(audit)).not.toContain(`+9186${stem}`);
  });

  it('switching off without a choice moves nothing by itself; only the CEO moves it afterwards', async () => {
    await http().post(`/staff/${ids.LIVE}/move-open-work`).set(as('CEO')).send({ toStaffId: ids.TO }).expect(400);
    await http().post(`/staff/${ids.LIVE}/deactivate`).set(as('CEO')).expect(200);
    expect(await openWork.openWorkCounts(prisma, ids.LIVE)).toEqual(WORK);
    for (const who of ['MGR', 'TL', 'HR', 'TO']) await http().post(`/staff/${ids.LIVE}/move-open-work`).set(as(who)).send({ toStaffId: ids.PARKED }).expect(403);
    expect(await openWork.openWorkCounts(prisma, ids.LIVE)).toEqual(WORK);
    const body = (await http().post(`/staff/${ids.LIVE}/move-open-work`).set(as('CEO')).send({ toStaffId: ids.PARKED }).expect(200)).body;
    expect(body.moved).toEqual(WORK);
    expect(await openWork.openWorkCounts(prisma, ids.PARKED)).toEqual(WORK);
    expect(await openWork.openWorkCounts(prisma, ids.LIVE)).toEqual(NONE);
  });
});
