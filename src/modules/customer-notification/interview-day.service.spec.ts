import { InterviewDayService } from './interview-day.service';

/**
 * Customer app v3 (owner, 6 Dec 2026): at 9 AM IST each business with booked interviews that day
 * gets one in-app/push message with the count; once per business per day (dedupe key by IST day).
 */
describe('InterviewDayService (9 AM "interviews today" to businesses)', () => {
  const NOW = new Date('2026-12-06T03:30:00.000Z'); // 6 Dec, 9:00 IST

  function setup(groups: { businessId: string; _count: { _all: number } }[], inbox = 1) {
    const prisma = { interview: { groupBy: jest.fn().mockResolvedValue(groups) } };
    const notifications = { notifySafely: jest.fn().mockResolvedValue({ inbox }) };
    const service = new InterviewDayService(prisma as never, { now: () => NOW } as never, notifications as never);
    return { service, prisma, notifications };
  }

  it('looks only at booked (confirmed) interviews inside the IST day', async () => {
    const { service, prisma } = setup([]);
    await service.sweep();
    const where = prisma.interview.groupBy.mock.calls[0][0].where;
    expect(where.status).toBe('confirmed');
    // 6 Dec 00:00 IST = 5 Dec 18:30 UTC, to the next IST midnight.
    expect(where.slotStartsAt.gte.toISOString()).toBe('2026-12-05T18:30:00.000Z');
    expect(where.slotStartsAt.lt.toISOString()).toBe('2026-12-06T18:30:00.000Z');
  });

  it('tells each business once with its count, keyed by business and IST day', async () => {
    const { service, notifications } = setup([
      { businessId: 'biz-1', _count: { _all: 2 } },
      { businessId: 'biz-2', _count: { _all: 1 } },
    ]);
    const result = await service.sweep();
    expect(result).toEqual({ businesses: 2, told: 2 });
    expect(notifications.notifySafely).toHaveBeenCalledWith(
      { businessId: 'biz-1' },
      'interviews_today',
      { count: '2' },
      { dedupeKey: 'interviews_today:biz-1:2026-12-06', data: { day: '2026-12-06' } },
    );
    // Names and times never go in the message (the lock-screen rule): only the count.
    for (const call of notifications.notifySafely.mock.calls) expect(Object.keys(call[2])).toEqual(['count']);
  });

  it('a business already told today (dedupe) is not counted again', async () => {
    const { service } = setup([{ businessId: 'biz-1', _count: { _all: 3 } }], 0);
    expect(await service.sweep()).toEqual({ businesses: 1, told: 0 });
  });

  it('no interviews today: nobody is told', async () => {
    const { service, notifications } = setup([]);
    expect(await service.sweep()).toEqual({ businesses: 0, told: 0 });
    expect(notifications.notifySafely).not.toHaveBeenCalled();
  });
});
