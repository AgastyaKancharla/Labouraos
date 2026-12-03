import { CeoMoneyService, receivedGstPaise, summariseReceived } from '../ceo-portal/ceo-money.service';
import { MoneyUnderGuaranteeService } from '../growth/money-under-guarantee.service';
import { ExpenseService } from './expense.service';
import { FinanceTaxService } from './finance-tax.service';
import { refundWhy } from './finance-refunds.service';
import { monthMoneyOutPaise } from './month-end.service';

/**
 * Money totals audit (4 Dec 2026, docs/audits/money-totals-2026-12-04.md): each money fact is
 * counted once, in the right place, and shows the same number on the CEO and Finance screens
 * and in the downloads.
 */

const NOV = { from: new Date('2026-10-31T18:30:00.000Z'), to: new Date('2026-11-30T18:29:59.999Z') };

/** A ₹499 first hire, its ₹0 covered selection, then the guarantee added (GST on, 18%), and a second hire. */
const firstHireMonth = () => [
  { id: 'p1', code: 'PAY-1', type: 'first_hire_fee', amount: 49900, confirmedAt: new Date('2026-11-02T06:00:00Z'), paidAt: null, bankUtr: 'U1', method: 'upi_direct', jobSeeker: null, business: { name: 'Shop' }, placement: null, tdsReceivable: null },
  // The ₹499 plan's ₹0 request; the placement now shows the full fee and GST because the guarantee was added later.
  { id: 'p2', code: 'PAY-2', type: 'placement_fee', amount: 0, confirmedAt: new Date('2026-11-05T06:00:00Z'), paidAt: null, bankUtr: null, method: 'upi_direct', jobSeeker: null, business: { name: 'Shop' }, placement: { code: 'PL-1', invoiceCode: 'INV-1', placementFee: 300000, gstAmount: 54000, firstHirePlan: 'guarantee', business: { name: 'Shop' } }, tdsReceivable: null },
  // ₹3,000 fee + ₹540 GST − ₹499.
  { id: 'p3', code: 'PAY-3', type: 'guarantee_upgrade', amount: 304100, confirmedAt: new Date('2026-11-20T06:00:00Z'), paidAt: null, bankUtr: 'U3', method: 'upi_direct', jobSeeker: null, business: { name: 'Shop' }, placement: { code: 'PL-1', invoiceCode: 'INV-1', placementFee: 300000, gstAmount: 54000, firstHirePlan: 'guarantee', business: { name: 'Shop' } }, tdsReceivable: null },
  { id: 'p4', code: 'PAY-4', type: 'placement_fee', amount: 354000, confirmedAt: new Date('2026-11-25T06:00:00Z'), paidAt: null, bankUtr: 'U4', method: 'upi_direct', jobSeeker: null, business: { name: 'Shop' }, placement: { code: 'PL-2', invoiceCode: 'INV-2', placementFee: 300000, gstAmount: 54000, firstHirePlan: null, business: { name: 'Shop' } }, tdsReceivable: null },
  { id: 'p5', code: 'PAY-5', type: 'activation', amount: 49900, confirmedAt: new Date('2026-11-26T06:00:00Z'), paidAt: null, bankUtr: 'U5', method: 'upi_direct', jobSeeker: { code: 'JS-1', name: 'Ravi' }, business: null, placement: null, tdsReceivable: null },
];

