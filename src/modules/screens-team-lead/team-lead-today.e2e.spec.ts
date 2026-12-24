import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { mondayOf } from '../target/scorecard-weeks';

jest.setTimeout(180_000);

/**
 * The Team Lead's Today page in one answer, `GET /team-lead/today-board` (Team Lead redesign, owner 21 Dec 2026).
 * Own team only, counts and points only (no rupee field), the week's points are the agents' scorecards added up
 * (the same numbers as `/scorecards`), and the red lists follow the scorecard's office-time rules: a chat at 5
 * working minutes, a missed call at 30.
 */
const shared: { at: Date | null } = { at: null };
class TestClock extends AttendanceClock {
  now(): Date {
    return shared.at ? new Date(shared.at.getTime()) : new Date();
  }
}

describe('Team Lead today board', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const staffIds: string[] = [];
  const seekers: string[] = [];
  const convs: string[] = [];
  let n = 0;
  const base = String(Math.floor(100000 + Math.random() * 899999));
  const phone = () => `+9171${base}${String(1000 + (n += 1))}`;
  const istToday = () => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
  const thisMonday = () => new Date(`${mondayOf(istToday())}T00:00:00.000Z`);
  /** A Tuesday, a working day; the company shift is 09:30 to 18:30. */
  const DAY = '2027-03-02';
  const ist = (hhmm: string) => new Date(`${DAY}T${hhmm}:00+05:30`);

  async function staff(key: string, role: string, boss: string | null, extra: Record<string, unknown> = {}) {
    const row = await prisma.staff.create({
      data: { code: `TB-${key}-${tag}`, name: `TB ${key} ${tag}`, email: `tb_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active', reportsToId: boss, teamLeadId: ['call_agent', 'field_agent'].includes(role) ? boss : null, ...extra },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email, teamLeadId: row.teamLeadId });
  }
  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);
  async function chat(holder: string | null, waitingSince: Date, name: string) {
    const row = await prisma.whatsAppConversation.create({
      data: { phone: phone(), profileName: name, status: 'open', assignedStaffId: holder ? ids[holder] : null, assignedAt: holder ? waitingSince : null, openedAt: waitingSince, waitingSince, assignmentReason: holder ? 'manual' : null },
    });
    convs.push(row.id);
    return row;
  }
  const missed = (holder: string | null, at: Date, extra: Record<string, unknown> = {}) =>
    prisma.callbackTask.create({
      data: { callId: `tb_${tag}_${(n += 1)}`, phone: phone(), callerName: `Caller ${n}`, status: holder ? 'assigned' : 'pending', assignedToStaffId: holder ? ids[holder] : null, assignedAt: holder ? at : null, assignmentReason: holder ? 'manual' : null, createdAt: at, ...extra },
    });

  beforeAll(async () => {
    process.env.TL_TODAY_BOARD_CACHE_SECONDS = '0';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(TestClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('CEO', 'ceo', null);
    await staff('MGR', 'manager', ids.CEO);
    await staff('TL', 'team_lead', ids.MGR);
    await staff('TL2', 'team_lead', ids.MGR);
    await staff('A1', 'call_agent', ids.TL, { joinedOn: thisMonday() });
    await staff('A2', 'call_agent', ids.TL, { joinedOn: thisMonday() });
    await staff('F1', 'field_agent', ids.TL, { joinedOn: thisMonday() });
    await staff('B1', 'call_agent', ids.TL2, { joinedOn: thisMonday() });
    // A1 has a bank-confirmed ₹499 this week: 5 scorecard points.
    const js = await prisma.jobSeeker.create({
      data: { code: `JS-TB-${tag}`, name: 'Seeker Today', phone: phone(), status: 'lead', phoneVerified: true, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', registeredByStaffId: ids.A1 },
    });
    seekers.push(js.id);
    await prisma.payment.create({ data: { code: `PY-TB-${tag}`, amount: 49900, status: 'succeeded', subjectType: 'job_seeker', subjectId: js.id, type: 'activation', jobSeekerId: js.id, confirmedAt: new Date(Date.now() - 60_000) } as never });
  });

  afterAll(async () => {
    delete process.env.TL_TODAY_BOARD_CACHE_SECONDS;
    if (!prisma) return;
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.callbackTask.deleteMany({ where: { callId: { startsWith: `tb_${tag}_` } } });
    await prisma.whatsAppConversation.deleteMany({ where: { id: { in: convs } } });
    await prisma.payment.deleteMany({ where: { jobSeekerId: { in: seekers } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for Team Leads only', async () => {
    for (const who of ['A1', 'F1', 'MGR', 'CEO']) expect((await get('/team-lead/today-board', who)).status).toBe(403);
    expect((await request(app.getHttpServer()).get('/team-lead/today-board')).status).toBe(401);
  });

  it('shows the own team only: another team’s agent never appears; no rupee field in the answer', async () => {
    const res = await get('/team-lead/today-board', 'TL');
    expect(res.status).toBe(200);
    const floorIds = res.body.floor.map((c: { staff: { id: string } }) => c.staff.id);
    expect(floorIds).toEqual(expect.arrayContaining([ids.A1, ids.A2, ids.F1]));
    expect(floorIds).not.toContain(ids.B1);
    // Call agents first, then field agents.
    expect(res.body.floor[res.body.floor.length - 1].kind).toBe('field_agent');
    expect(res.body.giveTo.map((a: { id: string }) => a.id).sort()).toEqual([ids.A1, ids.A2].sort());
    const text = JSON.stringify(res.body);
    expect(text).not.toContain(ids.B1);
    expect(text).not.toMatch(/₹|paise|amount|salary|rupee/i);
    // No phone number either: the page reads a caller's whole number from the audited missed-call list.
    expect(text).not.toMatch(/\+91\d{10}|\b[6-9]\d{4} ?\d{5}\b/);
    const other = await get('/team-lead/today-board', 'TL2');
    expect(other.body.floor.map((c: { staff: { id: string } }) => c.staff.id)).toEqual([ids.B1]);
  });

  it('the week is the agents’ scorecard points added up: the same numbers as /scorecards', async () => {
    const [board, cards] = await Promise.all([get('/team-lead/today-board?fresh=1', 'TL'), get('/scorecards', 'TL')]);
    expect(board.status).toBe(200);
    expect(cards.status).toBe(200);
    const callCards = cards.body.agents.filter((a: { kind: string }) => a.kind === 'call_agent') as Array<{ staffId: string; pointsDetail: { value: number; target: number | null } }>;
    expect(callCards).toHaveLength(2);
    for (const card of callCards) {
      const floor = board.body.floor.find((c: { staff: { id: string } }) => c.staff.id === card.staffId);
      expect(floor.week.points).toBe(card.pointsDetail.value);
      expect(floor.week.pointsTarget).toBe(card.pointsDetail.target);
    }
    const a1 = callCards.find((c) => c.staffId === ids.A1)!;
    expect(a1.pointsDetail.value).toBe(5);
    expect(board.body.week.points).toBe(callCards.reduce((sum, c) => sum + c.pointsDetail.value, 0));
    expect(board.body.week.pointsTarget).toBe(callCards.reduce((sum, c) => sum + (c.pointsDetail.target ?? 0), 0));
    expect(board.body.week.agents).toBe(2);
    expect(board.body.week.green + board.body.week.amber + board.body.week.red + board.body.week.measureOnly).toBe(2);
    // The field agent is measure only: no points, no target.
    const f1 = board.body.floor.find((c: { staff: { id: string } }) => c.staff.id === ids.F1);
    expect(f1.measureOnly).toBe(true);
    expect(f1.week).toBeUndefined();
    // Today's job seeker payment shows on A1's card (the scorecard's own counting).
    const a1Floor = board.body.floor.find((c: { staff: { id: string } }) => c.staff.id === ids.A1);
    expect(a1Floor.today.jobSeekerPayments).toBe(new Date(Date.now() - 60_000 + 330 * 60_000).toISOString().slice(0, 10) === istToday() ? 1 : 0);
  });

  describe('one quality figure and no second targets table (audit points 11 and 12)', () => {
    const calls: string[] = [];
    beforeAll(async () => {
      const call = async () => {
        const row = await prisma.callRecord.create({ data: { code: `CL-TB-${tag}-${(n += 1)}`, provider: 'mock_telephony', providerCallId: `tb_${tag}_${n}`, direction: 'outbound', providerStatus: 'completed', answered: true, answeredAt: new Date(Date.now() - 180_000), staffId: ids.A2, agentOutcome: 'interested' } });
        calls.push(row.id);
        return row.id;
      };
      const at = new Date(Date.now() - 60_000);
      // Shared audits: 90 clean, and 80 with a critical fail (counts as 0) = 45. An audit not shared yet (100) is not counted.
      await prisma.callQualityScore.create({ data: { callRecordId: await call(), staffId: ids.A2, scoredByStaffId: ids.TL, checks: {}, score: 90, sharedAt: at, createdAt: at } });
      await prisma.callQualityScore.create({ data: { callRecordId: await call(), staffId: ids.A2, scoredByStaffId: ids.TL, checks: {}, score: 80, criticalFails: ['X1'], sharedAt: at, createdAt: at } });
      await prisma.callQualityScore.create({ data: { callRecordId: await call(), staffId: ids.A2, scoredByStaffId: ids.TL, checks: {}, score: 100, sharedAt: null, createdAt: at } });
    });
    afterAll(async () => {
      await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
      await prisma.staffCoachingNote.deleteMany({ where: { staffId: { in: staffIds } } });
      await prisma.callQualityScore.deleteMany({ where: { callRecordId: { in: calls } } });
      await prisma.callRecord.deleteMany({ where: { id: { in: calls } } });
    });

    it('the People list and the agent page show the scorecard quality figure, the same as /scorecards', async () => {
      const cards = await get('/scorecards', 'TL');
      const card = cards.body.agents.find((a: { staffId: string }) => a.staffId === ids.A2);
      const scorecardQuality = card.metrics.find((m: { key: string }) => m.key === 'quality').value;
      expect(scorecardQuality).toBe(45);
      const list = await get('/team-lead/agents', 'TL');
      expect(list.status).toBe(200);
      const row = list.body.rows.find((r: { staff: { id: string } }) => r.staff.id === ids.A2);
      // Not the old plain average of every audit ((90 + 80 + 100) / 3 = 90).
      expect(row.callQuality).toBe(45);
      const one = await get(`/team-lead/agents/${ids.A2}`, 'TL');
      expect(one.status).toBe(200);
      expect(one.body.callQuality).toBe(45);
      // The 10 metrics are on the scorecard card; they are not repeated as a second table.
      expect(one.body.targets).toEqual([]);
      expect(one.body.scorecard.metrics.length).toBeGreaterThanOrEqual(10);
      expect(list.body.rows.map((r: { staff: { id: string } }) => r.staff.id)).not.toContain(ids.B1);
    });

    it('Coaching: shared audits with no coaching note yet (critical fail first), and when each agent was last coached', async () => {
      const before = await get('/team-lead/quality', 'TL');
      expect(before.status).toBe(200);
      const open = before.body.coaching.notCoachedYet as Array<{ auditId: string; agent: { id: string }; score: number; criticalFail: boolean }>;
      // The two shared audits; the one not shared yet is not on the list.
      expect(open.map((a) => [a.score, a.criticalFail])).toEqual([[0, true], [90, false]]);
      expect(open.every((a) => a.agent.id === ids.A2)).toBe(true);
      expect(before.body.coaching.agents.find((a: { staff: { id: string } }) => a.staff.id === ids.A2)).toMatchObject({ lastCoachedAt: null, lastCoachedDaysAgo: null, auditsNotCoached: 2 });
      // A coaching note linked to the failed audit takes it off the list.
      const note = await request(app.getHttpServer()).post(`/team-lead/agents/${ids.A2}/notes`).set('Authorization', `Bearer ${tokens.TL}`).send({ text: 'We listened together and agreed the opening line', callQualityScoreId: open[0].auditId });
      expect(note.status).toBe(201);
      const after = await get('/team-lead/quality', 'TL');
      expect(after.body.coaching.notCoachedYet.map((a: { score: number }) => a.score)).toEqual([90]);
      expect(after.body.coaching.agents.find((a: { staff: { id: string } }) => a.staff.id === ids.A2)).toMatchObject({ lastCoachedDaysAgo: 0, auditsNotCoached: 1 });
      // No comment text and no phone number in the coaching block.
      expect(JSON.stringify(after.body.coaching)).not.toMatch(/We listened|\+91/);
      // The other Team Lead's board has none of this.
      expect((await get('/team-lead/quality', 'TL2')).body.coaching.notCoachedYet).toEqual([]);
    });

    it('the agent page says what the agent holds (counts only); another team’s agent is 404', async () => {
      const one = await get(`/team-lead/agents/${ids.A1}`, 'TL');
      expect(one.body.openWork).toMatchObject({ staffId: ids.A1, chatsWaiting: 0, missedCalls: 0, callsWithNoOutcome: 0, followUpsOverdue: 0, registrationsNotFinished: 0 });
      expect(JSON.stringify(one.body.openWork)).not.toMatch(/₹|paise|phone/i);
      expect((await get(`/team-lead/agents/${ids.B1}`, 'TL')).status).toBe(404);
    });
  });

  describe('on a fixed clock (Tuesday 11:00 IST, shift 09:30 to 18:30)', () => {
    let late: { id: string };
    let fresh: { id: string };
    let early: { id: string };
    let otherTeam: { id: string };
    let lateMissed: { id: string };
    let freshMissed: { id: string };

    beforeAll(async () => {
      shared.at = ist('11:00');
      late = await chat('A1', ist('10:53'), 'Late Chat'); // 7 working minutes
      fresh = await chat('A1', ist('10:57'), 'Fresh Chat'); // 3 working minutes
      early = await chat('A2', ist('08:00'), 'Early Chat'); // before the shift: counted from 09:30 = 90 minutes
      otherTeam = await chat('B1', ist('10:00'), 'Other Team Chat');
      await chat(null, ist('10:40'), 'Nobody Chat');
      lateMissed = await missed('A2', ist('10:25')); // 35 working minutes, not called back
      freshMissed = await missed('A2', ist('10:45')); // 15 working minutes
      await missed('A1', ist('10:00'), { firstAttemptAt: ist('10:10') }); // called back: not on the list
      await missed('B1', ist('09:40')); // another team
    });
    afterAll(() => {
      shared.at = null;
    });

    it('lists a chat at 5 working minutes and a missed call at 30, each with who holds it', async () => {
      const res = await get('/team-lead/today-board', 'TL');
      expect(res.status).toBe(200);
      expect(res.body.rules).toEqual({ chatRedMinutes: 5, missedCallRedMinutes: 30, teamLeadBellMinutes: 15 });
      const rows = res.body.actNow as Array<{ key: string; kind: string; tone: string; minutes: number | null; holder: { id: string } | null; ref: Record<string, unknown> }>;
      const row = (key: string) => rows.find((r) => r.key === key);
      expect(row(`chat.${late.id}`)).toMatchObject({ kind: 'chat_waiting', tone: 'red', minutes: 7, holder: { id: ids.A1 } });
      expect(row(`chat.${fresh.id}`)).toBeUndefined();
      expect(row(`chat.${early.id}`)).toMatchObject({ tone: 'red', minutes: 90, holder: { id: ids.A2 } });
      expect(row(`chat.${otherTeam.id}`)).toBeUndefined();
      expect(row(`missed.${lateMissed.id}`)).toMatchObject({ kind: 'missed_call', tone: 'red', minutes: 35, holder: { id: ids.A2 } });
      expect(row(`missed.${freshMissed.id}`)).toBeUndefined();
      expect(rows.filter((r) => r.kind === 'missed_call')).toHaveLength(1);
      // A chat nobody holds is one line with the count and the oldest wait.
      expect(row('nobody.chats')).toMatchObject({ kind: 'nobody_has_it', tone: 'red' });
      expect(Number(row('nobody.chats')?.ref.count)).toBeGreaterThanOrEqual(1);
      // Red first, the latest first.
      const tones = rows.map((r) => r.tone);
      expect(tones.indexOf('amber') === -1 || tones.lastIndexOf('red') < tones.indexOf('amber')).toBe(true);
      // The count also takes in missed calls nobody holds yet (any Team Lead may give those out), so it is at least his team's one.
      expect(res.body.counts.missedCallsOver30).toBeGreaterThanOrEqual(1);
      expect(res.body.counts.chatsOver5).toBeGreaterThanOrEqual(2);
    });

    it('each call agent’s card says what he holds; nobody is logged in after the shift start', async () => {
      const res = await get('/team-lead/today-board', 'TL');
      const card = (key: string) => res.body.floor.find((c: { staff: { id: string } }) => c.staff.id === ids[key]);
      expect(card('A1').holding).toMatchObject({ chatsWaiting: 2, chatsOver5: 1, oldestChatMinutes: 7, missedCalls: 0 });
      expect(card('A2').holding).toMatchObject({ chatsWaiting: 1, chatsOver5: 1, oldestChatMinutes: 90, missedCalls: 2, missedOver30: 1, oldestMissedMinutes: 35 });
      expect(card('A1').status).toBe('not_logged_in');
      expect(card('A1').notLoggedInMinutes).toBe(90);
      const login = res.body.actNow.find((r: { key: string }) => r.key === `login.${ids.A1}`);
      expect(login).toMatchObject({ kind: 'agent_not_logged_in', tone: 'red', minutes: 90 });
      // Another team's chat and missed call are in no count of this Team Lead.
      expect(JSON.stringify(res.body)).not.toContain('Other Team Chat');
    });

    it('the agent page counts what he holds with the same 5 and 30 minute rules', async () => {
      const a2 = await get(`/team-lead/agents/${ids.A2}`, 'TL');
      expect(a2.status).toBe(200);
      expect(a2.body.openWork).toMatchObject({ chatsWaiting: 1, chatsOver5: 1, oldestChatMinutes: 90, missedCalls: 2, missedOver30: 1, oldestMissedMinutes: 35 });
    });

    it('the WhatsApp overview counts chats waiting 5 working minutes (the bell stays at 15)', async () => {
      await prisma.whatsAppConversation.update({ where: { id: late.id }, data: { waitingWorkSeconds: 6 * 60 } });
      await prisma.whatsAppConversation.update({ where: { id: early.id }, data: { waitingWorkSeconds: 20 * 60 } });
      const res = await get('/whatsapp/overview', 'TL');
      expect(res.status).toBe(200);
      expect(res.body.waitingOver5).toBeGreaterThanOrEqual(2);
      expect(res.body.waitingOver15).toBeGreaterThanOrEqual(1);
      expect(res.body.waitingOver5).toBeGreaterThan(res.body.waitingOver15 - 1);
      expect(res.body.morningShare).toMatchObject({ chats: expect.any(Number), missedCalls: expect.any(Number) });
    });
  });
});
