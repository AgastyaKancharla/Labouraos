import { CustomerRemindersService, istDayKey, istDayStart, istHour } from './customer-reminders.service';

/** Customer app v3 (owner, 6 Dec 2026): interview reminders and the day-7 / day-30 job check-in. */
describe('CustomerRemindersService', () => {
  const HOUR = 60 * 60 * 1000;

  function setup(opts: { interviews?: Array<{ id: string; jobSeekerId: string }>; placements?: Array<{ id: string; jobSeekerId: string; joinedDate: Date }>; payoutAccounts?: Array<{ id: string; ownerType: string; ownerId: string }> } = {}) {
    const prisma = {
      payoutAccount: { findMany: jest.fn(async () => opts.payoutAccounts ?? []) },
      interview: { findMany: jest.fn(async () => opts.interviews ?? []) },
      placement: { findMany: jest.fn(async () => opts.placements ?? []) },
    };
    const notifications = { notifySafely: jest.fn(async () => ({ inbox: 1, queued: 1, held: 0, skipped: [] })) };
    const service = new CustomerRemindersService(prisma as never, { now: () => new Date() } as never, notifications as never);
    return { service, prisma, notifications };
  }

  it('IST helpers', () => {
    // 6 Dec 2026, 20:30 IST = 15:00 UTC.
    const at = new Date('2026-12-06T15:00:00.000Z');
    expect(istHour(at)).toBe(20);
    expect(istDayStart(at).toISOString()).toBe('2026-12-05T18:30:00.000Z');
    expect(istDayKey(new Date('2026-12-06T19:00:00.000Z'))).toBe('2026-12-07');
  });

  describe('evening before', () => {
    it('nothing before 7 PM IST', async () => {
      const { service, prisma } = setup({ interviews: [{ id: 'iv-1', jobSeekerId: 'js-1' }] });
      expect(await service.eveningBefore(new Date('2026-12-06T13:00:00.000Z'))).toBe(0); // 6:30 PM IST
      expect(prisma.interview.findMany).not.toHaveBeenCalled();
    });

    it('from 7 PM IST: booked interviews tomorrow (IST), once each', async () => {
      const { service, prisma, notifications } = setup({ interviews: [{ id: 'iv-1', jobSeekerId: 'js-1' }] });
      const now = new Date('2026-12-06T13:40:00.000Z'); // 7:10 PM IST
      expect(await service.eveningBefore(now)).toBe(1);
      expect(prisma.interview.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: {
          status: 'confirmed',
          // Fixed in the app: he sees the details there at once, so no message has to go out first.
          OR: [{ businessDetailsSentAt: { not: null } }, { suitabilitySnapshot: { path: ['source'], equals: 'laboura_app' } }],
          needsNewTimeAt: null,
          slotStartsAt: { gte: new Date('2026-12-06T18:30:00.000Z'), lt: new Date('2026-12-07T18:30:00.000Z') },
        },
      }));
      expect(notifications.notifySafely).toHaveBeenCalledWith({ jobSeekerId: 'js-1' }, 'interview_reminder_tomorrow', {}, {
        dedupeKey: 'interview-reminder-tomorrow:iv-1', data: { interviewId: 'iv-1' },
      });
    });
  });

  it('soon: booked interviews in the next 2 hours, once each', async () => {
    const { service, prisma, notifications } = setup({ interviews: [{ id: 'iv-2', jobSeekerId: 'js-2' }] });
    const now = new Date('2026-12-07T03:30:00.000Z');
    expect(await service.soon(now)).toBe(1);
    expect(prisma.interview.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ slotStartsAt: { gt: now, lte: new Date(now.getTime() + 2 * HOUR) } }),
    }));
    expect(notifications.notifySafely).toHaveBeenCalledWith({ jobSeekerId: 'js-2' }, 'interview_reminder_soon', {}, expect.objectContaining({ dedupeKey: 'interview-reminder-soon:iv-2' }));
  });

  describe('job check-in', () => {
    it('nothing before 10 AM IST', async () => {
      const { service, prisma } = setup();
      expect(await service.jobCheckins(new Date('2026-12-06T03:00:00.000Z'))).toBe(0); // 8:30 AM IST
      expect(prisma.placement.findMany).not.toHaveBeenCalled();
    });

    it('day 7 and day 30 after the joining day, matched by the IST day (date-only joining days included)', async () => {
      const now = new Date('2026-12-06T05:00:00.000Z'); // 10:30 AM IST, 6 Dec
      const placements = [
        { id: 'pl-7', jobSeekerId: 'js-7', joinedDate: new Date('2026-11-29T00:00:00.000Z') }, // date-only: 29 Nov → day 7
        { id: 'pl-8', jobSeekerId: 'js-8', joinedDate: new Date('2026-11-28T00:00:00.000Z') }, // day 8: no
        { id: 'pl-30', jobSeekerId: 'js-30', joinedDate: new Date('2026-11-05T19:00:00.000Z') }, // 6 Nov IST, 00:30 → day 30
      ];
      const { service, notifications } = setup({ placements });
      await service.jobCheckins(now);
      const sent = notifications.notifySafely.mock.calls.map((c) => (c as unknown as [unknown, unknown, unknown, { dedupeKey: string }])[3].dedupeKey);
      expect(sent).toEqual(['job-checkin:pl-7:7', 'job-checkin:pl-30:30']);
      expect(notifications.notifySafely).toHaveBeenCalledWith({ jobSeekerId: 'js-7' }, 'job_checkin', { day: '7' }, expect.anything());
    });

    it('only people still in the job', async () => {
      const { service, prisma } = setup();
      await service.jobCheckins(new Date('2026-12-06T05:00:00.000Z'));
      expect(prisma.placement.findMany).toHaveBeenCalledWith(expect.objectContaining({
        where: expect.objectContaining({ status: { in: ['confirmed', 'active'] } }),
      }));
    });
  });

  it('sweep runs all four and counts what went out', async () => {
    const { service } = setup();
    expect(await service.sweep(new Date('2026-12-06T05:00:00.000Z'))).toEqual({ tomorrow: 0, soon: 0, checkins: 0, payoutDetails: 0 });
  });

  it('21 Dec 2026: a changed UPI ID or bank account whose 48 hours ended is announced once to its owner', async () => {
    const { service, prisma, notifications } = setup({
      payoutAccounts: [
        { id: 'pa-1', ownerType: 'referral', ownerId: 'rf-1' },
        { id: 'pa-2', ownerType: 'job_seeker', ownerId: 'js-1' },
        { id: 'pa-3', ownerType: 'business', ownerId: 'b-1' },
        { id: 'pa-4', ownerType: 'staff', ownerId: 's-1' },
      ],
    });
    const now = new Date('2026-12-23T10:05:00.000Z');
    expect(await service.payoutDetailsActive(now)).toBe(3);
    expect(prisma.payoutAccount.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        replacedAccountId: { not: null },
        status: { notIn: ['superseded', 'flagged'] },
        activeFrom: { lte: now, gt: new Date(now.getTime() - 48 * HOUR) },
      },
    }));
    expect(notifications.notifySafely).toHaveBeenCalledWith({ referralId: 'rf-1' }, 'payout_details_active', {}, { dedupeKey: 'payout_details_active:pa-1' });
    expect(notifications.notifySafely).toHaveBeenCalledWith({ jobSeekerId: 'js-1' }, 'payout_details_active', {}, { dedupeKey: 'payout_details_active:pa-2' });
    expect(notifications.notifySafely).toHaveBeenCalledWith({ businessId: 'b-1' }, 'payout_details_active', {}, { dedupeKey: 'payout_details_active:pa-3' });
    expect(notifications.notifySafely).toHaveBeenCalledTimes(3);
  });
});