describe('money totals audit: one GST rule for received money', () => {
  it('puts a first hire\'s GST on the payment that carried it, never on the ₹0 covered selection or a ₹499', () => {
    const rows = firstHireMonth();
    expect(rows.map((p) => receivedGstPaise(p))).toEqual([0, 0, 54000, 54000, 0]);
    // The totals and the per-payment rule agree, and the ₹499 is counted once (not again with the guarantee).
    const totals = summariseReceived(rows, []);
    expect(totals.gstPaise).toBe(108000);
    expect(totals.placementFeePaise).toBe(300000 + 300000);
    expect(totals.activationPaise).toBe(49900);
    expect(totals.receivedInclGstPaise).toBe(49900 + 0 + 304100 + 354000 + 49900);
  });

  it('a starter that never took the guarantee carries no GST anywhere', () => {
    const starter = { type: 'placement_fee', amount: 0, placement: { placementFee: 49900, gstAmount: 0, firstHirePlan: 'starter' } };
    expect(receivedGstPaise(starter)).toBe(0);
    expect(receivedGstPaise({ type: 'first_hire_fee', amount: 49900, placement: null })).toBe(0);
    expect(receivedGstPaise({ type: 'activation', amount: 49900, placement: null })).toBe(0);
    expect(receivedGstPaise({ type: 'replacement_upgrade', amount: 118000, placement: { placementFee: 100000, gstAmount: 18000 } })).toBe(18000);
  });
});

describe('money totals audit: the books download (books.csv)', () => {
  it('prints the same GST per line as the money totals: the guarantee line carries it, the ₹0 line does not', async () => {
    const received = firstHireMonth();
    const prisma = {
      payment: {
        findMany: jest.fn((args: { where: { type: { in: string[] } | string } }) => {
          const types = typeof args.where.type === 'string' ? [args.where.type] : args.where.type.in;
          return Promise.resolve(types.includes('activation') ? received : []);
        }),
      },
      expense: { findMany: jest.fn().mockResolvedValue([]) },
      payrollLine: { findMany: jest.fn().mockResolvedValue([]) },
      bankCredit: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
      business: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new FinanceTaxService(prisma as never, { current: jest.fn() } as never);
    const { csv } = await service.booksCsv('2026-11');
    const lines = csv.trim().split('\n').slice(1).map((l) => l.split(','));
    const gstByWhat = lines.map((cells) => [cells[2], cells[5], cells[6]]);
    expect(gstByWhat).toEqual([
      ['First hire ₹499 (business)', '499.00', '0.00'],
      ['Placement fee', '0.00', '0.00'],
      ['First hire · guarantee added', '3041.00', '540.00'],
      ['Placement fee', '3540.00', '540.00'],
      ['Registration fee', '499.00', '0.00'],
    ]);
    // Asked for the placement's plan, so the rule can tell a ₹499 first hire from a guarantee.
    const select = (prisma.payment.findMany.mock.calls[0][0] as unknown as { select: { placement: { select: Record<string, boolean> } } }).select;
    expect(select.placement.select.firstHirePlan).toBe(true);
    const gstTotal = lines.reduce((sum, cells) => sum + Math.round(Number(cells[6]) * 100), 0);
    expect(gstTotal).toBe(summariseReceived(received, []).gstPaise);
  });
});

describe('money totals audit: C-Payments-GST says what FN-Tax says', () => {
  const build = () => {
    const placements = [
      { id: 'pl1', code: 'PL-1', invoiceCode: 'INV-1', placementFee: 300000, gstAmount: 54000, paidAt: new Date('2026-11-05T06:00:00Z'), business: { id: 'b1', code: 'BZ-1', name: 'Shop', gstNumber: null, billingEmail: null }, payments: [{ status: 'succeeded' }] },
      { id: 'pl2', code: 'PL-2', invoiceCode: 'INV-2', placementFee: 200000, gstAmount: 36000, paidAt: new Date('2026-11-06T06:00:00Z'), business: { id: 'b1', code: 'BZ-1', name: 'Shop', gstNumber: null, billingEmail: null }, payments: [] },
    ];
    const prisma = {
      placement: {
        count: jest.fn().mockResolvedValue(2),
        findMany: jest.fn((args: { select?: unknown }) => Promise.resolve(args.select ? placements.map((p) => ({ gstAmount: p.gstAmount })) : placements)),
      },
      payment: {
        findMany: jest.fn((args: { where: { type: string } }) =>
          Promise.resolve(
            args.where.type === 'refund'
              ? [{ amount: 300000, refundParts: null, placement: { placementFee: 300000, gstAmount: 54000 } }]
              : args.where.type === 'bypass_charge'
                ? [{ id: 'bp1' }]
                : [],
          ),
        ),
      },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([{ gstPaise: 20250 }]) },
    };
    return { prisma, service: new CeoMoneyService(prisma as never, { current: jest.fn() } as never) };
  };

  it('a business refund does not take its GST off what is owed (owner, 11 Nov) and paid no-bypass charges add theirs', async () => {
    const { service, prisma } = build();
    const out = await service.gst(NOV, { page: 1, pageSize: 25, skip: 0 });
    // The rows' GST is the collected figure.
    expect(out.summary.collectedPaise).toBe(out.rows.reduce((sum, r) => sum + r.gstPaise, 0));
    expect(out.summary.collectedPaise).toBe(90000);
    expect(out.summary.bypassGstPaise).toBe(20250);
    expect(out.summary.bypassInvoices).toBe(1);
    // FN-Tax payablePaise = placement GST + bypass GST, never less the refunded fee's GST.
    expect(out.summary.toPayPaise).toBe(90000 + 20250);
    expect(out.summary.creditNotes).toBe(1);
    expect(out.summary.refundedFeePaise).toBe(300000);
    // Only charges that stand count (as FN-Tax and the money totals).
    expect(prisma.bypassCharge.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: { paymentId: { in: ['bp1'] }, status: { not: 'cancelled' } } }));
  });
});

