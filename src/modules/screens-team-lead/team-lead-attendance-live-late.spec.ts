import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from '../attendance/attendance-clock';
import { AttendanceService } from '../attendance/attendance.service';

jest.setTimeout(120000);

/**
 * BUG-TL-01 (QA, 14 Dec): Team Lead > Attendance showed "On time" and an
 * empty Late column for TODAY's still-open day, with "Late logins = 0",
 * while a past (closed) day correctly showed its late minutes. Lateness only
 * needs the login time, the shift and the grace — all known at login — so an
 * in-progress day must never wait for a stored value to catch up.
 */
const shared = { at: new Date('2026-11-24T04:00:00.000Z') }; // 09:30 IST
class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

type Person = { id: string; role: string; code: string };

describe('BUG-TL-01: Team Lead Attendance · today computes late minutes live', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwt: JwtService;
  let attendance: AttendanceService;
  const stamp = `${Date.now()}`;
  const staffIds: string[] = [];
  let lead: Person;
  let agent: Person;

  const at = (iso: string) => {
    shared.at = new Date(iso);
  };
  const token = (p: Person) => jwt.sign({ sub: p.id, email: `${p.id}@laboura.local`, role: p.role, code: p.code });
  const get = (p: Person, path: string, query?: Record<string, string>) =>
    request(app.getHttpServer())
      .get(path + (query ? `?${new URLSearchParams(query).toString()}` : ''))
      .set('Authorization', `Bearer ${token(p)}`);

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AttendanceClock)
      .useClass(FixedClock)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    jwt = app.get(JwtService);
    attendance = app.get(AttendanceService);
    lead = await prisma.staff.create({
      data: { code: `TLLL-${stamp}`, name: 'Lead Late', email: `tlll.${stamp}@laboura.local`, passwordHash: 'h', role: 'team_lead', status: 'active', teamName: `Team ${stamp}` },
    });
    staffIds.push(lead.id);
    agent = await prisma.staff.create({
      data: { code: `CALL-${stamp}`, name: 'Agent Late', email: `call.${stamp}@laboura.local`, passwordHash: 'h', role: 'call_agent', status: 'active', teamLeadId: lead.id, reportsToId: lead.id },
    });
    staffIds.push(agent.id);
  });

  beforeEach(() => at('2026-11-24T04:00:00.000Z'));

  afterAll(async () => {
    await prisma.attendanceSegment.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
    await prisma.staff.updateMany({ where: { id: { in: staffIds } }, data: { reportsToId: null, teamLeadId: null } });
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it("shows today's late minutes live even when the stored value is stale (the night job has not run yet)", async () => {
    const date = new Date('2026-11-24T00:00:00.000Z');
    // A login 81 minutes past the default 09:30 shift (10:51 IST), but with a stale stored
    // lateMinutes of 0 — exactly as if it was written before a later shift or grace change,
    // or before the end-of-day job catches up. The Attendance screen must not trust it blindly
    // while the day is still open.
    const day = await prisma.attendanceDay.create({
      data: {
        staffId: agent.id,
        date,
        loginAt: new Date('2026-11-24T05:21:00.000Z'), // 10:51 IST
        lateMinutes: 0,
        dayType: 'open',
      },
    });

    const board = await get(lead, '/team-lead/attendance').expect(200);
    const row = board.body.rows.find((r: { staff: { id: string } }) => r.staff.id === agent.id);
    expect(row.lateMinutes).toBe(81);
    expect(board.body.summary.late).toBe(1);

    // The direct helper used by the screen agrees, and is not fooled by the stale stored value.
    const live = await attendance.liveLateMinutes(agent.id, {
      loginAt: day.loginAt,
      logoutAt: null,
      date,
      leaveKind: null,
      leaveHalf: null,
      lateMinutes: 0,
    });
    expect(live).toBe(81);
  });

  it('keeps the stored number for a day already closed (the night job already wrote the final value)', async () => {
    const pastDate = new Date('2026-11-20T00:00:00.000Z');
    await prisma.attendanceDay.create({
      data: {
        staffId: agent.id,
        date: pastDate,
        loginAt: new Date('2026-11-20T05:29:00.000Z'), // 10:59 IST, 89 minutes late
        logoutAt: new Date('2026-11-20T13:00:00.000Z'),
        lateMinutes: 89,
        dayType: 'full',
        closedReason: 'logout',
      },
    });

    const board = await get(lead, '/team-lead/attendance', { date: '2026-11-20' }).expect(200);
    const row = board.body.rows.find((r: { staff: { id: string } }) => r.staff.id === agent.id);
    expect(row.lateMinutes).toBe(89);

    // A closed day is never recomputed from loginAt, even if the shift changed since: the stored
    // figure is the final one, and it never moves once the day is shut.
    const live = await attendance.liveLateMinutes(agent.id, {
      loginAt: new Date('2026-11-20T05:29:00.000Z'),
      logoutAt: new Date('2026-11-20T13:00:00.000Z'),
      date: pastDate,
      leaveKind: null,
      leaveHalf: null,
      lateMinutes: 89,
    });
    expect(live).toBe(89);
  });

  it('a day with no login yet is never late', async () => {
    const live = await attendance.liveLateMinutes(agent.id, {
      loginAt: null,
      logoutAt: null,
      date: new Date('2026-11-24T00:00:00.000Z'),
      leaveKind: null,
      leaveHalf: null,
      lateMinutes: 0,
    });
    expect(live).toBe(0);
  });
});
