import { CeoMoneyService, receivedGstPaise, summariseReceived } from '../ceo-portal/ceo-money.service';
import { MoneyUnderGuaranteeService } from '../growth/money-under-guarantee.service';
import { ExpenseService } from './expense.service';
import { FinanceTaxService, paidByLabel } from './finance-tax.service';
import { FinanceBooksService } from './finance-books.service';
import { paidOutThisPeriod } from './finance-home.service';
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
  { id: 'p2', code: 'PAY-2', type: 'placement_fee', amount: 0, confirmedBy: 'first_hire_credit', confirmedAt: new Date('2026-11-05T06:00:00Z'), paidAt: null, bankUtr: null, method: 'upi_direct', jobSeeker: null, business: { name: 'Shop' }, placement: { code: 'PL-1', invoiceCode: 'INV-1', placementFee: 300000, gstAmount: 54000, firstHirePlan: 'guarantee', business: { name: 'Shop' } }, tdsReceivable: null },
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
  it('prints the same GST per line as the money totals: the guarantee line carries it; the ₹0 covered selection is not a line (4 Dec)', async () => {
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
    // The refunded invoice is "refunded" (GST still owed), never "credit_note": no credit note is issued yet.
    expect(out.rows.map((r) => r.status)).toEqual(['refunded', 'paid']);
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

/** Owner decisions, 4 Dec 2026: the readers count the first-hire invoices once, at what they printed. */
describe('money totals audit (owner decisions 4 Dec): first-hire invoices in the totals', () => {
  // GST on (18%): ₹499 + ₹89.82 paid, then the 15% balance at selection (₹3,000 fee + ₹540 GST, less the ₹499's).
  const firstHireWithGst = [
    { type: 'first_hire_fee', amount: 58_882, invoiceGstPaise: 8_982, placement: null },
    { type: 'placement_fee', amount: 295_118, placement: { placementFee: 300_000, gstAmount: 54_000, firstHirePlan: 'guarantee', invoiceGstPaise: 45_018 } },
  ];

  it('the ₹499\'s GST and the balance\'s GST add up to the placement\'s GST, never counted twice', () => {
    expect(firstHireWithGst.map((p) => receivedGstPaise(p))).toEqual([8_982, 45_018]);
    const totals = summariseReceived(firstHireWithGst, []);
    expect(totals.gstPaise).toBe(54_000);
    expect(totals.placementFeePaise).toBe(300_000);
    expect(totals.receivedInclGstPaise).toBe(58_882 + 295_118);
  });

  it('a ₹499 recorded as paid outside the app is one payment like any other: counted once in the totals', () => {
    const outside = { type: 'first_hire_fee', amount: 49_900, invoiceGstPaise: 0, placement: null };
    const totals = summariseReceived([outside], []);
    expect(totals).toMatchObject({ placementFeePaise: 49_900, gstPaise: 0, receivedInclGstPaise: 49_900, activationPaise: 0 });
  });

  it('FN-Tax: an invoice keeps what it printed after the guarantee is added, and the ₹499 and guarantee invoices are listed in the month paid', async () => {
    const prisma = {
      placement: {
        findMany: jest.fn().mockResolvedValue([
          // Issued as the ₹499 (before 4 Dec) and frozen; the guarantee later set placementFee to ₹3,000.
          { id: 'pl1', code: 'PL-1', invoiceCode: 'INV-1', paidAt: new Date('2026-11-05T06:00:00Z'), placementFee: 300_000, gstAmount: 0, invoiceFeePaise: 49_900, invoiceGstPaise: 0, gstPercentAtCreation: 0, business: null },
        ]),
      },
      payment: {
        findMany: jest.fn((args: { where: Record<string, unknown> }) => {
          if (args.where.invoiceCode) {
            return Promise.resolve([
              { id: 'p1', code: 'PAY-1', type: 'first_hire_fee', amount: 49_900, invoiceCode: 'INV-7', invoiceFeePaise: 49_900, invoiceGstPaise: 0, confirmedAt: new Date('2026-11-10T06:00:00Z'), paidAt: null, business: null, placement: null },
              { id: 'p2', code: 'PAY-2', type: 'guarantee_upgrade', amount: 250_100, invoiceCode: 'INV-8', invoiceFeePaise: 250_100, invoiceGstPaise: 0, confirmedAt: new Date('2026-11-20T06:00:00Z'), paidAt: null, business: null, placement: { code: 'PL-1', gstPercentAtCreation: 0 } },
            ]);
          }
          return Promise.resolve([]);
        }),
        count: jest.fn().mockResolvedValue(0),
        groupBy: jest.fn().mockResolvedValue([]),
      },
      tdsReceivable: { findMany: jest.fn().mockResolvedValue([]) },
      referral: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const pricing = { current: jest.fn().mockResolvedValue({ gstPercent: 0, referralTdsYearlyLimitPaise: 2_000_000, referralPayoutPaise: 15_000, companyGstin: null }) };
    const service = new FinanceTaxService(prisma as never, pricing as never);
    const tax = await service.tax('2026-11', new Date('2026-12-04T06:00:00Z'));
    expect(tax.gst.placementFees).toEqual({ count: 1, feePaise: 49_900, gstPaise: 0 });
    expect(tax.gst.firstHire).toEqual({ count: 2, feePaise: 49_900 + 250_100, gstPaise: 0 });
    expect(tax.gst.invoices).toEqual({ count: 3, feePaise: 49_900 + 49_900 + 250_100, gstPaise: 0 });
    const gstr1 = await service.gstr1Csv('2026-11');
    expect(gstr1.csv).toContain('INV-7');
    expect(gstr1.csv).toContain('INV-8');
    expect(gstr1.csv.match(/INV-1,/g)).toHaveLength(1);
  });

  it('C-Payments-GST adds the first-hire invoices\' GST to what is owed, as FN-Tax does', async () => {
    const prisma = {
      placement: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      payment: {
        findMany: jest.fn((args: { where: Record<string, unknown> }) => Promise.resolve(args.where.invoiceCode ? [{ type: 'first_hire_fee', invoiceGstPaise: 8_982 }, { type: 'guarantee_upgrade', invoiceGstPaise: 45_018 }] : [])),
      },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const out = await new CeoMoneyService(prisma as never, { current: jest.fn() } as never).gst(NOV, { page: 1, pageSize: 25, skip: 0 });
    // C2-31 (5 Dec): the ₹499 and the guarantee-added invoices are counted apart; "GST on these
    // invoices" is every listed row's GST.
    expect(out.summary).toMatchObject({ firstHireGstPaise: 8_982, firstHireInvoices: 1, guaranteeGstPaise: 45_018, guaranteeInvoices: 1, collectedPaise: 54_000, toPayPaise: 54_000 });
  });

  it('books.csv: a ₹499 recorded outside the app shows its invoice and how it was paid', async () => {
    const outside = { id: 'po', code: 'PAY-9', type: 'first_hire_fee', amount: 49_900, method: 'cash', invoiceCode: 'INV-9', invoiceGstPaise: 0, confirmedAt: new Date('2026-11-12T06:00:00Z'), paidAt: new Date('2026-11-12T06:00:00Z'), bankUtr: null, jobSeeker: null, business: { name: 'Shop' }, placement: null, tdsReceivable: null };
    const prisma = {
      payment: { findMany: jest.fn((args: { where: { type: string | { in: string[] } } }) => Promise.resolve(typeof args.where.type === 'object' && args.where.type.in.includes('first_hire_fee') ? [outside] : [])) },
      expense: { findMany: jest.fn().mockResolvedValue([]) },
      payrollLine: { findMany: jest.fn().mockResolvedValue([]) },
      bankCredit: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const { csv } = await new FinanceTaxService(prisma as never, { current: jest.fn() } as never).booksCsv('2026-11');
    const line = csv.trim().split('\n')[1].split(',');
    expect(line[2]).toBe('First hire ₹499 (business)');
    expect(line[4]).toBe('INV-9');
    expect(line[5]).toBe('499.00');
    expect(line[9]).toBe('Cash');
    expect(paidByLabel('bank_transfer')).toBe('Bank transfer');
    expect(paidByLabel('upi_direct')).toBe('UPI');
    expect(paidByLabel('other')).toBe('Outside the app');
  });

  it('FN-Invoices lists the ₹499 and guarantee invoices as their own rows, and a first hire waiting for its balance owes it net of the ₹499', async () => {
    const prisma = {
      placement: {
        findMany: jest.fn((args: { where: Record<string, unknown> }) =>
          Promise.resolve(
            args.where.status === 'awaiting_payment'
              ? [{ id: 'pl2', code: 'PL-2', placementFee: 300_000, gstAmount: 0, firstHirePlan: 'guarantee', firstHireCreditPaise: 49_900, selectedAt: new Date('2026-11-25T06:00:00Z'), createdAt: new Date('2026-11-25T06:00:00Z'), paymentDueAt: new Date('2026-11-26T06:00:00Z'), business: { id: 'b1', code: 'BZ-1', name: 'Shop', firstHireFeePaise: 49_900 }, payments: [] }]
              : [],
          ),
        ),
      },
      payment: {
        findMany: jest.fn((args: { where: Record<string, unknown> }) =>
          Promise.resolve(
            args.where.invoiceCode
              ? [{ id: 'p1', code: 'PAY-1', type: 'first_hire_fee', amount: 49_900, method: 'upi_direct', invoiceCode: 'INV-7', invoiceFeePaise: 49_900, invoiceGstPaise: 0, confirmedAt: new Date('2026-11-10T06:00:00Z'), paidAt: null, createdAt: new Date('2026-11-10T06:00:00Z'), business: { code: 'BZ-1', name: 'Shop' }, placement: null }]
              : [],
          ),
        ),
      },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new FinanceBooksService(prisma as never, {} as never);
    const out = await service.invoices(NOV, {}, new Date('2026-12-04T06:00:00Z'));
    const own = out.rows.find((r) => r.number === 'INV-7')!;
    expect(own).toMatchObject({ kind: 'invoice', forWhat: { type: 'first_hire_fee' }, feePaise: 49_900, gstPaise: 0, totalPaise: 49_900, status: 'paid' });
    expect(own.downloadPath).toMatch(/^\/payments\/p1\/invoice\?token=/);
    const waiting = out.rows.find((r) => r.id === 'pl2')!;
    expect(waiting).toMatchObject({ totalPaise: 250_100, status: 'overdue' });
    expect(out.summary).toMatchObject({ invoiceCount: 1, invoicedPaise: 49_900, unpaidPaise: 250_100 });
  });
});

describe('money totals audit (owner decisions 4 Dec): FN-Home "Paid out"', () => {
  it('is everything that left the company: salaries, refunds, payouts and paid expenses (bank and cash), with the parts that add up', () => {
    const out = paidOutThisPeriod({
      out: [
        { type: 'refund', amount: 49_900 },
        { type: 'duplicate_refund', amount: 49_900 },
        { type: 'referral_payout', amount: 15_000 },
      ],
      expenses: [{ amountPaise: 100_000 }, { amountPaise: 5_000 }],
      salaries: [{ netPaise: 2_600_000 }, { netPaise: 1_800_000 }],
    });
    expect(out).toEqual({ salariesPaise: 4_400_000, refundsPaise: 99_800, payoutsPaise: 15_000, expensesPaise: 105_000, totalPaise: 4_400_000 + 99_800 + 15_000 + 105_000 });
  });
});

describe('money totals audit (owner decisions 4 Dec): the business ₹499 under guarantee', () => {
  const policy = { replacementWindowDays: 60, replacementSearchDays: 15, jobSeekerGuaranteeDays: 30, firstHireRefundDays: 15, firstHireRefundTurnDowns: 2 };
  const build = (opts: { selections?: number; refunded?: boolean; confirmedBy?: string }) => {
    const paid = new Date('2026-11-20T06:00:00Z');
    const prisma = {
      payment: {
        findMany: jest.fn((args: { where: { type: string | { in: string[] } } }) => {
          if (args.where.type === 'first_hire_fee') return Promise.resolve([{ code: 'PAY-1', amount: 49_900, confirmedAt: paid, paidAt: null, createdAt: paid, businessId: 'b1', confirmedBy: opts.confirmedBy ?? 'bank_feed', business: { code: 'BZ-1' } }]);
          if (args.where.type === 'refund') return Promise.resolve(opts.refunded ? [{ businessId: 'b1' }] : []);
          return Promise.resolve([]);
        }),
      },
      placement: { groupBy: jest.fn().mockResolvedValue(opts.selections ? [{ businessId: 'b1', _count: { _all: opts.selections } }] : []), findMany: jest.fn().mockResolvedValue([]) },
      interview: { findMany: jest.fn().mockResolvedValue([]) },
    };
    return new MoneyUnderGuaranteeService(prisma as never, { current: jest.fn().mockResolvedValue(policy) } as never);
  };
  const stateAt = async (service: MoneyUnderGuaranteeService, now: string) => (await service.report({ includeRows: true }, new Date(now))).rows![0].state;

  it('could still go back while the 15-day first-hire window is open; refund due after it with no one selected', async () => {
    const service = build({});
    expect(await stateAt(service, '2026-12-01T06:00:00Z')).toBe('under_guarantee');
    const report = await service.report({}, new Date('2026-12-01T06:00:00Z'));
    expect(report.asOfNow.firstHire.couldGoBackPaise).toBe(49_900);
    expect(report.asOfNow.total.receivedPaise).toBe(49_900);
    expect(await stateAt(service, '2026-12-06T06:00:00Z')).toBe('refund_due');
  });

  it('safely earned once someone is selected, or when recorded as paid outside (no refund rule); refunded once refunded', async () => {
    expect(await stateAt(build({ selections: 1 }), '2026-12-01T06:00:00Z')).toBe('safely_earned');
    expect(await stateAt(build({ confirmedBy: 'recorded_outside' }), '2026-12-01T06:00:00Z')).toBe('safely_earned');
    expect(await stateAt(build({ refunded: true }), '2026-12-06T06:00:00Z')).toBe('refunded');
  });
});

describe('money totals audit (owner decisions 4 Dec): a business ₹499 refund with the CEO is a business refund', () => {
  it('C-Refunds lists it as a business refund with the first-hire check', async () => {
    const prisma = {
      payment: {
        findMany: jest.fn((args: { where: { status: unknown } }) =>
          Promise.resolve(
            args.where.status === 'pending'
              ? [{ id: 'r1', code: 'PAY-5', amount: 49_900, ceoApprovalReason: 'sent_by_finance', outsideRules: false, approvalNote: null, sentToCeoAt: new Date('2026-12-03T06:00:00Z'), createdAt: new Date('2026-12-03T06:00:00Z'), sentToCeoByStaffId: null, jobSeekerId: null, placement: null, jobSeeker: null, business: { id: 'b1', code: 'BZ-1', name: 'Shop', firstHirePaidAt: new Date('2026-11-10T06:00:00Z') } }]
              : [],
          ),
        ),
      },
      placement: { groupBy: jest.fn().mockResolvedValue([]) },
      staff: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const pricing = { current: jest.fn().mockResolvedValue({ replacementSearchDays: 15, firstHireRefundDays: 15, maxHits: 3, jobSeekerGuaranteeDays: 30, financeBusinessRefundLimitPaise: 1_500_000 }) };
    const out = await new CeoMoneyService(prisma as never, pricing as never).refundsWithCeo(new Date('2026-12-04T06:00:00Z'));
    expect(out.items[0]).toMatchObject({ kind: 'business', subject: { code: 'BZ-1', name: 'Shop', businessId: 'b1' }, check: { eligible: true } });
    expect(out.summary).toMatchObject({ businessCount: 1, businessPaise: 49_900, jobSeekerCount: 0, jobSeekerPaise: 0 });
  });
});

describe('4 Dec 2026 (live test): a fee covered by the ₹499 first hire is not money in', () => {
  it('C-Payments money in leaves the ₹0 covered row out of the list and "Matched to a record"', async () => {
    const prisma = {
      payment: { count: jest.fn().mockResolvedValue(0), findMany: jest.fn().mockResolvedValue([]) },
      bankCredit: { findMany: jest.fn().mockResolvedValue([]), count: jest.fn().mockResolvedValue(0), aggregate: jest.fn().mockResolvedValue({ _sum: { amountPaise: null } }) },
      reviewFlag: { count: jest.fn().mockResolvedValue(0) },
      placement: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new CeoMoneyService(prisma as never, { current: jest.fn() } as never);
    await service.moneyIn(NOV, { page: 1, pageSize: 25, skip: 0 });
    const listWhere = (prisma.payment.count.mock.calls[0][0] as { where: { AND: unknown[] } }).where;
    expect(listWhere.AND).toContainEqual({ OR: [{ confirmedBy: null }, { confirmedBy: { not: 'first_hire_credit' } }] });
    // The same filter for the rows and the count, so the count matches what is listed.
    expect((prisma.payment.findMany.mock.calls[0][0] as { where: unknown }).where).toEqual(listWhere);
  });
});
