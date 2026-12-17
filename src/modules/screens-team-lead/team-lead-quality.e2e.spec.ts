import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma, PricingPolicy } from '@prisma/client';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QUALITY_QUESTIONS } from './quality';

jest.setTimeout(180000);

// Wed 9 Jun 2027, 12:00 IST. The default range is the week: Mon 7 Jun to today.
const shared = { at: new Date('2027-06-09T06:30:00.000Z') };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };
type Answers = Record<string, string>;

const withoutIds = (row: PricingPolicy) => {
  const copy: Partial<PricingPolicy> = { ...row };
  delete copy.id;
  delete copy.createdAt;
  return { ...copy, matchingWeights: row.matchingWeights as Prisma.InputJsonValue } as Prisma.PricingPolicyUncheckedCreateInput;
};
const allYes = (): Answers => Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'yes']));

describe('Team Lead quality tab (audit form v2)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const cleanup: { calls: string[]; seekers: string[]; dialpad: string[] } = { calls: [], seekers: [], dialpad: [] };
  const seekerPhone = `+9197${stamp.slice(-4)}6789`;

  let ceo: Person;
  let manager: Person;
  let lead: Person;
  let otherLead: Person;
  let caller: Person;
  let caller2: Person;
  let fielder: Person;
  let outsider: Person;
  let seekerId: string;
  let n = 0;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);
  const post = (p: Person, path: string, body: Record<string, unknown> = {}) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token(p)}`).send(body);

  async function make(role: string, prefix: string, reportsToId?: string): Promise<Person> {
    const agent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: {
        code: `${prefix}-${stamp}-${staffIds.length}`,
        name: `${prefix} Person`,
        email: `${prefix.toLowerCase()}.${staffIds.length}.${stamp}@laboura.local`,
        passwordHash: 'hash',
        role,
        status: 'active',
        teamLeadId: agent ? (reportsToId ?? null) : null,
        reportsToId: reportsToId ?? null,
        teamName: role === 'team_lead' ? `Team ${prefix}` : null,
      },
    });
    staffIds.push(row.id);
    return row;
  }

  async function call(staff: Person, extra: { direction?: string; answered?: boolean; durationSec?: number; recorded?: boolean; purpose?: string | null; subject?: boolean; createdAt?: Date } = {}) {
    n += 1;
    const recorded = extra.recorded ?? true;
    const row = await prisma.callRecord.create({
      data: {
        code: `CR-TQ-${stamp}-${n}`,
        provider: 'mock',
        providerCallId: `tq-${stamp}-${n}`,
        staffId: staff.id,
        direction: extra.direction ?? 'outbound',
        providerStatus: 'completed',
        answered: extra.answered ?? true,
        durationSec: extra.durationSec ?? 120,
        purpose: extra.purpose ?? null,
        subjectType: extra.subject === false ? null : 'job_seeker',
        subjectId: extra.subject === false ? null : seekerId,
        recordingStoragePath: recorded ? `recordings/tq-${stamp}-${n}.mp3` : null,
        createdAt: extra.createdAt ?? shared.at,
        startedAt: extra.createdAt ?? shared.at,
      },
    });
    cleanup.calls.push(row.id);
    return row;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOTQ');
    manager = await make('manager', 'MGRTQ', ceo.id);
    lead = await make('team_lead', 'TLTQ', manager.id);
    otherLead = await make('team_lead', 'TLOQ', manager.id);
    caller = await make('call_agent', 'CATQ', lead.id);
    caller2 = await make('call_agent', 'CBTQ', lead.id);
    fielder = await make('field_agent', 'FATQ', lead.id);
    outsider = await make('call_agent', 'CAOQ', otherLead.id);
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-TQ-${stamp}`, name: 'Suresh Kumar', phone: seekerPhone, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: caller.id, createdAt: shared.at },
    });
    seekerId = seeker.id;
    cleanup.seekers.push(seeker.id);
  });

  afterAll(async () => {
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: cleanup.calls } } });
    await prisma.reviewFlag.deleteMany({ where: { raisedForStaffId: { in: staffIds } } });
    await prisma.fieldDialpadCall.deleteMany({ where: { id: { in: cleanup.dialpad } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { id: { in: cleanup.calls } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: cleanup.seekers } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('the quality routes are for Team Leads only', async () => {
    for (const person of [manager, ceo, caller, fielder]) {
      expect([person.role, (await get(person, '/team-lead/quality')).status]).toEqual([person.role, 403]);
      expect((await get(person, `/team-lead/quality/agents/${caller.id}/calls`)).status).toBe(403);
      expect((await post(person, `/team-lead/quality/calls/${caller.id}/audit`, {})).status).toBe(403);
    }
  });

  it('counts calls per agent: in, out, not answered, average talk time, phone interviews left out', async () => {
    await call(caller, { direction: 'outbound', answered: true, durationSec: 100 });
    await call(caller, { direction: 'outbound', answered: false, durationSec: 0, recorded: false });
    await call(caller, { direction: 'inbound', answered: true, durationSec: 200, recorded: false });
    await call(caller, { direction: 'outbound', answered: true, durationSec: 999, purpose: 'phone_interview' });
    await call(outsider, { direction: 'outbound' });
    await call(caller, { direction: 'outbound', createdAt: new Date('2027-05-01T06:30:00.000Z') }); // outside the week
    const res = await get(lead, '/team-lead/quality');
    expect(res.status).toBe(200);
    expect(res.body.range).toEqual({ from: '2027-06-07', to: '2027-06-09' });
    expect(res.body.form.version).toBe(2);
    expect(res.body.form.questions.reduce((sum: number, q: { points: number }) => sum + q.points, 0)).toBe(100);
    expect(res.body.form.criticalItems).toHaveLength(9);
    const row = res.body.agents.find((a: { staff: { id: string } }) => a.staff.id === caller.id);
    expect(row).toMatchObject({ calls: 3, in: 1, out: 2, notAnswered: 1, avgTalkSec: 150, audited: 0, auditsDone: 0, auditsTarget: 2, auditsLeft: 2, score: null, criticalFails: 0 });
    expect(res.body.picked).toBeUndefined(); // nothing is picked for the auditor any more
    expect(res.body.summary.toListen).toBeUndefined();
    expect(res.body.agents.map((a: { staff: { id: string } }) => a.staff.id)).not.toContain(outsider.id);
    expect(res.body.agents.map((a: { staff: { id: string } }) => a.staff.id)).not.toContain(lead.id);
    const wide = await get(lead, '/team-lead/quality?from=2027-05-01&to=2027-06-09');
    expect(wide.body.agents.find((a: { staff: { id: string } }) => a.staff.id === caller.id).calls).toBe(4);
    expect((await get(lead, '/team-lead/quality?from=junk')).status).toBe(400);
    expect((await get(lead, '/team-lead/quality?from=2027-01-01&to=2027-06-09')).status).toBe(400);
  });

  it('counts field dial-pad calls separately and shows only their note', async () => {
    const row = await prisma.fieldDialpadCall.create({ data: { staffId: fielder.id, jobSeekerId: seekerId, vacancyId: `vc-${stamp}`, startedAt: shared.at, madeCall: true, outcome: 'interested', note: 'Will come tomorrow' } });
    cleanup.dialpad.push(row.id);
    const board = await get(lead, '/team-lead/quality');
    expect(board.body.agents.find((a: { staff: { id: string } }) => a.staff.id === fielder.id).dialpad).toEqual({ total: 1, made: 1, notMade: 0 });
    const list = await get(lead, `/team-lead/quality/agents/${fielder.id}/calls`);
    expect(list.status).toBe(200);
    expect(list.body.dialpad).toEqual([expect.objectContaining({ note: 'Will come tomorrow', outcome: 'interested' })]);
    expect(JSON.stringify(list.body.dialpad)).not.toContain(seekerPhone);
  });

  it("lists an agent's calls with filters, last 4 digits only; another team's agent is 404", async () => {
    // quality: another team agent calls are 404
    expect((await get(lead, `/team-lead/quality/agents/${outsider.id}/calls`)).status).toBe(404);
    expect((await get(lead, `/team-lead/quality/agents/${lead.id}/calls`)).status).toBe(404);
    const all = await get(lead, `/team-lead/quality/agents/${caller.id}/calls`);
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(3);
    expect(JSON.stringify(all.body)).not.toContain(seekerPhone.slice(-10));
    const out = all.body.rows.find((r: { direction: string; hasRecording: boolean }) => r.direction === 'outbound' && r.hasRecording);
    expect(out.phoneLast4).toBe(seekerPhone.slice(-4));
    const inbound = await get(lead, `/team-lead/quality/agents/${caller.id}/calls?direction=inbound`);
    expect(inbound.body.rows).toHaveLength(1);
    expect(inbound.body.rows[0]).toMatchObject({ hasRecording: false, noRecordingReason: 'Incoming calls are not recorded' });
    expect((await get(lead, `/team-lead/quality/agents/${caller.id}/calls?answered=no`)).body.rows[0].noRecordingReason).toBe('Not answered');
    expect((await get(lead, `/team-lead/quality/agents/${caller.id}/calls?recording=yes`)).body.rows).toHaveLength(1);
    expect((await get(lead, `/team-lead/quality/agents/${caller.id}/calls?len=over600`)).body.rows).toHaveLength(0);
    expect((await get(lead, `/team-lead/quality/agents/${caller.id}/calls?len=huge`)).status).toBe(400);
    expect((await get(lead, `/team-lead/quality/agents/${caller.id}/calls?len=30to180`)).body.rows).toHaveLength(1);
    expect((await get(lead, `/team-lead/quality/agents/${caller.id}/calls?audited=not_audited`)).body.rows).toHaveLength(3);
    expect((await get(lead, `/team-lead/quality/agents/${caller.id}/calls?audited=audited`)).body.rows).toHaveLength(0);
    expect((await get(lead, `/team-lead/quality/agents/${caller.id}/calls?direction=sideways`)).status).toBe(400);
  });

  it('filters answered calls by talk time: dead under 10 s, short, medium, long; plus unanswered, outcome and dates', async () => {
    const a = await call(caller2, { durationSec: 4, createdAt: new Date('2027-06-08T06:30:00.000Z') });
    await call(caller2, { durationSec: 9 });
    const noLength = await prisma.callRecord.update({ where: { id: (await call(caller2, { durationSec: 0 })).id }, data: { durationSec: null } });
    await call(caller2, { durationSec: 10 });
    await call(caller2, { durationSec: 59 });
    await call(caller2, { durationSec: 60 });
    await call(caller2, { durationSec: 299 });
    await call(caller2, { durationSec: 300 });
    await call(caller2, { durationSec: 1200 });
    const miss = await call(caller2, { answered: false, durationSec: 0, recorded: false });
    await prisma.callRecord.update({ where: { id: miss.id }, data: { agentOutcome: 'busy' } });
    const rows = async (q: string) => (await get(lead, `/team-lead/quality/agents/${caller2.id}/calls?${q}`)).body;
    expect((await rows('len=dead')).total).toBe(3); // 4 s, 9 s, no length; the unanswered call is not "dead"
    expect((await rows('len=dead')).rows.map((r: { id: string }) => r.id)).toContain(noLength.id);
    expect((await rows('len=short')).total).toBe(2); // 10 s, 59 s
    expect((await rows('len=medium')).total).toBe(2); // 60 s, 299 s
    expect((await rows('len=long')).total).toBe(2); // 300 s, 1200 s
    expect((await rows('answered=no')).rows.map((r: { id: string }) => r.id)).toEqual([miss.id]);
    expect((await rows('outcome=busy')).total).toBe(1);
    expect((await rows('len=dead&from=2027-06-08&to=2027-06-08')).rows.map((r: { id: string }) => r.id)).toEqual([a.id]);
    expect((await rows('direction=inbound')).total).toBe(0);
  });

  it("opens one call: another team's is 404, the Team Lead's own is 403", async () => {
    const theirs = await call(outsider);
    const own = await call(lead);
    const mine = await call(caller2);
    // quality: call detail of another team is 404, own call is 403
    expect((await get(lead, `/team-lead/quality/calls/${theirs.id}`)).status).toBe(404);
    expect((await get(lead, `/team-lead/quality/calls/${own.id}`)).status).toBe(403);
    expect((await get(lead, '/team-lead/quality/calls/not-a-call')).status).toBe(404);
    const detail = await get(lead, `/team-lead/quality/calls/${mine.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.call).toMatchObject({ code: mine.code, phoneLast4: seekerPhone.slice(-4), agentMustSayNotice: true, noticePlayedByPhone: false, hasRecording: true });
    expect(detail.body.canAudit).toBe(true);
    expect(detail.body.audit).toBeNull();
    expect(JSON.stringify(detail.body)).not.toContain(seekerPhone.slice(-10));
  });

  it('scores the form: all Yes 100, Partly is half, Not needed is left out, bad answers 400', async () => {
    const theirs = await call(outsider);
    const own = await call(lead);
    // quality: audit of another team call is 404, own call is 403
    expect((await post(lead, `/team-lead/quality/calls/${theirs.id}/audit`, { answers: allYes() })).status).toBe(404);
    expect((await post(lead, `/team-lead/quality/calls/${own.id}/audit`, { answers: allYes() })).status).toBe(403);

    const c1 = await call(caller2);
    const perfect = await post(lead, `/team-lead/quality/calls/${c1.id}/audit`, { answers: allYes() });
    expect(perfect.status).toBe(200);
    expect(perfect.body).toMatchObject({ score: 100, band: 'excellent', criticalFail: false, flagId: null });
    const row = await prisma.callQualityScore.findFirstOrThrow({ where: { callRecordId: c1.id } });
    expect(row).toMatchObject({ formVersion: 2, checks: [], callType: 'job_seeker', staffId: caller2.id, scoredByStaffId: lead.id, auditType: 'team_lead', revision: 1, originalScore: null, isRecheck: false });
    expect(row.sharedAt).toEqual(shared.at);
    expect(row.answers).toMatchObject({ A1: 'yes', E4: 'yes' }); // keyed by question, not position

    const c2 = await call(caller2);
    const mixed = await post(lead, `/team-lead/quality/calls/${c2.id}/audit`, { answers: { ...allYes(), A1: 'partly', B3: 'na', C1: 'no' }, note: 'Explain the fee first' });
    // B3 (7) left out of both sides: 93 apply; A1 partly loses 2, C1 No loses 10: 81 of 93 earned
    expect(mixed.body.score).toBe(Math.round((81 / 93) * 100));

    const c3 = await call(caller2);
    expect((await post(lead, `/team-lead/quality/calls/${c3.id}/audit`, { answers: Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'na'])) })).status).toBe(400);
    expect((await post(lead, `/team-lead/quality/calls/${c3.id}/audit`, { answers: { ...allYes(), C1: 'partly' } })).status).toBe(400); // C1 is Yes or No only
    const missing = allYes();
    delete missing.A1;
    expect((await post(lead, `/team-lead/quality/calls/${c3.id}/audit`, { answers: missing })).status).toBe(400);
    expect((await post(lead, `/team-lead/quality/calls/${c3.id}/audit`, { answers: { ...allYes(), Z9: 'yes' } })).status).toBe(400);
    // under the pass mark a note is needed
    const low = Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'no']));
    expect((await post(lead, `/team-lead/quality/calls/${c3.id}/audit`, { answers: low })).status).toBe(400);
    expect((await post(lead, `/team-lead/quality/calls/${c3.id}/audit`, { answers: low, note: 'Call 07 and ask for 9876543210 again' })).status).toBe(400);
    const lowOk = await post(lead, `/team-lead/quality/calls/${c3.id}/audit`, { answers: low, note: 'Needs a full re-brief' });
    expect(lowOk.body).toMatchObject({ score: 0, band: 'below_standard', flagId: null });
  });

  it('a critical fail scores 0, flags the call to the Manager once, and needs a comment', async () => {
    const c = await call(caller);
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes(), criticalFails: ['X1'], note: 'x' })).status).toBe(400); // no comment
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes(), criticalFails: ['X99'], criticalNotes: { X99: 'a' }, note: 'x' })).status).toBe(400);
    const body = { answers: allYes(), criticalFails: ['X1'], criticalNotes: { X1: 'No notice in the first minute' }, note: 'Say the notice first' };
    const saved = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, body);
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({ score: 0, band: 'fail', criticalFail: true, flagged: true });
    const flag = await prisma.reviewFlag.findUniqueOrThrow({ where: { id: saved.body.flagId } });
    expect(flag).toMatchObject({ kind: 'call_flagged', ownerRole: 'manager', ownerStaffId: manager.id, raisedForStaffId: caller.id, status: 'open' });
    // saving again (with a reason) does not raise a second flag
    const again = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { ...body, reason: 'Added the comment' });
    expect(again.body.flagId).toBe(saved.body.flagId);
    const board = await get(lead, '/team-lead/quality');
    const row = board.body.agents.find((a: { staff: { id: string } }) => a.staff.id === caller.id);
    expect(row).toMatchObject({ audited: 1, score: 0, criticalFails: 1, openFlags: 1 });
    expect(board.body.summary.criticalFails).toBeGreaterThanOrEqual(1);
    expect((await get(lead, `/team-lead/quality/agents/${caller.id}/calls?audited=critical_fail`)).body.rows).toHaveLength(1);
    // the notice item is for outgoing calls only
    const inbound = await call(caller, { direction: 'inbound' });
    expect((await post(lead, `/team-lead/quality/calls/${inbound.id}/audit`, body)).status).toBe(400);
  });

  it('an edit needs a reason and the audit log keeps the old and new score (no comments, no phone numbers)', async () => {
    const c = await call(caller2);
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(200);
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: { ...allYes(), A1: 'no' } })).status).toBe(400);
    const edited = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: { ...allYes(), A1: 'no' }, reason: 'Listened again' });
    expect(edited.status).toBe(200);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'team_lead.call_audit_changed', entityCode: c.code } });
    expect(JSON.stringify(log.before)).toContain('100');
    expect(JSON.stringify(log.after)).toContain('96');
    expect(JSON.stringify(log)).not.toContain(seekerPhone.slice(-10));
    expect(await prisma.auditLog.count({ where: { action: 'team_lead.call_audited', entityCode: c.code } })).toBe(1);
  });

  it('refuses to audit a call with no recording, a phone interview or an old call, and old six-tick rows still read', async () => {
    const none = await call(caller2, { recorded: false });
    expect((await post(lead, `/team-lead/quality/calls/${none.id}/audit`, { answers: allYes() })).status).toBe(400);
    expect((await get(lead, `/team-lead/quality/calls/${none.id}`)).body).toMatchObject({ canAudit: false, cannotAuditReason: 'This call has no recording to audit' });
    const interview = await call(caller2, { purpose: 'phone_interview' });
    expect((await post(lead, `/team-lead/quality/calls/${interview.id}/audit`, { answers: allYes() })).status).toBe(400);
    const old = await call(caller2);
    await prisma.callQualityScore.create({ data: { callRecordId: old.id, staffId: caller2.id, scoredByStaffId: lead.id, checks: [true, true, true, true, true, false], score: 83, createdAt: shared.at } });
    const detail = await get(lead, `/team-lead/quality/calls/${old.id}`);
    expect(detail.body.audit).toMatchObject({ formVersion: null, score: 83, oldChecks: [true, true, true, true, true, false] });
  });

  it('one audit per person per call: another auditor saves his own (200), each edits only his own (409 for the other\'s)', async () => {
    const c = await call(caller);
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(200);
    const mine = await prisma.callQualityScore.findFirstOrThrow({ where: { callRecordId: c.id, scoredByStaffId: lead.id } });
    // the Manager (who can spot-check the whole tree) saves HIS OWN audit of the same call: not blocked any more
    const second = await post(manager, `/manager/quality/calls/${c.id}/audit`, { answers: { ...allYes(), A1: 'no' } });
    expect(second.status).toBe(200);
    expect(second.body).toMatchObject({ auditType: 'manager', revision: 1 });
    expect(await prisma.callQualityScore.count({ where: { callRecordId: c.id } })).toBe(2);
    // naming the Team Lead's audit is 409: each person changes only his own
    const blocked = await post(manager, `/manager/quality/calls/${c.id}/audit`, { auditId: mine.id, answers: { ...allYes(), A1: 'no' }, reason: 'I disagree' });
    expect(blocked.status).toBe(409);
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { auditId: (await prisma.callQualityScore.findFirstOrThrow({ where: { callRecordId: c.id, scoredByStaffId: manager.id } })).id, answers: allYes(), reason: 'x' })).status).toBe(409);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: mine.id } })).score).toBe(100);
    // an audit id from another call is 404
    const other = await call(caller2);
    expect((await post(lead, `/team-lead/quality/calls/${other.id}/audit`, { auditId: mine.id, answers: allYes() })).status).toBe(404);
    // the call panel lists both audits; only his own can be edited
    const detail = await get(manager, `/manager/quality/calls/${c.id}`);
    expect(detail.body.canAudit).toBe(true);
    expect(detail.body.audits).toHaveLength(2);
    const detailOf = (type: string) => detail.body.audits.find((a: { auditType: string }) => a.auditType === type);
    expect([detailOf('team_lead').byMe, detailOf('team_lead').canEdit, detailOf('manager').byMe, detailOf('manager').canEdit]).toEqual([false, false, true, true]);
    expect(detail.body.audit).toMatchObject({ auditType: 'manager', byMe: true });
    // the owner can still edit his own, and stays the owner
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { auditId: mine.id, answers: { ...allYes(), A1: 'no' }, reason: 'Listened again' })).status).toBe(200);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: mine.id } })).scoredByStaffId).toBe(lead.id);
    expect(await prisma.auditLog.count({ where: { action: 'manager.call_audited', entityCode: c.code, actorId: manager.id } })).toBe(1);
    // the other way round: the Manager audits first, the Team Lead saves his own too
    const c2 = await call(caller2);
    expect((await post(manager, `/manager/quality/calls/${c2.id}/audit`, { answers: allYes() })).status).toBe(200);
    expect((await post(lead, `/team-lead/quality/calls/${c2.id}/audit`, { answers: allYes() })).status).toBe(200);
    expect(await prisma.callQualityScore.count({ where: { callRecordId: c2.id } })).toBe(2);
  });

  it('every save writes a revision; the first score is kept; saving again needs a reason and never makes a second row', async () => {
    const c = await call(caller2);
    const first = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() });
    expect(first.status).toBe(200);
    const row = () => prisma.callQualityScore.findFirstOrThrow({ where: { callRecordId: c.id, scoredByStaffId: lead.id } });
    expect((await prisma.callQualityRevision.findMany({ where: { callQualityScoreId: first.body.id }, orderBy: { revision: 'asc' } })).map((r) => [r.revision, r.score, r.reason])).toEqual([[1, 100, 'First audit']]);
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: { ...allYes(), A1: 'no' } })).status).toBe(400); // no reason
    const again = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: { ...allYes(), A1: 'no' }, reason: 'Listened again' });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ id: first.body.id, revision: 2 });
    expect(await prisma.callQualityScore.count({ where: { callRecordId: c.id } })).toBe(1);
    expect(await row()).toMatchObject({ revision: 2, originalScore: 100, score: 96, auditType: 'team_lead' });
    const history = await prisma.callQualityRevision.findMany({ where: { callQualityScoreId: first.body.id }, orderBy: { revision: 'asc' } });
    expect(history.map((r) => [r.revision, r.score, r.reason, r.changedByStaffId, r.changedByRole, r.source])).toEqual([
      [1, 100, 'First audit', lead.id, 'team_lead', 'edit'],
      [2, 96, 'Listened again', lead.id, 'team_lead', 'edit'],
    ]);
    // sharedAt is set when first saved and does not move on an edit
    expect((await row()).sharedAt).toEqual(shared.at);
  });

  it('an audit written before revisions existed gets its first revision on the first edit', async () => {
    const c = await call(caller);
    const legacy = await prisma.callQualityScore.create({ data: { callRecordId: c.id, staffId: caller.id, scoredByStaffId: lead.id, checks: [], score: 90, formVersion: 2, answers: allYes(), createdAt: shared.at } });
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: { ...allYes(), A1: 'no' }, reason: 'Re-listened' })).status).toBe(200);
    const history = await prisma.callQualityRevision.findMany({ where: { callQualityScoreId: legacy.id }, orderBy: { revision: 'asc' } });
    expect(history.map((r) => [r.revision, r.score])).toEqual([[1, 90], [2, 96]]);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: legacy.id } })).originalScore).toBe(90);
  });

  it('an audit with an open review cannot be edited (409); a decided one can', async () => {
    const c = await call(caller2);
    const saved = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() });
    const review = await prisma.callQualityReview.create({ data: { callQualityScoreId: saved.body.id, agentStaffId: caller2.id, teamLeadStaffId: lead.id, auditorStaffId: lead.id, reason: 'I think this is wrong' } });
    const refused = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: { ...allYes(), A1: 'no' }, reason: 'x' });
    expect(refused.status).toBe(409);
    expect(refused.body.message).toContain('review');
    expect((await get(lead, `/team-lead/quality/calls/${c.id}`)).body.audits[0]).toMatchObject({ reviewOpen: true, canEdit: false });
    await prisma.callQualityReview.update({ where: { id: review.id }, data: { status: 'decided' } });
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: { ...allYes(), A1: 'no' }, reason: 'Decided' })).status).toBe(200);
  });

  it('the call list carries the Audited badge data: every audit with who, kind and date; Audited / Not audited filters follow', async () => {
    const c = await call(caller);
    const plain = await call(caller);
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(200);
    expect((await post(manager, `/manager/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(200);
    const rows = (await get(lead, `/team-lead/quality/agents/${caller.id}/calls`)).body.rows;
    const row = rows.find((r: { id: string }) => r.id === c.id);
    // (the test clock is fixed, so both audits carry the same time: compare without the order)
    const byType = (list: Array<{ auditType: string }>, type: string) => list.find((a) => a.auditType === type);
    expect(row.audits).toHaveLength(2);
    expect(byType(row.audits, 'team_lead')).toMatchObject({ auditLabel: 'Team Lead audit', by: 'TLTQ Person', byMe: true, score: 100, criticalFail: false });
    expect(byType(row.audits, 'manager')).toMatchObject({ auditLabel: 'Manager spot check', by: 'MGRTQ Person', byMe: false });
    expect(row.auditedByMe).toBe(true);
    expect(row.audit).toMatchObject({ byMe: true });
    expect(rows.find((r: { id: string }) => r.id === plain.id)).toMatchObject({ audits: [], auditedByMe: false, audit: null });
    const ids = async (q: string) => (await get(lead, `/team-lead/quality/agents/${caller.id}/calls?${q}`)).body.rows.map((r: { id: string }) => r.id);
    expect(await ids('audited=audited')).toContain(c.id);
    expect(await ids('audited=audited')).not.toContain(plain.id);
    expect(await ids('audited=not_audited')).toContain(plain.id);
    expect(await ids('audited=not_audited')).not.toContain(c.id);
    // the Manager sees the same two audits; no comments in the badge
    const mrows = (await get(manager, `/manager/quality/agents/${caller.id}/calls`)).body.rows;
    expect(mrows.find((r: { id: string }) => r.id === c.id).audits).toHaveLength(2);
    expect(JSON.stringify(rows)).not.toContain('Needs a full re-brief');
  });

  it('a call audited twice counts twice in the averages (each audit counts once), and no Manager bell is made when scores differ', async () => {
    const c = await call(caller2);
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(200);
    expect((await post(manager, `/manager/quality/calls/${c.id}/audit`, { answers: { ...allYes(), A1: 'no', B1: 'no' }, note: 'x' })).status).toBe(200);
    const board = (await get(lead, '/team-lead/quality')).body;
    const row = board.agents.find((a: { staff: { id: string } }) => a.staff.id === caller2.id);
    const both = await prisma.callQualityScore.findMany({ where: { callRecordId: c.id } });
    expect(both).toHaveLength(2);
    // this agent's audited count includes both audits of the call
    expect(row.audited).toBeGreaterThanOrEqual(2);
    expect(await prisma.notification.count({ where: { recipientStaffId: manager.id, subjectId: c.id } })).toBe(0);
    // the Team Lead's target counts only HIS audits (the Manager's does not count for him)
    const mine = await prisma.callQualityScore.count({ where: { staffId: caller2.id, scoredByStaffId: lead.id, createdAt: { gte: new Date('2027-06-06T18:30:00.000Z') } } });
    expect(row.auditsDone).toBe(mine);
  });

  it('two racing first saves by one person make one audit (the unique rule), never two', async () => {
    const c = await call(caller);
    const results = await Promise.all([1, 2].map(() => post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() })));
    const statuses = results.map((r) => r.status).sort();
    expect(statuses.filter((x) => x === 200)).toHaveLength(1);
    expect(statuses.filter((x) => x !== 200)[0]).toBeGreaterThanOrEqual(400); // 409 from the unique rule, or 400 "say why" if it lost by a hair
    expect(await prisma.callQualityScore.count({ where: { callRecordId: c.id, scoredByStaffId: lead.id } })).toBe(1);
  });

  it('the Team Lead target and the review and chat windows are CEO settings (null = default), read live', async () => {
    const before = await get(lead, '/team-lead/quality');
    expect(before.body.form.targets.team_lead).toEqual({ perPerson: 2, period: 'week' });
    expect(before.body.form.targets.quality_auditor).toEqual({ perPerson: 3, period: 'week' });
    expect(before.body.form.targets.manager).toEqual({ perPerson: 1, period: 'month' });
    const policy = await prisma.pricingPolicy.findFirstOrThrow({ where: { effectiveFrom: { lte: shared.at } }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
    const created = await prisma.pricingPolicy.create({ data: { ...withoutIds(policy), effectiveFrom: new Date('2027-06-01T00:00:00.000Z'), qualityTlAuditsPerAgentWeek: 4 } });
    try {
      const after = await get(lead, '/team-lead/quality');
      expect(after.body.form.targets.team_lead.perPerson).toBe(4);
      expect(after.body.summary.perAgentTarget).toBe(4);
      expect(after.body.agents[0].auditsTarget).toBe(4);
    } finally {
      await prisma.pricingPolicy.delete({ where: { id: created.id } });
    }
  });

  it('shows the Team Lead target per agent: his own audits this week (Mon-Sun) against 2', async () => {
    const board = await get(lead, '/team-lead/quality');
    const row = board.body.agents.find((a: { staff: { id: string } }) => a.staff.id === caller.id);
    expect(row.auditsTarget).toBe(2);
    expect(row.auditsLeft).toBe(Math.max(0, 2 - row.auditsDone));
    expect(board.body.summary).toMatchObject({ perAgentTarget: 2, targetPeriod: 'week', auditKind: 'team_lead' });
    expect(board.body.summary.auditsTarget).toBe(2 * board.body.agents.length);
    expect(board.body.summary.auditsLeft).toBe(Math.max(0, board.body.summary.auditsTarget - board.body.summary.auditsDone));
  });

  it('a call agent plays his own call, audited or not (owner, 16 Dec 2026); every play is logged', async () => {
    const c = await call(caller);
    expect((await get(caller, `/calls/${c.id}/recording`)).status).toBe(200); // not audited yet: allowed since 16 Dec 2026
    expect((await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: allYes() })).status).toBe(200);
    const link = await get(caller, `/calls/${c.id}/recording`);
    expect(link.status).toBe(200);
    expect(link.body.url).toBeDefined();
    expect(await prisma.auditLog.count({ where: { action: 'call.recording.listened', entityCode: c.code, actorId: caller.id } })).toBe(2); // both plays logged
    expect((await get(caller2, `/calls/${c.id}/recording`)).status).toBe(403); // another agent's audited call
    expect((await get(outsider, `/calls/${c.id}/recording`)).status).toBe(403);
    expect((await get(fielder, `/calls/${c.id}/recording`)).status).toBe(403);
    expect((await get(otherLead, `/calls/${c.id}/recording`)).status).toBe(403);
    expect((await get(lead, `/calls/${c.id}/recording`)).status).toBe(200);
  });
});
