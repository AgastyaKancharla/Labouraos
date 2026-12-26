import { ConflictException } from '@nestjs/common';
import { PayoutAccountService } from './payout-account.service';

process.env.PAYOUT_ACCOUNT_KEY = process.env.PAYOUT_ACCOUNT_KEY || 'payout_account_secret_key_32_characters_long_minimum!';

type Row = {
  id: string;
  code: string;
  ownerType: string;
  ownerId: string;
  method: string;
  maskedValue: string;
  status: string;
  activeFrom: Date;
  createdAt: Date;
  replacedAccountId: string | null;
  replacedAccountStatus: string | null;
  changeCancelledAt: Date | null;
};

/** A tiny in-memory PayoutAccount table: enough of Prisma's where for these queries. */
function store(rows: Row[]) {
  const matches = (row: Row, where: Record<string, unknown>): boolean =>
    Object.entries(where).every(([key, cond]) => {
      const value = (row as Record<string, unknown>)[key];
      if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
        const c = cond as { not?: unknown; gt?: Date };
        if ('not' in c) return value !== c.not;
        if (c.gt) return value instanceof Date && value.getTime() > c.gt.getTime();
        return false;
      }
      return value === cond;
    });
  const payoutAccount = {
    findFirst: jest.fn(async ({ where }: { where: Record<string, unknown> }) =>
      rows.filter((r) => matches(r, where)).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())[0] ?? null),
    findUniqueOrThrow: jest.fn(async ({ where }: { where: { id: string } }) => {
      const row = rows.find((r) => r.id === where.id);
      if (!row) throw new Error('not found');
      return row;
    }),
    updateMany: jest.fn(async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
      const hit = rows.filter((r) => matches(r, where));
      hit.forEach((r) => Object.assign(r, data));
      return { count: hit.length };
    }),
  };
  const prisma = { payoutAccount, $transaction: jest.fn(async (fn: (tx: unknown) => unknown) => fn({ payoutAccount })) };
  return prisma;
}

/**
 * Partner test (21 Dec 2026): someone holding his unlocked phone changed his UPI ID. During the 48-hour
 * wait he cancels the change in the app, and the details it replaced come back exactly as they were.
 */
describe('PayoutAccountService: cancelling a change during the 48-hour wait', () => {
  const NOW = new Date('2026-12-21T10:00:00.000Z');
  const LATER = new Date('2026-12-23T10:00:00.000Z');

  function setup(over: Partial<Row> = {}, oldOver: Partial<Row> = {}) {
    const old: Row = {
      id: 'pa-old', code: 'PA-00001', ownerType: 'referral', ownerId: 'rf-1', method: 'upi', maskedValue: 'pr••@okaxis', status: 'superseded',
      activeFrom: new Date('2026-11-01T00:00:00.000Z'), createdAt: new Date('2026-11-01T00:00:00.000Z'), replacedAccountId: null, replacedAccountStatus: null, changeCancelledAt: null, ...oldOver,
    };
    const fresh: Row = {
      id: 'pa-new', code: 'PA-00002', ownerType: 'referral', ownerId: 'rf-1', method: 'upi', maskedValue: 'th••@ybl', status: 'pending_validation',
      activeFrom: LATER, createdAt: NOW, replacedAccountId: 'pa-old', replacedAccountStatus: 'verified', changeCancelledAt: null, ...over,
    };
    const rows = [old, fresh];
    const prisma = store(rows);
    const audit = { log: jest.fn(async () => undefined) };
    const service = new PayoutAccountService(prisma as never, {} as never, {} as never, {} as never, audit as never, {} as never, {} as never, {} as never);
    return { service, rows, old, fresh, audit };
  }

  it('the waiting change stops and the old, checked UPI ID comes back as verified; audited with codes only', async () => {
    const { service, old, fresh, audit } = setup();
    expect(await service.pendingChange('referral', 'rf-1', NOW)).toMatchObject({ id: 'pa-new' });
    const out = await service.cancelPendingChange('referral', 'rf-1', 'customer:acc-1', NOW);
    expect(out).toEqual({ cancelled: true, payoutDetails: { type: 'upi', masked: 'pr••@okaxis' }, activeFrom: old.activeFrom });
    expect(fresh).toMatchObject({ status: 'superseded', changeCancelledAt: NOW });
    expect(old.status).toBe('verified');
    // The old details keep their own date: no new 48-hour wait.
    expect(old.activeFrom).toEqual(new Date('2026-11-01T00:00:00.000Z'));
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({
      action: 'payout_account_change_cancelled', entityCode: 'PA-00002',
      after: { status: 'superseded', restoredAccountCode: 'PA-00001', restoredStatus: 'verified', cancelledBy: 'customer:acc-1' },
    }));
    expect(JSON.stringify(audit.log.mock.calls)).not.toMatch(/okaxis|ybl/);
    // Nothing is waiting any more: a second cancel is refused.
    expect(await service.pendingChange('referral', 'rf-1', NOW)).toBeNull();
    await expect(service.cancelPendingChange('referral', 'rf-1', 'customer:acc-1', NOW)).rejects.toBeInstanceOf(ConflictException);
  });

  it('old details that were flagged or still in their own wait come back flagged / with that wait', async () => {
    const flagged = setup({ replacedAccountStatus: 'flagged' });
    await flagged.service.cancelPendingChange('referral', 'rf-1', 'customer:acc-1', NOW);
    expect(flagged.old.status).toBe('flagged');
    const waiting = setup({}, { activeFrom: new Date('2026-12-22T00:00:00.000Z') });
    const out = await waiting.service.cancelPendingChange('referral', 'rf-1', 'customer:acc-1', NOW);
    expect(out.activeFrom).toEqual(new Date('2026-12-22T00:00:00.000Z'));
  });

  it('nothing to cancel: once the 48 hours are over, for a change made before 21 Dec (no replaced details), or another owner', async () => {
    const over = setup({ activeFrom: new Date('2026-12-21T09:00:00.000Z') });
    await expect(over.service.cancelPendingChange('referral', 'rf-1', 'customer:acc-1', NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(over.fresh.status).toBe('pending_validation');
    const before = setup({ replacedAccountId: null, replacedAccountStatus: null });
    await expect(before.service.cancelPendingChange('referral', 'rf-1', 'customer:acc-1', NOW)).rejects.toBeInstanceOf(ConflictException);
    const other = setup();
    await expect(other.service.cancelPendingChange('referral', 'rf-2', 'customer:acc-1', NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(other.fresh.status).toBe('pending_validation');
  });

  it('the replaced details were changed meanwhile (not superseded any more): refused, nothing changes', async () => {
    const { service, fresh, old } = setup({}, { status: 'verified' });
    await expect(service.cancelPendingChange('referral', 'rf-1', 'customer:acc-1', NOW)).rejects.toBeInstanceOf(ConflictException);
    expect(fresh.status).toBe('pending_validation');
    expect(old.status).toBe('verified');
  });
});
