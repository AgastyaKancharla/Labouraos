import { ManagerPlanService } from './manager-plan.service';
import type { WorkCounts } from './manager-tree.service';

/** 5 Dec (Manager browser test S16): a period across months gets each month's plan for its days, added up. */
describe('ManagerPlanService.periodPlan', () => {
  const service = Object.create(ManagerPlanService.prototype) as ManagerPlanService;
  const done = { placed: 3, paid: 12, businessesSignedUp: 2, registered: 20 } as WorkCounts;
  const plan: Record<string, { placed: number | null; paid: number | null; businessesSignedUp: number | null; registered: number | null }> = {
    '11': { placed: 30, paid: 300, businessesSignedUp: null, registered: 600 },
    '12': { placed: 31, paid: 310, businessesSignedUp: 62, registered: 620 },
  };
  (service as unknown as { treeTargets: unknown }).treeTargets = jest.fn(async (_tree: unknown, m: { month: number }) => ({ targets: plan[String(m.month)], source: {} }));
  const now = new Date('2026-12-05T06:00:00Z');

  it('25 Nov – 5 Dec: 6 days of November (30) and 5 of December (31)', async () => {
    const out = await service.periodPlan({} as never, { from: new Date('2026-11-24T18:30:00.000Z'), to: new Date('2026-12-05T18:29:59.999Z') }, now, done);
    expect(out?.months).toEqual(['2026-11', '2026-12']);
    expect(out?.rows).toEqual([
      { metric: 'placed', label: 'People placed', target: 11, done: 3 },
      { metric: 'paid', label: 'Paid and ID checked', target: 110, done: 12 },
      { metric: 'businessesSignedUp', label: 'Businesses signed up', target: 10, done: 2 },
      { metric: 'registered', label: 'Job seekers registered', target: 220, done: 20 },
    ]);
  });

  it('a long custom range adds every month (no stop at 13 months)', async () => {
    const treeTargets = (service as unknown as { treeTargets: jest.Mock }).treeTargets;
    treeTargets.mockImplementation(async () => ({ targets: { placed: 10, paid: null, businessesSignedUp: null, registered: null }, source: {} }));
    // 1 Jan 2025 – 31 Mar 2026 (IST): 15 whole months.
    const out = await service.periodPlan({} as never, { from: new Date('2024-12-31T18:30:00.000Z'), to: new Date('2026-03-31T18:29:59.999Z') }, now, done);
    expect(out?.months).toHaveLength(15);
    expect(out?.rows[0]).toMatchObject({ metric: 'placed', target: 150 });
    treeTargets.mockImplementation(async (_tree: unknown, m: { month: number }) => ({ targets: plan[String(m.month)], source: {} }));
  });

  it('inside one month: nothing extra', async () => {
    expect(await service.periodPlan({} as never, { from: new Date('2026-11-30T18:30:00.000Z'), to: new Date('2026-12-05T18:29:59.999Z') }, now, done)).toBeNull();
  });
});