describe('money totals audit: the P&L uses the money totals rule', () => {
  it('profit revenue equals the CEO money totals for the same payments and refunds', async () => {
    const received = firstHireMonth().map((p) => ({ id: p.id, type: p.type, amount: p.amount, placement: p.placement ? { placementFee: p.placement.placementFee, gstAmount: p.placement.gstAmount, firstHirePlan: p.placement.firstHirePlan } : null }));
    received.push({ id: 'bp1', type: 'bypass_charge', amount: 132750, placement: null });
    const refunds = [{ amount: 49900 }];
    const prisma = {
      payment: {
        findMany: jest.fn((args: { where: { type: string | { in: string[] } } }) => {
          if (args.where.type === 'refund') return Promise.resolve(refunds);
          if (typeof args.where.type === 'object' && args.where.type.in.includes('referral_payout')) return Promise.resolve([]);
          return Promise.resolve(received);
        }),
      },
      expense: { findMany: jest.fn().mockResolvedValue([]) },
      expenseBudget: { findMany: jest.fn().mockResolvedValue([]) },
      placement: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([{ paymentId: 'bp1', status: 'raised', feePaise: 112500, penaltyPaise: 0, gstPaise: 20250 }]) },
    };
    const pricing = { current: jest.fn().mockResolvedValue({ financeExpenseLimitPaise: 0 }) };
    const service = new ExpenseService(prisma as never, {} as never, {} as never, pricing as never, {} as never);
    const profit = await service.profit(NOV);
    const totals = summariseReceived(
      received.map((p) => ({ ...p, bypass: p.type === 'bypass_charge' ? { taxablePaise: 112500, gstPaise: 20250 } : null })),
      refunds,
    );
    expect(profit.revenue).toMatchObject({
      activationPaise: totals.activationPaise,
      placementFeePaise: totals.placementFeePaise,
      placementCount: totals.placementCount,
      bypassChargePaise: totals.bypassChargePaise,
      bypassChargeCount: totals.bypassChargeCount,
      refundsPaise: totals.refundsPaidPaise,
      refundsCount: 1,
      netRevenuePaise: totals.netPaise,
      gstCollectedPaise: totals.gstPaise,
    });
  });
});

