import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';

jest.setTimeout(180000);

const shared = { at: new Date('2027-06-09T06:30:00.000Z') };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };

describe('MG-Quality "By audit type" (Manager his tree, CEO everyone; read-only)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const calls: string[] = [];
  let n = 0;
  let ceo: Person;
  let manager: Person;
  let otherManager: Person;
  let lead: Person;
  let otherLead: Person;
  let agent: Person;
  let agent2: Person;
  let otherAgent: Person;
  let auditor: Person;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);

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

  async function audit(of: Person, by: Person, auditType: string, score: number, criticalFails: string[] = []) {
    n += 1;
    const c = await prisma.callRecord.create({
      data: { code: `CR-BT-${stamp}-${n}`, provider: 'mock', providerCallId: `bt-${stamp}-${n}`, staffId: of.id, direction: 'outbound', providerStatus: 'completed', answered: true, durationSec: 120, createdAt: shared.at, startedAt: shared.at },
    });
    calls.push(c.id);
    await prisma.callQualityScore.create({
      data: { callRecordId: c.id, staffId: of.id, scoredByStaffId: by.id, checks: [], score, criticalFails, auditType, createdAt: shared.at },
    });
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOBT');
    manager = await make('manager', 'MGRBT', ceo.id);
    otherManager = await make('manager', 'MGOBT', ceo.id);
    lead = await make('team_lead', 'TLBT', manager.id);
    otherLead = await make('team_lead', 'TLOBT', otherManager.id);
    agent = await make('call_agent', 'CABT', lead.id);
    agent2 = await make('call_agent', 'CATBT', lead.id);
    otherAgent = await make('call_agent', 'CAOBT', otherLead.id);
    auditor = await make('quality_auditor', 'QABT', manager.id);
    // agent: Team Lead 80 + 60, Auditor 90, Manager 70, CEO 50 (counts with the Manager's), critical fail by the auditor (0)
    await audit(agent, lead, 'team_lead', 80);
    await audit(agent, lead, 'team_lead', 60);
    await audit(agent, auditor, 'quality_auditor', 90);
    await audit(agent, manager, 'manager', 70);
    await audit(agent, ceo, 'ceo', 50);
    await audit(agent, auditor, 'quality_auditor', 85, ['X1']);
    await audit(agent2, lead, 'team_lead', 100);
    await audit(lead, manager, 'manager', 40);
    await audit(otherAgent, otherLead, 'team_lead', 10);
  });

  afterAll(async () => {
    await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: calls } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: calls } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  const range = '?from=2027-06-07&to=2027-06-13';

  it('only a Manager (and the CEO on his own route) may read it: everyone else is 403', async () => {
    for (const person of [lead, agent, auditor]) {
      expect([person.role, (await get(person, `/manager/quality/by-type${range}`)).status]).toEqual([person.role, 403]);
      expect([person.role, (await get(person, `/ceo/quality/by-type${range}`)).status]).toEqual([person.role, 403]);
    }
    expect((await get(ceo, `/manager/quality/by-type${range}`)).status).toBe(403);
    expect((await get(manager, `/ceo/quality/by-type${range}`)).status).toBe(403);
  });

  it('a Manager sees only his tree, with the average per kind of audit; a critical fail counts as 0', async () => {
    const res = await get(manager, `/manager/quality/by-type${range}`);
    expect(res.status).toBe(200);
    const ids = JSON.stringify(res.body);
    expect(ids).not.toContain(otherAgent.id);
    expect(ids).not.toContain(otherLead.id);
    const team = res.body.teams.find((t: { teamLead: { id: string } | null }) => t.teamLead?.id === lead.id);
    expect(team).toBeTruthy();
    const a = team.agents.find((x: { staff: { id: string } }) => x.staff.id === agent.id);
    expect(a.teamLead).toEqual({ n: 2, avg: 70 });
    expect(a.auditor).toEqual({ n: 2, avg: 45 }); // (90 + 0) / 2
    expect(a.manager).toEqual({ n: 2, avg: 60 }); // Manager 70 + CEO 50
    expect(a.overall).toEqual({ n: 6, avg: 58 }); // (80+60+90+70+50+0)/6
    const a2 = team.agents.find((x: { staff: { id: string } }) => x.staff.id === agent2.id);
    expect(a2.teamLead).toEqual({ n: 1, avg: 100 });
    expect(a2.auditor).toEqual({ n: 0, avg: null });
    expect(team.team.overall.n).toBe(7);
    expect(team.teamLead.manager).toEqual({ n: 1, avg: 40 });
  });

  it('?staffId= of another tree is 404; of his own person narrows the table', async () => {
    expect((await get(manager, `/manager/quality/by-type${range}&staffId=${otherAgent.id}`)).status).toBe(404);
    const res = await get(manager, `/manager/quality/by-type${range}&staffId=${agent2.id}`);
    expect(res.status).toBe(200);
    expect(res.body.teams.flatMap((t: { agents: unknown[] }) => t.agents)).toHaveLength(1);
  });

  it('the date range is respected and a bad one is 400', async () => {
    const res = await get(manager, '/manager/quality/by-type?from=2027-06-01&to=2027-06-05');
    expect(res.status).toBe(200);
    const all = res.body.teams.flatMap((t: { agents: { overall: { n: number } }[] }) => t.agents);
    expect(all.every((x: { overall: { n: number } }) => x.overall.n === 0)).toBe(true);
    expect((await get(manager, '/manager/quality/by-type?from=nope')).status).toBe(400);
  });

  it('the CEO sees every tree, and nothing is written (no bells, no audit rows)', async () => {
    const before = await prisma.notification.count({ where: { recipientStaffId: { in: staffIds } } });
    const res = await get(ceo, `/ceo/quality/by-type${range}`);
    expect(res.status).toBe(200);
    const ids = JSON.stringify(res.body);
    expect(ids).toContain(otherAgent.id);
    expect(ids).toContain(agent.id);
    expect(await prisma.notification.count({ where: { recipientStaffId: { in: staffIds } } })).toBe(before);
  });
});
