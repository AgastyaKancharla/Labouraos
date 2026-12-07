import { customerClaimView, type ClaimStateInput } from './customer-claim-state';
import { CustomerWorkersService } from './customer-workers.service';
import { SEEDED_PRICING_POLICY } from '../../test-support/seeded-pricing';

/** "A worker left" status on "My staff" (owner, 7 Dec 2026): read-only, from the claim records. */
describe('customerClaimView', () => {
  const DAY = 24 * 60 * 60 * 1000;
  const REPORTED = new Date('2026-12-01T06:00:00.000Z');
  const DUE_48H = new Date(REPORTED.getTime() + 2 * DAY);
  const claim = (extra: Partial<NonNullable<ClaimStateInput['claim']>> = {}) => ({
    reportedAt: REPORTED, decision: 'accepted' as string | null, decisionDueAt: DUE_48H, searchPausedAt: null as Date | null, searchPausedSeconds: 0, ...extra,
  });
  const input = (extra: Partial<ClaimStateInput> = {}): ClaimStateInput => ({
    claim: claim(),
    openReportAt: null,
    candidateStatuses: [],
    replacement: null,
    guaranteeEndedReason: null,
    refundStatus: null,
    refundRejected: false,
    business: null,
    searchDays: 15,
    now: new Date(REPORTED.getTime() + 3 * DAY),
    ...extra,
  });

  it('nothing reported: null; an app report with no claim yet: reported', () => {
    expect(customerClaimView(input({ claim: null }))).toBeNull();
    expect(customerClaimView(input({ claim: null, openReportAt: REPORTED }))).toEqual({ state: 'reported', reportedAt: REPORTED, decisionDueAt: null, replacementDueAt: null });
  });

  it('waiting for the decision: checking, with the 48-hour decision time and the 15-day replacement date', () => {
    expect(customerClaimView(input({ claim: claim({ decision: null }), now: new Date(REPORTED.getTime() + DAY) }))).toEqual({
      state: 'checking', reportedAt: REPORTED, decisionDueAt: DUE_48H, replacementDueAt: new Date(REPORTED.getTime() + 15 * DAY),
    });
  });

  it('rejected', () => {
    expect(customerClaimView(input({ claim: claim({ decision: 'rejected' }) }))).toMatchObject({ state: 'rejected', decisionDueAt: null, replacementDueAt: null });
  });

  it('accepted, then replacing (candidate accepted or replacement selected), then replaced once he joined', () => {
    expect(customerClaimView(input())).toMatchObject({ state: 'accepted', replacementDueAt: new Date(REPORTED.getTime() + 15 * DAY) });
    expect(customerClaimView(input({ candidateStatuses: ['rejected', 'accepted'] }))?.state).toBe('replacing');
    expect(customerClaimView(input({ replacement: { status: 'awaiting_payment', joinedDate: null } }))?.state).toBe('replacing');
    expect(customerClaimView(input({ replacement: { status: 'confirmed', joinedDate: new Date() } }))?.state).toBe('replaced');
    expect(customerClaimView(input({ replacement: { status: 'active', joinedDate: null } }))?.state).toBe('replaced');
  });

  it('no replacement by day 15: refund_due; a raised refund: refund_due; a paid one: refunded', () => {
    const day15 = new Date(REPORTED.getTime() + 15 * DAY);
    expect(customerClaimView(input({ now: new Date(day15.getTime() - 1) }))?.state).toBe('accepted');
    expect(customerClaimView(input({ now: day15 }))).toMatchObject({ state: 'refund_due', replacementDueAt: day15 });
    expect(customerClaimView(input({ refundStatus: 'approved' }))?.state).toBe('refund_due');
    expect(customerClaimView(input({ refundStatus: 'succeeded' }))).toMatchObject({ state: 'refunded', replacementDueAt: null });
  });

  it('guarantee ended with no refund, or the refund decided not owed: ended', () => {
    expect(customerClaimView(input({ guaranteeEndedReason: 'two_rejections', now: new Date(REPORTED.getTime() + 20 * DAY) }))?.state).toBe('ended');
    expect(customerClaimView(input({ refundRejected: true, now: new Date(REPORTED.getTime() + 20 * DAY) }))?.state).toBe('ended');
  });

  it('M10: the 15 days pause while the business is suspended and the date moves with the pause', () => {
    const pausedAt = new Date(REPORTED.getTime() + 5 * DAY);
    const business = { suspendedAt: pausedAt, suspendedUntil: null };
    const view = customerClaimView(input({ claim: claim({ searchPausedAt: pausedAt }), business, now: new Date(REPORTED.getTime() + 20 * DAY) }));
    expect(view?.state).toBe('accepted');
    // 15 days + the 15 days paused so far.
    expect(view?.replacementDueAt).toEqual(new Date(REPORTED.getTime() + 30 * DAY));
    // Earlier pauses already folded in count too.
    const folded = customerClaimView(input({ claim: claim({ searchPausedSeconds: 2 * 24 * 60 * 60 }), now: new Date(REPORTED.getTime() + 16 * DAY) }));
    expect(folded).toMatchObject({ state: 'accepted', replacementDueAt: new Date(REPORTED.getTime() + 17 * DAY) });
  });

  it('M3: a refund already due before the suspension began stays due', () => {
    const pausedAt = new Date(REPORTED.getTime() + 16 * DAY);
    const view = customerClaimView(input({ claim: claim({ searchPausedAt: pausedAt }), business: { suspendedAt: pausedAt, suspendedUntil: null }, now: new Date(REPORTED.getTime() + 18 * DAY) }));
    expect(view).toMatchObject({ state: 'refund_due', replacementDueAt: new Date(REPORTED.getTime() + 15 * DAY) });
  });
});

