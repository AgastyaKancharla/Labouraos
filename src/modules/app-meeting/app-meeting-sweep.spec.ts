import { AppMeetingService } from './app-meeting.service';

/** 26 Dec 2026: the sweep read only the 200 oldest live interviews, so later ones were never closed or moved on. */
describe('App interviews: the timed sweep', () => {
  it('goes through every live interview, past the first page', async () => {
    const rows = Array.from({ length: 450 }, (_, i) => ({ id: `m-${String(i).padStart(4, '0')}`, status: 'booked' }));
    const findMany = jest.fn(async ({ where, take }: { where: { AND: Array<{ id?: { gt: string } }> }; take: number }) => {
      const after = where.AND.map((part) => part.id?.gt).find(Boolean) ?? '';
      return rows.filter((row) => row.id > after).slice(0, take);
    });
    const service = Object.create(AppMeetingService.prototype) as { settle(where: object): Promise<number>; settleInterview: jest.Mock; prisma: unknown };
    service.prisma = { appMeeting: { findMany } };
    service.settleInterview = jest.fn(async () => true);
    expect(await service.settle({})).toBe(450);
    expect(new Set(service.settleInterview.mock.calls.map(([row]) => row.id)).size).toBe(450);
    expect(findMany).toHaveBeenCalledTimes(3);
  });
});
