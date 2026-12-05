import { BadRequestException, ConflictException } from '@nestjs/common';
import { FirstHireService } from './first-hire.service';
import { firstHireBalanceInvoice, firstHireFee, firstHireRequestAmount, splitFirstHireCredit } from './first-hire.rules';
import { invoicedOnPlacement, owedOnPlacement, placementInvoiceAmounts } from '../placement/placement-invoice';

/**
 * Owner decisions, 4 Dec 2026 (docs/audits/money-totals-2026-12-04.md):
 * - the business ₹499 follows the GST setting (0% until GST-registered) and is its own invoice;
 * - a guarantee added later is its own invoice in the month paid; the first invoice is never rewritten;
 * - a ₹499 paid outside the app is recorded as a payment (with how it was paid) and counted once.
 */
describe('first hire: GST follows the setting, every part is invoiced once', () => {
  it('the ₹499 request adds GST only when GST is on', () => {
    expect(firstHireRequestAmount(49_900, 0)).toEqual({ feePaise: 49_900, gstPaise: 0, amountPaise: 49_900 });
    expect(firstHireRequestAmount(49_900, 18)).toEqual({ feePaise: 49_900, gstPaise: 8_982, amountPaise: 58_882 });
  });

  it('a ₹499 first hire carries the GST setting (no forced 0%) and owes nothing more', () => {
    expect(firstHireFee({ plan: 'starter', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 58_882, firstHireFeePaise: 49_900 }))
      .toEqual({ placementFee: 49_900, gstAmount: 8_982, creditPaise: 58_882, dueNow: 0 });
  });

  it('the 15% balance or the guarantee invoices the fee and GST less the ₹499\'s fee and GST, adding up to what is paid', () => {
    // ₹3,000 fee + ₹540 GST; ₹499 + ₹89.82 paid → ₹2,501 + ₹450.18 = ₹2,951.18 now.
    const fee = firstHireFee({ plan: 'guarantee', salaryPaise: 2_000_000, feePercent: 15, gstPercent: 18, creditPaise: 58_882, firstHireFeePaise: 49_900 });
    expect(fee.dueNow).toBe(295_118);
    expect(splitFirstHireCredit(58_882, 49_900)).toEqual({ feePaise: 49_900, gstPaise: 8_982 });
    const invoice = firstHireBalanceInvoice({ placementFee: 300_000, gstAmount: 54_000, creditPaise: 58_882, firstHireFeePaise: 49_900, amountPaise: fee.dueNow });
    expect(invoice).toEqual({ feePaise: 250_100, gstPaise: 45_018 });
    // The two invoices together are the whole fee and GST: nothing counted twice.
    expect(invoice.feePaise + 49_900).toBe(300_000);
    expect(invoice.gstPaise + 8_982).toBe(54_000);
  });

  it('a placement invoice: none for a ₹499 first hire (also once upgraded), net of the ₹499 on 15%, whole otherwise', () => {
    expect(placementInvoiceAmounts({ placementFee: 49_900, gstAmount: 0, firstHirePlan: 'starter', firstHireCreditPaise: 49_900 }, 49_900)).toBeNull();
    expect(placementInvoiceAmounts({ placementFee: 300_000, gstAmount: 0, firstHirePlan: 'guarantee', firstHireCreditPaise: 49_900, firstHireUpgradedAt: new Date() }, 49_900)).toBeNull();
    expect(placementInvoiceAmounts({ placementFee: 300_000, gstAmount: 0, firstHirePlan: 'guarantee', firstHireCreditPaise: 49_900 }, 49_900)).toEqual({ feePaise: 250_100, gstPaise: 0 });
    expect(placementInvoiceAmounts({ placementFee: 300_000, gstAmount: 54_000, firstHirePlan: null, firstHireCreditPaise: 0 }, null)).toEqual({ feePaise: 300_000, gstPaise: 54_000 });
    // A first hire on 15% the business had not paid the ₹499 for: the whole fee.
    expect(placementInvoiceAmounts({ placementFee: 300_000, gstAmount: 0, firstHirePlan: 'guarantee', firstHireCreditPaise: 0 }, 49_900)).toEqual({ feePaise: 300_000, gstPaise: 0 });
  });

  it('an issued invoice keeps what it printed when the placement\'s fee changes later', () => {
    expect(invoicedOnPlacement({ placementFee: 300_000, gstAmount: 54_000, invoiceFeePaise: 49_900, invoiceGstPaise: 0 })).toEqual({ feePaise: 49_900, gstPaise: 0, totalPaise: 49_900 });
    expect(invoicedOnPlacement({ placementFee: 300_000, gstAmount: 54_000 })).toEqual({ feePaise: 300_000, gstPaise: 54_000, totalPaise: 354_000 });
  });

  it('what a business still owes on a first hire leaves out the ₹499 already paid', () => {
    expect(owedOnPlacement({ placementFee: 300_000, gstAmount: 0, firstHireCreditPaise: 49_900 })).toBe(250_100);
    expect(owedOnPlacement({ placementFee: 300_000, gstAmount: 54_000 })).toBe(354_000);
  });
});

