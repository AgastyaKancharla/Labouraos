import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QUALITY_QUESTIONS } from '../screens-team-lead/quality';

jest.setTimeout(240000);

const START = new Date('2027-06-09T06:30:00.000Z');
const shared = { at: START };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}
const HOUR = 3600 * 1000;
type Person = { id: string; role: string; code: string };
const allYes = () => Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'yes']));
const someNo = () => ({ ...allYes(), [QUALITY_QUESTIONS[0].key]: 'no', [QUALITY_QUESTIONS[1].key]: 'no' });
const REASON = 'I did say the recording notice at the start of the call';

describe('A Team Lead reads the audits of his own calls in "My quality" (audit feedback part 8)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const calls: string[] = [];
  let ceo: Person;
  let finance: Person;
  let manager: Person;
  let qa: Person;
  let lead: Person;
  let otherLead: Person;
  let agent: Person;
  let n = 0;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);
  const post = (p: Person, path: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token(p)}`).send(body);

  async function make(role: string, prefix: string, reportsToId?: string): Promise<Person> {
    const row = await prisma.staff.create({
      data: { code: `${prefix}-${stamp}-${staffIds.length}`, name: `${prefix} Person`, email: `${prefix.toLowerCase()}.${staffIds.length}.${stamp}@laboura.local`, passwordHash: 'hash', role, status: 'active', teamLeadId: role === 'call_agent' ? (reportsToId ?? null) : null, reportsToId: reportsToId ?? null, teamName: role === 'team_lead' ? `Team ${prefix}` : null },
    });
    staffIds.push(row.id);
    return row;
  }

  async function auditOfLead(by: Person, of: Person, answers = allYes()) {
    n += 1;
    const c = await prisma.callRecord.create({
      data: { code: `CR-TM-${stamp}-${n}`, provider: 'mock', providerCallId: `tm-${stamp}-${n}`, staffId: of.id, direction: 'outbound', providerStatus: 'completed', answered: true, durationSec: 120, recordingStoragePath: `recordings/tm-${stamp}-${n}.mp3`, createdAt: START, startedAt: START },
    });
    calls.push(c.id);
    const route = by.role === 'manager' ? '/manager/quality' : '/quality';
    const res = await post(by, `${route}/calls/${c.id}/audit`, { answers });
    expect([res.status, res.body.message]).toEqual([200, undefined]);
    return res.body as { id: string; score: number };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOTM');
    finance = await make('finance', 'FINTM', ceo.id);
    manager = await make('manager', 'MGRTM', ceo.id);
    qa = await make('quality_auditor', 'QATM', manager.id);
    lead = await make('team_lead', 'TLTM', manager.id);
    otherLead = await make('team_lead', 'TLOTM', manager.id);
    agent = await make('call_agent', 'CATM', lead.id);
  });

  beforeEach(() => {
    shared.at = START;
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { subjectType: 'call_quality_audit' }] } });
    await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: calls } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: calls } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is his own audits only: another Team Lead 404, his agent’s audit is not in his list, Finance 403', async () => {
    const mine = await auditOfLead(manager, lead);
    const agentsCall = await prisma.callRecord.create({ data: { code: `CR-TM-${stamp}-x`, provider: 'mock', providerCallId: `tm-${stamp}-x`, staffId: agent.id, direction: 'outbound', providerStatus: 'completed', answered: true, durationSec: 100, recordingStoragePath: `recordings/tm-${stamp}-x.mp3`, createdAt: START, startedAt: START } });
    calls.push(agentsCall.id);
    const agentsAudit = await post(lead, `/team-lead/quality/calls/${agentsCall.id}/audit`, { answers: allYes() });
    expect(agentsAudit.status).toBe(200);
    const list = await get(lead, '/me/quality');
    expect(list.status).toBe(200);
    expect(list.body.audits.map((a: { id: string }) => a.id)).toEqual([mine.id]);
    expect(list.body.audits[0]).toMatchObject({ auditType: 'manager', status: 'new' });
    expect((await get(lead, `/me/quality/${mine.id}`)).status).toBe(200);
    expect((await get(lead, `/me/quality/${agentsAudit.body.id}`)).status).toBe(404); // he wrote it; it is not of his calls
    expect((await get(otherLead, `/me/quality/${mine.id}`)).status).toBe(404);
    expect((await get(finance, '/me/quality')).status).toBe(403);
    expect((await get(manager, '/me/quality')).status).toBe(403);
    expect((await get(qa, '/me/quality')).status).toBe(403);
    // his agent's audit still goes to the agent, not to the Team Lead
    const agentView = await get(agent, `/me/quality/${agentsAudit.body.id}`);
    expect(agentView.status).toBe(200);
  });

  it('the audit rings him with a link to his own "My quality"; opening it marks it read; there is no player', async () => {
    const a = await auditOfLead(qa, lead);
    const bell = await prisma.notification.findFirstOrThrow({ where: { recipientStaffId: lead.id, kind: 'quality_audit_shared', subjectId: a.id } });
    expect(bell.link).toBe(`/team-lead/my-quality/${a.id}`);
    const detail = await get(lead, `/me/quality/${a.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.call.canPlay).toBe(false);
    expect(await prisma.notification.count({ where: { recipientStaffId: lead.id, kind: 'quality_audit_shared', subjectId: a.id, clearedAt: null } })).toBe(0);
    expect((await get(lead, `/me/quality/${a.id}`)).body.audit.status).toBe('read');
  });

  it('he can write in the chat of his own audit and the author is rung with a link to the right page', async () => {
    const a = await auditOfLead(manager, lead);
    const res = await post(lead, `/me/quality/${a.id}/messages`, { text: 'Thanks, I will fix the opening.' });
    expect(res.status).toBe(201);
    const bell = await prisma.notification.findFirstOrThrow({ where: { recipientStaffId: manager.id, kind: 'quality_audit_message', subjectId: a.id } });
    expect(bell.link).toBe(`/manager/quality?audit=${a.id}`);
  });

  it('he asks for a review of the Manager’s audit: the Manager decides, the CEO may break a tie, and he can ask the Manager again himself', async () => {
    const a = await auditOfLead(qa, lead, someNo());
    shared.at = new Date(START.getTime() + HOUR);
    const asked = await post(lead, `/me/quality/${a.id}/review`, { reason: REASON });
    expect([asked.status, asked.body.message]).toEqual([201, undefined]);
    expect(asked.body.decidedBy).toBe(qa.id); // the Quality Auditor wrote it and decides his own audit
    // the person who decides sees it; the Team Lead sees his own review in the list
    const mineList = await get(lead, '/quality/reviews?status=all');
    expect(mineList.status).toBe(200);
    expect(mineList.body.rows.map((r: { id: string }) => r.id)).toContain(asked.body.id);
    shared.at = new Date(START.getTime() + 2 * HOUR);
    const decided = await post(qa, `/quality/reviews/${asked.body.id}/decide`, { decision: 'kept', reason: 'I listened again and the score stands' });
    expect([decided.status, decided.body.message]).toEqual([200, undefined]);
    expect(decided.body.status).toBe('decided'); // the Manager is above him
    const bell = await prisma.notification.findFirstOrThrow({ where: { recipientStaffId: lead.id, kind: 'quality_review_decided', subjectId: a.id } });
    expect(bell.link).toBe(`/team-lead/my-quality/${a.id}`);
    // he may still ask the Manager to look again (his own audit: there is no other Team Lead above him)
    const detail = await get(lead, `/quality/reviews/${asked.body.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.can).toMatchObject({ agree: true, escalate: true });
    const up = await post(lead, `/quality/reviews/${asked.body.id}/escalate`, { reason: 'The notice was said at 0:12, please listen again' });
    expect([up.status, up.body.message]).toEqual([200, undefined]);
    expect(up.body.status).toBe('with_manager');
    // another Team Lead has no part in it
    expect((await get(otherLead, `/quality/reviews/${asked.body.id}`)).status).toBe(404);
    expect((await post(otherLead, `/quality/reviews/${asked.body.id}/escalate`, { reason: 'I want to look too, please' })).status).toBe(404);
  });
});
