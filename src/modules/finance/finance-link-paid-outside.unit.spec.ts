import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { FinanceBooksService } from './finance-books.service';

/**
 * Codex on #272: a ₹499 recorded "paid outside the app" is already a succeeded payment, so its
 * later bank-statement line was never offered on FN-Match and the day could not be closed.
 * Finance now links the credit to that payment: same amount, once, audited, and no second payment.
 */
describe('Link a bank credit to a ₹499 recorded as paid outside the app', () => {
  const receivedAt = new Date('2026-12-04T06:00:00Z');
  const credit = { id: 'bc1', bankUtr: 'UTR123', amountPaise: 49_900, receivedAt, status: 'unmatched', payerName: null, payerVpaMasked: null, remark: null, returnedUtr: null };
  const outside = { id: 'p1', code: 'PAY-00009', type: 'first_hire_fee', amount: 49_900, status: 'succeeded', confirmedBy: 'recorded_outside', bankCredit: null, business: { code: 'BZ-00003' } };

  function setup(over: { credit?: Record<string, unknown> | null; payment?: Record<string, unknown> | null; role?: string; claimed?: number } = {}) {
    const prisma = {
      staff: { findUnique: jest.fn().mockResolvedValue({ role: over.role ?? 'finance' }) },
      bankCredit: {
        findUnique: jest.fn().mockResolvedValue(over.credit === undefined ? credit : over.credit),
        updateMany: jest.fn().mockResolvedValue({ count: over.claimed ?? 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ ...credit, status: 'matched', matchedPaymentId: 'p1' }),
      },
      payment: {
        findUnique: jest.fn().mockResolvedValue(over.payment === undefined ? outside : over.payment),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([{ id: 'f1' }]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const locks = { assertOpenOn: jest.fn().mockResolvedValue(undefined) };
    const flags = { refreshBell: jest.fn().mockResolvedValue(undefined) };
    const service = new FinanceBooksService(prisma as never, audit as never, locks as never, flags as never);
    return { prisma, audit, locks, flags, service };
  }

  it('marks the credit matched to the existing payment, audits it and creates no payment', async () => {
    const { prisma, audit, locks, service } = setup();
    const res = await service.linkPaidOutside('bc1', { paymentId: 'p1', note: 'NEFT from the owner' }, 'staff-fin');
    expect(res.status).toBe('matched');
    expect(prisma.bankCredit.updateMany).toHaveBeenCalledWith({ where: { id: 'bc1', status: 'unmatched', matchedPaymentId: null }, data: { status: 'matched', matchedPaymentId: 'p1' } });
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(prisma.payment.update).not.toHaveBeenCalled();
    expect(prisma.payment.updateMany).not.toHaveBeenCalled();
    expect(locks.assertOpenOn).toHaveBeenCalledWith(receivedAt, 'its bank credits');
    expect(prisma.reviewFlag.updateMany).toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'bank_credit.linked_paid_outside', actorId: 'staff-fin', entityCode: 'UTR123', reason: 'NEFT from the owner' }));
  });

  it('refuses a different amount', async () => {
    const { service, prisma } = setup({ payment: { ...outside, amount: 50_000 } });
    await expect(service.linkPaidOutside('bc1', { paymentId: 'p1' }, 's')).rejects.toBeInstanceOf(BadRequestException);
    expect(prisma.bankCredit.updateMany).not.toHaveBeenCalled();
  });

  it('refuses a payment that was not recorded outside the app (those are matched through confirm)', async () => {
    const { service } = setup({ payment: { ...outside, confirmedBy: 'bank_feed' } });
    await expect(service.linkPaidOutside('bc1', { paymentId: 'p1' }, 's')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a payment already linked to another credit', async () => {
    const { service } = setup({ payment: { ...outside, bankCredit: { id: 'bc0' } } });
    await expect(service.linkPaidOutside('bc1', { paymentId: 'p1' }, 's')).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses a credit that is not unmatched', async () => {
    const { service } = setup({ credit: { ...credit, status: 'ignored' } });
    await expect(service.linkPaidOutside('bc1', { paymentId: 'p1' }, 's')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses when the credit changed meanwhile', async () => {
    const { service } = setup({ claimed: 0 });
    await expect(service.linkPaidOutside('bc1', { paymentId: 'p1' }, 's')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses anyone but Finance or the CEO', async () => {
    const { service } = setup({ role: 'manager' });
    await expect(service.linkPaidOutside('bc1', { paymentId: 'p1' }, 's')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('FN-Match offers the same-amount ₹499 recorded outside and not yet linked', async () => {
    const { prisma, service } = setup();
    prisma.payment.findMany
      .mockResolvedValueOnce([]) // waiting payments
      .mockResolvedValueOnce([{ id: 'p1', code: 'PAY-00009', type: 'first_hire_fee', amount: 49_900, invoiceCode: 'INV-00004', method: 'bank_transfer', approvalNote: 'NEFT', confirmedAt: new Date('2026-12-03T10:00:00Z'), createdAt: new Date('2026-12-03T10:00:00Z'), business: { id: 'b', code: 'BZ-00003', name: 'Shop' } }]);
    const res = await service.matches('bc1');
    const where = prisma.payment.findMany.mock.calls[1][0].where;
    expect(where).toMatchObject({ confirmedBy: 'recorded_outside', amount: 49_900, bankCredit: { is: null } });
    expect(res.paidOutside).toEqual([expect.objectContaining({ paymentId: 'p1', who: { code: 'BZ-00003', name: 'Shop' }, method: 'bank_transfer', amountPaise: 49_900 })]);
  });
});
