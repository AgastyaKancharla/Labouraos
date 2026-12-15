import { FirstHireDailyJob } from './first-hire-daily.job';
import { PlacementService } from '../modules/placement/placement.service';

/**
 * 15 Dec 2026 (owner: the joining reward is removed). The nightly job that was called "joining reward" also
 * did the ₹499 first-hire work. Removing the reward must not stop any of it, above all the ₹499 refunds.
 */
describe('FirstHireDailyJob (was the joining reward job)', () => {
  function build() {
    const placement = {
      recordEarlierPaidOutsideFirstHires: jest.fn().mockResolvedValue(3),
      correctPaidOutsideFirstHireAmounts: jest.fn().mockResolvedValue(undefined),
      issueMissingFirstHireInvoices: jest.fn().mockResolvedValue(undefined),
      syncVacancies: jest.fn().mockResolvedValue(undefined),
      queueFirstHireRefunds: jest.fn().mockResolvedValue(2),
    };
    const calls: string[] = [];
    for (const name of Object.keys(placement) as (keyof typeof placement)[]) {
      const original = placement[name];
      placement[name] = jest.fn(async (...args: unknown[]) => {
        calls.push(name);
        return original(...args);
      }) as never;
    }
    return { job: new FirstHireDailyJob(placement as never), placement, calls };
  }

  it('process() still does all five things, in the same order, and counts refunds and recorded first hires', async () => {
    const { job, placement, calls } = build();
    const now = new Date('2026-12-20T00:45:00Z');
    const result = await job.process(now);
    expect(calls).toEqual([
      'recordEarlierPaidOutsideFirstHires',
      'correctPaidOutsideFirstHireAmounts',
      'issueMissingFirstHireInvoices',
      'syncVacancies',
      'queueFirstHireRefunds',
    ]);
    expect(placement.queueFirstHireRefunds).toHaveBeenCalledWith(now);
    expect(placement.recordEarlierPaidOutsideFirstHires).toHaveBeenCalledWith(now);
    expect(result).toEqual({ firstHireRefunds: 2, firstHiresRecorded: 3 });
  });

  it('the placement service has no joining reward methods left to call', () => {
    const proto = PlacementService.prototype as unknown as Record<string, unknown>;
    expect(proto['queueJoiningRewards']).toBeUndefined();
    expect(proto['createJoiningReward']).toBeUndefined();
    expect(typeof proto['queueFirstHireRefunds']).toBe('function');
  });
});
