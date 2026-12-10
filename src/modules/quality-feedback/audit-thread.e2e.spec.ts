import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import { PricingPolicy, Prisma } from '@prisma/client';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { QUALITY_QUESTIONS } from '../screens-team-lead/quality';

jest.setTimeout(180000);

// Wed 9 Jun 2027, 12:00 IST. Audits are shared at this moment; the clock moves from here.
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
const withoutIds = (row: PricingPolicy) => {
  const copy: Partial<PricingPolicy> = { ...row };
  delete copy.id;
  delete copy.createdAt;
  return { ...copy, matchingWeights: row.matchingWeights as Prisma.InputJsonValue } as Prisma.PricingPolicyUncheckedCreateInput;
};

describe('The chat on an audit (audit feedback PR 3b)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  const cleanup: { calls: string[]; seekers: string[] } = { calls: [], seekers: [] };
  const seekerPhone = `+9197${stamp.slice(-4)}2468`;

  let ceo: Person;
  let finance: Person;
  let manager: Person;
  let otherManager: Person;
  let lead: Person;
  let otherLead: Person;
  let agent: Person;
  let agentB: Person;
  let outsider: Person;
  let fielder: Person;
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
        code: `CR-AT-${stamp}-${n}`,
        provider: 'mock',
        providerCallId: `at-${stamp}-${n}`,
        staffId: staff.id,
        direction: 'outbound',
        providerStatus: 'completed',
        answered: true,
        durationSec: 120,
        subjectType: 'job_seeker',
        subjectId: seekerId,
        recordingStoragePath: `recordings/at-${stamp}-${n}.mp3`,
        createdAt: START,
        startedAt: START,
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

  /** A fresh audited call of `agent` by `lead`, shared at START. */
  async function fresh(who: Person = agent) {
    shared.at = START;
    const c = await call(who);
    const a = await audit(lead, c);
    return { c, a };
  }

  const openBells = (auditId: string, recipient: Person) => prisma.notification.findMany({ where: { subjectType: 'call_quality_audit', subjectId: auditId, kind: 'quality_audit_message', recipientStaffId: recipient.id, clearedAt: null } });

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOAT');
    finance = await make('finance', 'FINAT', ceo.id);
    manager = await make('manager', 'MGRAT', ceo.id);
    otherManager = await make('manager', 'MGOAT', ceo.id);
    lead = await make('team_lead', 'TLAT', manager.id);
    otherLead = await make('team_lead', 'TLOAT', otherManager.id);
    agent = await make('call_agent', 'CAAT', lead.id);
    agentB = await make('call_agent', 'CBAT', lead.id);
    outsider = await make('call_agent', 'COAT', otherLead.id);
    fielder = await make('field_agent', 'FAAT', lead.id);
    const seeker = await prisma.jobSeeker.create({
      data: { code: `JS-AT-${stamp}`, name: 'Suresh Kumar', phone: seekerPhone, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'active', registeredByStaffId: agent.id, createdAt: START },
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

  it('is for the people on the audit: nobody signed in is 401, Finance is 403, an agent on the staff door is 403', async () => {
    const { a } = await fresh();
    expect((await request(app.getHttpServer()).get(`/quality/audits/${a.id}/messages`)).status).toBe(401);
    expect((await request(app.getHttpServer()).post(`/me/quality/${a.id}/messages`).send({ text: 'hi' })).status).toBe(401);
    expect((await get(finance, `/quality/audits/${a.id}/messages`)).status).toBe(403);
    expect((await post(finance, `/quality/audits/${a.id}/messages`, { text: 'hi' })).status).toBe(403);
    expect((await get(agent, `/quality/audits/${a.id}/messages`)).status).toBe(403);
    expect((await post(lead, `/me/quality/${a.id}/messages`, { text: 'hi' })).status).toBe(404); // a Team Lead's own door: this is not his audit
    expect((await post(manager, `/me/quality/${a.id}/messages`, { text: 'hi' })).status).toBe(403);
  });

  it("works on an audit that never had a review: the agent, his Team Lead, his Manager and the CEO talk in one thread", async () => {
    const { a } = await fresh();
    const first = await post(agent, `/me/quality/${a.id}/messages`, { text: 'The person hung up before I could say the notice' });
    expect([first.status, first.body.message]).toEqual([201, undefined]);
    shared.at = at(5 * MIN);
    expect((await post(lead, `/quality/audits/${a.id}/messages`, { text: 'Thanks, I will listen again' })).status).toBe(201);
    shared.at = at(10 * MIN);
    expect((await post(manager, `/quality/audits/${a.id}/messages`, { text: 'Noted' })).status).toBe(201);
    shared.at = at(15 * MIN);
    expect((await post(ceo, `/quality/audits/${a.id}/messages`, { text: 'Please keep it short' })).status).toBe(201);
    shared.at = at(20 * MIN);
    // everyone reads the same story, in order, each message with who wrote it
    for (const reader of [lead, manager, ceo]) {
      const res = await get(reader, `/quality/audits/${a.id}/messages`);
      expect(res.status).toBe(200);
      expect(res.body.messages.map((m: { text: string }) => m.text)).toEqual(['The person hung up before I could say the notice', 'Thanks, I will listen again', 'Noted', 'Please keep it short']);
      expect(res.body.messages.map((m: { by: { role: string } }) => m.by.role)).toEqual(['call_agent', 'team_lead', 'manager', 'ceo']);
      expect(res.body.canPost).toBe(true);
    }
    // the agent reads it in his own audit
    const mine = await get(agent, `/me/quality/${a.id}`);
    expect(mine.status).toBe(200);
    expect(mine.body.thread.messages).toHaveLength(4);
    expect(mine.body.thread.messages[0].mine).toBe(true);
    expect(mine.body.thread.messages[1].mine).toBe(false);
    expect(mine.body.thread.canPost).toBe(true);
    expect(new Date(mine.body.thread.openUntil).getTime()).toBe(START.getTime() + 7 * DAY);
    // each message is audit-logged with its length only, never its text
    const logs = await prisma.auditLog.findMany({ where: { action: 'quality.audit_message', actorId: { in: [agent.id, lead.id, manager.id, ceo.id] } } });
    expect(logs.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(logs.map((l) => l.after))).not.toContain('hung up');
    expect(JSON.stringify(logs.map((l) => l.after))).toContain(`"length":${'The person hung up before I could say the notice'.length}`);
  });

  it("keeps it private: another agent, another team's Team Lead, another tree's Manager and an unshared audit are 404", async () => {
    const { a } = await fresh();
    const hidden = await fresh();
    await prisma.callQualityScore.update({ where: { id: hidden.a.id }, data: { sharedAt: null } });
    // audit chat agent door: another agent's audit is 404
    expect((await post(agentB, `/me/quality/${a.id}/messages`, { text: 'hello' })).status).toBe(404);
    expect((await post(outsider, `/me/quality/${a.id}/messages`, { text: 'hello' })).status).toBe(404);
    expect((await post(fielder, `/me/quality/${a.id}/messages`, { text: 'hello' })).status).toBe(404);
    expect((await post(agent, '/me/quality/not-an-audit/messages', { text: 'hello' })).status).toBe(404);
    expect((await post(agent, `/me/quality/${hidden.a.id}/messages`, { text: 'hello' })).status).toBe(404);
    // audit chat staff door read: another team's audit is 404
    expect((await get(otherLead, `/quality/audits/${a.id}/messages`)).status).toBe(404);
    expect((await get(otherManager, `/quality/audits/${a.id}/messages`)).status).toBe(404);
    expect((await get(lead, '/quality/audits/not-an-audit/messages')).status).toBe(404);
    // audit chat staff door post: another team's audit is 404
    expect((await post(otherLead, `/quality/audits/${a.id}/messages`, { text: 'hello' })).status).toBe(404);
    expect((await post(otherManager, `/quality/audits/${a.id}/messages`, { text: 'hello' })).status).toBe(404);
    expect((await post(lead, '/quality/audits/not-an-audit/messages', { text: 'hello' })).status).toBe(404);
    expect(await prisma.callQualityAuditMessage.count({ where: { callQualityScoreId: { in: [a.id, hidden.a.id] } } })).toBe(0);
    // a Team Lead's own audited person is read through My quality, not here
    expect((await get(lead, `/quality/audits/${a.id}/messages`)).status).toBe(200);
  });

  it('a field agent reads and writes in the chat of his own audit through the same /me/quality door', async () => {
    shared.at = START;
    const c = await call(fielder);
    const a = await audit(lead, c);
    expect((await post(fielder, `/me/quality/${a.id}/messages`, { text: 'I was at the shop, the line was bad' })).status).toBe(201);
    const mine = await get(fielder, `/me/quality/${a.id}`);
    expect(mine.status).toBe(200);
    expect(mine.body.thread.messages).toHaveLength(1);
    expect(mine.body.call.canPlay).toBe(true); // a field agent may play his own audited call (part 9); the call has a recording
    expect((await get(fielder, `/calls/${c.id}/recording`)).status).toBe(200);
    expect((await get(agent, `/calls/${c.id}/recording`)).status).toBe(403); // not his call
    expect((await get(lead, `/quality/audits/${a.id}/messages`)).body.messages).toHaveLength(1);
    expect((await post(agent, `/me/quality/${a.id}/messages`, { text: 'not mine' })).status).toBe(404);
  });

  it("an auditor of the call keeps access after the agent moves to another team, and the new Team Lead gets it", async () => {
    const { a } = await fresh(agentB);
    await prisma.staff.update({ where: { id: agentB.id }, data: { teamLeadId: otherLead.id, reportsToId: otherLead.id } });
    try {
      expect((await post(lead, `/quality/audits/${a.id}/messages`, { text: 'Following up on my audit' })).status).toBe(201);
      expect((await post(otherLead, `/quality/audits/${a.id}/messages`, { text: 'Welcome to my team' })).status).toBe(201);
      // the old Manager no longer has him in the tree; the new one does
      expect((await get(manager, `/quality/audits/${a.id}/messages`)).status).toBe(404);
      expect((await get(otherManager, `/quality/audits/${a.id}/messages`)).status).toBe(200);
    } finally {
      await prisma.staff.update({ where: { id: agentB.id }, data: { teamLeadId: lead.id, reportsToId: lead.id } });
    }
  });

  it('a message is 1 to 500 characters with no phone number, and cannot be edited or deleted', async () => {
    const { a } = await fresh();
    const url = `/me/quality/${a.id}/messages`;
    expect((await post(agent, url, {})).status).toBe(400);
    expect((await post(agent, url, { text: '   ' })).status).toBe(400);
    expect((await post(agent, url, { text: 12345 as unknown as string })).status).toBe(400);
    expect((await post(agent, url, { text: 'x'.repeat(501) })).status).toBe(400);
    expect((await post(agent, url, { text: 'call him on 9876543210' })).status).toBe(400);
    expect((await post(agent, url, { text: 'call him on 98765 43210' })).status).toBe(400);
    expect((await post(agent, url, { text: 'it was 2 minutes, at 6 pm, 120 seconds' })).status).toBe(201);
    expect((await post(agent, url, { text: 'x'.repeat(500) })).status).toBe(201);
    const stored = await prisma.callQualityAuditMessage.findMany({ where: { callQualityScoreId: a.id } });
    expect(stored).toHaveLength(2);
    const id = stored[0].id;
    const server = app.getHttpServer();
    const auth = { Authorization: `Bearer ${token(lead)}` };
    expect((await request(server).patch(`/quality/audits/${a.id}/messages/${id}`).set(auth).send({ text: 'edited' })).status).toBe(404);
    expect((await request(server).put(`/quality/audits/${a.id}/messages/${id}`).set(auth).send({ text: 'edited' })).status).toBe(404);
    expect((await request(server).delete(`/quality/audits/${a.id}/messages/${id}`).set(auth)).status).toBe(404);
    expect((await prisma.callQualityAuditMessage.findUniqueOrThrow({ where: { id } })).text).toBe(stored[0].text);
  });

  it('a phone number in an old message is hidden when it is read (the last 4 stay)', async () => {
    const { a } = await fresh();
    await prisma.callQualityAuditMessage.create({ data: { callQualityScoreId: a.id, authorStaffId: lead.id, authorRole: 'team_lead', text: 'ring 9876543210 later', createdAt: START } });
    const res = await get(agent, `/me/quality/${a.id}`);
    expect(JSON.stringify(res.body.thread)).not.toContain('9876543210');
    expect(JSON.stringify(res.body.thread)).toContain('3210');
    const staff = await get(lead, `/quality/audits/${a.id}/messages`);
    expect(JSON.stringify(staff.body)).not.toContain('9876543210');
  });

  describe('the open window', () => {
    it('is 7 days from the moment the audit was shared: open at 6 days 23:59, closed at 7 days 00:00 (read-only after)', async () => {
      const { a } = await fresh();
      shared.at = at(7 * DAY - MIN);
      expect((await post(agent, `/me/quality/${a.id}/messages`, { text: 'just in time' })).status).toBe(201);
      shared.at = at(7 * DAY);
      const closed = await post(agent, `/me/quality/${a.id}/messages`, { text: 'too late' });
      expect(closed.status).toBe(409);
      expect(closed.body.code).toBe('THREAD_CLOSED');
      expect((await post(lead, `/quality/audits/${a.id}/messages`, { text: 'too late' })).status).toBe(409);
      expect((await post(ceo, `/quality/audits/${a.id}/messages`, { text: 'too late' })).status).toBe(409);
      // reading still works, and says it is closed
      const read = await get(lead, `/quality/audits/${a.id}/messages`);
      expect(read.status).toBe(200);
      expect(read.body.canPost).toBe(false);
      expect(read.body.messages).toHaveLength(1);
      const mine = await get(agent, `/me/quality/${a.id}`);
      expect(mine.body.thread.canPost).toBe(false);
      expect(mine.body.thread.open).toBe(false);
    });

    it('counts from sharedAt, not from when the agent first opened it', async () => {
      const { a } = await fresh();
      shared.at = at(6 * DAY);
      await get(agent, `/me/quality/${a.id}`).expect(200); // first opened on day 6
      shared.at = at(7 * DAY);
      expect((await post(agent, `/me/quality/${a.id}/messages`, { text: 'late' })).status).toBe(409);
    });

    it('is a CEO setting read live: with 3 days it closes at 3 days, and a change applies to the audits already open', async () => {
      const { a } = await fresh();
      shared.at = at(4 * DAY);
      expect((await post(agent, `/me/quality/${a.id}/messages`, { text: 'day four' })).status).toBe(201);
      const policy = await prisma.pricingPolicy.findFirstOrThrow({ where: { effectiveFrom: { lte: shared.at } }, orderBy: [{ effectiveFrom: 'desc' }, { createdAt: 'desc' }] });
      const created = await prisma.pricingPolicy.create({ data: { ...withoutIds(policy), effectiveFrom: new Date('2027-06-01T00:00:00.000Z'), qualityThreadOpenDays: 3 } });
      try {
        shared.at = at(3 * DAY - MIN);
        expect((await post(agent, `/me/quality/${a.id}/messages`, { text: 'still open at 2d23h59m' })).status).toBe(201);
        shared.at = at(3 * DAY);
        expect((await post(agent, `/me/quality/${a.id}/messages`, { text: 'closed at 3d' })).status).toBe(409);
      } finally {
        await prisma.pricingPolicy.delete({ where: { id: created.id } });
      }
      // setting gone: the default 7 days applies again
      shared.at = at(4 * DAY);
      expect((await post(agent, `/me/quality/${a.id}/messages`, { text: 'back to 7 days' })).status).toBe(201);
    });

    it('stays open while a review of the audit is open, and closes again once it is decided', async () => {
      const { a } = await fresh();
      const review = await prisma.callQualityReview.create({ data: { callQualityScoreId: a.id, agentStaffId: agent.id, teamLeadStaffId: lead.id, auditorStaffId: lead.id, reason: 'I do not agree with this score', createdAt: START } });
      shared.at = at(9 * DAY);
      expect((await post(agent, `/me/quality/${a.id}/messages`, { text: 'still talking' })).status).toBe(201);
      expect((await get(agent, `/me/quality/${a.id}`)).body.thread.heldOpenByReview).toBe(true);
      await prisma.callQualityReview.update({ where: { id: review.id }, data: { status: 'with_manager' } });
      expect((await post(lead, `/quality/audits/${a.id}/messages`, { text: 'with the Manager now' })).status).toBe(201);
      await prisma.callQualityReview.update({ where: { id: review.id }, data: { status: 'closed' } });
      expect((await post(agent, `/me/quality/${a.id}/messages`, { text: 'after the decision' })).status).toBe(409);
    });
  });

  describe('bells and unread counts', () => {
    it("a post rings every other participant once, without the text; the author is never rung", async () => {
      const { a } = await fresh();
      await post(agent, `/me/quality/${a.id}/messages`, { text: 'SECRET-WORDS about the call' }).expect(201);
      shared.at = at(MIN);
      const toLead = await openBells(a.id, lead);
      expect(toLead).toHaveLength(1);
      expect(toLead[0].title).toContain('New message on a call review');
      expect(JSON.stringify([toLead[0].title, toLead[0].body])).not.toContain('SECRET-WORDS');
      expect(toLead[0].link).toBe(`/team-lead/quality?audit=${a.id}`);
      expect(await openBells(a.id, agent)).toHaveLength(0);
      expect(await openBells(a.id, manager)).toHaveLength(0); // he has not taken part
      expect(await openBells(a.id, agentB)).toHaveLength(0);
      // a second post is not a second bell
      await post(agent, `/me/quality/${a.id}/messages`, { text: 'one more thing' }).expect(201);
      expect(await openBells(a.id, lead)).toHaveLength(1);
      // the Team Lead answers: the agent is rung (with his own wording and link), the Team Lead's bell is cleared
      shared.at = at(2 * MIN);
      await get(lead, `/quality/audits/${a.id}/messages`).expect(200); // he opens the chat: his bell is done
      expect(await openBells(a.id, lead)).toHaveLength(0);
      await post(lead, `/quality/audits/${a.id}/messages`, { text: 'Answer' }).expect(201);
      const toAgent = await openBells(a.id, agent);
      expect(toAgent).toHaveLength(1);
      expect(toAgent[0].title).toBe('New message on your call review');
      expect(toAgent[0].link).toBe(`/call-agent/quality/${a.id}`);
      // a Manager who posts joins the people who are rung afterwards; the CEO too
      shared.at = at(3 * MIN);
      await post(manager, `/quality/audits/${a.id}/messages`, { text: 'Noted' }).expect(201);
      shared.at = at(4 * MIN);
      await post(agent, `/me/quality/${a.id}/messages`, { text: 'Thanks' }).expect(201);
      expect(await openBells(a.id, manager)).toHaveLength(1);
      expect(await openBells(a.id, lead)).toHaveLength(1);
      // opening the audit clears the agent's bell
      shared.at = at(5 * MIN);
      await post(lead, `/quality/audits/${a.id}/messages`, { text: 'again' }).expect(201);
      expect(await openBells(a.id, agent)).toHaveLength(1);
      await get(agent, `/me/quality/${a.id}`).expect(200);
      expect(await openBells(a.id, agent)).toHaveLength(0);
    });

    it('counts unread messages from others, per audit and in total, and zero once the audit is opened', async () => {
      const first = await fresh();
      const second = await fresh();
      shared.at = at(MIN);
      await post(lead, `/quality/audits/${first.a.id}/messages`, { text: 'one' }).expect(201);
      shared.at = at(2 * MIN);
      await post(lead, `/quality/audits/${first.a.id}/messages`, { text: 'two' }).expect(201);
      shared.at = at(3 * MIN);
      await post(manager, `/quality/audits/${second.a.id}/messages`, { text: 'three' }).expect(201);
      // what he wrote himself is never unread for him
      await post(agent, `/me/quality/${second.a.id}/messages`, { text: 'mine' }).expect(201);
      shared.at = at(4 * MIN);
      const list = await get(agent, '/me/quality');
      expect(list.status).toBe(200);
      const rows = new Map<string, number>(list.body.audits.map((r: { id: string; unreadMessages: number }) => [r.id, r.unreadMessages]));
      expect(rows.get(first.a.id)).toBe(2);
      expect(rows.get(second.a.id)).toBe(1);
      expect(list.body.summary.unreadMessages).toBeGreaterThanOrEqual(3);
      expect((await get(agent, '/me/quality?summary=1')).body.summary.unreadMessages).toBe(list.body.summary.unreadMessages);
      // another agent sees none of it
      const others = await get(agentB, '/me/quality');
      expect(others.body.audits.map((r: { id: string }) => r.id)).not.toContain(first.a.id);
      expect(others.body.audits.map((r: { id: string }) => r.id)).not.toContain(second.a.id);
      const othersRows = others.body.audits as Array<{ unreadMessages: number }>;
      expect(others.body.summary.unreadMessages).toBe(othersRows.reduce((sum, r) => sum + r.unreadMessages, 0)); // only his own audits' messages
      // opening the first audit reads it; the detail says how many were new
      const opened = await get(agent, `/me/quality/${first.a.id}`);
      expect(opened.body.thread.unread).toBe(2);
      shared.at = at(5 * MIN);
      const after = await get(agent, '/me/quality');
      expect(new Map<string, number>(after.body.audits.map((r: { id: string; unreadMessages: number }) => [r.id, r.unreadMessages])).get(first.a.id)).toBe(0);
      expect(after.body.summary.unreadMessages).toBe(list.body.summary.unreadMessages - 2);
      expect((await get(agent, `/me/quality/${first.a.id}`)).body.thread.unread).toBe(0);
      // the staff side counts too: the Team Lead has read neither the Manager's message nor the agent's
      const staff = await get(lead, `/quality/audits/${second.a.id}/messages`);
      expect(staff.body.unread).toBe(2);
      expect((await get(lead, `/quality/audits/${second.a.id}/messages`)).body.unread).toBe(0);
    });

    it('a bell failure never stops the message from being saved', async () => {
      const { a } = await fresh();
      const spy = jest.spyOn(prisma.notification, 'findUnique').mockRejectedValue(new Error('bell store down'));
      try {
        const res = await post(agent, `/me/quality/${a.id}/messages`, { text: 'saved anyway' });
        expect(res.status).toBe(201);
      } finally {
        spy.mockRestore();
      }
      expect(await prisma.callQualityAuditMessage.count({ where: { callQualityScoreId: a.id } })).toBe(1);
    });
  });
});
