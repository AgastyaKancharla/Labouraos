import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { PricingPolicy, Prisma } from '@prisma/client';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QUALITY_QUESTIONS } from '../screens-team-lead/quality';
import { QualityReviewService } from './quality-review.service';

jest.setTimeout(240000);

// Wed 9 Jun 2027, 12:00 IST. Audits are shared at this moment; the clock moves from here. (Sunday is the weekly off.)
const START = new Date('2027-06-09T06:30:00.000Z');
const shared = { at: START };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}
const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
const at = (ms: number) => new Date(START.getTime() + ms);

type Person = { id: string; role: string; code: string };
type Answers = Record<string, string>;
const allYes = (): Answers => Object.fromEntries(QUALITY_QUESTIONS.map((q) => [q.key, 'yes']));
const someNo = (): Answers => ({ ...allYes(), [QUALITY_QUESTIONS[0].key]: 'no', [QUALITY_QUESTIONS[1].key]: 'no' });
const withoutIds = (row: PricingPolicy) => {
  const copy: Partial<PricingPolicy> = { ...row };
  delete copy.id;
  delete copy.createdAt;
  return { ...copy, matchingWeights: row.matchingWeights as Prisma.InputJsonValue } as Prisma.PricingPolicyUncheckedCreateInput;
};
const REASON = 'I did say the recording notice at the start of the call';

