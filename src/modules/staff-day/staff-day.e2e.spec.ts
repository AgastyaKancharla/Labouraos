import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';

jest.setTimeout(180000);

// 12:00 IST on 9 Jun 2027.
const shared = { at: new Date('2027-06-09T06:30:00.000Z') };
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };
const DAY = '2027-06-09';
const at = (hhmmIst: string, day = DAY) => new Date(new Date(`${day}T${hhmmIst}:00.000Z`).getTime() - 5.5 * 3600 * 1000);

describe('Agent day (GET /staff-day)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  let ceo: Person, manager: Person, otherManager: Person, lead: Person, otherLead: Person, caller: Person, fielder: Person, outsider: Person, hr: Person, finance: Person;

  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string) => request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token(p)}`);

  async function make(role: string, prefix: string, reportsToId?: string): Promise<Person> {
    const agent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: {
        code: `${prefix}-${stamp}`, name: `${prefix} Person`, email: `${prefix.toLowerCase()}.${stamp}@laboura.local`, passwordHash: 'hash', role, status: 'active',
        teamLeadId: agent ? (reportsToId ?? null) : null, reportsToId: reportsToId ?? null, teamName: role === 'team_lead' ? `Team ${prefix}` : null,
      },
    });
    staffIds.push(row.id);
    return row;
  }

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).overrideProvider(AttendanceClock).useClass(FixedClock).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    ceo = await make('ceo', 'CEOSD');
    manager = await make('manager', 'MGRSD', ceo.id);
    otherManager = await make('manager', 'MGOSD', ceo.id);
    lead = await make('team_lead', 'TLSD', manager.id);
    otherLead = await make('team_lead', 'TLOSD', otherManager.id);
    caller = await make('call_agent', 'CASD', lead.id);
    fielder = await make('field_agent', 'FASD', lead.id);
    outsider = await make('call_agent', 'CAOSD', otherLead.id);
    hr = await make('hr', 'HRSD', ceo.id);
    finance = await make('finance', 'FNSD', ceo.id);

    // Attendance: in at 09:15 IST, a 17-minute short break (limit 15), a 25-minute lunch (limit 30), out at 18:00.
    const day = await prisma.attendanceDay.create({ data: { staffId: caller.id, date: new Date(`${DAY}T00:00:00.000Z`), loginAt: at('09:15'), dayType: 'open', lateMinutes: 0, breakSeconds: 42 * 60 } });
    const seg = (status: string, from: string, to: string | null) => ({ staffId: caller.id, dayId: day.id, status, startedAt: at(from), endedAt: to ? at(to) : null, source: 'staff' });
    await prisma.attendanceSegment.createMany({ data: [seg('available', '09:15', '11:00'), seg('short_break', '11:00', '11:17'), seg('available', '11:17', '13:00'), seg('lunch', '13:00', '13:25'), seg('available', '13:25', null)] });

    // Calls: 2 placed (1 answered, 1 not), 1 inbound taken; one answered placed call has no outcome; one outcome saved.
    const mk = (n: number, data: Record<string, unknown>) =>
      prisma.callRecord.create({ data: { code: `CR-SD-${stamp}-${n}`, provider: 'mock', providerCallId: `sd-${stamp}-${n}`, staffId: caller.id, providerStatus: 'completed', createdAt: at('10:00'), ...data } as never });
    const c1 = await mk(1, { direction: 'outbound', answered: true, durationSec: 120, subjectId: 'x1' });
    await mk(2, { direction: 'outbound', answered: false, durationSec: 0, dialledPhoneLast4: '0878' });
    const c3 = await mk(3, { direction: 'inbound', answered: true, durationSec: 60, subjectId: 'x2' });
    await prisma.contactOutcome.create({ data: { channel: 'call', staffId: caller.id, outcome: 'registered', callRecordId: c3.id, createdAt: at('10:30') } });
    expect(c1.id).toBeTruthy();
    // A call of yesterday never counts.
    await mk(4, { direction: 'outbound', answered: true, durationSec: 30, createdAt: at('10:00', '2027-06-08') });

    // WhatsApp: two chats handed to him today; he replied to one after 3 minutes.
    const chat1 = await prisma.whatsAppConversation.create({ data: { phone: `+9198${stamp.slice(-8)}`, assignedStaffId: caller.id, assignedAt: at('10:00') } });
    await prisma.whatsAppConversation.create({ data: { phone: `+9197${stamp.slice(-8)}`, assignedStaffId: caller.id, assignedAt: at('10:05') } });
    await prisma.whatsAppMessage.create({ data: { conversationId: chat1.id, direction: 'out', kind: 'text', body: 'Hello', status: 'sent', sentByStaffId: caller.id, createdAt: at('10:03') } });

    // A job seeker he registered today.
    await prisma.jobSeeker.create({ data: { code: `JS-SD-${stamp}`, name: 'Registered Today', phone: `+9196${stamp.slice(-8)}`, minSalary: 1500000, maxSalary: 2000000, preferredCallWindowStart: '09:00', preferredCallWindowEnd: '21:00', status: 'lead', registeredByStaffId: caller.id, createdAt: at('10:20') } });

    // Field agent: a visit and two check-ins today.
    await prisma.businessVisit.create({ data: { staffId: fielder.id, latitude: 12.9, longitude: 77.6, shopName: 'Lakeview Bakery', visitedAt: at('11:00'), startedAt: at('11:00'), durationSeconds: 600, outcome: 'interested', geofenceFlag: true } });
    await prisma.fieldCheckIn.createMany({ data: [{ staffId: fielder.id, latitude: 12.9, longitude: 77.6, accuracyMeters: 10, checkedInAt: at('09:30') }, { staffId: fielder.id, latitude: 12.9, longitude: 77.6, accuracyMeters: 10, checkedInAt: at('16:30') }] });
  });

  afterAll(async () => {
    const seekers = await prisma.jobSeeker.findMany({ where: { code: `JS-SD-${stamp}` }, select: { id: true } });
    await prisma.contactOutcome.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.whatsAppConversation.deleteMany({ where: { assignedStaffId: { in: staffIds } } });
    await prisma.callRecord.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.businessVisit.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.fieldCheckIn.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.jobSeeker.deleteMany({ where: { id: { in: seekers.map((s) => s.id) } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is for the CEO, a Manager and a Team Lead only', async () => {
    for (const person of [caller, fielder, hr, finance]) {
      expect((await get(person, '/staff-day')).status).toBe(403);
      expect((await get(person, `/staff-day/${caller.id}`)).status).toBe(403);
    }
    for (const person of [ceo, manager, lead]) expect((await get(person, `/staff-day/${caller.id}?date=${DAY}`)).status).toBe(200);
  });

  it('lists only the agents the viewer may open', async () => {
    const ids = async (p: Person) => ((await get(p, '/staff-day')).body.people as Array<{ staff: { id: string } }>).map((r) => r.staff.id);
    const ofTeam = await ids(lead);
    expect(ofTeam.sort()).toEqual([caller.id, fielder.id].sort());
    expect(await ids(manager)).not.toContain(outsider.id);
    const all = await ids(ceo);
    expect(all).toEqual(expect.arrayContaining([caller.id, fielder.id, outsider.id]));
    expect(all).not.toContain(lead.id);
  });

  it("another team's agent, a non-agent and an unknown id are 404", async () => {
    // agent day: another team's agent is 404 for a Team Lead
    expect((await get(lead, `/staff-day/${outsider.id}?date=${DAY}`)).status).toBe(404);
    expect((await get(manager, `/staff-day/${outsider.id}?date=${DAY}`)).status).toBe(404);
    expect((await get(otherManager, `/staff-day/${caller.id}?date=${DAY}`)).status).toBe(404);
    // Not an agent: a Team Lead's own page is not an agent day.
    expect((await get(ceo, `/staff-day/${lead.id}?date=${DAY}`)).status).toBe(404);
    expect((await get(ceo, '/staff-day/not-a-real-id')).status).toBe(404);
    expect((await get(ceo, `/staff-day/${outsider.id}?date=${DAY}`)).status).toBe(200);
  });

  it('refuses a bad, future or too old date', async () => {
    for (const date of ['09-06-2027', '2027-02-30', '2027-06-10', '2025-01-01']) {
      expect([date, (await get(ceo, `/staff-day/${caller.id}?date=${date}`)).status]).toEqual([date, 400]);
    }
  });

  it("a call agent's day: login, breaks, calls, chats, outcomes and registrations", async () => {
    const res = await get(lead, `/staff-day/${caller.id}?date=${DAY}`);
    expect(res.status).toBe(200);
    const b = res.body;
    expect(b).toMatchObject({ date: DAY, isToday: true, staff: { id: caller.id, role: 'call_agent' } });
    // Login time is the true instant: 09:15 IST is 03:45 UTC.
    expect(b.attendance.loginAt).toBe('2027-06-09T03:45:00.000Z');
    expect(b.attendance.breaks.count).toBe(2);
    expect(b.attendance.breaks.overCount).toBe(1);
    const short = b.attendance.breaks.items.find((i: { kind: string }) => i.kind === 'short_break');
    expect(short).toMatchObject({ seconds: 17 * 60, allowanceSeconds: 15 * 60, exceeded: true, overSeconds: 2 * 60, startedAt: '2027-06-09T05:30:00.000Z' });
    const lunch = b.attendance.breaks.items.find((i: { kind: string }) => i.kind === 'lunch');
    expect(lunch).toMatchObject({ seconds: 25 * 60, exceeded: false });
    // Calls: yesterday's call is not here; same filter as the Call center.
    expect(b.calls).toMatchObject({ total: 3, made: 2, taken: 1, answered: 2, connectPercent: 67, talkSeconds: 180, dialpad: 1 });
    expect(b.whatsapp).toMatchObject({ received: 2, replied: 1, replyPercent: 50, waiting: 1, medianReplyMinutes: 3 });
    expect(b.outcomes.total).toBe(1);
    expect(b.outcomes.byOutcome[0]).toMatchObject({ code: 'registered', count: 1 });
    expect(b.outcomes.callsWithoutOutcome).toBe(1);
    expect(b.registrations.jobSeekers.count).toBe(1);
    expect(b.registrations.jobSeekers.people[0]).toMatchObject({ name: 'Registered Today', step: 'consent' });
    expect(b.field).toBeNull();
  });

  it("a field agent's day: visits, check-ins, businesses and vacancies; no chats", async () => {
    const res = await get(manager, `/staff-day/${fielder.id}?date=${DAY}`);
    expect(res.status).toBe(200);
    expect(res.body.whatsapp).toBeNull();
    expect(res.body.field.visits).toMatchObject({ count: 1, geofenceMismatches: 1 });
    expect(res.body.field.visits.items[0]).toMatchObject({ shop: 'Lakeview Bakery', outcome: 'interested', minutes: 10, geofenceFlag: true });
    expect(res.body.field.checkIns).toMatchObject({ count: 2, firstAt: '2027-06-09T04:00:00.000Z', lastAt: '2027-06-09T11:00:00.000Z' });
    expect(res.body.field).toMatchObject({ businessesAdded: 0, vacanciesAdded: 0 });
  });

  it('shows another date, and an empty day as an empty day', async () => {
    const res = await get(ceo, `/staff-day/${caller.id}?date=2027-06-08`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ date: '2027-06-08', isToday: false, attendance: { loggedIn: false }, calls: { total: 1 }, whatsapp: { received: 0, replied: 0 } });
    expect(res.body.registrations.jobSeekers.count).toBe(0);
    // No date means today.
    expect((await get(ceo, `/staff-day/${caller.id}`)).body.date).toBe(DAY);
  });

  it('has counts only: no rupee, paise or phone number in any answer, even for a Manager', async () => {
    for (const who of [ceo, manager, lead]) {
      for (const path of [`/staff-day/${caller.id}?date=${DAY}`, `/staff-day/${fielder.id}?date=${DAY}`, '/staff-day']) {
        const text = JSON.stringify((await get(who, path)).body);
        // Random ids are left out: their letters can spell "fee" by chance.
        expect(text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, 'id')).not.toMatch(/paise|rupee|inr|amount|fee|revenue|₹|phone|\+91\d{6}/i);
      }
    }
  });
});
