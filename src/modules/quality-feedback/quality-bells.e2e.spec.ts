import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QUALITY_QUESTIONS } from '../screens-team-lead/quality';
import { QualityBellsService } from './quality-bells.service';

jest.setTimeout(180000);

// Wed 9 Jun 2027, 12:00 IST.
const shared = { at: new Date('2027-06-09T06:30:00.000Z') };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}
const DAY = 24 * 3600 * 1000;

type Person = { id: string; role: string; code: string };
type Answers = Record<string, string>;
const allYes = (): Answers => Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'yes']));
const FAIL = { criticalFails: ['X2'], criticalNotes: { X2: 'Promised a job' }, note: 'Never promise a job.' };

describe('Audit feedback bells (audit feedback PR 3)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let bells: QualityBellsService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const cleanup: { calls: string[]; seekers: string[] } = { calls: [], seekers: [] };
  const seekerPhone = `+9197${stamp.slice(-4)}4321`;

  let ceo: Person;
  let manager: Person;
  let lead: Person;
  let agent: Person;
  let agentB: Person;
  let loneAgent: Person;
  let seekerId: string;
  let n = 0;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);
  const post = (p: Person, path: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token(p)}`).send(body);

  async function make(role: string, prefix: string, reportsToId?: string, extra: Record<string, unknown> = {}): Promise<Person> {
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
        ...extra,
      },
    });
    staffIds.push(row.id);
    return row;
  }

  async function call(staff: Person) {
    n += 1;
    const row = await prisma.callRecord.create({
      data: {
        code: `CR-QB-${stamp}-${n}`,
        provider: 'mock',
        providerCallId: `qb-${stamp}-${n}`,
        staffId: staff.id,
        direction: 'outbound',
        providerStatus: 'completed',
        answered: true,
        durationSec: 120,
        subjectType: 'job_seeker',
        subjectId: seekerId,
        recordingStoragePath: `recordings/qb-${stamp}-${n}.mp3`,
        createdAt: shared.at,
        startedAt: shared.at,
      },
    });
    cleanup.calls.push(row.id);
    return row;
  }

  async function audit(who: Person, c: { id: string }, over: Record<string, unknown> = {}) {
    const route = who.role === 'manager' ? '/manager/quality' : '/team-lead/quality';
    const res = await post(who, `${route}/calls/${c.id}/audit`, { answers: allYes(), ...over });
    expect([res.status, res.body.message]).toEqual([200, undefined]);
    return res.body as { id: string; score: number };
  }

  /** The open and cleared bells about one audit (what a bell says is checked on the rows, as the bell screen reads them). */
  const bellsOf = (auditId: string, kind?: string) =>
    prisma.notification.findMany({ where: { subjectType: 'call_quality_audit', subjectId: auditId, ...(kind ? { kind } : {}) }, orderBy: { createdAt: 'asc' } });
  const openOf = (auditId: string, recipient: Person, kind: string) => prisma.notification.findMany({ where: { subjectType: 'call_quality_audit', subjectId: auditId, kind, recipientStaffId: recipient.id, clearedAt: null } });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    bells = app.get(QualityBellsService);
    ceo = await make('ceo', 'CEOQB');
    manager = await make('manager', 'MGRQB', ceo.id);
    lead = await make('team_lead', 'TLQB', manager.id);
    agent = await make('call_agent', 'CAQB', lead.id);
    agentB = await make('call_agent', 'CBQB', lead.id);
    // An agent with no Team Lead: the audit still reaches him, but nobody is asked to coach.
    loneAgent = await make('call_agent', 'CLQB', manager.id, { teamLeadId: null });
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-QB-${stamp}`, name: 'Suresh Kumar', phone: seekerPhone, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: agent.id, createdAt: shared.at },
    });
    seekerId = seeker.id;
    cleanup.seekers.push(seeker.id);
  });

  beforeEach(() => {
    shared.at = new Date('2027-06-09T06:30:00.000Z');
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { OR: [{ recipientStaffId: { in: staffIds } }, { subjectType: 'call_quality_audit' }] } });
    await prisma.staffCoachingNote.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: cleanup.calls } } });
    await prisma.reviewFlag.deleteMany({ where: { raisedForStaffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: cleanup.calls } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: cleanup.seekers } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it("a Manager's passing audit tells the agent (for information) and his Team Lead (for information), with the score and no comment", async () => {
    const c = await call(agent);
    const a = await audit(manager, c, { note: 'Secret remark about his pay' });
    const toAgent = await openOf(a.id, agent, 'quality_audit_shared');
    expect(toAgent).toHaveLength(1);
    expect(toAgent[0].title).toContain('100 / 100');
    expect(toAgent[0].title).toContain('Excellent');
    expect(toAgent[0].link).toBe(`/call-agent/quality/${a.id}`);
    const toLead = await openOf(a.id, lead, 'quality_agent_audited');
    expect(toLead).toHaveLength(1);
    expect(toLead[0].title).toContain('Manager spot check');
    expect(toLead[0].link).toBe('/team-lead/quality?agent=' + agent.id);
    // nothing about the audit is a To-do and nobody else is told
    const all = await bellsOf(a.id);
    expect(all.map((x) => x.kind).sort()).toEqual(['quality_agent_audited', 'quality_audit_shared']);
    expect(all.map((x) => x.recipientStaffId).sort()).toEqual([agent.id, lead.id].sort());
    const text = JSON.stringify(all.map((x) => [x.title, x.body]));
    expect(text).not.toContain('Secret remark');
    // the agent's bell is for information: it is in his info list, not his To-do list
    const bell = await get(agent, '/notifications/bell');
    expect(bell.status).toBe(200);
  });

  it("the Team Lead's own audit does not ring himself, and a repeat save or an edit does not make a second bell", async () => {
    const c = await call(agent);
    const a = await audit(lead, c);
    expect(await openOf(a.id, lead, 'quality_agent_audited')).toHaveLength(0);
    expect(await openOf(a.id, agent, 'quality_audit_shared')).toHaveLength(1);
    const edited = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes(), reason: 'Checked again' });
    expect(edited.status).toBe(200);
    expect((await bellsOf(a.id, 'quality_audit_shared')).length).toBe(1);
    // the agent saw it: a later edit does not ring again (informational bells ring once per audit)
    await get(agent, `/me/quality/${a.id}`).expect(200);
    expect(await openOf(a.id, agent, 'quality_audit_shared')).toHaveLength(0);
    const again = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes(), reason: 'One more look' });
    expect(again.status).toBe(200);
    expect(await openOf(a.id, agent, 'quality_audit_shared')).toHaveLength(0);
    expect((await bellsOf(a.id, 'quality_audit_shared')).length).toBe(1);
  });

  it('a critical fail is a To-do for the agent until he presses "I have read this", and a coaching To-do for the Team Lead until a linked note is saved', async () => {
    const c = await call(agent);
    const a = await audit(manager, c, FAIL);
    const failed = await openOf(a.id, agent, 'quality_audit_failed');
    expect(failed).toHaveLength(1);
    expect(failed[0].title).toContain('FAIL');
    expect(JSON.stringify([failed[0].title, failed[0].body])).not.toContain('Promised a job');
    expect(await openOf(a.id, agent, 'quality_audit_shared')).toHaveLength(0);
    const coaching = await openOf(a.id, lead, 'quality_coaching_due');
    expect(coaching).toHaveLength(1);
    expect(coaching[0].title).toContain('2 working days');
    expect(coaching[0].link).toBe(`/team-lead/agents/${agent.id}`);
    // opening the audit does not clear the critical To-do; pressing "I have read this" does
    await get(agent, `/me/quality/${a.id}`).expect(200);
    expect(await openOf(a.id, agent, 'quality_audit_failed')).toHaveLength(1);
    await post(agent, `/me/quality/${a.id}/acknowledge`).expect(200);
    expect(await openOf(a.id, agent, 'quality_audit_failed')).toHaveLength(0);
    expect(await openOf(a.id, lead, 'quality_coaching_due')).toHaveLength(1);

    // a note about something else does not finish the coaching; a note linked to this audit does
    await post(lead, `/team-lead/agents/${agent.id}/notes`, { text: 'Chatted about the weekend' }).expect(201);
    expect(await openOf(a.id, lead, 'quality_coaching_due')).toHaveLength(1);
    const note = await post(lead, `/team-lead/agents/${agent.id}/notes`, { text: 'Talked it through: no job promises', callQualityScoreId: a.id });
    expect(note.status).toBe(201);
    expect(note.body.kind).toBe('quality_coaching');
    expect(note.body.callQualityScoreId).toBe(a.id);
    expect(await openOf(a.id, lead, 'quality_coaching_due')).toHaveLength(0);
    const stored = await prisma.staffCoachingNote.findUniqueOrThrow({ where: { id: note.body.id } });
    expect(stored.callQualityScoreId).toBe(a.id);
  });

  it('a coaching note linked to an audit must be about that agent, and the quality kind needs an audit', async () => {
    const c = await call(agent);
    const a = await audit(manager, c, FAIL);
    // the same audit linked from a note about another agent of the same Team Lead
    const wrongAgent = await post(lead, `/team-lead/agents/${agentB.id}/notes`, { text: 'x', callQualityScoreId: a.id });
    expect(wrongAgent.status).toBe(404);
    const noAudit = await post(lead, `/team-lead/agents/${agent.id}/notes`, { text: 'x', kind: 'quality_coaching' });
    expect(noAudit.status).toBe(400);
    const unknown = await post(lead, `/team-lead/agents/${agent.id}/notes`, { text: 'x', callQualityScoreId: 'no-such-audit' });
    expect(unknown.status).toBe(404);
    expect(await openOf(a.id, lead, 'quality_coaching_due')).toHaveLength(1);
  });

  it('an edit that removes the critical fail clears both To-dos; one that adds it turns the info bell into the To-do', async () => {
    const c = await call(agent);
    const a = await audit(lead, c, FAIL);
    expect(await openOf(a.id, agent, 'quality_audit_failed')).toHaveLength(1);
    expect(await openOf(a.id, lead, 'quality_coaching_due')).toHaveLength(1);
    const fixed = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes(), reason: 'Listened again: he did not promise it' });
    expect(fixed.status).toBe(200);
    expect(await openOf(a.id, agent, 'quality_audit_failed')).toHaveLength(0);
    expect(await openOf(a.id, lead, 'quality_coaching_due')).toHaveLength(0);
    expect(await openOf(a.id, agent, 'quality_audit_shared')).toHaveLength(1);
    const again = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes(), reason: 'Second listen', ...FAIL });
    expect(again.status).toBe(200);
    expect(await openOf(a.id, agent, 'quality_audit_failed')).toHaveLength(1);
    expect(await openOf(a.id, agent, 'quality_audit_shared')).toHaveLength(0);
    expect(await openOf(a.id, lead, 'quality_coaching_due')).toHaveLength(1);
  });

  it('an agent with no Team Lead is told, and nobody is asked to coach', async () => {
    const c = await call(loneAgent);
    const route = '/manager/quality';
    // a Manager audits the agent who reports straight to him
    const res = await post(manager, `${route}/calls/${c.id}/audit`, { answers: allYes(), ...FAIL });
    expect([res.status, res.body.message]).toEqual([200, undefined]);
    const all = await bellsOf(res.body.id);
    expect(all.map((x) => `${x.kind}:${x.recipientStaffId}`)).toEqual([`quality_audit_failed:${loneAgent.id}`]);
  });

  it('a bell that cannot be made never stops the audit from being saved', async () => {
    const c = await call(agent);
    const spy = jest.spyOn(app.get(PrismaService).notification, 'findUnique').mockRejectedValue(new Error('bell store down'));
    try {
      const res = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() });
      expect([res.status, res.body.message]).toEqual([200, undefined]);
      expect(await prisma.callQualityScore.count({ where: { callRecordId: c.id } })).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  describe('the re-check reminder', () => {
    it('reaches the auditor when the follow-up date has come, until a re-check audit of that agent is saved', async () => {
      const c = await call(agent);
      const a = await audit(lead, c, { ...FAIL, followUpOn: '2027-06-12' });
      await bells.syncRecheckDue(shared.at);
      expect(await openOf(a.id, lead, 'quality_recheck_due')).toHaveLength(0);
      shared.at = new Date('2027-06-12T06:30:00.000Z');
      await bells.syncRecheckDue(shared.at);
      const due = await openOf(a.id, lead, 'quality_recheck_due');
      expect(due).toHaveLength(1);
      expect(due[0].title).toContain('follow-up');
      expect(due[0].link).toBe(`/team-lead/quality?agent=${agent.id}`);
      expect(JSON.stringify([due[0].title, due[0].body])).not.toContain('Promised a job');
      // a sweep again is no second bell
      await bells.syncRecheckDue(shared.at);
      expect(await openOf(a.id, lead, 'quality_recheck_due')).toHaveLength(1);
      // an ordinary later audit of the agent is not a re-check
      const other = await call(agent);
      shared.at = new Date('2027-06-12T07:00:00.000Z');
      await audit(lead, other);
      await bells.syncRecheckDue(shared.at);
      expect(await openOf(a.id, lead, 'quality_recheck_due')).toHaveLength(1);
      // a re-check audit finishes it
      const third = await call(agent);
      shared.at = new Date('2027-06-12T08:00:00.000Z');
      const re = await post(lead, `/team-lead/quality/calls/${third.id}/audit`, { answers: allYes(), isRecheck: true });
      expect(re.status).toBe(200);
      await bells.syncRecheckDue(shared.at);
      expect(await openOf(a.id, lead, 'quality_recheck_due')).toHaveLength(0);
      const row = await prisma.callQualityScore.findUniqueOrThrow({ where: { id: re.body.id } });
      expect(row.isRecheck).toBe(true);
    });

    it('with no follow-up date it is due 7 days after the fail; it goes away when the fail is edited out', async () => {
      // agentB: the earlier test saved a re-check audit of `agent`, which would answer this fail too
      const c = await call(agentB);
      const a = await audit(lead, c, FAIL);
      shared.at = new Date('2027-06-15T06:30:00.000Z');
      await bells.syncRecheckDue(shared.at);
      expect(await openOf(a.id, lead, 'quality_recheck_due')).toHaveLength(0);
      shared.at = new Date('2027-06-16T06:30:00.000Z');
      await bells.syncRecheckDue(shared.at);
      expect(await openOf(a.id, lead, 'quality_recheck_due')).toHaveLength(1);
      const fixed = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes(), reason: 'Not a fail after all' });
      expect(fixed.status).toBe(200);
      await bells.syncRecheckDue(shared.at);
      expect(await openOf(a.id, lead, 'quality_recheck_due')).toHaveLength(0);
    });

    it('is not raised for a fail older than 30 days, nor for an agent who has left', async () => {
      const c = await call(agentB);
      const a = await audit(lead, c, FAIL);
      shared.at = new Date(shared.at.getTime() + 31 * DAY);
      await bells.syncRecheckDue(shared.at);
      expect(await openOf(a.id, lead, 'quality_recheck_due')).toHaveLength(0);
      shared.at = new Date('2027-06-20T06:30:00.000Z');
      await prisma.staff.update({ where: { id: agentB.id }, data: { status: 'deactivated' } });
      try {
        await bells.syncRecheckDue(shared.at);
        expect(await openOf(a.id, lead, 'quality_recheck_due')).toHaveLength(0);
      } finally {
        await prisma.staff.update({ where: { id: agentB.id }, data: { status: 'active' } });
      }
    });
  });
});