describe('The three-way review of an audit (audit feedback PR 5)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const cleanup: { calls: string[]; seekers: string[] } = { calls: [], seekers: [] };
  const seekerPhone = `+9197${stamp.slice(-4)}1357`;

  let ceo: Person;
  let finance: Person;
  let manager: Person; // tree A: has a Quality Auditor
  let lead: Person;
  let qa: Person;
  let agent: Person;
  let agent2: Person;
  let managerB: Person; // tree B: no Quality Auditor
  let leadB: Person;
  let agentB: Person;
  let otherLead: Person; // a Team Lead of tree A with another team
  let managerC: Person; // tree C: a Quality Auditor and nobody else
  let qaC: Person;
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

  async function call(staff: Person) {
    n += 1;
    const row = await prisma.callRecord.create({
      data: {
        code: `CR-RV-${stamp}-${n}`,
        provider: 'mock',
        providerCallId: `rv-${stamp}-${n}`,
        staffId: staff.id,
        direction: 'outbound',
        providerStatus: 'completed',
        answered: true,
        durationSec: 120,
        subjectType: 'job_seeker',
        subjectId: seekerId,
        recordingStoragePath: `recordings/rv-${stamp}-${n}.mp3`,
        createdAt: START,
        startedAt: START,
      },
    });
    cleanup.calls.push(row.id);
    return row;
  }

  async function auditBy(who: Person, c: { id: string }, over: Record<string, unknown> = {}) {
    const route = who.role === 'manager' ? '/manager/quality' : who.role === 'quality_auditor' ? '/quality' : '/team-lead/quality';
    const res = await post(who, `${route}/calls/${c.id}/audit`, { answers: allYes(), ...over });
    expect([res.status, res.body.message]).toEqual([200, undefined]);
    return res.body as { id: string; score: number };
  }

  /** A fresh audit by `by` of a new call of `who`, shared at START, with the review asked for. */
  async function asked(who: Person, by: Person, over: Record<string, unknown> = {}) {
    shared.at = START;
    const c = await call(who);
    const a = await auditBy(by, c, over);
    shared.at = at(HOUR);
    const r = await post(who, `/me/quality/${a.id}/review`, { reason: REASON });
    expect([r.status, r.body.message]).toEqual([201, undefined]);
    return { c, a, reviewId: r.body.id as string, body: r.body };
  }

  const bells = (auditId: string, recipient: Person, kind: string) =>
    prisma.notification.findMany({ where: { subjectType: 'call_quality_audit', subjectId: auditId, kind, recipientStaffId: recipient.id, clearedAt: null } });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEORV');
    finance = await make('finance', 'FINRV', ceo.id);
    manager = await make('manager', 'MGRRV', ceo.id);
    managerB = await make('manager', 'MGBRV', ceo.id);
    lead = await make('team_lead', 'TLRV', manager.id);
    otherLead = await make('team_lead', 'TLORV', manager.id);
    leadB = await make('team_lead', 'TLBRV', managerB.id);
    qa = await make('quality_auditor', 'QARV', manager.id);
    managerC = await make('manager', 'MGCRV', ceo.id);
    qaC = await make('quality_auditor', 'QACRV', managerC.id);
    agent = await make('call_agent', 'CARV', lead.id);
    agent2 = await make('call_agent', 'CBRV', lead.id);
    agentB = await make('call_agent', 'CBBRV', leadB.id);
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-RV-${stamp}`, name: 'Suresh Kumar', phone: seekerPhone, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: agent.id },
    });
    seekerId = seeker.id;
    cleanup.seekers.push(seeker.id);
  });

  beforeEach(() => {
    shared.at = START;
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

  it('is for the people in it: nobody signed in is 401, Finance 403, an agent 403, the other roles 403 on the Manager route', async () => {
    const { reviewId } = await asked(agent, lead);
    const http = request(app.getHttpServer());
    expect((await http.get('/quality/reviews')).status).toBe(401);
    expect((await http.post(`/me/quality/${reviewId}/review`).send({ reason: REASON })).status).toBe(401);
    for (const who of [finance, agent]) {
      expect((await get(who, '/quality/reviews')).status).toBe(403);
      expect((await get(who, `/quality/reviews/${reviewId}`)).status).toBe(403);
      expect((await post(who, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(403);
      expect((await post(who, `/quality/reviews/${reviewId}/escalate`, { reason: REASON })).status).toBe(403);
      expect((await post(who, `/quality/reviews/${reviewId}/agree`)).status).toBe(403);
      expect((await post(who, `/manager/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(403);
    }
    // a Team Lead and the Quality Auditor are not the Manager route
    expect((await post(lead, `/manager/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(403);
    expect((await post(qa, `/manager/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(403);
    // the agent's own door is for agents only
    expect((await post(lead, `/me/quality/${reviewId}/review`, { reason: REASON })).status).toBe(404); // a Team Lead may ask only for a review of an audit of his own calls
    expect((await post(finance, `/me/quality/${reviewId}/review`, { reason: REASON })).status).toBe(403);
  });

  it("asking: only on his own shared audit, once, a real reason, and it goes to the Quality Auditor when the Team Lead wrote the audit", async () => {
    shared.at = START;
    const c = await call(agent);
    const a = await auditBy(lead, c);
    shared.at = at(HOUR);
    // someone else's audit and an unknown one are 404; a short reason or a phone number is 400
    // review ask: another agent's audit is 404
    expect((await post(agent2, `/me/quality/${a.id}/review`, { reason: REASON })).status).toBe(404);
    expect((await post(agent, '/me/quality/00000000-0000-4000-8000-000000000000/review', { reason: REASON })).status).toBe(404);
    expect((await post(agent, `/me/quality/${a.id}/review`, { reason: 'wrong' })).status).toBe(400);
    expect((await post(agent, `/me/quality/${a.id}/review`, {})).status).toBe(400);
    expect((await post(agent, `/me/quality/${a.id}/review`, { reason: 'please call him on 9876543210 again' })).status).toBe(400);
    expect((await post(agent, `/me/quality/${a.id}/review`, { reason: 'x'.repeat(301) })).status).toBe(400);
    const ok = await post(agent, `/me/quality/${a.id}/review`, { reason: REASON });
    expect([ok.status, ok.body.message]).toEqual([201, undefined]);
    expect(ok.body.decidedBy).toBe(qa.id);
    const row = await prisma.callQualityReview.findUniqueOrThrow({ where: { callQualityScoreId: a.id } });
    expect(row).toMatchObject({ agentStaffId: agent.id, teamLeadStaffId: lead.id, auditorStaffId: lead.id, deciderStaffId: qa.id, status: 'open' });
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: a.id } })).reviewStatus).toBe('requested');
    // once only
    const again = await post(agent, `/me/quality/${a.id}/review`, { reason: REASON });
    expect(again.status).toBe(409);
    expect(again.body.code).toBe('REVIEW_ALREADY_ASKED');
    // the chat shows the step, and the people in it were told: the Quality Auditor has the To-do, nobody gets the reason in a bell
    const thread = await get(agent, `/me/quality/${a.id}`);
    expect(thread.body.thread.messages.map((m: { kind: string }) => m.kind)).toEqual(['review_requested']);
    expect(thread.body.audit.review).toMatchObject({ status: 'open' });
    expect(thread.body.audit.status).toBe('under_review');
    expect(await bells(a.id, qa, 'quality_review_requested')).toHaveLength(1);
    expect(await bells(a.id, lead, 'quality_review_opened')).toHaveLength(1);
    const text = JSON.stringify(await prisma.notification.findMany({ where: { subjectType: 'call_quality_audit', subjectId: a.id } }));
    expect(text).not.toContain('recording notice');
    // the audit's author cannot edit it while the review is open
    const edit = await post(lead, `/team-lead/quality/calls/${c.id}/audit`, { answers: someNo(), reason: 'changing it myself', note: 'x' });
    expect(edit.status).toBe(409);
    // the audit log has the step with no reason text
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'quality.review_requested', actorId: agent.id } });
    expect(JSON.stringify(log)).not.toContain('recording notice');
  });

  it('the flag window is counted from sharedAt: allowed at 47 h 59 m, refused at 48 h, and the setting moves it', async () => {
    shared.at = START;
    const c1 = await call(agent);
    const a1 = await auditBy(lead, c1);
    const c2 = await call(agent);
    const a2 = await auditBy(lead, c2);
    shared.at = at(48 * HOUR - MIN);
    expect((await post(agent, `/me/quality/${a1.id}/review`, { reason: REASON })).status).toBe(201);
    shared.at = at(48 * HOUR);
    const late = await post(agent, `/me/quality/${a2.id}/review`, { reason: REASON });
    expect(late.status).toBe(409);
    expect(late.body.code).toBe('REVIEW_WINDOW_ENDED');
    // the setting: 24 hours
    const policy = await prisma.pricingPolicy.findFirstOrThrow({ where: { effectiveFrom: { lte: shared.at } }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
    const created = await prisma.pricingPolicy.create({ data: { ...withoutIds(policy), effectiveFrom: new Date('2027-06-01T00:00:00.000Z'), qualityReviewFlagHours: 24 } });
    try {
      shared.at = at(24 * HOUR);
      const c3 = await call(agent);
      shared.at = START;
      const a3 = await auditBy(lead, c3);
      shared.at = at(24 * HOUR - MIN);
      expect((await post(agent, `/me/quality/${a3.id}/review`, { reason: REASON })).status).toBe(201);
      shared.at = START;
      const c4 = await call(agent);
      const a4 = await auditBy(lead, c4);
      shared.at = at(24 * HOUR);
      expect((await post(agent, `/me/quality/${a4.id}/review`, { reason: REASON })).status).toBe(409);
    } finally {
      await prisma.pricingPolicy.delete({ where: { id: created.id } });
    }
  });

  it('only the person who decides decides: the Team Lead, the agent and another tree are refused; a change is a revision and the first score stays', async () => {
    const { a, reviewId } = await asked(agent, lead);
    // who may even see it
    expect((await get(lead, `/quality/reviews/${reviewId}`)).status).toBe(200);
    expect((await get(qa, `/quality/reviews/${reviewId}`)).status).toBe(200);
    expect((await get(manager, `/quality/reviews/${reviewId}`)).status).toBe(200);
    expect((await get(ceo, `/quality/reviews/${reviewId}`)).status).toBe(200);
    // review scope: another team's review is 404
    expect((await get(otherLead, `/quality/reviews/${reviewId}`)).status).toBe(404);
    expect((await get(managerB, `/quality/reviews/${reviewId}`)).status).toBe(404);
    expect((await get(leadB, `/quality/reviews/${reviewId}`)).status).toBe(404);
    // the Team Lead wrote the audit and cannot decide the review of his own audit
    // review decide: the Team Lead who wrote the audit is 403
    const own = await post(lead, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON });
    expect(own.status).toBe(403);
    // the Manager is not the decider while the Quality Auditor is
    expect((await post(manager, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(403);
    // wrong bodies
    expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'maybe', reason: REASON })).status).toBe(400);
    expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'kept' })).status).toBe(400);
    expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: 'short' })).status).toBe(400);
    expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'changed', reason: REASON })).status).toBe(400);
    expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: 'call 9876543210 to check' })).status).toBe(400);
    // he decides: change the answers
    shared.at = at(2 * HOUR);
    const res = await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'changed', answers: someNo(), reason: 'The notice is heard at 0:12, I missed it' });
    expect([res.status, res.body.message]).toEqual([200, undefined]);
    expect(res.body).toMatchObject({ status: 'decided', decision: 'changed', final: false });
    expect(res.body.score).toBeLessThan(a.score);
    const score = await prisma.callQualityScore.findUniqueOrThrow({ where: { id: a.id } });
    expect(score).toMatchObject({ score: res.body.score, originalScore: a.score, revision: 2, reviewStatus: 'changed', scoredByStaffId: lead.id });
    const revisions = await prisma.callQualityRevision.findMany({ where: { callQualityScoreId: a.id }, orderBy: { revision: 'asc' } });
    expect(revisions.map((r) => [r.revision, r.source, r.changedByStaffId, r.score])).toEqual([[1, 'edit', lead.id, a.score], [2, 'review_auditor', qa.id, res.body.score]]);
    const review = await prisma.callQualityReview.findUniqueOrThrow({ where: { id: reviewId } });
    expect(review).toMatchObject({ status: 'decided', auditorDecision: 'changed', deciderStaffId: qa.id, managerStaffId: manager.id });
    // a second decision is refused
    expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(409);
    // the bells: the To-do is done; the agent, the Team Lead and the Manager hear the result without the reason
    expect(await bells(a.id, qa, 'quality_review_requested')).toHaveLength(0);
    for (const who of [agent, lead, manager]) expect(await bells(a.id, who, 'quality_review_decided')).toHaveLength(1);
    const decidedBell = (await bells(a.id, agent, 'quality_review_decided'))[0];
    expect(decidedBell.title).toContain(`${res.body.score}`);
    expect(JSON.stringify(decidedBell)).not.toContain('0:12');
    // the agent reads the result in his own audit: Final, with the thread lines
    const mine = await get(agent, `/me/quality/${a.id}`);
    expect(mine.body.audit.review).toMatchObject({ status: 'decided', auditorDecision: 'changed' });
    expect(mine.body.audit.status).toBe('final');
    expect(mine.body.thread.messages.map((m: { kind: string }) => m.kind)).toEqual(['review_requested', 'review_decided']);
    expect((await bells(a.id, agent, 'quality_review_decided'))).toHaveLength(0); // opening his audit cleared it
    // the log has the decision with before and after
    const log = await prisma.auditLog.findFirstOrThrow({ where: { action: 'quality.review_decided', actorId: qa.id } });
    expect(log.after).toMatchObject({ decision: 'changed', score: res.body.score });
    // the review page for each side says what it can do
    const asLead = await get(lead, `/quality/reviews/${reviewId}`);
    expect(asLead.body.can).toMatchObject({ decide: false, agree: true, escalate: true });
    expect(asLead.body.revisions).toHaveLength(2);
    expect(asLead.body.audit.originalScore).toBe(a.score);
    const asQa = await get(qa, `/quality/reviews/${reviewId}`);
    expect(asQa.body.can).toMatchObject({ decide: false, agree: false, escalate: false });
  });

  it("the Quality Auditor of another Manager is 404, and so is the decider once the agent has moved out of his scope (checked on every request)", async () => {
    const { reviewId } = await asked(agent, lead);
    expect((await get(qaC, `/quality/reviews/${reviewId}`)).status).toBe(404);
    expect((await post(qaC, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(404);
    // the agent moves to another Manager's tree: the stored decider is no longer in scope
    await prisma.staff.update({ where: { id: agent.id }, data: { teamLeadId: leadB.id, reportsToId: leadB.id } });
    try {
      expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(404);
    } finally {
      await prisma.staff.update({ where: { id: agent.id }, data: { teamLeadId: lead.id, reportsToId: lead.id } });
    }
    expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(200);
  });

  it('keeping the score changes nothing; the Team Lead agrees and the review is closed (and then cannot be escalated)', async () => {
    const { a, reviewId } = await asked(agent, lead);
    const kept = await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: 'I listened again and the score is right' });
    expect(kept.status).toBe(200);
    const score = await prisma.callQualityScore.findUniqueOrThrow({ where: { id: a.id } });
    expect(score).toMatchObject({ score: a.score, revision: 1, originalScore: null, reviewStatus: 'kept' });
    expect(await prisma.callQualityRevision.count({ where: { callQualityScoreId: a.id } })).toBe(1);
    // only the agent's own Team Lead agrees
    // review agree: another team's Team Lead is 404
    expect((await post(otherLead, `/quality/reviews/${reviewId}/agree`)).status).toBe(404);
    expect((await post(manager, `/quality/reviews/${reviewId}/agree`)).status).toBe(403);
    expect((await post(qa, `/quality/reviews/${reviewId}/agree`)).status).toBe(403);
    expect((await post(lead, `/quality/reviews/${reviewId}/agree`)).status).toBe(200);
    expect((await prisma.callQualityReview.findUniqueOrThrow({ where: { id: reviewId } }))).toMatchObject({ status: 'closed', teamLeadAgrees: true });
    expect((await post(lead, `/quality/reviews/${reviewId}/agree`)).status).toBe(409);
    expect((await post(lead, `/quality/reviews/${reviewId}/escalate`, { reason: REASON })).status).toBe(409);
    // the chat is no longer held open by the review
    const view = await get(lead, `/quality/audits/${a.id}/messages`);
    expect(view.body.heldOpenByReview).toBe(false);
  });

  it("the Team Lead sends a decided review to the Manager within 2 working days; the Manager keeps it or sets the final answers", async () => {
    const { a, reviewId } = await asked(agent, lead);
    shared.at = at(2 * HOUR);
    expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'changed', answers: someNo(), reason: 'The notice was missed in the first seconds' })).status).toBe(200);
    // not before the decision, not by the wrong people, not without a reason
    const early = await asked(agent2, lead);
    expect((await post(lead, `/quality/reviews/${early.reviewId}/escalate`, { reason: REASON })).status).toBe(409);
    // review escalate: another team's Team Lead is 404
    expect((await post(otherLead, `/quality/reviews/${reviewId}/escalate`, { reason: REASON })).status).toBe(404);
    expect((await post(qa, `/quality/reviews/${reviewId}/escalate`, { reason: REASON })).status).toBe(403);
    expect((await post(manager, `/quality/reviews/${reviewId}/escalate`, { reason: REASON })).status).toBe(403);
    expect((await post(lead, `/quality/reviews/${reviewId}/escalate`, { reason: 'no' })).status).toBe(400);
    // the window: decided Wed 14:00, so it ends at the end of Friday (Sat 00:00 IST)
    shared.at = new Date('2027-06-11T18:29:00.000Z'); // Fri 23:59 IST
    const info = await get(lead, `/quality/reviews/${reviewId}`);
    expect(info.body.can.escalate).toBe(true);
    expect(info.body.can.escalateUntil).toBe('2027-06-11T18:30:00.000Z');
    shared.at = new Date('2027-06-11T18:30:00.000Z');
    const closedWindow = await post(lead, `/quality/reviews/${reviewId}/escalate`, { reason: REASON });
    expect(closedWindow.status).toBe(409);
    expect(closedWindow.body.code).toBe('ESCALATION_WINDOW_ENDED');
    expect((await get(lead, `/quality/reviews/${reviewId}`)).body.can.escalate).toBe(false);
    // inside the window
    shared.at = at(DAY + 3 * HOUR);
    const up = await post(lead, `/quality/reviews/${reviewId}/escalate`, { reason: 'I listened too and the notice was said' });
    expect([up.status, up.body.message]).toEqual([200, undefined]);
    expect(up.body.status).toBe('with_manager');
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: a.id } })).reviewStatus).toBe('with_manager');
    expect((await post(lead, `/quality/reviews/${reviewId}/escalate`, { reason: REASON })).status).toBe(409);
    expect(await bells(a.id, manager, 'quality_review_tiebreak')).toHaveLength(1);
    // the chat is held open while it waits
    expect((await get(lead, `/quality/audits/${a.id}/messages`)).body.heldOpenByReview).toBe(true);
    shared.at = at(DAY + 4 * HOUR);
    // the tie-break: only the Manager of the tree (the right one), and the audit's score is not editable meanwhile
    expect((await post(managerB, `/manager/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(404);
    expect((await post(ceo, `/manager/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(403);
    expect((await post(manager, `/manager/quality/reviews/${reviewId}/decide`, { decision: 'changed', reason: REASON })).status).toBe(400);
    const final = await post(manager, `/manager/quality/reviews/${reviewId}/decide`, { decision: 'changed', answers: allYes(), reason: 'The agent did say the notice; full marks' });
    expect([final.status, final.body.message]).toEqual([200, undefined]);
    expect(final.body).toMatchObject({ status: 'closed', decision: 'changed', final: true, score: a.score });
    const revisions = await prisma.callQualityRevision.findMany({ where: { callQualityScoreId: a.id }, orderBy: { revision: 'asc' } });
    expect(revisions.map((r) => r.source)).toEqual(['edit', 'review_auditor', 'review_manager']);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: a.id } }))).toMatchObject({ score: a.score, originalScore: a.score, reviewStatus: 'changed' });
    expect(await bells(a.id, manager, 'quality_review_tiebreak')).toHaveLength(0);
    expect(await bells(a.id, agent, 'quality_review_decided')).toHaveLength(1);
    expect((await post(manager, `/manager/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(409);
    expect((await prisma.auditLog.count({ where: { action: 'quality.review_escalated', actorId: lead.id } }))).toBeGreaterThan(0);
    expect((await prisma.auditLog.count({ where: { action: 'quality.review_tiebreak_decided', actorId: manager.id } }))).toBeGreaterThan(0);
    // the thread tells the whole story
    const story = await get(lead, `/quality/audits/${a.id}/messages`);
    expect(story.body.messages.map((m: { kind: string }) => m.kind)).toEqual(['review_requested', 'review_decided', 'escalated', 'manager_decided']);
  });

  it("with no Quality Auditor the Manager decides a Team Lead's audit and it is final; a Manager's own audit is decided by him with the CEO as the tie-break", async () => {
    // tree B: the Team Lead's audit → the Manager decides, nobody above him
    const first = await asked(agentB, leadB);
    expect(first.body.decidedBy).toBe(managerB.id);
    expect((await post(leadB, `/quality/reviews/${first.reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(403);
    const kept = await post(managerB, `/quality/reviews/${first.reviewId}/decide`, { decision: 'kept', reason: 'The score is right after listening' });
    expect([kept.status, kept.body.message]).toEqual([200, undefined]);
    expect(kept.body).toMatchObject({ status: 'closed', final: true });
    expect((await post(leadB, `/quality/reviews/${first.reviewId}/escalate`, { reason: REASON })).status).toBe(409);
    // the Manager's own audit of his agent
    const second = await asked(agentB, managerB);
    expect(second.body.decidedBy).toBe(managerB.id);
    expect(await bells(second.a.id, managerB, 'quality_review_requested')).toHaveLength(1);
    expect((await post(managerB, `/quality/reviews/${second.reviewId}/decide`, { decision: 'changed', answers: someNo(), reason: 'I was wrong, he said it later' })).status).toBe(200);
    expect((await prisma.callQualityRevision.findMany({ where: { callQualityScoreId: second.a.id }, orderBy: { revision: 'asc' } })).map((r) => r.source)).toEqual(['edit', 'review_manager']);
    expect((await post(leadB, `/quality/reviews/${second.reviewId}/escalate`, { reason: 'I disagree with the Manager' })).status).toBe(200);
    // the tie-break goes to the (oldest active) CEO of the system
    const tie = await prisma.callQualityReview.findUniqueOrThrow({ where: { id: second.reviewId }, select: { managerStaffId: true } });
    const tieRow = await prisma.staff.findUniqueOrThrow({ where: { id: tie.managerStaffId as string } });
    expect(tieRow.role).toBe('ceo');
    const theCeo: Person = tieRow;
    expect(await bells(second.a.id, theCeo, 'quality_review_tiebreak')).toHaveLength(1);
    // the Manager cannot break his own tie; the CEO does
    expect((await post(managerB, `/manager/quality/reviews/${second.reviewId}/decide`, { decision: 'kept', reason: REASON })).status).toBe(403);
    const done = await post(theCeo, `/manager/quality/reviews/${second.reviewId}/decide`, { decision: 'kept', reason: 'The Manager’s new score stands' });
    expect([done.status, done.body.message]).toEqual([200, undefined]);
    expect((await prisma.callQualityScore.findUniqueOrThrow({ where: { id: second.a.id } })).reviewStatus).toBe('changed');
  });

  it('the list shows the reviews each person is part of; counts by status; a Manager sees his tree only; the CEO all', async () => {
    const { reviewId } = await asked(agent, lead);
    const mine = async (who: Person, q = '') => (await get(who, `/quality/reviews${q}`)).body;
    expect((await mine(qa)).rows.map((r: { id: string }) => r.id)).toContain(reviewId);
    expect((await mine(qa)).rows.find((r: { id: string }) => r.id === reviewId).mineToDecide).toBe(true);
    expect((await mine(lead)).rows.map((r: { id: string }) => r.id)).toContain(reviewId);
    expect((await mine(manager)).rows.map((r: { id: string }) => r.id)).toContain(reviewId);
    expect((await mine(ceo, '?status=all')).rows.map((r: { id: string }) => r.id)).toContain(reviewId);
    for (const stranger of [otherLead, managerB, leadB]) expect((await mine(stranger, '?status=all')).rows.map((r: { id: string }) => r.id)).not.toContain(reviewId);
    expect((await get(qa, '/quality/reviews?status=weird')).status).toBe(400);
    const body = await mine(manager, '?status=all');
    expect(body.counts.open).toBeGreaterThan(0);
    expect(JSON.stringify(body)).not.toContain(seekerPhone.slice(-10));
    expect((await get(qa, '/quality/reviews/not-a-uuid')).status).toBe(400);
  });

  it("a review that waits reminds its decider after 2 working days and his Manager after 4; deciding clears both", async () => {
    const { a, reviewId } = await asked(agent, lead);
    const service = app.get(QualityReviewService);
    const waiting = (who: Person) => bells(a.id, who, 'quality_review_waiting');
    await service.syncWaiting(at(DAY)); // Thu: 1 working day
    expect(await waiting(qa)).toHaveLength(0);
    await service.syncWaiting(at(2 * DAY)); // Fri: 2 working days
    expect(await waiting(qa)).toHaveLength(1);
    expect(await waiting(manager)).toHaveLength(0);
    await service.syncWaiting(at(4 * DAY)); // Sun 13: still 3 working days (Thu, Fri, Sat; Sunday is off)
    expect(await waiting(manager)).toHaveLength(0);
    await service.syncWaiting(at(5 * DAY)); // Mon 14: 4 working days
    expect(await waiting(qa)).toHaveLength(1);
    expect(await waiting(manager)).toHaveLength(1);
    shared.at = at(5 * DAY);
    expect((await post(qa, `/quality/reviews/${reviewId}/decide`, { decision: 'kept', reason: 'Late, but the score is right' })).status).toBe(200);
    expect(await waiting(qa)).toHaveLength(0);
    expect(await waiting(manager)).toHaveLength(0);
    await service.syncWaiting(at(6 * DAY));
    expect(await waiting(qa)).toHaveLength(0);
  });

  it('masks phone numbers in what it shows and holds no money', async () => {
    const { reviewId, a } = await asked(agent, lead, { note: 'Spoke to the person', strengths: 'Clear voice' });
    await prisma.callQualityScore.update({ where: { id: a.id }, data: { note: 'He gave his number 9876543210 on the call' } });
    const res = await get(manager, `/quality/reviews/${reviewId}`);
    expect(res.status).toBe(200);
    expect(JSON.stringify(res.body)).not.toContain('9876543210');
    expect(JSON.stringify(res.body).toLowerCase()).not.toContain('paise');
    expect(res.body.thread.messages[0].kind).toBe('review_requested');
  });
});
