import { CeoMoneyService } from './ceo-money.service';
import { BUSINESS_PAID_TYPES } from './ceo-businesses.service';
import { CeoCommandCenterService } from './ceo-command-center.service';
import { PlacementService } from '../placement/placement.service';

/** Money bugs from the live CEO test, 5 Dec 2026 (NB-02, NB-15, NB-16, NB-17). */
describe('CEO money, 5 Dec 2026 live check', () => {
  const range = { from: new Date('2026-11-30T18:30:00Z'), to: new Date('2026-12-31T18:29:59Z') };

  it('NB-02: "Fees paid" counts the ₹499 first hire and a guarantee added later, not only placement fees', () => {
    expect(BUSINESS_PAID_TYPES).toEqual(expect.arrayContaining(['placement_fee', 'first_hire_fee', 'guarantee_upgrade', 'replacement_upgrade', 'bypass_charge']));
  });

  it('NB-17: the GST ledger lists the ₹499 first-hire and guarantee invoices beside the placement invoices', async () => {
    const sriSai = { id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall', gstNumber: null };
    const reddy = { id: 'b9', code: 'BZ-00009', name: 'Reddy mess', gstNumber: null, billingEmail: null };
    const prisma = {
      placement: {
        findMany: jest.fn().mockImplementation(({ include }) =>
          Promise.resolve(include ? [{ id: 'pl1', code: 'PL-00001', invoiceCode: 'INV-00001', placementFee: 1475000, gstAmount: 0, invoiceFeePaise: 1475000, invoiceGstPaise: 0, paidAt: new Date('2026-11-30T10:00:00Z'), business: reddy, payments: [] }] : [{ gstAmount: 0, invoiceGstPaise: 0 }]),
        ),
      },
      payment: {
        findMany: jest.fn().mockImplementation(({ where }) => {
          if (where.invoiceCode) {
            return Promise.resolve([
              { id: 'p1', code: 'PAY-1', type: 'first_hire_fee', amount: 49900, invoiceCode: 'INV-00002', invoiceFeePaise: 49900, invoiceGstPaise: 0, confirmedAt: new Date('2026-12-02T05:00:00Z'), paidAt: null, placementId: null, business: sriSai, placement: null },
              { id: 'p2', code: 'PAY-2', type: 'guarantee_upgrade', amount: 220100, invoiceCode: 'INV-00003', invoiceFeePaise: 220100, invoiceGstPaise: 0, confirmedAt: new Date('2026-12-04T05:00:00Z'), paidAt: null, placementId: 'pl2', business: sriSai, placement: null },
            ]);
          }
          return Promise.resolve([]);
        }),
      },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new CeoMoneyService(prisma as never, {} as never);
    const res = await service.gst(range as never, { page: 1, pageSize: 25, skip: 0 } as never);
    expect(res.total).toBe(3);
    expect(res.rows.map((r) => r.invoiceCode)).toEqual(['INV-00003', 'INV-00002', 'INV-00001']);
    expect(res.rows[0]).toMatchObject({ kind: 'payment', placementId: 'pl2', feePaise: 220100, gstPaise: 0, totalPaise: 220100, status: 'paid' });
    expect(res.summary.invoices).toBe(3);
    // C2-31: one ₹499 first-hire invoice and one guarantee-added invoice, counted apart.
    expect(res.summary.firstHireInvoices).toBe(1);
    expect(res.summary.guaranteeInvoices).toBe(1);
  });

  it('NB-16: a refund raised or approved but not paid yet is owed now on the Command Center', async () => {
    const prisma = { payment: { findMany: jest.fn().mockResolvedValue([{ amount: 49900, status: 'approved' }, { amount: 100000, status: 'pending' }]) } };
    const money = { totals: jest.fn().mockResolvedValue({ netPaise: 0 }), payouts: jest.fn().mockResolvedValue({}) };
    const refunds = { getRefundsDue: jest.fn().mockResolvedValue([{ amount: 49900 }]) };
    const atRisk = { getMoneyAtRisk: jest.fn().mockResolvedValue({ totalAtRiskPaise: 0 }) };
    const service = new CeoCommandCenterService(prisma as never, {} as never, money as never, {} as never, {} as never, refunds as never, atRisk as never);
    const row = await service.moneyRow('ceo-1', range as never, new Date('2026-12-05T06:00:00Z'));
    expect(row.refundExposure).toMatchObject({ owedNowPaise: 199800, owedNowCount: 3, approvedToPayPaise: 49900, approvedToPayCount: 1, totalPaise: 199800 });
    expect(prisma.payment.findMany).toHaveBeenCalledWith({ where: { type: { in: ['refund', 'duplicate_refund'] }, status: { in: ['pending', 'approved', 'processing'] } }, select: { amount: true, status: true } });
  });

  it('13 Dec check: Home counts a duplicate-payment refund too, so it shows the same owed amount as Refund Approvals', async () => {
    const approved = [
      { amount: 49900, status: 'approved', type: 'refund' },
      { amount: 49900, status: 'approved', type: 'duplicate_refund' },
      { amount: 49900, status: 'approved', type: 'refund' },
    ];
    const prisma = {
      payment: {
        // The fake honours the type filter, as the database does.
        findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(approved.filter((p) => where.type.in.includes(p.type)).map(({ amount, status }) => ({ amount, status })))),
      },
    };
    const money = { totals: jest.fn().mockResolvedValue({ netPaise: 0 }), payouts: jest.fn().mockResolvedValue({}) };
    const refunds = { getRefundsDue: jest.fn().mockResolvedValue([]) };
    const atRisk = { getMoneyAtRisk: jest.fn().mockResolvedValue({ totalAtRiskPaise: 0 }) };
    const service = new CeoCommandCenterService(prisma as never, {} as never, money as never, {} as never, {} as never, refunds as never, atRisk as never);
    const row = await service.moneyRow('ceo-1', range as never, new Date('2026-12-13T06:00:00Z'));
    expect(row.refundExposure).toMatchObject({ owedNowPaise: 149700, owedNowCount: 3, approvedToPayPaise: 149700, approvedToPayCount: 3 });
  });

  it('NB-15: a ₹499 recorded as paid outside before 4 Dec gets one payment row, as the System, and only once', async () => {
    const paidAt = new Date('2026-12-02T06:00:00Z');
    const created: unknown[] = [];
    const tx = {
      payment: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }) => {
          created.push(data);
          return Promise.resolve({ id: 'pay-new', code: data.code, amount: data.amount });
        }),
      },
      statusHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const prisma = {
      business: { findMany: jest.fn().mockResolvedValue([{ id: 'b10', code: 'BZ-00010', city: 'Bengaluru', firstHirePaidAt: paidAt, firstHireFeePaise: 49900 }]) },
      businessAgreement: { findFirst: jest.fn().mockResolvedValue({ gstPercent: 0 }) },
      $transaction: jest.fn().mockImplementation((fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const ids = { generateCode: jest.fn().mockImplementation((kind: string) => Promise.resolve(kind === 'invoice' ? 'INV-00009' : 'PAY-00099')) };
    const pricing = { current: jest.fn().mockResolvedValue({ firstHireFeePaise: 49900, gstPercent: 0 }) };
    const service = Object.create(PlacementService.prototype) as PlacementService;
    Object.assign(service, { prisma, auditService: audit, idService: ids, pricingService: pricing });
    expect(await service.recordEarlierPaidOutsideFirstHires(new Date('2026-12-05T06:00:00Z'))).toBe(1);
    expect(prisma.business.findMany.mock.calls[0][0].where).toEqual({ firstHirePaidOutside: true, firstHirePaidAt: { not: null }, payments: { none: { type: 'first_hire_fee', status: { in: ['succeeded', 'completed'] } } } });
    expect(created[0]).toMatchObject({ type: 'first_hire_fee', amount: 49900, status: 'succeeded', confirmedBy: 'recorded_outside', confirmedAt: paidAt, businessId: 'b10', invoiceCode: 'INV-00009' });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ actorId: 'system', action: 'business.first_hire_paid_outside_recorded' }));
    // Already recorded meanwhile: nothing is created.
    tx.payment.findFirst.mockResolvedValueOnce({ id: 'x' });
    created.length = 0;
    expect(await service.recordEarlierPaidOutsideFirstHires()).toBe(0);
    expect(created).toHaveLength(0);
  });
});
