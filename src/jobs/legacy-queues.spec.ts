import { JOB_CATALOG, schedulerSetKey, SHARED_JOB_QUEUE } from './job-catalog';
import { RETIRED_SCHEDULES, retiredSchedulesPresent } from './legacy-queues';

/** A retired job (the outside ID company's KYC recovery probe) must leave no schedule behind in a Key Value that kept its data. */
describe('retired job schedules', () => {
  it('the joining reward job is retired (15 Dec 2026): its schedule is removed, its other daily work lives on as firstHireDaily', () => {
    const joining = RETIRED_SCHEDULES.find((e) => e.key === 'joiningReward');
    expect(joining).toEqual({ key: 'joiningReward', jobName: 'daily-joining-reward', queues: ['joining-reward', SHARED_JOB_QUEUE], schedulerId: 'daily-joining-reward-scheduler' });
    // Not in the catalog any more, under any of its old names; the new job has its own name and scheduler.
    expect(JOB_CATALOG.some((e) => e.key === 'joiningReward' || e.jobName === 'daily-joining-reward' || e.schedulerId === 'daily-joining-reward-scheduler')).toBe(false);
    expect(JOB_CATALOG.find((e) => e.key === 'firstHireDaily')).toMatchObject({ jobName: 'daily-first-hire', schedulerId: 'daily-first-hire-scheduler', queue: SHARED_JOB_QUEUE });
    expect(JOB_CATALOG.find((e) => e.key === 'firstHireDaily')?.legacyQueue).toBeUndefined();
  });

  it('the KYC recovery probe is retired: not in the catalog, its schedule removed from its old queue and the shared one', () => {
    expect(JOB_CATALOG.some((e) => e.key === 'kycRecovery' || e.schedulerId === 'kyc-recovery-scheduler')).toBe(false);
    expect(RETIRED_SCHEDULES).toHaveLength(2);
    expect(RETIRED_SCHEDULES).toContainEqual({ key: 'kycRecovery', jobName: 'probe-id-check-recovery', queues: ['kyc-recovery', SHARED_JOB_QUEUE], schedulerId: 'kyc-recovery-scheduler' });
    // The shared worker finishes a copy of it still waiting and drops its schedule (job-queue.spec.ts).
    expect(JOB_CATALOG.some((e) => e.jobName === 'probe-id-check-recovery')).toBe(false);
  });

  it('finds only the retired schedules that are still there', async () => {
    const present = new Set([`${schedulerSetKey(SHARED_JOB_QUEUE)}|kyc-recovery-scheduler`]);
    const reader = { zscore: jest.fn(async (key: string, member: string) => (present.has(`${key}|${member}`) ? '1' : null)) };
    expect(await retiredSchedulesPresent(reader as never)).toEqual([{ key: 'kycRecovery', queue: SHARED_JOB_QUEUE, schedulerId: 'kyc-recovery-scheduler' }]);
    present.add(`${schedulerSetKey('joining-reward')}|daily-joining-reward-scheduler`);
    present.add(`${schedulerSetKey(SHARED_JOB_QUEUE)}|daily-joining-reward-scheduler`);
    expect(await retiredSchedulesPresent(reader as never)).toEqual(expect.arrayContaining([
      { key: 'joiningReward', queue: 'joining-reward', schedulerId: 'daily-joining-reward-scheduler' },
      { key: 'joiningReward', queue: SHARED_JOB_QUEUE, schedulerId: 'daily-joining-reward-scheduler' },
    ]));
    present.clear();
    expect(await retiredSchedulesPresent(reader as never)).toEqual([]);
  });
});