describe('money totals audit: month-end money out', () => {
  it('counts what left the bank, not an expense only approved or a credit set aside', () => {
    expect(
      monthMoneyOutPaise([
        { type: 'refund', what: 'Refund paid', amountPaise: 49900 },
        { type: 'payout', what: 'Referral payout sent', amountPaise: 15000 },
        { type: 'expense', what: 'Expense paid', amountPaise: 100000 },
        { type: 'expense', what: 'Expense approved', amountPaise: 700000 },
        { type: 'salary', what: 'Salary paid · October 2026', amountPaise: 2600000 },
        { type: 'return', what: 'Unclaimed money returned', amountPaise: 20000 },
        { type: 'set_aside', what: "Credit set aside (not Laboura's money)", amountPaise: 999900 },
      ]),
    ).toBe(49900 + 15000 + 100000 + 2600000 + 20000);
  });
});

describe('money totals audit: money still under guarantee', () => {
  it('counts a ₹499 first hire\'s guarantee payment with its placement (a 100% refund returns it)', async () => {
    const joined = new Date('2026-11-10T06:00:00Z');
    const now = new Date('2026-11-25T06:00:00Z');
    const prisma = {
      payment: {
        findMany: jest.fn((args: { where: { type: string | { in: string[] } } }) => {
          if (args.where.type === 'activation') return Promise.resolve([]);
          if (typeof args.where.type === 'object') {
            expect(args.where.type.in).toEqual(expect.arrayContaining(['placement_fee', 'replacement_upgrade', 'guarantee_upgrade']));
            return Promise.resolve([
              { code: 'PAY-2', amount: 0, confirmedAt: joined, paidAt: null, createdAt: joined, placementId: 'pl1', placement: { id: 'pl1', code: 'PL-1', rootPlacementId: 'pl1' } },
              { code: 'PAY-3', amount: 304100, confirmedAt: now, paidAt: null, createdAt: now, placementId: 'pl1', placement: { id: 'pl1', code: 'PL-1', rootPlacementId: 'pl1' } },
            ]);
          }
          return Promise.resolve([]);
        }),
      },
      placement: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'pl1', code: 'PL-1', status: 'active', placementFee: 300000, joinedDate: joined, rootPlacementId: 'pl1', salaryUpgradeDifferencePaise: null, paidAt: joined, dropoutReportedAt: null, guaranteeEndedReason: null, business: { suspendedAt: null, suspendedUntil: null }, replacementClaims: [], replacementCandidates: [] },
        ]),
      },
    };
    const pricing = { current: jest.fn().mockResolvedValue({ replacementWindowDays: 60, replacementSearchDays: 15, jobSeekerGuaranteeDays: 30 }) };
    const service = new MoneyUnderGuaranteeService(prisma as never, pricing as never);
    const report = await service.report({ includeRows: true }, now);
    expect(report.asOfNow.placementFee.receivedPaise).toBe(304100);
    expect(report.asOfNow.placementFee.underGuaranteePaise).toBe(304100);
    expect(report.rows?.find((r) => r.paymentCode === 'PAY-3')?.state).toBe('under_guarantee');
  });
});

describe('money totals audit: why a refund is owed (FN-Refunds)', () => {
  const policy = { replacementSearchDays: 15, jobSeekerGuaranteeDays: 30, firstHireRefundDays: 15 };
  it('a ₹499 first hire refunded because no one was selected says so, not "no replacement"', () => {
    expect(refundWhy({ type: 'refund', refundKind: 'first_hire_unfilled', outsideRules: false }, true, policy)).toBe('first hire: no one selected within 15 days');
    expect(refundWhy({ type: 'refund', refundKind: null, outsideRules: false }, true, policy)).toBe('no replacement in 15 days');
    expect(refundWhy({ type: 'refund', refundKind: null, outsideRules: false }, false, policy)).toBe('30-day guarantee ran out');
    expect(refundWhy({ type: 'duplicate_refund', refundKind: null, outsideRules: false }, false, policy)).toBe('paid ₹499 twice');
    expect(refundWhy({ type: 'refund', refundKind: null, outsideRules: true }, true, policy)).toBe('outside the rules (goodwill)');
  });
});