describe('My staff: claim on each placement', () => {
  const NOW = new Date('2026-12-07T06:00:00.000Z');
  const owner = { id: 'prof-1', accountId: 'acc-1', kind: 'business', role: 'owner', jobSeekerId: null, businessId: 'biz-1', branchId: null, referralId: null };
  const row = (extra: Record<string, unknown>) => ({
    id: 'pl-1', code: 'PL-00012', status: 'dropped_out', joinedDate: new Date('2026-11-20T00:00:00.000Z'), joiningDate: null, rootPlacementId: null,
    replacementNumber: 0, firstHirePlan: 'guarantee', agreedSalary: 1_500_000, guaranteeEndedReason: null,
    vacancy: { code: 'VC-00018', tradeSkill: 'Cook', branchId: null }, jobSeeker: { name: 'Ravi Kumar' }, replacementClaims: [], replacementCandidates: [],
    ...extra,
  });

  it('reads the claim, the next placement in the chain and refunds; a placement with nothing reported has claim null', async () => {
    const reportedAt = new Date('2026-12-03T06:00:00.000Z');
    const rows = [
      row({ id: 'pl-1', replacementClaims: [{ code: 'CL-1', workerLeftOn: reportedAt, reportedAt, decision: 'accepted', decisionReason: null, rejectionCode: null, decidedByStaffId: 's', overruledByStaffId: null, decisionDueAt: new Date('2026-12-05T06:00:00.000Z'), searchPausedAt: null, searchPausedSeconds: 0 }] }),
      row({ id: 'pl-2', code: 'PL-00013', status: 'active' }),
      row({ id: 'pl-3', code: 'PL-00014', status: 'active' }),
    ];
    const prisma = {
      placement: {
        findMany: jest.fn()
          .mockResolvedValueOnce(rows)
          .mockResolvedValueOnce([{ id: 'pl-9', rootPlacementId: 'pl-1', replacementNumber: 1, status: 'confirmed', joinedDate: null, guaranteeEndedReason: null }]),
        findUnique: jest.fn().mockResolvedValue(null),
        findFirst: jest.fn().mockResolvedValue(null),
        count: jest.fn().mockResolvedValue(0),
      },
      customerWorkerLeftReport: { findMany: jest.fn().mockResolvedValue([{ placementId: 'pl-3', createdAt: NOW, claimId: null }]) },
      payment: { findMany: jest.fn().mockResolvedValue([]) },
      refundRejection: { findMany: jest.fn().mockResolvedValue([]) },
      business: { findUnique: jest.fn().mockResolvedValue({ suspendedAt: null, suspendedUntil: null }) },
    };
    const service = new CustomerWorkersService(prisma as never, { now: () => NOW } as never, {} as never, { current: jest.fn().mockResolvedValue(SEEDED_PRICING_POLICY) } as never);
    const staff = await service.staff(owner as never);
    expect(staff.find((s) => s.placementId === 'pl-1')?.claim).toMatchObject({ state: 'replacing', reportedAt, decisionDueAt: null });
    expect(staff.find((s) => s.placementId === 'pl-2')?.claim).toBeNull();
    expect(staff.find((s) => s.placementId === 'pl-3')?.claim).toMatchObject({ state: 'reported', reportedAt: NOW });
    // Only this business's chain and refunds are read.
    expect(prisma.placement.findMany.mock.calls[1][0].where).toMatchObject({ businessId: 'biz-1', OR: [{ rootPlacementId: { in: ['pl-1'] } }, { id: { in: ['pl-1'] } }] });
    expect(prisma.payment.findMany.mock.calls[0][0].where).toMatchObject({ type: 'refund', placementId: { in: ['pl-1'] } });
  });
});
