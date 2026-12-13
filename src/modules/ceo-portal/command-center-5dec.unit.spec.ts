import { averageDaysToFill } from './days-to-fill';
import { CeoCommandCenterService, LIVE_ACTIVITY_WHERE } from './ceo-command-center.service';
import { IN_POOL } from './ceo-job-seekers.service';

/** CEO Command Center checked against the test records, 5 Dec 2026. */
describe('CEO Command Center, 5 Dec 2026 check', () => {
  describe('time to fill (one calculation for the CEO and the Manager)', () => {
    const history = (rows: Array<{ subjectId: string; changedAt: Date }>) => ({ statusHistory: { findMany: jest.fn().mockResolvedValue(rows) } });

    it('runs from the first opening to the fee-paid fill, to one decimal (2 Dec 15:40 → 4 Dec 23:55 = 2.3 days)', async () => {
      const db = history([
        { subjectId: 'vc18', changedAt: new Date('2026-12-02T10:10:00Z') }, // 15:40 IST, first opening
        { subjectId: 'vc18', changedAt: new Date('2026-12-03T09:00:00Z') }, // re-confirmed after an edit
      ]);
      const days = await averageDaysToFill(db, [{ paidAt: new Date('2026-12-04T18:25:00Z'), vacancyId: 'vc18', vacancy: { createdAt: new Date('2026-12-02T09:00:00Z') } }]);
      expect(days).toBe(2.3);
      expect(db.statusHistory.findMany).toHaveBeenCalledWith({ where: { subjectType: 'vacancy', subjectId: { in: ['vc18'] }, toStatus: 'open' }, select: { subjectId: true, changedAt: true } });
    });

    it('falls back to when the vacancy was created, and is null with nothing filled', async () => {
      const db = history([]);
      expect(await averageDaysToFill(db, [{ paidAt: new Date('2026-12-03T00:00:00Z'), vacancyId: 'v', vacancy: { createdAt: new Date('2026-12-02T00:00:00Z') } }])).toBe(1);
      expect(await averageDaysToFill(db, [])).toBeNull();
    });
  });

  it('live activity leaves out reads: the polled "pending listed" rows, views and searches', () => {
    const not = (LIVE_ACTIVITY_WHERE.NOT as Array<{ action: { endsWith: string } }>).map((n) => n.action.endsWith);
    const isRead = (action: string) => not.some((suffix) => action.endsWith(suffix)) || (LIVE_ACTIVITY_WHERE.action as { notIn: string[] }).notIn.includes(action);
    expect(isRead('password_reset.pending_listed')).toBe(true);
    expect(isRead('login_code.pending_listed')).toBe(true);
    expect(isRead('staff_device.listed')).toBe(true);
    expect(isRead('identity.id_check_viewed')).toBe(true);
    expect(isRead('pii.full_phone_viewed')).toBe(true);
    expect(isRead('search.full_number')).toBe(true);
    expect(isRead('job_seeker.hit')).toBe(false);
    expect(isRead('login_code.revealed')).toBe(false);
    expect(isRead('refund_approved')).toBe(false);
  });

  it('"Active in pool" leaves out anyone already selected or working', () => {
    expect(IN_POOL).toEqual({ status: 'active', placements: { none: { status: { in: ['awaiting_payment', 'confirmed', 'active'] } } } });
  });

  it('the job seeker pipeline counts one group: the people registered in the period', async () => {
    const calls: Record<string, unknown[]> = {};
    const spy = (name: string, value: unknown) => jest.fn().mockImplementation((args: unknown) => {
      (calls[name] ??= []).push(args);
      return Promise.resolve(value);
    });
    const prisma = {
      jobSeeker: { count: spy('jobSeeker.count', 0) },
      interview: { findMany: spy('interview.findMany', []), count: spy('interview.count', 0) },
      placement: { findMany: spy('placement.findMany', []), count: spy('placement.count', 0) },
      businessVisit: { count: jest.fn().mockResolvedValue(0) },
      businessAgreement: { findMany: jest.fn().mockResolvedValue([]) },
      vacancy: { aggregate: jest.fn().mockResolvedValue({ _count: { _all: 0 }, _sum: { headcount: 0 } }), count: jest.fn().mockResolvedValue(0) },
      replacementClaim: { count: jest.fn().mockResolvedValue(0) },
    };
    const seekers = { nearRefund: jest.fn().mockResolvedValue({ rows: [], windowDays: 15 }) };
    const service = new CeoCommandCenterService(prisma as never, {} as never, {} as never, seekers as never, {} as never, {} as never, {} as never);
    const range = { from: new Date('2026-11-30T18:30:00Z'), to: new Date('2026-12-31T18:29:59Z') };
    const out = await service.pipeline(range as never, new Date('2026-12-05T06:00:00Z'));
    expect(out.businesses.fillPercent).toBe(0);
    // C2-34 (phase 2): paid = a received ₹499 row; each later step counts the paid people of the
    // cohort; TEST records (JS-T…) are left out off the test site.
    const cohort = { createdAt: { gte: range.from, lte: range.to }, phoneVerified: true, NOT: { code: { startsWith: 'JS-T' } } };
    const paid = { ...cohort, payments: { some: { type: { in: ['activation', 'reactivation'] }, status: { in: ['succeeded', 'completed'] } } } };
    expect(calls['jobSeeker.count']).toContainEqual({ where: paid });
    // Offers and acceptances: the cohort's, whenever the offer was sent (no one registered in November).
    for (const args of calls['interview.findMany'] as Array<{ where: Record<string, unknown> }>) expect(args.where.jobSeeker).toEqual(paid);
    expect((calls['placement.findMany'] as Array<{ where: Record<string, unknown> }>)[0].where).toEqual({ jobSeeker: paid, joinedDate: { not: null } });
  });

  it('13 Dec: Home fill rate is filled out of filled + cancelled, the same rule as Reports and Vacancies (not filled out of openings added)', async () => {
    const prisma = {
      jobSeeker: { count: jest.fn().mockResolvedValue(0) },
      interview: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0) },
      placement: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(2) },
      businessVisit: { count: jest.fn().mockResolvedValue(0) },
      businessAgreement: { findMany: jest.fn().mockResolvedValue([]) },
      // Five openings were added and three are still open: the old formula said 2 of 5 = 40%.
      vacancy: { aggregate: jest.fn().mockResolvedValue({ _count: { _all: 3 }, _sum: { headcount: 5 } }), count: jest.fn().mockResolvedValue(0) },
      replacementClaim: { count: jest.fn().mockResolvedValue(0) },
    };
    const seekers = { nearRefund: jest.fn().mockResolvedValue({ rows: [], windowDays: 15 }) };
    const service = new CeoCommandCenterService(prisma as never, {} as never, {} as never, seekers as never, {} as never, {} as never, {} as never);
    const range = { from: new Date('2026-11-30T18:30:00Z'), to: new Date('2026-12-31T18:29:59Z') };
    const out = await service.pipeline(range as never, new Date('2026-12-13T06:00:00Z'));
    expect(out.businesses).toMatchObject({ openingsAdded: 5, filled: 2, fillPercent: 100 });
    expect(prisma.vacancy.count).toHaveBeenCalledWith({ where: { status: 'cancelled', updatedAt: { gte: range.from, lte: range.to } } });

    prisma.vacancy.count.mockResolvedValue(2);
    const withCancelled = await service.pipeline(range as never, new Date('2026-12-13T06:00:00Z'));
    expect(withCancelled.businesses.fillPercent).toBe(50);
  });
});
