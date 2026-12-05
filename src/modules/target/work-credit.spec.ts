import { closedPlacements, creditOwner, creditedTo, paidAndIdCheckedBy, placedBy, registeredBy, sumOf } from './work-credit';
import { cameToWork, weekShare } from '../screens-manager/manager-plan.service';

/**
 * 5 Dec 2026: one definition of "paid and ID checked" and "people placed" for agent targets,
 * the Team Lead and the Manager — a team's total is the sum of its agents.
 */
describe('work-credit', () => {
  const from = new Date('2026-12-01T00:00:00Z');
  const to = new Date('2026-12-31T23:59:59Z');

  it('a job seeker counts for the agent he is assigned to, else the one who registered him; an app sign-up for nobody', () => {
    expect(creditOwner({ registeredByStaffId: 'a', assignedStaffId: null })).toBe('a');
    expect(creditOwner({ registeredByStaffId: 'a', assignedStaffId: 'b' })).toBe('b');
    expect(creditOwner({ registeredByStaffId: null, assignedStaffId: 'b' })).toBeNull();
    expect(creditedTo(['a'])).toEqual({
      OR: [
        { registeredByStaffId: { not: null }, assignedStaffId: { in: ['a'] } },
        { registeredByStaffId: { in: ['a'] }, assignedStaffId: null },
      ],
    });
  });

  function prismaWith(seekers: Array<{ id?: string; registeredByStaffId: string | null; assignedStaffId: string | null; paymentReceivedAt?: Date }>, trackers: Array<{ subjectId: string; assignedAt: Date; assignedStaffId: string }> = [], placements: unknown[] = []) {
    return {
      jobSeeker: {
        findMany: jest.fn(async (args: { where: { id?: unknown } }) =>
          // The assisted query asks by id; the credited query asks without.
          args.where.id ? seekers.filter((s) => s.id && s.registeredByStaffId === null) : seekers.filter((s) => s.registeredByStaffId !== null),
        ),
      },
      signupTracker: { findMany: jest.fn(async () => trackers) },
      staff: { findMany: jest.fn(async (args: { where: { id: { in: string[] } } }) => args.where.id.in.map((id) => ({ id }))) },
      placement: { findMany: jest.fn(async () => placements) },
    };
  }

  it('paid and ID checked: one count per job seeker, for its owner, plus assisted app sign-ups; the team total is the sum', async () => {
    const prisma = prismaWith(
      [
        { registeredByStaffId: 'a', assignedStaffId: null },
        { registeredByStaffId: 'a', assignedStaffId: 'b' },
        { registeredByStaffId: 'b', assignedStaffId: null },
        { id: 'app1', registeredByStaffId: null, assignedStaffId: null, paymentReceivedAt: new Date('2026-12-05T10:00:00Z') },
      ],
      [{ subjectId: 'app1', assignedAt: new Date('2026-12-05T09:00:00Z'), assignedStaffId: 'a' }],
    );
    const by = await paidAndIdCheckedBy(prisma as never, ['a', 'b'], from, to);
    expect(Object.fromEntries(by)).toEqual({ a: 2, b: 2 });
    expect(sumOf(by)).toBe(4);
    const where = ((prisma.jobSeeker.findMany.mock.calls as unknown as unknown[][])[0][0] as { where: { AND: unknown[] } }).where;
    expect(where.AND[1]).toEqual({ paymentReceivedAt: { not: null }, guaranteeStartsAt: { not: null, gte: from, lte: to } });
  });

  it('an assisted sign-up paid before it was given to the agent credits nobody', async () => {
    const prisma = prismaWith(
      [{ id: 'app1', registeredByStaffId: null, assignedStaffId: null, paymentReceivedAt: new Date('2026-12-05T08:00:00Z') }],
      [{ subjectId: 'app1', assignedAt: new Date('2026-12-05T09:00:00Z'), assignedStaffId: 'a' }],
    );
    expect(sumOf(await paidAndIdCheckedBy(prisma as never, ['a'], from, to))).toBe(0);
  });

  it('registered: by owner, app sign-ups not counted', async () => {
    const prisma = prismaWith([
      { registeredByStaffId: 'a', assignedStaffId: 'b' },
      { registeredByStaffId: 'a', assignedStaffId: null },
    ]);
    expect(Object.fromEntries(await registeredBy(prisma as never, ['a', 'b'], from, to))).toEqual({ a: 1, b: 1 });
  });

  it('people placed: joined AND fee paid, on the later date, once, for who closed it; a ₹0 (₹499-covered) request counts', async () => {
    const placements = [
      // Joined 10 Dec, ₹0 covered request paid 8 Dec: closed 10 Dec.
      { id: 'p1', code: 'PL-1', createdByStaffId: 'ca', joinedDate: new Date('2026-12-10T00:00:00Z'), payments: [{ createdAt: new Date('2026-12-08T00:00:00Z') }] },
      // Paid in November, joined 2 Dec: closed 2 Dec.
      { id: 'p2', code: 'PL-2', createdByStaffId: 'fa', joinedDate: new Date('2026-12-02T00:00:00Z'), payments: [{ createdAt: new Date('2026-11-25T00:00:00Z') }] },
      // Joined in November, paid 1 Jan: closes next month.
      { id: 'p3', code: 'PL-3', createdByStaffId: 'fa', joinedDate: new Date('2026-11-20T00:00:00Z'), payments: [{ createdAt: new Date('2027-01-01T00:00:00Z') }] },
      // No paid request yet.
      { id: 'p4', code: 'PL-4', createdByStaffId: 'fa', joinedDate: new Date('2026-12-03T00:00:00Z'), payments: [] },
    ];
    const prisma = prismaWith([], [], placements);
    expect((await closedPlacements(prisma as never, ['ca', 'fa'], from, to)).map((p) => p.code)).toEqual(['PL-1', 'PL-2']);
    expect(Object.fromEntries(await placedBy(prisma as never, ['ca', 'fa'], from, to))).toEqual({ ca: 1, fa: 1 });
    const where = ((prisma.placement.findMany.mock.calls as unknown as unknown[][])[0][0] as { where: { payments: { some: { type: string; status: { in: string[] } } } } }).where;
    expect(where.payments.some).toMatchObject({ type: 'placement_fee', status: { in: ['completed', 'succeeded'] } });
  });

  it('nobody asked: no query', async () => {
    const prisma = prismaWith([]);
    expect((await paidAndIdCheckedBy(prisma as never, [], from, to)).size).toBe(0);
    expect(await closedPlacements(prisma as never, [], from, to)).toEqual([]);
    expect(prisma.jobSeeker.findMany).not.toHaveBeenCalled();
  });
});

