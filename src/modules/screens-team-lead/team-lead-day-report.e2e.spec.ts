import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';

jest.setTimeout(180_000);

/**
 * The Team Lead's Day report and end-of-day note to the Manager (Team Lead redesign, owner 21 Dec 2026): three short
 * boxes (went well / stuck / need from you), one note per Team Lead per day, changed freely until sent, sent before
 * 6:30 PM, read only by that Team Lead's Manager (with a bell), and the words never reach the audit log.
 */
const shared = { at: new Date('2027-03-02T11:30:00.000Z') }; // Tuesday 17:00 IST
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

describe('Team Lead day report and note', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const tag = randomUUID().replace(/-/g, '').slice(0, 8).toUpperCase();
  const ids: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const staffIds: string[] = [];
  const WELL = `Asha closed two payments ${tag}`;
  const STUCK = `Three owners did not pick up ${tag}`;
  const NEED = `Please approve the new headset ${tag}`;

  async function staff(key: string, role: string, boss: string | null) {
    const row = await prisma.staff.create({
      data: { code: `DR-${key}-${tag}`, name: `DR ${key} ${tag}`, email: `dr_${key.toLowerCase()}_${tag.toLowerCase()}@laboura.local`, passwordHash: 'x', role, status: 'active', reportsToId: boss, teamLeadId: ['call_agent', 'field_agent'].includes(role) ? boss : null },
    });
    staffIds.push(row.id);
    ids[key] = row.id;
    tokens[key] = jwt.sign({ sub: row.id, role: row.role, code: row.code, email: row.email, teamLeadId: row.teamLeadId });
  }
  const get = (path: string, key: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokens[key]}`);
  const post = (path: string, key: string, body: object) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${tokens[key]}`).send(body);

  beforeAll(async () => {
    process.env.TL_TODAY_BOARD_CACHE_SECONDS = '0';
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    await staff('CEO', 'ceo', null);
    await staff('MGR', 'manager', ids.CEO);
    await staff('MGR2', 'manager', ids.CEO);
    await staff('TL', 'team_lead', ids.MGR);
    await staff('TL2', 'team_lead', ids.MGR2);
    await staff('TL3', 'team_lead', ids.CEO); // no Manager above
    await staff('A1', 'call_agent', ids.TL);
    await staff('F1', 'field_agent', ids.TL);
  });

  afterAll(async () => {
    delete process.env.TL_TODAY_BOARD_CACHE_SECONDS;
    if (!prisma) return;
    await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
    await prisma.teamLeadDayReport.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('the page: today per agent in scorecard words, still open, tomorrow, no note yet, no rupees', async () => {
    const res = await get('/team-lead/day-report', 'TL');
    expect(res.status).toBe(200);
    expect(res.body.date).toBe('2027-03-02');
    expect(res.body.manager).toMatchObject({ id: ids.MGR });
    expect(res.body.agents.map((a: { staff: { id: string } }) => a.staff.id)).toEqual([ids.A1]);
    expect(res.body.agents[0]).toMatchObject({ jobSeekersOnboarded: 0, jobSeekerPayments: 0, businessOnboarded: 0, businessPayments: 0, interviewsHeld: 0, chatsIn5Percent: null, missedCallsIn30Percent: null, recordsCompletePercent: null, stillOpen: { chatsWaiting: 0, missedCalls: 0, noOutcome: 0 } });
    expect(res.body.fieldAgents.map((a: { staff: { id: string } }) => a.staff.id)).toEqual([ids.F1]);
    expect(res.body.tomorrow).toMatchObject({ date: '2027-03-03', interviewsBooked: 0, onLeave: [] });
    expect(res.body.note).toBeNull();
    expect(res.body.noteRules).toEqual({ maxLength: 500, dueBy: '18:30', pastDue: false });
    expect(JSON.stringify(res.body)).not.toMatch(/₹|paise|amount|salary/i);
  });

  it('only a Team Lead has a day report', async () => {
    for (const who of ['A1', 'F1', 'MGR', 'CEO']) {
      expect((await get('/team-lead/day-report', who)).status).toBe(403);
      expect((await post('/team-lead/day-report', who, { wentWell: 'x' })).status).toBe(403);
    }
  });

  it('one note per Team Lead per day, changed freely until it is sent', async () => {
    const first = await post('/team-lead/day-report', 'TL', { wentWell: 'First words' });
    expect(first.status).toBe(200);
    expect(first.body.note).toMatchObject({ wentWell: 'First words', stuck: '', needFromManager: '', sent: false });
    const second = await post('/team-lead/day-report', 'TL', { wentWell: WELL, stuck: STUCK });
    expect(second.status).toBe(200);
    expect(await prisma.teamLeadDayReport.count({ where: { staffId: ids.TL } })).toBe(1);
    expect((await get('/team-lead/day-report', 'TL')).body.note).toMatchObject({ wentWell: WELL, stuck: STUCK, sent: false });
    // A draft is not shown to the Manager and rings no bell.
    expect((await get(`/manager/teams/${ids.TL}`, 'MGR')).body.dayNotes).toEqual([]);
    expect(await prisma.notification.count({ where: { recipientStaffId: ids.MGR, kind: 'team_lead_day_note' } })).toBe(0);
    // Another Team Lead has his own (empty) note.
    expect((await get('/team-lead/day-report', 'TL2')).body.note).toBeNull();
  });

  it('refuses a phone number, a long box, a box that is not text, and sending an empty note', async () => {
    expect((await post('/team-lead/day-report', 'TL', { stuck: 'Call 98765 43210 back' })).status).toBe(400);
    expect((await post('/team-lead/day-report', 'TL', { stuck: 'x'.repeat(501) })).status).toBe(400);
    expect((await post('/team-lead/day-report', 'TL', { stuck: { text: 'x' } })).status).toBe(400);
    expect((await post('/team-lead/day-report', 'TL2', { send: true })).status).toBe(400);
    // A date and counts are fine.
    expect((await post('/team-lead/day-report', 'TL2', { stuck: 'On 02-03-2027 we had 12 chats and 3 calls' })).status).toBe(200);
    // Nothing changed for the first Team Lead.
    expect((await get('/team-lead/day-report', 'TL')).body.note).toMatchObject({ wentWell: WELL, stuck: STUCK });
  });

  it('a Team Lead with no Manager above cannot send (the draft is kept)', async () => {
    const res = await post('/team-lead/day-report', 'TL3', { wentWell: 'Good day', send: true });
    expect(res.status).toBe(409);
    expect(res.body.reason ?? res.body.message?.reason).toBeDefined();
    expect((await post('/team-lead/day-report', 'TL3', { wentWell: 'Good day' })).status).toBe(200);
  });

  it('sending: fixed from then on, the Manager gets one bell with no words, and reads it on the team page', async () => {
    const sent = await post('/team-lead/day-report', 'TL', { wentWell: WELL, stuck: STUCK, needFromManager: NEED, send: true });
    expect(sent.status).toBe(200);
    expect(sent.body.note).toMatchObject({ sent: true, sentLate: false, needFromManager: NEED });
    // Fixed: a change or a second send is refused.
    const again = await post('/team-lead/day-report', 'TL', { wentWell: 'Changed my mind', send: true });
    expect(again.status).toBe(409);
    expect((await post('/team-lead/day-report', 'TL', { wentWell: 'Changed my mind' })).status).toBe(409);
    expect((await get('/team-lead/day-report', 'TL')).body.note).toMatchObject({ wentWell: WELL, sent: true });

    const bells = await prisma.notification.findMany({ where: { recipientStaffId: ids.MGR, kind: 'team_lead_day_note' } });
    expect(bells).toHaveLength(1);
    expect(bells[0].link).toBe(`/manager/teams/${ids.TL}`);
    expect(`${bells[0].title} ${bells[0].body}`).not.toContain(WELL);
    expect(`${bells[0].title} ${bells[0].body}`).not.toContain(STUCK);
    expect(`${bells[0].title} ${bells[0].body}`).not.toContain(NEED);
    expect(await prisma.notification.count({ where: { recipientStaffId: { in: [ids.MGR2, ids.CEO] }, kind: 'team_lead_day_note' } })).toBe(0);

    const page = await get(`/manager/teams/${ids.TL}`, 'MGR');
    expect(page.status).toBe(200);
    expect(page.body.dayNotes).toHaveLength(1);
    expect(page.body.dayNotes[0]).toMatchObject({ date: '2027-03-02', wentWell: WELL, stuck: STUCK, needFromManager: NEED, sentLate: false });
    // The snapshot kept with it: counts and points only.
    expect(page.body.dayNotes[0].counts).toMatchObject({ callAgents: 1, jobSeekersOnboarded: 0, chatsWaiting: 0, weekPoints: 0 });
    expect(JSON.stringify(page.body.dayNotes)).not.toMatch(/₹|paise|amount/i);
  });

  it('only the Manager of that Team Lead reads the note', async () => {
    // Another Manager cannot open this Team Lead's page at all.
    const other = await get(`/manager/teams/${ids.TL}`, 'MGR2');
    expect([403, 404]).toContain(other.status);
    expect(JSON.stringify(other.body)).not.toContain(WELL);
    // Another Team Lead, an agent of the team and the Team Lead routes of others never carry it.
    expect(JSON.stringify((await get('/team-lead/day-report', 'TL2')).body)).not.toContain(WELL);
    expect((await get(`/manager/teams/${ids.TL}`, 'A1')).status).toBe(403);
    expect((await get(`/manager/teams/${ids.TL}`, 'TL2')).status).toBe(403);
  });

  it('the words never reach the audit log: the date, field names and lengths only', async () => {
    const rows = await prisma.auditLog.findMany({ where: { actorId: ids.TL, action: { in: ['team_lead.day_note_saved', 'team_lead.day_note_sent'] } }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => r.action)).toEqual(['team_lead.day_note_saved', 'team_lead.day_note_saved', 'team_lead.day_note_sent']);
    const text = JSON.stringify(rows);
    for (const words of [WELL, STUCK, NEED, 'First words']) expect(text).not.toContain(words);
    const sent = rows[2];
    expect(sent.after).toMatchObject({ date: '2027-03-02', lengths: { wentWell: WELL.length, stuck: STUCK.length, needFromManager: NEED.length }, sentToStaffId: ids.MGR, sentLate: false });
    expect(sent.changedFields).toEqual(['needFromManager']);
    // And nowhere else in the audit log either.
    const anywhere = await prisma.auditLog.findMany({ where: { actorId: { in: staffIds } } });
    expect(JSON.stringify(anywhere)).not.toContain(NEED);
  });

  it('a note sent after 6:30 PM is kept and marked late', async () => {
    shared.at = new Date('2027-03-02T13:05:00.000Z'); // 18:35 IST
    expect((await get('/team-lead/day-report', 'TL2')).body.noteRules.pastDue).toBe(true);
    const late = await post('/team-lead/day-report', 'TL2', { wentWell: 'Late but done', send: true });
    expect(late.status).toBe(200);
    expect(late.body.note).toMatchObject({ sent: true, sentLate: true });
    expect((await get(`/manager/teams/${ids.TL2}`, 'MGR2')).body.dayNotes[0]).toMatchObject({ sentLate: true, wentWell: 'Late but done' });
  });

  it('the next day starts a new note', async () => {
    shared.at = new Date('2027-03-03T05:00:00.000Z'); // Wednesday 10:30 IST
    const res = await get('/team-lead/day-report', 'TL');
    expect(res.body.date).toBe('2027-03-03');
    expect(res.body.note).toBeNull();
    expect((await post('/team-lead/day-report', 'TL', { wentWell: 'A new day' })).status).toBe(200);
    expect(await prisma.teamLeadDayReport.count({ where: { staffId: ids.TL } })).toBe(2);
  });
});
