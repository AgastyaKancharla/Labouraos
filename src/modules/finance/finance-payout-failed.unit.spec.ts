import { FinancePayoutsService } from './finance-payouts.service';

/**
 * Partner test (21 Dec 2026): a payout the bank refused used to vanish from the partner's app with
 * no message. Marking it failed now tells the partner once (inbox + push), marking it again sends
 * nothing more, and a retry that fails again is a new failure that is told again.
 */
describe('FN-Payouts: a failed referral payout tells the partner', () => {
  function build(type = 'referral_payout') {
    const row = { id: 'pay-1', code: 'PAY-1', type, status: 'approved', amount: 15_000, bankUtr: null as string | null, payoutFailureReason: null as string | null, payoutFailedAt: null as Date | null };
    const prisma = {
      payment: {
        findUnique: jest.fn(async () => ({ ...row })),
        findUniqueOrThrow: jest.fn(async () => ({ ...row })),
        updateMany: jest.fn(async ({ where, data }: { where: { status: string }; data: Record<string, unknown> }) => {
          if (row.status !== where.status) return { count: 0 };
          Object.assign(row, data);
          return { count: 1 };
        }),
      },
      staff: { findUnique: jest.fn(async () => ({ role: 'finance' })) },
    };
    const hooks = { payoutFailed: jest.fn(async () => undefined) };
    const audit = { log: jest.fn(async () => undefined) };
    const service = new FinancePayoutsService(prisma as never, audit as never, {} as never, {} as never, undefined, hooks as never);
    return { service, hooks, row };
  }

  it('marking it failed twice sends one message; the second call is refused and changes nothing', async () => {
    const { service, hooks, row } = build();
    await service.markFailed('pay-1', 'Account closed', 'fin-1', new Date('2026-12-21T06:00:00Z'));
    expect(row.status).toBe('failed');
    expect(hooks.payoutFailed).toHaveBeenCalledTimes(1);
    expect(hooks.payoutFailed).toHaveBeenCalledWith('pay-1');
    await expect(service.markFailed('pay-1', 'Account closed', 'fin-1')).rejects.toThrow(/Only a payout being paid can fail/);
    expect(hooks.payoutFailed).toHaveBeenCalledTimes(1);
  });

  it('a retry puts the same payout back to approved (one row, never counted twice); failing again tells him again', async () => {
    const { service, hooks, row } = build();
    await service.markFailed('pay-1', 'Name mismatch', 'fin-1', new Date('2026-12-21T06:00:00Z'));
    await service.retry('pay-1', 'fin-1');
    expect(row.status).toBe('approved');
    await service.markFailed('pay-1', 'Account closed', 'fin-1', new Date('2026-12-22T06:00:00Z'));
    expect(hooks.payoutFailed).toHaveBeenCalledTimes(2);
  });

  it('a refund that fails sends no partner message', async () => {
    const { service, hooks } = build('refund');
    await service.markFailed('pay-1', 'Account closed', 'fin-1');
    expect(hooks.payoutFailed).not.toHaveBeenCalled();
  });
});
