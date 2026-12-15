import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { localCalendarToUtc } from '../../common/time/period-boundary';
import { AttendanceClock } from './attendance-clock';

jest.setTimeout(180000);

const shared = { at: new Date('2032-07-01T04:30:00.000Z') };

class DayClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };
type Body = Record<string, unknown>;

/**
 * Field QA pass, 14 Dec 2026: a stray sign-in with no work that day ("the day
 * starts at sign-in", rev 206, 22 Nov) stops `LeaveService.markDay` writing
 * `dayType: 'leave'` onto a date an approved leave request covers
 * (`existing?.loginAt` guard) — the day stays `absent`, so "My attendance"
 * read "Absent (unpaid)" for a day the person was, in fact, on approved
 * leave. The fix is display-only (`DayRow.approvedLeaveNotApplied`, read by
 * the field app's day chip): it never rewrites `AttendanceDay.dayType`
 * (`markDay`'s guard — and what pays what — is unchanged), so a real
 * database is used here to prove payroll's own reads are untouched too.
 */
describe('A day an approved leave covers but a stray login kept "absent"', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];

  let lead: Person;

  function tokenFor(staff: Person) {
    return jwt.sign({ sub: staff.id, email: `${staff.id}@laboura.local`, role: staff.role, code: staff.code });
  }

  function at(year: number, month: number, day: number, hour: number, minute = 0) {
    shared.at = localCalendarToUtc(year, month, day, hour, minute);
  }

  async function make(role: string, prefix: string, reportsToId?: string, joinedOn?: Date): Promise<Person> {
    const agent = role === 'call_agent' || role === 'field_agent';
    const row = await prisma.staff.create({
      data: {
        code: `${prefix}-${stamp}-${staffIds.length}`,
        name: `${prefix} leave`,
        email: `${prefix.toLowerCase()}.${staffIds.length}.${stamp}@laboura.local`,
        passwordHash: 'hash',
        role,
        status: 'active',
        city: 'Bengaluru',
        teamLeadId: agent ? (reportsToId ?? null) : null,
        reportsToId: reportsToId ?? null,
        ...(joinedOn ? { joinedOn } : {}),
      },
    });
    staffIds.push(row.id);
    return row;
  }

  function post(person: Person, path: string, body: Body = {}) {
    return request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${tokenFor(person)}`).send(body);
  }

  function get(person: Person, path: string) {
    return request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${tokenFor(person)}`);
  }

  function leave(person: Person, kind: string, fromDate: string, toDate?: string) {
    return post(person, '/attendance/leave', { kind, fromDate, toDate: toDate ?? fromDate, reason: 'Fever, went home' });
  }

  function decide(person: Person, id: string, action: string, body: Body = { reason: 'Fine' }) {
    return post(person, `/attendance/requests/leave/${id}/${action}`, body);
  }

  function dayOf(days: Array<{ date: string }>, date: string) {
    return days.find((row) => row.date === date);
  }

  const JOINED = new Date('2032-05-10T00:00:00.000Z');

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AttendanceClock)
      .useClass(DayClock)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    const ceo = await make('ceo', 'CEOA');
    const manager = await make('manager', 'MGA', ceo.id);
    lead = await make('team_lead', 'TLA', manager.id);
  });

  afterAll(async () => {
    try {
      if (staffIds.length > 0) {
        const dayRows = await prisma.attendanceDay.findMany({ where: { staffId: { in: staffIds } }, select: { id: true } });
        await prisma.statusHistory.deleteMany({ where: { subjectType: 'attendance_day', subjectId: { in: dayRows.map((row) => row.id) } } });
        await prisma.messageLog.deleteMany({ where: { subjectType: 'staff', subjectId: { in: staffIds } } });
        await prisma.staffSalary.deleteMany({ where: { staffId: { in: staffIds } } });
        await prisma.leaveRequest.deleteMany({ where: { staffId: { in: staffIds } } });
        await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
        await prisma.reviewFlag.deleteMany({ where: { raisedForStaffId: { in: staffIds } } });
        await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
      }
    } finally {
      await app.close();
    }
  });

  it('flags the day for display, without changing its stored dayType or what payroll reads', async () => {
    const agent = await make('call_agent', 'SLA', lead.id, JOINED);

    // Wed 7 July: signs in at 9:05, feels unwell, logs out at 9:10 with no work done.
    at(2032, 7, 7, 9, 5);
    expect((await post(agent, '/attendance/login', {})).status).toBe(201);
    at(2032, 7, 7, 9, 10);
    expect((await post(agent, '/attendance/logout', {})).status).toBe(201);
    const before = await prisma.attendanceDay.findUniqueOrThrow({
      where: { staffId_date: { staffId: agent.id, date: new Date('2032-07-07T00:00:00.000Z') } },
    });
    expect(before).toMatchObject({ dayType: 'absent', productionSeconds: 0, leaveRequestId: null });
    expect(before.loginAt).not.toBeNull();

    // The same day is asked and approved as a casual leave day (the stray login above
    // was never picked up as a reason not to go home sick).
    at(2032, 7, 7, 11, 0);
    const asked = await leave(agent, 'casual', '2032-07-07');
    expect(asked.status).toBe(201);
    const approved = await decide(lead, asked.body.id, 'approve');
    expect(approved.status).toBe(201);
    // `markDay`'s guard means this day was never actually applied: not paid, not unpaid,
    // simply skipped (the staff's leave balance is untouched by it too — a second, related
    // surprise worth the owner's attention, left exactly as it was found, not fixed here).
    expect(approved.body).toMatchObject({ status: 'approved', paidDays: 0, unpaidDays: 0 });

    // The stored row is untouched: `markDay`'s guard is unchanged, so payroll (which reads
    // AttendanceDay directly, never DayRow) still sees exactly this and pays accordingly.
    const stored = await prisma.attendanceDay.findUniqueOrThrow({
      where: { staffId_date: { staffId: agent.id, date: new Date('2032-07-07T00:00:00.000Z') } },
    });
    expect(stored).toMatchObject({ dayType: 'absent', leaveRequestId: null, leaveKind: null });

    // But the month summary now flags it for display, with no claim of paid or unpaid.
    const month = await get(agent, '/attendance/month?month=2032-07').expect(200);
    const day = dayOf(month.body.days, '2032-07-07');
    expect(day).toMatchObject({ dayType: 'absent', approvedLeaveNotApplied: { leaveRequestId: asked.body.id, kind: 'casual' } });

    // Team Lead and Manager views (both read the same DayRow) see the same flag.
    const forLead = await get(lead, `/attendance/month?month=2032-07&staffId=${agent.id}`).expect(200);
    expect(dayOf(forLead.body.days, '2032-07-07')).toMatchObject({
      approvedLeaveNotApplied: { leaveRequestId: asked.body.id, kind: 'casual' },
    });
  });

  it('does not flag an ordinary absence with no approved leave covering it', async () => {
    const agent = await make('call_agent', 'SLB', lead.id, JOINED);
    at(2032, 7, 8, 0, 0);
    await prisma.attendanceDay.create({
      data: { staffId: agent.id, date: new Date('2032-07-08T00:00:00.000Z'), dayType: 'absent', closedReason: 'no_login' },
    });
    const month = await get(agent, '/attendance/month?month=2032-07').expect(200);
    expect(dayOf(month.body.days, '2032-07-08')).toMatchObject({ dayType: 'absent', approvedLeaveNotApplied: null });
  });

  it('does not flag a day that correctly became a leave day (no stray login)', async () => {
    const agent = await make('call_agent', 'SLC', lead.id, JOINED);
    at(2032, 7, 1, 10, 0);
    const asked = await leave(agent, 'casual', '2032-07-09');
    expect(asked.status).toBe(201);
    expect((await decide(lead, asked.body.id, 'approve')).status).toBe(201);

    const month = await get(agent, '/attendance/month?month=2032-07').expect(200);
    const day = dayOf(month.body.days, '2032-07-09');
    expect(day).toMatchObject({ dayType: 'leave', leaveKind: 'casual', approvedLeaveNotApplied: null });
  });
});