describe('FirstHireService: invoices and a ₹499 paid outside the app', () => {
  const NOW = new Date('2026-12-04T06:00:00Z');

  function make(business: Record<string, unknown> = {}) {
    const created: Record<string, unknown>[] = [];
    const tx = {
      business: { updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      payment: {
        findMany: jest.fn().mockResolvedValue([{ id: 'open-1' }]),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(async (args: { data: Record<string, unknown> }) => {
          created.push(args.data);
          return { id: 'pay-new', ...args.data };
        }),
      },
      statusHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      business: {
        findFirst: jest.fn().mockResolvedValue({ id: 'biz-1', code: 'BZ-00001', city: 'Bengaluru', name: 'Shop', firstHirePlan: 'starter', firstHireRequired: true, firstHirePaidAt: null, firstHirePaidOutside: false, firstHirePlanChangedAt: null, firstHireFeePaise: 49_900, ...business }),
        findUnique: jest.fn().mockResolvedValue({ firstHireFeePaise: 49_900, code: 'BZ-00001', city: 'Bengaluru' }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      businessAgreement: { findFirst: jest.fn().mockResolvedValue({ gstPercent: 18 }) },
      payment: {
        findUnique: jest.fn(),
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      placement: { findUnique: jest.fn() },
      staff: { findFirst: jest.fn().mockResolvedValue(null) },
      $transaction: jest.fn(async (fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    let next = 0;
    const ids = { generateCode: jest.fn(async (kind: string) => (kind === 'invoice' ? `INV-0000${++next}` : `PAY-0000${++next}`)) };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const pricing = { current: jest.fn().mockResolvedValue({ firstHireFeePaise: 49_900, gstPercent: 0, replacementWindowDays: 60 }) };
    const hooks = { on: jest.fn() };
    const messaging = { sendPreferWhatsApp: jest.fn().mockResolvedValue(undefined) };
    const service = new FirstHireService(prisma as never, audit as never, pricing as never, {} as never, hooks as never, {} as never, messaging as never, ids as never);
    jest.spyOn(service, 'status').mockResolvedValue({ paid: true } as never);
    return { service, prisma, tx, created, audit };
  }

  it('records a ₹499 paid outside the app as a succeeded payment with its method and its own invoice, and closes the open request', async () => {
    const { service, tx, created, audit } = make();
    await service.recordPaidOutside('biz-1', { note: 'Cash at the shop, 26 Nov', method: 'cash' }, { id: 'fin-1', role: 'finance' }, NOW);
    expect(created).toHaveLength(1);
    // C2-30 (5 Dec): the payment is the ₹499 received, never ₹499 + GST; Laboura is not
    // GST-registered (Settings GST 0), so no GST though the agreement froze 18%.
    expect(created[0]).toMatchObject({
      type: 'first_hire_fee', amount: 49_900, status: 'succeeded', method: 'cash', confirmedBy: 'recorded_outside',
      confirmedByStaffId: 'fin-1', confirmedAt: NOW, businessId: 'biz-1', invoiceCode: expect.stringMatching(/^INV-/), invoiceFeePaise: 49_900, invoiceGstPaise: 0,
    });
    // Only marked paid if it was not already (counted once), and the open in-app request is closed.
    expect(tx.business.updateMany).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'biz-1', firstHirePaidAt: null } }));
    expect(tx.payment.updateMany).toHaveBeenCalledWith({ where: { id: { in: ['open-1'] }, status: 'pending' }, data: { status: 'failed' } });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'business.first_hire_paid_outside', after: expect.objectContaining({ method: 'cash', amountPaise: 49_900 }) }));
  });

  it('a ₹499 recorded twice (or already paid in the app) is refused, never counted again', async () => {
    const paid = make({ firstHirePaidAt: new Date('2026-11-20T06:00:00Z') });
    await expect(paid.service.recordPaidOutside('biz-1', { note: 'cash again', method: 'cash' }, { id: 'fin-1', role: 'finance' }, NOW)).rejects.toThrow(ConflictException);
    expect(paid.created).toHaveLength(0);
    // Two clicks at once: the second finds the business already marked paid inside the transaction.
    const race = make();
    race.tx.business.updateMany.mockResolvedValueOnce({ count: 0 });
    await expect(race.service.recordPaidOutside('biz-1', { note: 'cash', method: 'cash' }, { id: 'fin-1', role: 'finance' }, NOW)).rejects.toThrow(ConflictException);
    expect(race.created).toHaveLength(0);
  });

  it('a method that is not one of the outside methods is refused; none given is "other"', async () => {
    const bad = make();
    await expect(bad.service.recordPaidOutside('biz-1', { note: 'cash', method: 'gateway_card' }, { id: 'fin-1', role: 'finance' }, NOW)).rejects.toThrow(BadRequestException);
    const none = make();
    await none.service.recordPaidOutside('biz-1', { note: 'paid before the app' }, { id: 'ceo-1', role: 'ceo' }, NOW);
    expect(none.created[0]).toMatchObject({ method: 'other' });
  });

  it('the bank confirming the in-app ₹499 issues its own invoice, once', async () => {
    const { service, prisma } = make();
    prisma.payment.findUnique.mockImplementation(async (args: { select: Record<string, boolean> }) =>
      args.select.invoiceCode ? { invoiceCode: null } : { type: 'first_hire_fee', businessId: 'biz-1', status: 'succeeded', code: 'PAY-1', amount: 58_882 },
    );
    await service.onFirstHirePaid('pay-1', NOW);
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-1', invoiceCode: null },
      data: { invoiceCode: expect.stringMatching(/^INV-/), invoiceFeePaise: 49_900, invoiceGstPaise: 8_982 },
    });
    // A repeat finds the invoice issued and issues nothing.
    prisma.payment.updateMany.mockClear();
    prisma.payment.findUnique.mockImplementation(async (args: { select: Record<string, boolean> }) =>
      args.select.invoiceCode ? { invoiceCode: 'INV-00001' } : { type: 'first_hire_fee', businessId: 'biz-1', status: 'succeeded', code: 'PAY-1', amount: 58_882 },
    );
    await service.onFirstHirePaid('pay-1', NOW);
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
  });

  it('adding the guarantee is its own invoice on the upgrade payment; the first placement\'s invoice fields are never written', async () => {
    const { service, prisma, tx } = make();
    prisma.payment.findUnique.mockImplementation(async (args: { select: Record<string, boolean> }) =>
      args.select.type ? { type: 'guarantee_upgrade', placementId: 'pl-1', businessId: 'biz-1', status: 'succeeded', amount: 295_118, invoiceCode: null } : { invoiceCode: null },
    );
    const placementUpdates: unknown[] = [];
    (tx as unknown as { placement: unknown }).placement = { updateMany: jest.fn(async (args: unknown) => { placementUpdates.push(args); return { count: 1 }; }) };
    (tx.business as unknown as { update: unknown }).update = jest.fn().mockResolvedValue({});
    prisma.placement.findUnique
      // markUpgraded reads the starter placement…
      .mockResolvedValueOnce({ id: 'pl-1', code: 'PL-00001', city: 'Bengaluru', businessId: 'biz-1', firstHirePlan: 'starter', agreedSalary: 2_000_000, feePercentAtCreation: 15, gstPercentAtCreation: 18, firstHireCreditPaise: 58_882, status: 'active', joinedDate: new Date('2026-11-25T06:00:00Z') })
      // …then the upgraded one, for the invoice.
      .mockResolvedValueOnce({ placementFee: 300_000, gstAmount: 54_000, firstHireCreditPaise: 58_882, firstHirePlan: 'guarantee', business: { firstHireFeePaise: 49_900 } });
    await service.onUpgradePaid('pay-up', NOW);
    expect(placementUpdates).toHaveLength(1);
    expect(JSON.stringify(placementUpdates[0])).not.toMatch(/invoice/);
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: 'pay-up', invoiceCode: null },
      data: { invoiceCode: expect.stringMatching(/^INV-/), invoiceFeePaise: 250_100, invoiceGstPaise: 45_018 },
    });
  });
});
