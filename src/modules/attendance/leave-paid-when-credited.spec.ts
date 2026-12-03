import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AppModule } from '../../app.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AttendanceClock } from './attendance-clock';
import { LeaveService } from './leave.service';

jest.setTimeout(120000);

const shared = { at: new Date('2028-01-20T06:00:00.000Z') };

class FixedClock extends AttendanceClock {
  now(): Date {
    return new Date(shared.at.getTime());
  }
}

/**
 * 3 Dec 2026 (Agastya: "take a corporate approach"): casual leave for 3 Dec was approved on
 * 30 Nov, before December's leave was credited, and stayed unpaid while the screen said
 * "2 left". Leave approved early is paid from its month's balance once that balance arrives.
 */
describe('Leave approved before its month is credited', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let leave: LeaveService;
  const stamp = String(Date.now());
  const staffIds: string[] = [];

  beforeAll(async () => {
    const moduleRef: TestingModule = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AttendanceClock)
      .useClass(FixedClock)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = app.get(PrismaService);
    leave = app.get(LeaveService);
  });

  afterAll(async () => {
    await prisma.staff.deleteMany({ where: { id: { in: staffIds } } });
    await app.close();
  });

  it('is unpaid at approval with no balance, and paid once that month is credited', async () => {
    shared.at = new Date('2028-01-20T06:00:00.000Z');
    const person = await prisma.staff.create({
      data: {
        code: `LVP-${stamp}`,
        name: 'Leave Paid Later',
        email: `lvp-${stamp}@laboura.local`,
        passwordHash: 'hash',
        role: 'call_agent',
        status: 'active',
        city: 'Bengaluru',
        createdAt: new Date('2028-01-10T06:00:00.000Z'),
        joinedOn: new Date('2028-01-10T00:00:00.000Z'),
      },
    });
    staffIds.push(person.id);
    // Joined in January: the first leave is credited on 1 February.
    const request = await prisma.leaveRequest.create({
      data: {
        staffId: person.id,
        kind: 'casual',
        fromDate: new Date('2028-02-08T00:00:00.000Z'),
        toDate: new Date('2028-02-08T00:00:00.000Z'),
        days: 1,
        reason: 'Family function',
        status: 'approved',
        routedToRole: 'team_lead',
        routeReason: 'team_lead',
        decidedAt: shared.at,
      },
    });
    const split = await leave.applyApproval(request);
    await prisma.leaveRequest.update({ where: { id: request.id }, data: split });
    expect(split).toEqual({ paidDays: 0, unpaidDays: 1 });

    // 1 February, IST: the month's leave is credited (the nightly accrual).
    shared.at = new Date('2028-02-01T00:30:00.000Z');
    await leave.ensureAccrued(person.id);
    const after = await prisma.leaveRequest.findUniqueOrThrow({ where: { id: request.id } });
    expect({ paidDays: after.paidDays, unpaidDays: after.unpaidDays }).toEqual({ paidDays: 1, unpaidDays: 0 });
    const day = await prisma.attendanceDay.findFirstOrThrow({ where: { staffId: person.id, date: new Date('2028-02-08T00:00:00.000Z') } });
    expect(day.leaveUnpaid).toBe(false);
  });
});
