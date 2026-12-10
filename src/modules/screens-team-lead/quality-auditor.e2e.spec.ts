import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QUALITY_QUESTIONS, QUALITY_TARGETS } from './quality';

jest.setTimeout(180000);

// Wednesday 9 June 2027, 12:00 IST. The IST week is Monday 7 June to Sunday 13 June.
const shared = { at: new Date('2027-06-09T06:30:00.000Z') };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };
const allYes = () => Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'yes']));

/**
 * The Quality Auditor's console (`/quality`, 9 Dec 2026): one auditor per Manager, who sees the call agents, field
 * agents and Team Leads under that one Manager, picks recorded calls himself, listens read-only and audits with the
 * same weighted form. Out of scope is 404, he edits only his own audits, a critical fail goes to his Manager, every
 * audit is audit-logged, phone numbers are the last 4 digits and nothing about money reaches him.
 */
describe('Quality Auditor console', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const calls: string[] = [];
  let seekerId = '';
  let n = 0;
  const seekerPhone = `+9197${stamp.slice(-4)}6711`;

  let ceo: Person;
  let manager: Person;
  let otherManager: Person;
  let lead: Person;
  let lead2: Person;
  let otherLead: Person;
  let agent: Person;
  let fieldAgent: Person;
  let otherAgent: Person;
  let auditor: Person;
  let otherAuditor: Person;
  let finance: Person;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);
  const post = (p: Person, path: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token(p)}`).send(body);
  const ids = (rows: Array<{ id: string }>) => rows.map((r) => r.id);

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

  async function call(staff: Person, extra: { recorded?: boolean; durationSec?: number; direction?: string; purpose?: string; at?: Date } = {}) {
    n += 1;
    const at = extra.at ?? shared.at;
    const row = await prisma.callRecord.create({
      data: {
        code: `CR-QA-${stamp}-${n}`,
        provider: 'mock',
        providerCallId: `qa-${stamp}-${n}`,
        staffId: staff.id,
        direction: extra.direction ?? 'outbound',
        providerStatus: 'completed',
        answered: true,
        durationSec: extra.durationSec ?? 120,
        purpose: extra.purpose ?? null,
        subjectType: 'job_seeker',
        subjectId: seekerId,
        recordingStoragePath: extra.recorded === false ? null : `recordings/qa-${stamp}-${n}.mp3`,
        createdAt: at,
        startedAt: at,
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
    ceo = await make('ceo', 'CEOQA');
    manager = await make('manager', 'MGRQA', ceo.id);
    otherManager = await make('manager', 'MGOQA', ceo.id);
    finance = await make('finance', 'FINQA', ceo.id);
    lead = await make('team_lead', 'TLQA', manager.id);
    lead2 = await make('team_lead', 'TLNQA', manager.id);
    otherLead = await make('team_lead', 'TLOQA', otherManager.id);
    agent = await make('call_agent', 'CAQA', lead.id);
    fieldAgent = await make('field_agent', 'FAQA', lead2.id);
    otherAgent = await make('call_agent', 'CAOQA', otherLead.id);
    auditor = await make('quality_auditor', 'QAQA', manager.id);
    otherAuditor = await make('quality_auditor', 'QAOQA', otherManager.id);
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-QA-${stamp}`, name: 'Ravi Kumar', phone: seekerPhone, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: agent.id, createdAt: shared.at },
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

  it('every /quality route is for the Quality Auditor only (route guard)', async () => {
    const c = await call(agent);
    for (const person of [ceo, manager, lead, agent, fieldAgent, finance]) {
      for (const path of ['/quality/board', '/quality/queue', '/quality/history', `/quality/agents/${agent.id}/calls`, `/quality/calls/${c.id}`]) {
        expect([person.role, path, (await get(person, path)).status]).toEqual([person.role, path, 403]);
      }
      expect((await post(person, `/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(403);
    }
    // and he is refused on the Team Lead's and the Manager's own quality routes
    for (const path of ['/team-lead/quality', '/manager/quality', `/team-lead/quality/calls/${c.id}`, `/manager/quality/calls/${c.id}`]) {
      expect([path, (await get(auditor, path)).status]).toEqual([path, 403]);
    }
    expect((await post(auditor, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(403);
    expect((await post(auditor, `/manager/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(403);
  });

  it('the board covers the agents and Team Leads under his one Manager, with the weekly target of 3 per person', async () => {
    await call(agent);
    await call(lead);
    const board = await get(auditor, '/quality/board');
    expect(board.status).toBe(200);
    const people = ids(board.body.agents.map((a: { staff: { id: string } }) => a.staff));
    expect(people.sort()).toEqual([lead.id, lead2.id, agent.id, fieldAgent.id].sort());
    for (const out of [manager.id, auditor.id, otherAuditor.id, otherManager.id, otherLead.id, otherAgent.id]) expect(people).not.toContain(out);
    expect(board.body.agents.find((a: { staff: { id: string } }) => a.staff.id === agent.id).teamLead).toBe('TLQA Person');
    expect(board.body.picked).toBeUndefined();
    expect(QUALITY_TARGETS.quality_auditor).toEqual({ perPerson: 3, period: 'week' });
    expect(board.body.summary).toMatchObject({ perAgentTarget: 3, targetPeriod: 'week', auditKind: 'quality_auditor', auditsDone: 0, auditsTarget: 12, auditsLeft: 12 });
    // numbers the auditor sees are masked and there is no money in his answers
    expect(JSON.stringify(board.body)).not.toContain(seekerPhone.slice(-10));
    expect(JSON.stringify(board.body)).not.toMatch(/Paise|rupees|₹ ?[0-9]/);
    // the other Manager's auditor sees only the other Manager's people
    const theirs = await get(otherAuditor, '/quality/board');
    expect(ids(theirs.body.agents.map((a: { staff: { id: string } }) => a.staff)).sort()).toEqual([otherLead.id, otherAgent.id].sort());
  });

  it("another Manager's people and calls are 404; the Manager's, his own and other auditors' are not his to audit", async () => {
    const theirs = await call(otherAgent);
    const theirLead = await call(otherLead);
    const managers = await call(manager);
    const others = await call(otherManager);
    const own = await call(auditor);
    for (const path of [`/quality/agents/${otherAgent.id}/calls`, `/quality/agents/${otherLead.id}/calls`, `/quality/agents/${manager.id}/calls`, `/quality/agents/${auditor.id}/calls`, `/quality/agents/${otherAuditor.id}/calls`, `/quality/calls/${theirs.id}`, `/quality/calls/${theirLead.id}`, `/quality/calls/${managers.id}`, `/quality/calls/${others.id}`, '/quality/calls/not-a-call', `/quality/queue?agentId=${otherAgent.id}`]) {
      expect([path, (await get(auditor, path)).status]).toEqual([path, 404]);
    }
    for (const c of [theirs, theirLead, managers, others]) {
      expect([c.code, (await post(auditor, `/quality/calls/${c.id}/audit`, { answers: allYes() })).status]).toEqual([c.code, 404]);
    }
    // a call he is somehow recorded against is a 403 (nobody audits his own calls)
    expect((await get(auditor, `/quality/calls/${own.id}`)).status).toBe(403);
    expect((await post(auditor, `/quality/calls/${own.id}/audit`, { answers: allYes() })).status).toBe(403);
    expect(await prisma.callQualityScore.count({ where: { callRecordId: { in: [theirs.id, theirLead.id, managers.id, others.id, own.id] } } })).toBe(0);
    // the queue holds none of them either
    const queue = await get(auditor, '/quality/queue');
    expect(queue.status).toBe(200);
    for (const c of [theirs, theirLead, managers, others, own]) expect(ids(queue.body.rows)).not.toContain(c.id);
  });

  it('the audit queue lists recorded calls he has not audited, newest first, with Audited badges and the usual filters', async () => {
    const agentCall = await call(agent, { durationSec: 5 });
    const leadCall = await call(lead, { durationSec: 400 });
    const fieldCall = await call(fieldAgent, { direction: 'inbound' });
    const unrecorded = await call(agent, { recorded: false });
    const interview = await call(agent, { purpose: 'phone_interview' });
    const queue = await get(auditor, '/quality/queue');
    expect(queue.status).toBe(200);
    expect(queue.body.staff).toBeNull();
    const rowIds = ids(queue.body.rows);
    expect(rowIds).toEqual(expect.arrayContaining([agentCall.id, leadCall.id, fieldCall.id]));
    expect(rowIds).not.toContain(unrecorded.id);
    expect(rowIds).not.toContain(interview.id);
    expect(queue.body.rows[0].phoneLast4).toBe(seekerPhone.slice(-4));
    expect(queue.body.rows.find((r: { id: string }) => r.id === leadCall.id).agent).toMatchObject({ id: lead.id, role: 'team_lead' });
    expect(JSON.stringify(queue.body)).not.toContain(seekerPhone.slice(-10));
    // filters: dead / long / direction / one person
    expect(ids((await get(auditor, '/quality/queue?len=dead')).body.rows)).toContain(agentCall.id);
    expect(ids((await get(auditor, '/quality/queue?len=dead')).body.rows)).not.toContain(leadCall.id);
    expect(ids((await get(auditor, '/quality/queue?len=long')).body.rows)).toEqual(expect.arrayContaining([leadCall.id]));
    expect(ids((await get(auditor, '/quality/queue?direction=inbound')).body.rows)).toContain(fieldCall.id);
    expect(ids((await get(auditor, `/quality/queue?agentId=${lead.id}`)).body.rows).every((id: string) => id !== agentCall.id)).toBe(true);
    expect((await get(auditor, '/quality/queue?len=weird')).status).toBe(400);
    expect((await get(auditor, '/quality/queue?audited=maybe')).status).toBe(400);
    // an audit by the Team Lead is shown as a badge on the call; the call is still in his queue (not his audit yet)
    await prisma.callQualityScore.create({ data: { callRecordId: leadCall.id, staffId: lead.id, scoredByStaffId: manager.id, checks: [], score: 88, formVersion: 2, answers: allYes(), createdAt: shared.at } });
    const again = await get(auditor, '/quality/queue');
    const badge = again.body.rows.find((r: { id: string }) => r.id === leadCall.id);
    expect(badge.audit).toMatchObject({ by: 'MGRQA Person', byRole: 'manager', byMe: false, score: 88 });
    // and once he audits a call it leaves the queue and shows under "audited by me"
    expect((await post(auditor, `/quality/calls/${agentCall.id}/audit`, { answers: allYes() })).status).toBe(200);
    expect(ids((await get(auditor, '/quality/queue')).body.rows)).not.toContain(agentCall.id);
    expect(ids((await get(auditor, '/quality/queue?audited=by_me')).body.rows)).toContain(agentCall.id);
    expect(ids((await get(auditor, `/quality/agents/${agent.id}/calls?audited=not_by_me`)).body.rows)).not.toContain(agentCall.id);
    expect(ids((await get(auditor, `/quality/agents/${agent.id}/calls?audited=by_me`)).body.rows)).toContain(agentCall.id);
  });

  it('audits with form v2: logged under his role, a critical fail goes to his Manager once; the score form refuses bad input', async () => {
    const c = await call(agent);
    const body = { answers: allYes(), criticalFails: ['X1'], criticalNotes: { X1: 'No notice in the first minute' }, note: 'Say the notice first' };
    const saved = await post(auditor, `/quality/calls/${c.id}/audit`, body);
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ score: 0, criticalFail: true });
    const row = await prisma.callQualityScore.findFirstOrThrow({ where: { callRecordId: c.id } });
    expect(row).toMatchObject({ staffId: agent.id, scoredByStaffId: auditor.id, formVersion: 2 });
    expect(await prisma.auditLog.count({ where: { action: 'quality_auditor.call_audited', actorId: auditor.id, entityCode: c.code } })).toBe(1);
    const flag = await prisma.reviewFlag.findUniqueOrThrow({ where: { id: saved.body.flagId } });
    expect(flag).toMatchObject({ kind: 'call_flagged', ownerRole: 'manager', ownerStaffId: manager.id, raisedForStaffId: agent.id, status: 'open' });
    // his own audit: a change needs a reason, keeps him as the author, is logged with before and after, same flag
    expect((await post(auditor, `/quality/calls/${c.id}/audit`, body)).status).toBe(400);
    const again = await post(auditor, `/quality/calls/${c.id}/audit`, { ...body, reason: 'Heard the notice at 1:10, fail stays for the missing close' });
    expect(again.status).toBe(200);
    expect(again.body.flagId).toBe(saved.body.flagId);
    expect((await prisma.callQualityScore.findFirstOrThrow({ where: { callRecordId: c.id } })).scoredByStaffId).toBe(auditor.id);
    const changed = await prisma.auditLog.findFirstOrThrow({ where: { action: 'quality_auditor.call_audit_changed', actorId: auditor.id, entityCode: c.code } });
    expect(changed.before).toMatchObject({ formVersion: 2, score: 0 });
    // bad input
    const none = await call(agent, { recorded: false });
    expect((await post(auditor, `/quality/calls/${none.id}/audit`, { answers: allYes() })).status).toBe(400);
    const interview = await call(agent, { purpose: 'phone_interview' });
    expect((await post(auditor, `/quality/calls/${interview.id}/audit`, { answers: allYes() })).status).toBe(400);
    const plain = await call(agent);
    expect((await post(auditor, `/quality/calls/${plain.id}/audit`, { answers: allYes(), note: 'Ring 9876543210 again' })).status).toBe(400);
    expect((await post(auditor, `/quality/calls/${plain.id}/audit`, { answers: { A1: 'yes' } })).status).toBe(400);
    expect(await prisma.callQualityScore.count({ where: { callRecordId: { in: [none.id, interview.id, plain.id] } } })).toBe(0);
  });

  it('he can read an audit someone else wrote and add his own beside it, but never change theirs', async () => {
    const c = await call(fieldAgent);
    const theirs = await prisma.callQualityScore.create({ data: { callRecordId: c.id, staffId: fieldAgent.id, scoredByStaffId: lead2.id, checks: [], score: 91, formVersion: 2, answers: allYes(), createdAt: shared.at } });
    const detail = await get(auditor, `/quality/calls/${c.id}`);
    expect(detail.status).toBe(200);
    // several audits per call (9 Dec 2026): theirs is shown, read-only; he has none of his own yet
    expect(detail.body.audit).toBeNull();
    expect(detail.body.audits).toHaveLength(1);
    expect(detail.body.audits[0]).toMatchObject({ score: 91, byMe: false, canEdit: false, auditedBy: { id: lead2.id, role: 'team_lead' } });
    expect(detail.body.canAudit).toBe(true);
    // naming their audit to change it is refused, and it stays as it was
    expect((await post(auditor, `/quality/calls/${c.id}/audit`, { auditId: theirs.id, answers: allYes(), reason: 'I disagree' })).status).toBe(409);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: theirs.id } })).score).toBe(91);
    // his own audit is saved beside theirs
    expect((await post(auditor, `/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(200);
    expect(await prisma.callQualityScore.count({ where: { callRecordId: c.id } })).toBe(2);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: theirs.id } })).scoredByStaffId).toBe(lead2.id);
    // and nobody else can change his: the Team Lead and the Manager are refused when they name the auditor's audit
    const mine = await call(agent);
    expect((await post(auditor, `/quality/calls/${mine.id}/audit`, { answers: allYes() })).status).toBe(200);
    const hisAudit = await prisma.callQualityScore.findFirstOrThrow({ where: { callRecordId: mine.id, scoredByStaffId: auditor.id } });
    expect((await post(lead, `/team-lead/quality/calls/${mine.id}/audit`, { auditId: hisAudit.id, answers: allYes(), reason: 'x' })).status).toBe(409);
    expect((await post(manager, `/manager/quality/calls/${mine.id}/audit`, { auditId: hisAudit.id, answers: allYes(), reason: 'x' })).status).toBe(409);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: hisAudit.id } })).scoredByStaffId).toBe(auditor.id);
  });

  it('counts his audits per person per IST week: Sunday 23:59 is last week, Monday 00:01 is this week', async () => {
    // two fresh people so the week counts are easy to read
    const solo = await make('call_agent', 'CASQA', lead.id);
    const sundayLate = await call(solo, { at: new Date('2027-06-06T18:29:00.000Z') }); // Sun 6 Jun 23:59 IST
    const mondayEarly = await call(solo, { at: new Date('2027-06-06T18:31:00.000Z') }); // Mon 7 Jun 00:01 IST
    await prisma.callQualityScore.create({ data: { callRecordId: sundayLate.id, staffId: solo.id, scoredByStaffId: auditor.id, checks: [], score: 90, formVersion: 2, answers: allYes(), createdAt: new Date('2027-06-06T18:29:00.000Z') } });
    await prisma.callQualityScore.create({ data: { callRecordId: mondayEarly.id, staffId: solo.id, scoredByStaffId: auditor.id, checks: [], score: 90, formVersion: 2, answers: allYes(), createdAt: new Date('2027-06-06T18:31:00.000Z') } });
    // another auditor's audit of the same person never counts towards his target
    const other = await call(solo);
    await prisma.callQualityScore.create({ data: { callRecordId: other.id, staffId: solo.id, scoredByStaffId: manager.id, checks: [], score: 90, formVersion: 2, answers: allYes(), createdAt: shared.at } });
    const board = await get(auditor, '/quality/board');
    const row = board.body.agents.find((a: { staff: { id: string } }) => a.staff.id === solo.id);
    expect(row).toMatchObject({ auditsDone: 1, auditsTarget: 3, auditsLeft: 2 });
  });

  it('"My audits": only his own, by month, with the edited mark', async () => {
    const mine = await call(agent);
    await post(auditor, `/quality/calls/${mine.id}/audit`, { answers: allYes() });
    await post(auditor, `/quality/calls/${mine.id}/audit`, { answers: allYes(), reason: 'Re-listened' });
    const theirs = await call(otherAgent);
    await prisma.callQualityScore.create({ data: { callRecordId: theirs.id, staffId: otherAgent.id, scoredByStaffId: otherAuditor.id, checks: [], score: 70, formVersion: 2, answers: allYes(), createdAt: shared.at } });
    const history = await get(auditor, '/quality/history?month=2027-06');
    expect(history.status).toBe(200);
    expect(history.body.month).toBe('2027-06');
    const callIds = history.body.rows.map((r: { callId: string }) => r.callId);
    expect(callIds).toContain(mine.id);
    expect(callIds).not.toContain(theirs.id);
    expect(history.body.rows.find((r: { callId: string }) => r.callId === mine.id)).toMatchObject({ changed: true, criticalFail: false, score: 100, agent: { id: agent.id } });
    expect(history.body.summary.audits).toBe(history.body.total);
    expect((await get(auditor, '/quality/history')).body.month).toBe('2027-06'); // default: the IST month now
    expect((await get(auditor, '/quality/history?month=2027-05')).body.total).toBe(0);
    expect((await get(auditor, '/quality/history?month=June')).status).toBe(400);
    // the other auditor sees his own only
    expect((await get(otherAuditor, '/quality/history')).body.rows.map((r: { callId: string }) => r.callId)).toEqual([theirs.id]);
  });

  it('scope follows the reporting line at once: an agent who moves to another team leaves the list; a deactivated one keeps his old calls', async () => {
    const mover = await make('call_agent', 'CAMQA', lead.id);
    const c = await call(mover);
    expect((await get(auditor, `/quality/calls/${c.id}`)).status).toBe(200);
    await prisma.staff.update({ where: { id: mover.id }, data: { teamLeadId: otherLead.id, reportsToId: otherLead.id } });
    expect((await get(auditor, `/quality/calls/${c.id}`)).status).toBe(404);
    expect((await get(otherAuditor, `/quality/calls/${c.id}`)).status).toBe(200);
    // an auditor moved to another Manager follows at once too
    await prisma.staff.update({ where: { id: mover.id }, data: { teamLeadId: lead.id, reportsToId: lead.id, status: 'deactivated' } });
    const left = await get(auditor, `/quality/calls/${c.id}`);
    expect(left.status).toBe(200); // a leaver's calls stay his Manager's
    expect(ids((await get(auditor, '/quality/board')).body.agents.map((a: { staff: { id: string } }) => a.staff))).not.toContain(mover.id);
  });
});
