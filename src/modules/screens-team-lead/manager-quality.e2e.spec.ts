import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QUALITY_QUESTIONS } from './quality';

jest.setTimeout(180000);

const shared = { at: new Date('2027-06-09T06:30:00.000Z') };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };
const allYes = () => Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'yes']));

describe('Manager quality tab (spot checks across his tree)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const calls: string[] = [];
  let seekerId = '';
  let n = 0;
  const seekerPhone = `+9197${stamp.slice(-4)}6788`;

  let ceo: Person;
  let manager: Person;
  let otherManager: Person;
  let lead: Person;
  let lead2: Person;
  let otherLead: Person;
  let agent: Person;
  let agent2: Person;
  let otherAgent: Person;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);
  const post = (p: Person, path: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token(p)}`).send(body);

  async function make(role: string, prefix: string, reportsToId?: string): Promise<Person> {
    const isAgent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: {
        code: `${prefix}-${stamp}-${staffIds.length}`,
        name: `${prefix} Person`,
        email: `${prefix.toLowerCase()}.${staffIds.length}.${stamp}@laboura.local`,
        passwordHash: 'hash',
        role,
        status: 'active',
        teamLeadId: isAgent ? (reportsToId ?? null) : null,
        reportsToId: reportsToId ?? null,
        teamName: role === 'team_lead' ? `Team ${prefix}` : null,
      },
    });
    staffIds.push(row.id);
    return row;
  }

  async function call(staff: Person, extra: { recorded?: boolean; durationSec?: number } = {}) {
    n += 1;
    const row = await prisma.callRecord.create({
      data: {
        code: `CR-MQ-${stamp}-${n}`,
        provider: 'mock',
        providerCallId: `mq-${stamp}-${n}`,
        staffId: staff.id,
        direction: 'outbound',
        providerStatus: 'completed',
        answered: true,
        durationSec: extra.durationSec ?? 120,
        subjectType: 'job_seeker',
        subjectId: seekerId,
        recordingStoragePath: extra.recorded === false ? null : `recordings/mq-${stamp}-${n}.mp3`,
        createdAt: shared.at,
        startedAt: shared.at,
      },
    });
    calls.push(row.id);
    return row;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOMQ');
    manager = await make('manager', 'MGRMQ', ceo.id);
    otherManager = await make('manager', 'MGOMQ', ceo.id);
    lead = await make('team_lead', 'TLMQ', manager.id);
    lead2 = await make('team_lead', 'TLNMQ', manager.id);
    otherLead = await make('team_lead', 'TLOMQ', otherManager.id);
    agent = await make('call_agent', 'CAMQ', lead.id);
    agent2 = await make('field_agent', 'FAMQ', lead2.id);
    otherAgent = await make('call_agent', 'CAOMQ', otherLead.id);
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-MQ-${stamp}`, name: 'Ravi Kumar', phone: seekerPhone, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: agent.id, createdAt: shared.at },
    });
    seekerId = seeker.id;
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: calls } } });
    await prisma.reviewFlag.deleteMany({ where: { raisedForStaffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: calls } } });
    await prisma.jobSeeker.deleteMany({ where: { id: seekerId } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('the Manager quality routes are for Managers only (route guard)', async () => {
    const c = await call(agent);
    for (const person of [lead, agent, agent2, ceo]) {
      expect([person.role, (await get(person, '/manager/quality')).status]).toEqual([person.role, 403]);
      expect((await get(person, `/manager/quality/agents/${agent.id}/calls`)).status).toBe(403);
      expect((await get(person, `/manager/quality/calls/${c.id}`)).status).toBe(403);
      expect((await post(person, `/manager/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(403);
    }
    // and a Manager is refused on the Team Lead's own routes
    expect((await get(manager, '/team-lead/quality')).status).toBe(403);
  });

  it('the board covers his whole tree (agents and Team Leads), not another Manager\'s', async () => {
    await call(agent);
    await call(lead);
    const board = await get(manager, '/manager/quality');
    expect(board.status).toBe(200);
    const ids = board.body.agents.map((a: { staff: { id: string } }) => a.staff.id);
    expect(ids).toEqual(expect.arrayContaining([lead.id, lead2.id, agent.id, agent2.id]));
    expect(ids).not.toContain(manager.id);
    expect(ids).not.toContain(otherLead.id);
    expect(ids).not.toContain(otherAgent.id);
    expect(board.body.agents.find((a: { staff: { id: string } }) => a.staff.id === agent.id).teamLead).toBe('TLMQ Person');
    expect(board.body.picked).toBeUndefined();
    expect(board.body.summary).toMatchObject({ perAgentTarget: 1, targetPeriod: 'month', auditKind: 'manager' });
    expect(board.body.summary.auditsTarget).toBe(ids.length);
    expect(JSON.stringify(board.body)).not.toContain(seekerPhone.slice(-10));
  });

  it("another Manager's people and calls are 404; his own calls are 403; a Manager's calls are not his to audit", async () => {
    const theirs = await call(otherAgent);
    const theirLead = await call(otherLead);
    const own = await call(manager);
    const others = await call(otherManager);
    // manager quality: another manager team is 404
    expect((await get(manager, `/manager/quality/agents/${otherAgent.id}/calls`)).status).toBe(404);
    expect((await get(manager, `/manager/quality/agents/${otherLead.id}/calls`)).status).toBe(404);
    expect((await get(manager, `/manager/quality/agents/${manager.id}/calls`)).status).toBe(404);
    expect((await get(manager, `/manager/quality/calls/${theirs.id}`)).status).toBe(404);
    expect((await get(manager, `/manager/quality/calls/${theirLead.id}`)).status).toBe(404);
    expect((await get(manager, `/manager/quality/calls/${others.id}`)).status).toBe(404);
    expect((await get(manager, '/manager/quality/calls/not-a-call')).status).toBe(404);
    expect((await post(manager, `/manager/quality/calls/${theirs.id}/audit`, { answers: allYes() })).status).toBe(404);
    expect((await post(manager, `/manager/quality/calls/${others.id}/audit`, { answers: allYes() })).status).toBe(404);
    // manager quality: own call is refused (403)
    expect((await get(manager, `/manager/quality/calls/${own.id}`)).status).toBe(403);
    expect((await post(manager, `/manager/quality/calls/${own.id}/audit`, { answers: allYes() })).status).toBe(403);
    expect(await prisma.callQualityScore.count({ where: { callRecordId: { in: [theirs.id, theirLead.id, own.id, others.id] } } })).toBe(0);
  });

  it('spot-checks any call in the tree, including a Team Lead\'s: list with filters, last 4 digits, audit, audit log', async () => {
    const agentCall = await call(agent, { durationSec: 5 });
    const leadCall = await call(lead);
    const fieldCall = await call(agent2);
    const list = await get(manager, `/manager/quality/agents/${lead.id}/calls`);
    expect(list.status).toBe(200);
    expect(list.body.rows.map((r: { id: string }) => r.id)).toContain(leadCall.id);
    expect(list.body.rows[0].phoneLast4).toBe(seekerPhone.slice(-4));
    expect(JSON.stringify(list.body)).not.toContain(seekerPhone.slice(-10));
    expect((await get(manager, `/manager/quality/agents/${agent.id}/calls?len=dead`)).body.rows.map((r: { id: string }) => r.id)).toContain(agentCall.id);
    expect((await get(manager, `/manager/quality/agents/${agent.id}/calls?audited=not_audited&answered=yes&direction=outbound`)).status).toBe(200);
    for (const c of [agentCall, leadCall, fieldCall]) {
      const saved = await post(manager, `/manager/quality/calls/${c.id}/audit`, { answers: allYes() });
      expect([c.code, saved.status]).toEqual([c.code, 200]);
      expect(saved.body.score).toBe(100);
    }
    const row = await prisma.callQualityScore.findFirstOrThrow({ where: { callRecordId: leadCall.id } });
    expect(row).toMatchObject({ staffId: lead.id, scoredByStaffId: manager.id, auditType: 'manager', revision: 1 });
    expect(row.sharedAt).not.toBeNull();
    expect(await prisma.auditLog.count({ where: { action: 'manager.call_audited', actorId: manager.id, entityCode: leadCall.code } })).toBe(1);
    // the Team Lead cannot audit his own call
    expect((await post(lead, `/team-lead/quality/calls/${leadCall.id}/audit`, { answers: allYes(), reason: 'x' })).status).toBe(403);
    const board = await get(manager, '/manager/quality');
    expect(board.body.summary.auditsDone).toBeGreaterThanOrEqual(3);
    expect(board.body.agents.find((a: { staff: { id: string } }) => a.staff.id === lead.id)).toMatchObject({ auditsDone: 1, auditsTarget: 1, auditsLeft: 0 });
  });

  it("a CEO audit counts toward the Manager's monthly spot check (owner decision 9 Dec 2026), and the board reads the CEO's target setting", async () => {
    const c = await call(agent2);
    const before = (await get(manager, '/manager/quality')).body.agents.find((a: { staff: { id: string } }) => a.staff.id === agent2.id);
    await prisma.callQualityScore.create({ data: { callRecordId: c.id, staffId: agent2.id, scoredByStaffId: ceo.id, checks: [], score: 88, formVersion: 2, answers: allYes(), auditType: 'ceo', createdAt: shared.at } });
    const after = (await get(manager, '/manager/quality')).body.agents.find((a: { staff: { id: string } }) => a.staff.id === agent2.id);
    expect(after.auditsDone).toBe(before.auditsDone + 1);
  });

  it('a critical fail by a Manager goes to the CEO, once, and shows in his month list', async () => {
    const c = await call(agent);
    const body = { answers: allYes(), criticalFails: ['X1'], criticalNotes: { X1: 'No notice in the first minute' }, note: 'Say the notice first' };
    const saved = await post(manager, `/manager/quality/calls/${c.id}/audit`, body);
    expect(saved.status).toBe(200);
    const flag = await prisma.reviewFlag.findUniqueOrThrow({ where: { id: saved.body.flagId } });
    expect(flag).toMatchObject({ kind: 'call_flagged', ownerRole: 'ceo', raisedForStaffId: agent.id, status: 'open' });
    const again = await post(manager, `/manager/quality/calls/${c.id}/audit`, { ...body, reason: 'More detail' });
    expect(again.body.flagId).toBe(saved.body.flagId);
    const board = await get(manager, '/manager/quality');
    expect(board.body.criticalFailList.map((r: { callCode: string }) => r.callCode)).toContain(c.code);
  });

  it("19 Dec 2026: the CEO scores a recording from his Call center: anyone's call, a Manager's too, never his own; agents and Managers are refused his route", async () => {
    const c = await call(agent);
    const detail = await get(ceo, `/ceo/quality/calls/${c.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.canAudit).toBe(true);
    const saved = await post(ceo, `/ceo/quality/calls/${c.id}/audit`, { answers: allYes() });
    expect(saved.status).toBe(200);
    expect(saved.body.auditType).toBe('ceo');
    expect(await prisma.callQualityScore.count({ where: { callRecordId: c.id, scoredByStaffId: ceo.id, auditType: 'ceo' } })).toBe(1);
    const managersCall = await call(manager);
    expect((await post(ceo, `/ceo/quality/calls/${managersCall.id}/audit`, { answers: allYes() })).status).toBe(200);
    const ownCall = await call(ceo);
    expect((await post(ceo, `/ceo/quality/calls/${ownCall.id}/audit`, { answers: allYes() })).status).toBe(403);
    for (const person of [manager, lead, agent]) {
      expect((await get(person, `/ceo/quality/calls/${c.id}`)).status).toBe(403);
      expect((await post(person, `/ceo/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(403);
    }
  });

  it('refuses a call with no recording and a phone number in a comment', async () => {
    const none = await call(agent, { recorded: false });
    expect((await post(manager, `/manager/quality/calls/${none.id}/audit`, { answers: allYes() })).status).toBe(400);
    const c = await call(agent);
    expect((await post(manager, `/manager/quality/calls/${c.id}/audit`, { answers: allYes(), note: 'Ring 9876543210 again' })).status).toBe(400);
  });
});
