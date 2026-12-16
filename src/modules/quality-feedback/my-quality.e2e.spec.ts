import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QUALITY_QUESTIONS } from '../screens-team-lead/quality';

jest.setTimeout(180000);

// Wed 9 Jun 2027, 12:00 IST. The week is Mon 7 Jun to Sun 13 Jun; the month is June 2027.
const shared = { at: new Date('2027-06-09T06:30:00.000Z') };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}
const HOUR = 3600 * 1000;

type Person = { id: string; role: string; code: string };
type Answers = Record<string, string>;
const allYes = (): Answers => Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'yes']));

describe('My quality: an agent reads the audits of his own calls (audit feedback PR 2)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const cleanup: { calls: string[]; seekers: string[] } = { calls: [], seekers: [] };
  const seekerPhone = `+9197${stamp.slice(-4)}6789`;

  let ceo: Person;
  let finance: Person;
  let manager: Person;
  let lead: Person;
  let otherLead: Person;
  let agent: Person;
  let agentB: Person;
  let fielder: Person;
  let outsider: Person;
  let seekerId: string;
  let n = 0;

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

  async function call(staff: Person, extra: { direction?: string; note?: string; recorded?: boolean } = {}) {
    n += 1;
    const row = await prisma.callRecord.create({
      data: {
        code: `CR-MQ-${stamp}-${n}`,
        provider: 'mock',
        providerCallId: `mq-${stamp}-${n}`,
        staffId: staff.id,
        direction: extra.direction ?? 'outbound',
        providerStatus: 'completed',
        answered: true,
        durationSec: 120,
        agentOutcomeReason: extra.note ?? null,
        subjectType: 'job_seeker',
        subjectId: seekerId,
        recordingStoragePath: extra.recorded === false ? null : `recordings/mq-${stamp}-${n}.mp3`,
        createdAt: shared.at,
        startedAt: shared.at,
      },
    });
    cleanup.calls.push(row.id);
    return row;
  }

  /** An audit saved the real way (through the auditor's route), at the clock's current time. */
  async function audit(who: Person, c: { id: string }, over: Record<string, unknown> = {}) {
    const route = who.role === 'manager' ? '/manager/quality' : '/team-lead/quality';
    const res = await post(who, `${route}/calls/${c.id}/audit`, { answers: allYes(), ...over });
    expect([res.status, res.body.message]).toEqual([200, undefined]);
    return res.body as { id: string; score: number };
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOMQ');
    finance = await make('finance', 'FINMQ', ceo.id);
    manager = await make('manager', 'MGRMQ', ceo.id);
    lead = await make('team_lead', 'TLMQ', manager.id);
    otherLead = await make('team_lead', 'TLOMQ', manager.id);
    agent = await make('call_agent', 'CAMQ', lead.id);
    agentB = await make('call_agent', 'CBMQ', lead.id);
    fielder = await make('field_agent', 'FAMQ', lead.id);
    outsider = await make('call_agent', 'CAOMQ', otherLead.id);
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-MQ-${stamp}`, name: 'Suresh Kumar', phone: seekerPhone, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: agent.id, createdAt: shared.at },
    });
    seekerId = seeker.id;
    cleanup.seekers.push(seeker.id);
  });

  beforeEach(() => {
    shared.at = new Date('2027-06-09T06:30:00.000Z');
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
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

  it('is for agents (and Team Leads, for their own calls) only: everyone else is 403, nobody signed in is 401', async () => {
    // A Team Lead may read audits of his OWN calls (part 8): another person's audit is 404 for him, never data.
    expect((await get(lead, '/me/quality')).status).toBe(200);
    expect((await get(lead, '/me/quality/some-id')).status).toBe(404);
    for (const person of [ceo, finance, manager]) {
      expect([person.role, (await get(person, '/me/quality')).status]).toEqual([person.role, 403]);
      expect((await get(person, '/me/quality/some-id')).status).toBe(403);
      expect((await post(person, '/me/quality/some-id/acknowledge')).status).toBe(403);
    }
    expect((await request(app.getHttpServer()).get('/me/quality')).status).toBe(401);
    expect((await request(app.getHttpServer()).post('/me/quality/x/acknowledge')).status).toBe(401);
  });

  it("shows only his own audits: another agent's audit is 404, an unshared or unknown one too, and nothing of the others leaks", async () => {
    const mine = await call(agent);
    const theirs = await call(agentB);
    const outsiders = await call(outsider);
    const a = await audit(lead, mine, { note: 'MINE-NOTE' });
    const b = await audit(lead, theirs, { note: 'THEIRS-NOTE', answers: { ...allYes(), A1: 'no' } });
    const c = await audit(otherLead, outsiders, { note: 'OUTSIDER-NOTE' }); // another team's agent, another Team Lead
    const list = await get(agent, '/me/quality');
    expect(list.status).toBe(200);
    expect(list.body.audits.map((r: { id: string }) => r.id)).toEqual([a.id]);
    expect(JSON.stringify(list.body)).not.toContain(theirs.code);
    expect(JSON.stringify(list.body)).not.toContain('THEIRS-NOTE');
    expect(JSON.stringify(list.body)).not.toContain(outsiders.code);
    // my quality: another agent's audit is 404
    expect((await get(agent, `/me/quality/${b.id}`)).status).toBe(404);
    expect((await get(outsider, `/me/quality/${a.id}`)).status).toBe(404);
    expect((await get(agent, `/me/quality/${c.id}`)).status).toBe(404);
    expect((await get(fielder, `/me/quality/${a.id}`)).status).toBe(404);
    expect((await get(agent, '/me/quality/not-an-audit')).status).toBe(404);
    // my quality acknowledge: another agent's audit is 404
    expect((await post(agent, `/me/quality/${b.id}/acknowledge`)).status).toBe(404);
    expect((await post(outsider, `/me/quality/${a.id}/acknowledge`)).status).toBe(404);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: b.id } })).acknowledgedAt).toBeNull();
    // the other agent's side is his own and shows his
    expect((await get(agentB, '/me/quality')).body.audits.map((r: { id: string }) => r.id)).toEqual([b.id]);
    // an audit not shared yet (or shared later than now) is invisible, whoever asks
    const hidden = await call(agent);
    const h = await audit(lead, hidden);
    await prisma.callQualityScore.update({ where: { id: h.id }, data: { sharedAt: null } });
    expect((await get(agent, `/me/quality/${h.id}`)).status).toBe(404);
    expect((await get(agent, '/me/quality')).body.audits.map((r: { id: string }) => r.id)).not.toContain(h.id);
    await prisma.callQualityScore.update({ where: { id: h.id }, data: { sharedAt: new Date(shared.at.getTime() + HOUR) } });
    expect((await get(agent, `/me/quality/${h.id}`)).status).toBe(404);
    shared.at = new Date(shared.at.getTime() + 2 * HOUR);
    expect((await get(agent, `/me/quality/${h.id}`)).status).toBe(200);
  });

  it('gives this week and this month: one line per audit type, one overall average (each audit counts once, a critical fail is 0), the last 8 weeks and the points he misses most', async () => {
    const who = await make('call_agent', 'CSMQ', lead.id);
    const base = shared.at;
    // two weeks ago, then this week: Team Lead 100, Team Lead with B3 + A1 missed, Manager 80ish, a critical fail
    shared.at = new Date(base.getTime() - 14 * 24 * HOUR);
    await audit(lead, await call(who)); // 100, three weeks of history are not needed: 2 weeks ago is still in the month? no: May
    shared.at = base;
    const c1 = await call(who);
    const c2 = await call(who);
    const c3 = await call(who);
    const tl1 = await audit(lead, c1); // 100
    const tl2 = await audit(lead, c2, { answers: { ...allYes(), B3: 'no', A1: 'partly' }, note: 'Repeat details back' }); // 100 - 7 - 2 = 91
    const mg = await audit(manager, c3, { answers: { ...allYes(), B3: 'no' }, note: 'Repeat details back' }); // 93
    const failCall = await call(who);
    await audit(manager, failCall, { criticalFails: ['X2'], criticalNotes: { X2: 'Promised a job' }, note: 'Never promise' }); // FAIL = 0
    // the same call audited by two people: both count
    await audit(manager, c1, { answers: { ...allYes(), C3: 'partly' } }); // 96
    const res = await get(who, '/me/quality');
    expect(res.status).toBe(200);
    const s = res.body.summary;
    expect(s.passMark).toBe(80);
    const scores = [tl1.score, tl2.score, mg.score, 0, 96];
    expect(scores).toEqual([100, 91, 93, 0, 96]);
    expect(s.week).toMatchObject({ from: '2027-06-07', count: 5, average: Math.round(scores.reduce((a, b) => a + b, 0) / 5), criticalFails: 1 });
    expect(s.month).toMatchObject({ from: '2027-06-01', count: 5, average: s.week.average });
    const line = (type: string) => s.week.byType.find((t: { auditType: string }) => t.auditType === type);
    expect(line('team_lead')).toMatchObject({ label: 'Team Lead audit', count: 2, average: 96 }); // (100 + 91) / 2 rounded
    expect(line('manager')).toMatchObject({ label: 'Manager spot check', count: 3, average: 63 }); // (93 + 0 + 96) / 3
    expect(line('quality_auditor')).toBeUndefined();
    // last 8 weeks, oldest first, the current week last; the 2-weeks-ago audit shows in its own week
    expect(s.lastWeeks).toHaveLength(8);
    expect(s.lastWeeks[7]).toMatchObject({ weekStart: '2027-06-07', count: 5 });
    expect(s.lastWeeks[5]).toMatchObject({ weekStart: '2027-05-24', count: 1, average: 100 });
    expect(s.lastWeeks[0].count).toBe(0);
    expect(s.lastWeeks[0].average).toBeNull();
    // what he misses most: B3 twice, then A1 and C3 once each
    expect(s.mostMissed[0]).toMatchObject({ key: 'B3', missed: 2 });
    expect(s.mostMissed.map((m: { key: string }) => m.key)).toEqual(expect.arrayContaining(['B3', 'A1']));
    expect(s.counts).toMatchObject({ new: 6 });
    expect(s.needsAttention).toBe(1);
    // the list: newest first, with what he needs to see, no comments and no staff ids of others
    expect(res.body.total).toBe(6);
    const fail = res.body.audits.find((r: { criticalFail: boolean }) => r.criticalFail);
    expect(fail).toMatchObject({ score: 0, band: 'fail', status: 'new', needsAcknowledge: true, auditLabel: 'Manager spot check', with: 'Suresh' });
    expect(fail.by).toEqual({ name: 'MGRMQ Person', role: 'manager' });
    expect(JSON.stringify(res.body.audits)).not.toContain('Never promise');
    expect(JSON.stringify(res.body)).not.toContain(seekerPhone.slice(-10));
    // the Home card: summary only
    const home = await get(who, '/me/quality?summary=1');
    expect(home.body.audits).toBeUndefined();
    expect(home.body.summary.week.count).toBe(5);
    // one month: June has 5, May has 1; a bad month is 400
    expect((await get(who, '/me/quality?month=2027-05')).body).toMatchObject({ total: 1, summary: { month: { from: '2027-05-01', count: 1, average: 100 } } });
    expect((await get(who, '/me/quality?month=2027-06')).body.total).toBe(5);
    expect((await get(who, '/me/quality?month=junk')).status).toBe(400);
    expect((await get(who, '/me/quality?month=2027-13')).status).toBe(400);
  });

  it('opens one audit with every comment, the group totals and the history of the score; the call note is masked; opening marks it seen once', async () => {
    const c = await call(agent, { note: 'He will pay. Ring him on 9876543210 tomorrow' });
    const saved = await audit(lead, c, {
      answers: { ...allYes(), B3: 'no', A1: 'partly' },
      note: 'Read the details back to the caller',
      strengths: 'Very calm tone',
      coachingAction: 'listen_together',
      followUpOn: '2027-06-16',
    });
    // a change with a reason makes revision 2; the first score stays
    await audit(lead, c, { answers: { ...allYes(), B3: 'no' }, note: 'Read the details back to the caller', strengths: 'Very calm tone', coachingAction: 'listen_together', followUpOn: '2027-06-16', reason: 'Listened again, A1 was fine' });
    const res = await get(agent, `/me/quality/${saved.id}`);
    expect(res.status).toBe(200);
    const a = res.body.audit;
    expect(a).toMatchObject({
      id: saved.id,
      score: 93,
      band: 'excellent',
      criticalFail: false,
      whatToDoDifferently: 'Read the details back to the caller',
      whatWentWell: 'Very calm tone',
      coachingAction: 'listen_together',
      auditType: 'team_lead',
      auditLabel: 'Team Lead audit',
      by: { name: 'TLMQ Person', role: 'team_lead' },
      status: 'read',
      needsAcknowledge: false,
      revision: 2,
      originalScore: saved.score,
    });
    expect(a.followUpOn).toContain('2027-06-15'); // 16 Jun 00:00 IST
    expect(a.answers.B3).toBe('no');
    expect(a.groups.find((g: { key: string }) => g.key === 'B')).toMatchObject({ points: 20, earned: 13, possible: 20 });
    expect(a.groups.find((g: { key: string }) => g.key === 'A')).toMatchObject({ points: 10, earned: 10, possible: 10 });
    expect(a.revisions.map((r: { revision: number; score: number }) => [r.revision, r.score])).toEqual([[1, saved.score], [2, 93]]);
    expect(JSON.stringify(a.revisions)).not.toContain('Listened again'); // scores only: no reasons
    expect(res.body.form.questions).toHaveLength(16);
    expect(res.body.call).toMatchObject({ code: c.code, with: 'Suresh', phoneLast4: seekerPhone.slice(-4), direction: 'outbound', hasRecording: true, canPlay: true });
    expect(res.body.call.note).toBe('He will pay. Ring him on ******3210 tomorrow');
    expect(JSON.stringify(res.body)).not.toContain('9876543210');
    expect(JSON.stringify(res.body)).not.toContain(seekerPhone.slice(-10));
    const row = await prisma.callQualityScore.findUniqueOrThrow({ where: { id: saved.id } });
    expect(row.firstSeenAt).toEqual(shared.at);
    // seen once: reading again (later) keeps the first time, and only one audit row says "read"
    shared.at = new Date(shared.at.getTime() + HOUR);
    expect((await get(agent, `/me/quality/${saved.id}`)).status).toBe(200);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: saved.id } })).firstSeenAt).toEqual(row.firstSeenAt);
    expect(await prisma.auditLog.count({ where: { action: 'quality.audit_read', actorId: agent.id, entityCode: c.code } })).toBe(1);
    // his list now says "read"
    expect((await get(agent, '/me/quality')).body.audits.find((r: { id: string }) => r.id === saved.id).status).toBe('read');
    // the audit log row holds no personal data
    const log = JSON.stringify(await prisma.auditLog.findMany({ where: { actorId: agent.id, entityCode: c.code } }));
    expect(log).not.toContain('9876543210');
    expect(log).not.toContain('Read the details back');
  });

  it('a critical fail shows the item and its comment; "I have read this" sets the time once and a repeat changes nothing', async () => {
    const c = await call(agent);
    const saved = await audit(lead, c, { criticalFails: ['X1'], criticalNotes: { X1: 'No notice in the first minute' }, note: 'Say the notice first' });
    const open = await get(agent, `/me/quality/${saved.id}`);
    expect(open.body.audit).toMatchObject({ score: 0, band: 'fail', criticalFail: true, needsAcknowledge: true, acknowledgedAt: null });
    expect(open.body.audit.criticalFails).toEqual([{ key: 'X1', label: 'No recording notice on an outgoing call', note: 'No notice in the first minute' }]);
    const first = await post(agent, `/me/quality/${saved.id}/acknowledge`);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({ id: saved.id, already: false });
    expect(first.body.acknowledgedAt).toBe(shared.at.toISOString());
    shared.at = new Date(shared.at.getTime() + HOUR);
    const again = await post(agent, `/me/quality/${saved.id}/acknowledge`);
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ already: true, acknowledgedAt: first.body.acknowledgedAt });
    expect(await prisma.auditLog.count({ where: { action: 'quality.audit_acknowledged', actorId: agent.id, entityCode: c.code } })).toBe(1);
    expect((await get(agent, `/me/quality/${saved.id}`)).body.audit).toMatchObject({ needsAcknowledge: false });
    expect((await get(agent, '/me/quality')).body.audits.find((r: { id: string }) => r.id === saved.id)).toMatchObject({ needsAcknowledge: false, acknowledged: true });
  });

  it('the status moves New, Read, Under review, Final; the flag window runs from sharedAt and follows the setting', async () => {
    const c = await call(agentB);
    const saved = await audit(lead, c);
    const status = async () => (await get(agentB, '/me/quality')).body.audits.find((r: { id: string }) => r.id === saved.id).status;
    expect(await status()).toBe('new');
    const detail = await get(agentB, `/me/quality/${saved.id}`);
    expect(await status()).toBe('read');
    // 48 hours from sharedAt (not from when he first opened it)
    expect(detail.body.audit.reviewOpenUntil).toBe(new Date(shared.at.getTime() + 48 * HOUR).toISOString());
    expect(detail.body.audit.reviewWindowOpen).toBe(true);
    shared.at = new Date(shared.at.getTime() + 48 * HOUR);
    expect((await get(agentB, `/me/quality/${saved.id}`)).body.audit.reviewWindowOpen).toBe(false);
    shared.at = new Date('2027-06-09T06:30:00.000Z');
    const review = await prisma.callQualityReview.create({ data: { callQualityScoreId: saved.id, agentStaffId: agentB.id, teamLeadStaffId: lead.id, auditorStaffId: lead.id, reason: 'I think this is wrong' } });
    expect(await status()).toBe('under_review');
    const open = await get(agentB, `/me/quality/${saved.id}`);
    expect(open.body.audit.review).toMatchObject({ status: 'open', reason: 'I think this is wrong' });
    expect(open.body.audit.reviewWindowOpen).toBe(false); // one review per audit
    await prisma.callQualityReview.update({ where: { id: review.id }, data: { status: 'decided', auditorDecision: 'kept', auditorReason: 'Score stays' } });
    expect(await status()).toBe('final');
  });

  it('shows only quality coaching notes linked to his audit, never warnings or other notes', async () => {
    const c = await call(agentB);
    const saved = await audit(lead, c, { criticalFails: ['X1'], criticalNotes: { X1: 'No notice' }, note: 'Say the notice' });
    await prisma.staffCoachingNote.create({ data: { staffId: agentB.id, authorStaffId: lead.id, kind: 'quality_coaching', callQualityScoreId: saved.id, text: 'We listened together; he will say the notice first.' } });
    await prisma.staffCoachingNote.create({ data: { staffId: agentB.id, authorStaffId: lead.id, kind: 'written_warning', callQualityScoreId: saved.id, text: 'WARNING-TEXT' } });
    await prisma.staffCoachingNote.create({ data: { staffId: agentB.id, authorStaffId: lead.id, kind: 'note', text: 'PRIVATE-NOTE-TEXT' } });
    const res = await get(agentB, `/me/quality/${saved.id}`);
    expect(res.body.audit.coachingNotes).toEqual([expect.objectContaining({ text: 'We listened together; he will say the notice first.', by: 'TLMQ Person' })]);
    expect(JSON.stringify(res.body)).not.toContain('WARNING-TEXT');
    expect(JSON.stringify(res.body)).not.toContain('PRIVATE-NOTE-TEXT');
  });

  it('a field agent reads his own audits and plays his own audited call (audit feedback part 9); another agent\'s call stays refused', async () => {
    const c = await call(fielder);
    const saved = await audit(lead, c);
    const list = await get(fielder, '/me/quality');
    expect(list.status).toBe(200);
    expect(list.body.audits.map((r: { id: string }) => r.id)).toEqual([saved.id]);
    const detail = await get(fielder, `/me/quality/${saved.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.call).toMatchObject({ hasRecording: true, canPlay: true });
    expect((await get(fielder, `/calls/${c.id}/recording`)).status).toBe(200);
    const other = await call(agentB);
    await audit(lead, other);
    expect((await get(fielder, `/calls/${other.id}/recording`)).status).toBe(403);
    expect((await get(agent, `/me/quality/${saved.id}`)).status).toBe(404);
  });

  it('a call agent plays his own audited call from the review (200, logged); with no recording it says why', async () => {
    const c = await call(agent);
    const saved = await audit(lead, c);
    expect((await get(agent, `/calls/${c.id}/recording`)).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: 'call.recording.listened', entityCode: c.code, actorId: agent.id } })).toBe(1);
    await prisma.callRecord.update({ where: { id: c.id }, data: { recordingDeletedAt: shared.at } });
    const detail = await get(agent, `/me/quality/${saved.id}`);
    expect(detail.body.call).toMatchObject({ hasRecording: false, canPlay: false, noRecordingReason: 'Recording deleted after 1 year' });
  });

  it('owner, 16 Dec 2026: an agent plays his own call at any time, audited or not; never another agent\'s', async () => {
    const mine = await call(agent);
    expect((await get(agent, `/calls/${mine.id}/recording`)).status).toBe(200);
    const theirs = await call(agentB);
    expect((await get(agent, `/calls/${theirs.id}/recording`)).status).toBe(403);
    const fieldOwn = await call(fielder);
    expect((await get(fielder, `/calls/${fieldOwn.id}/recording`)).status).toBe(200);
    // A recording marked deleted is never handed out, even while its file is still there.
    await prisma.callRecord.update({ where: { id: mine.id }, data: { recordingDeletedAt: shared.at } });
    expect((await get(agent, `/calls/${mine.id}/recording`)).status).toBe(404);
  });

  it('never gives a full phone number to an agent, and the answer has no money, no ranking and no other agent', async () => {
    const c = await call(agent, { note: 'call 98765 43210 back' });
    const saved = await audit(lead, c, { note: 'Ask for 9876543210 less often' }).catch(() => null);
    expect(saved).toBeNull(); // a phone number in the auditor's comment is refused at save
    const ok = await audit(lead, c, { note: 'Ask for the number less often' });
    const list = JSON.stringify((await get(agent, '/me/quality')).body);
    const detail = JSON.stringify((await get(agent, `/me/quality/${ok.id}`)).body);
    for (const body of [list, detail]) {
      expect(body).not.toContain('9876543210');
      expect(body).not.toContain(seekerPhone.slice(-10));
      expect(body).not.toMatch(/paise|rank|teamAverage|leaderboard/i);
    }
    expect(detail).toContain('******3210');
  });
});
