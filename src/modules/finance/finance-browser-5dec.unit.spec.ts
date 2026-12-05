import { NotFoundException } from '@nestjs/common';
import { FinanceRefundsService } from './finance-refunds.service';
import { FinancePayoutsService } from './finance-payouts.service';
import { FinanceBooksService } from './finance-books.service';
import { notificationLink } from '../notification/notification.constants';

/** Finance browser test fixes (5 Dec 2026): NB-01, NB-03, NB-07, NB-08, NB-12. */

const NOW = new Date('2026-12-05T09:30:00.000Z');
const policy = { financeBusinessRefundLimitPaise: 1_500_000, replacementSearchDays: 15, jobSeekerGuaranteeDays: 30, firstHireRefundDays: 15 };

function refundsService(over: { account?: Record<string, unknown> | null; payment?: Record<string, unknown> } = {}) {
  const payment = {
    id: '40b2613e-0000-4000-8000-000000000001', code: 'PAY-00010', type: 'refund', status: 'approved', amount: 49_900, jobSeekerId: 'j7', subjectType: 'job_seeker', subjectId: 'j7',
    placementId: null, businessId: null, payoutAccountId: null, refundKind: 'id_not_verified', outsideRules: false, ceoApprovalReason: null, approvedByStaffId: 'fin',
    approvedAt: new Date('2026-12-01T05:00:00Z'), sentToCeoAt: null, createdAt: new Date('2026-12-01T05:00:00Z'), jobSeeker: { id: 'j7', code: 'JS-00007', name: 'Ravi Kumar' }, placement: null, business: null,
    ...(over.payment ?? {}),
  };
  const prisma = {
    payment: {
      findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.status?.in?.includes('approved') ? [payment] : [])),
      findUnique: jest.fn().mockResolvedValue(payment),
    },
    payoutAccount: { findMany: jest.fn().mockResolvedValue(over.account ? [{ id: 'a1', ownerType: 'job_seeker', ownerId: 'j7', ...over.account }] : []) },
  };
  const service = new FinanceRefundsService(prisma as never, { current: jest.fn().mockResolvedValue(policy) } as never, { getRefundsDue: jest.fn().mockResolvedValue([]) } as never, { log: jest.fn() } as never);
  return { service, prisma, payment };
}

describe('NB-01: the "Pay the refund" bell opens the refund page', () => {
  it('links to refunds/pay-<id> (the source passes the refund reference)', () => {
    expect(notificationLink('finance', 'refund_ready_to_pay', { id: 'pay-40b2613e-0000-4000-8000-000000000001' })).toBe('/finance/refunds/pay-40b2613e-0000-4000-8000-000000000001');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const src = require('fs').readFileSync(require('path').join(__dirname, '../notification/notification-sources.service.ts'), 'utf8') as string;
    expect(src).toContain("kind: 'refund_ready_to_pay'");
    expect(src).toContain('{ id: `pay-${payment.id}` }');
  });
  it('a bare payment id (older bells) is read as pay-<id>; nonsense is "not found"', async () => {
    const { service } = refundsService();
    const spy = jest.spyOn(service, 'list');
    await service.detail('fin', '40b2613e-0000-4000-8000-000000000001', NOW).catch(() => undefined);
    expect(spy).toHaveBeenCalled();
    await expect(service.detail('fin', 'nope', NOW)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('NB-03: an approved refund with no payout details is waiting, not ready to pay', () => {
  it('marks the row, counts it apart and gives the days since approval', async () => {
    const { service } = refundsService();
    const res = await service.list('fin', {}, NOW);
    expect(res.rows[0]).toMatchObject({ state: 'to_pay', details: 'none', owner: { ownerType: 'job_seeker', ownerId: 'j7' }, approvedDaysAgo: 4 });
    expect(res.summary).toMatchObject({ withinLimitCount: 0, waitingDetailsCount: 1, waitingDetailsPaise: 49_900, toPayPaise: 0 });
  });
  it('Codex on #283: an ID-not-verified refund paid by another person (payment-only link) offers no job seeker details link', async () => {
    const { service, prisma } = refundsService({ payment: { refundPayerLinkId: 'link1' }, account: { status: 'verified', activeFrom: new Date('2026-11-01T00:00:00Z') } });
    const res = await service.list('fin', {}, NOW);
    expect(res.rows[0]).toMatchObject({ details: 'other_payer', owner: null });
    expect(res.summary).toMatchObject({ withinLimitCount: 0, waitingDetailsCount: 1 });
    expect(prisma.payoutAccount.findMany).not.toHaveBeenCalled();
  });
  it('with verified details it is ready and counted', async () => {
    const { service } = refundsService({ account: { status: 'verified', activeFrom: new Date('2026-11-01T00:00:00Z') } });
    const res = await service.list('fin', {}, NOW);
    expect(res.rows[0].details).toBe('ok');
    expect(res.summary).toMatchObject({ withinLimitCount: 1, waitingDetailsCount: 0, toPayPaise: 49_900 });
  });
});

describe('NB-12: Payouts "Job seekers" includes a job seeker refund known only by its subject', () => {
  it('filters by jobSeekerId or subjectType', async () => {
    const prisma = { payment: { findMany: jest.fn().mockResolvedValue([]), groupBy: jest.fn().mockResolvedValue([]) }, payoutAccount: { findMany: jest.fn().mockResolvedValue([]) } };
    const service = new FinancePayoutsService(prisma as never, { log: jest.fn() } as never, { current: jest.fn().mockResolvedValue({ referralTdsYearlyLimitPaise: 2_000_000, financeBusinessRefundLimitPaise: 1_500_000 }) } as never, {} as never);
    await service.list({ who: 'job_seeker' }, NOW);
    expect(JSON.stringify(prisma.payment.findMany.mock.calls[0][0].where)).toContain('"subjectType":"job_seeker"');
    await service.list({ who: 'business' }, NOW);
    expect(prisma.payment.findMany.mock.calls[1][0].where.AND).toEqual(expect.arrayContaining([{ type: 'refund', jobSeekerId: null, NOT: { subjectType: 'job_seeker' } }]));
  });
});

describe('NB-07 / NB-08: invoice numbers and PL- codes are searchable', () => {
  it('Money in searches the payment invoice and the placement code; Invoices finds a PL- code on payment invoices', async () => {
    const prisma = {
      bankCredit: { findMany: jest.fn().mockResolvedValue([]) },
      payment: { findMany: jest.fn().mockResolvedValue([]) },
      placement: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([]) },
      tdsReceivable: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new FinanceBooksService(prisma as never, { log: jest.fn() } as never);
    const range = { from: new Date('2026-12-01T00:00:00Z'), to: NOW };
    await service.moneyIn(range, { search: 'INV-00002' }, NOW);
    const creditWhere = JSON.stringify(prisma.bankCredit.findMany.mock.calls[0][0].where);
    expect(creditWhere).toContain('"invoiceCode":{"contains":"INV-00002"');
    await service.invoices(range, { search: 'PL-00002' }, NOW);
    const paymentInvoiceWhere = prisma.payment.findMany.mock.calls.map((c) => JSON.stringify(c[0].where)).find((w) => w.includes('"invoiceCode":{"not":null}'))!;
    expect(paymentInvoiceWhere).toContain('"placement":{"code":{"contains":"PL-00002"');
  });
});