describe('Manager plan helpers (5 Dec)', () => {
  it('a weekly share of a small monthly target is at least 1, never a 0 that reads "Reached"', () => {
    expect(weekShare(2, 7, 31)).toBe(1);
    expect(weekShare(31, 7, 31)).toBe(7);
    expect(weekShare(0, 7, 31)).toBe(0);
    expect(weekShare(null, 7, 31)).toBeNull();
  });

  it('"At work" is signed in today, also when logged out since; not on leave or not signed in', () => {
    expect(cameToWork('available')).toBe(true);
    expect(cameToWork('logged_out')).toBe(true);
    expect(cameToWork('not_logged_in')).toBe(false);
    expect(cameToWork('on_leave')).toBe(false);
    expect(cameToWork(undefined)).toBe(false);
  });
});

describe('Manager weekly report weeks (5 Dec, browser test B2)', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { mondayWeeks } = require('../screens-manager/manager-plan.service') as typeof import('../screens-manager/manager-plan.service');
  it('are Monday to Sunday in India, the last one this week so far', () => {
    // Sat 5 Dec 2026, 10:00 IST.
    const now = new Date('2026-12-05T04:30:00Z');
    const weeks = mondayWeeks(new Date('2026-11-20T00:00:00Z'), now);
    expect(weeks.map((w) => w.start)).toEqual(['2026-11-16', '2026-11-23', '2026-11-30']);
    expect(weeks[1].from.toISOString()).toBe('2026-11-22T18:30:00.000Z');
    expect(weeks[1].to.toISOString()).toBe('2026-11-29T18:29:59.999Z');
    expect(weeks[2].to.toISOString()).toBe(now.toISOString());
  });
});
