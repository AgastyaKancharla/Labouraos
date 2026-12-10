import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtService } from '@nestjs/jwt';
import * as request from 'supertest';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from './attendance-clock';
import { AttendanceService, afterCallEndsAt } from './attendance.service';

jest.setTimeout(120000);

/**
 * 10 Dec 2026: After-call work is kept while a form opened from the call is still unsaved
 * (the console says so every 30 seconds), 90 seconds past the last sign, up to 10 minutes.
 */
const shared = { at: new Date('2026-12-10T04:00:00.000Z') };

class TestClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

describe('After-call work hold', () => {
  it('afterCallEndsAt: 2 minutes, then 90 seconds past the last sign, never past 10 minutes; an old sign is ignored', () => {
    const start = new Date('2026-12-10T04:00:00.000Z');
    const plus = (ms: number) => new Date(start.getTime() + ms);
    expect(afterCallEndsAt(start, null)).toEqual(plus(2 * 60_000));
    expect(afterCallEndsAt(start, plus(30_000))).toEqual(plus(2 * 60_000));
    expect(afterCallEndsAt(start, plus(90_000))).toEqual(plus(180_000));
    expect(afterCallEndsAt(start, plus(9 * 60_000))).toEqual(plus(10 * 60_000));
    expect(afterCallEndsAt(start, plus(-60_000))).toEqual(plus(2 * 60_000));
  });

  describe('through the API', () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let jwt: JwtService;
    let attendance: AttendanceService;
    const stamp = `${Date.now()}`;
    const staffIds: string[] = [];
    const at = (iso: string) => {
      shared.at = new Date(iso);
    };

    async function make(role: string, prefix: string, extra: Record<string, unknown> = {}) {
      const row = await prisma.staff.create({
        data: { code: `${prefix}-${stamp}-${staffIds.length}`, name: `${prefix} person`, passwordHash: 'hash', role, status: 'active', ...extra },
      });
      staffIds.push(row.id);
      return row;
    }
    const tokenFor = (staff: { id: string; role: string; code: string }) =>
      jwt.sign({ sub: staff.id, email: `${staff.id}@laboura.local`, role: staff.role, code: staff.code });
    const post = (token: string, path: string) => request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token}`).send({});
    const statusOf = async (staff: { id: string; role: string; code: string }) =>
      (await request(app.getHttpServer()).get('/attendance/today').set('Authorization', `Bearer ${tokenFor(staff)}`)).body.status as string;

    beforeAll(async () => {
      const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(AttendanceClock)
        .useClass(TestClock)
        .compile();
      app = moduleRef.createNestApplication();
      await app.init();
      prisma = app.get(PrismaService);
      jwt = app.get(JwtService);
      attendance = app.get(AttendanceService);
    });

    afterAll(async () => {
      await prisma.attendanceSegment.deleteMany({ where: { staffId: { in: staffIds } } });
      await prisma.attendanceDay.deleteMany({ where: { staffId: { in: staffIds } } });
      await prisma.notification.deleteMany({ where: { recipientStaffId: { in: staffIds } } });
      await prisma.auditLog.deleteMany({ where: { actorId: { in: staffIds } } });
      await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
      await app.close();
    });

    it('keeps After-call work while the form is open, ends 90 seconds after it closes, and caps at 10 minutes', async () => {
      at('2026-12-10T04:00:00.000Z');
      const agent = await make('call_agent', 'HOLD');
      const token = tokenFor(agent);
      await post(token, '/attendance/login').expect(201);
      at('2026-12-10T04:05:00.000Z');
      await attendance.onCallAnswered(agent.id);
      at('2026-12-10T04:06:00.000Z');
      await attendance.onCallEnded(agent.id);
      expect(await statusOf(agent)).toBe('after_call_notes');

      // The form is open: pings every 30 seconds keep it past the 2 minutes.
      for (const iso of ['04:06:30', '04:07:00', '04:07:30', '04:08:00', '04:08:30']) {
        at(`2026-12-10T${iso}.000Z`);
        const res = await post(token, '/attendance/after-call-hold').expect(201);
        expect(res.body).toEqual({ held: true });
        expect(await statusOf(agent)).toBe('after_call_notes');
      }
      // Closed at 04:08:30: ends 90 seconds later.
      at('2026-12-10T04:09:50.000Z');
      expect(await statusOf(agent)).toBe('after_call_notes');
      at('2026-12-10T04:10:05.000Z');
      expect(await statusOf(agent)).toBe('available');
      // Nothing to hold any more.
      expect((await post(token, '/attendance/after-call-hold').expect(201)).body).toEqual({ held: false });
    });

    it('never holds longer than 10 minutes after the call, and a call agent who is Available is not held', async () => {
      at('2026-12-10T05:00:00.000Z');
      const agent = await make('call_agent', 'HOLDMAX');
      const token = tokenFor(agent);
      await post(token, '/attendance/login').expect(201);
      expect((await post(token, '/attendance/after-call-hold').expect(201)).body).toEqual({ held: false });
      at('2026-12-10T05:05:00.000Z');
      await attendance.onCallAnswered(agent.id);
      at('2026-12-10T05:06:00.000Z');
      await attendance.onCallEnded(agent.id);
      for (let minute = 6; minute <= 16; minute++) {
        at(`2026-12-10T05:${String(minute).padStart(2, '0')}:00.000Z`);
        await post(token, '/attendance/after-call-hold');
        at(`2026-12-10T05:${String(minute).padStart(2, '0')}:30.000Z`);
        await post(token, '/attendance/after-call-hold');
      }
      at('2026-12-10T05:16:31.000Z');
      expect(await statusOf(agent)).toBe('available');
    });

    it('other roles are refused and a different status is left alone', async () => {
      at('2026-12-10T06:00:00.000Z');
      const agent = await make('call_agent', 'HOLDLUNCH');
      const token = tokenFor(agent);
      await post(token, '/attendance/login').expect(201);
      expect((await post(token, '/attendance/after-call-hold').expect(201)).body).toEqual({ held: false });
      expect(await statusOf(agent)).not.toBe('after_call_notes');
      const finance = await make('quality_auditor', 'HOLDQA');
      await post(tokenFor(finance), '/attendance/after-call-hold').expect(403);
    });
  });
});
