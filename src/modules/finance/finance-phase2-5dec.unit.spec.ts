import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { booksStartDay, firstMovementDay } from './books-start';
import { BankCreditFixService } from './bank-credit-fix.service';
import { FinanceBooksService } from './finance-books.service';
import { FinanceRefundsService } from './finance-refunds.service';
import { MonthEndService } from './month-end.service';

/** Finance phase-2 (record-changing) test fixes, 5 Dec 2026. */

const NOW = new Date('2026-12-05T09:30:00.000Z');

function movementsDb(over: { ob?: string | null; credit?: string | null; bill?: string | null } = {}) {
  return {
    bankOpeningBalance: { findUnique: jest.fn().mockResolvedValue(over.ob ? { day: over.ob } : null) },
    bankCredit: { findFirst: jest.fn().mockResolvedValue(over.credit ? { receivedAt: new Date(over.credit) } : null) },
    payment: { findFirst: jest.fn().mockResolvedValue(null) },
    expense: { findFirst: jest.fn().mockResolvedValue(over.bill ? { paidAt: new Date(over.bill) } : null) },
    payrollLine: { findFirst: jest.fn().mockResolvedValue(null) },
  };
}

describe('P2-01: one first-day rule for Bank, the close guard and Month-end', () => {
  it('the books start on the opening balance day, else the first money of any kind', async () => {
    await expect(booksStartDay(movementsDb({ ob: '2026-11-29', credit: '2026-11-20T06:00:00Z' }))).resolves.toBe('2026-11-29');
    await expect(booksStartDay(movementsDb({ credit: '2026-11-29T06:00:00Z', bill: '2026-11-30T06:00:00Z' }))).resolves.toBe('2026-11-29');
    await expect(firstMovementDay(movementsDb({ credit: null, bill: '2026-11-28T06:00:00Z' }))).resolves.toBe('2026-11-28');
    await expect(booksStartDay(movementsDb())).resolves.toBeNull();
  });

  it('Month-end November counts bank days only from the books start (29 Nov), not from 1 Nov', async () => {
    const db = {
      ...movementsDb({ ob: '2026-11-29' }),
      bankDayClose: { findMany: jest.fn().mockResolvedValue([]) },
      bankCredit: { findFirst: jest.fn().mockResolvedValue(null), count: jest.fn().mockResolvedValue(0) },
      payment: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
      payrollRun: { findUnique: jest.fn().mockResolvedValue(null) },
      expense: { findFirst: jest.fn().mockResolvedValue(null), findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new MonthEndService(db as never, { log: jest.fn() } as never, {} as never);
    const items = await service.checklist('2026-11', NOW);
    const bank = items.find((i) => i.key === 'bank_days_closed')!;
    expect(bank.count).toBe(2);
    expect(bank.detail).toBe('2 days not closed: 2026-11-29, 2026-11-30');
  });

  it('the close guard refuses a day before the first money in the books (no opening balance)', async () => {
    const prisma = {
      ...movementsDb({ credit: '2026-11-29T06:00:00Z' }),
      bankOpeningBalance: { findUnique: jest.fn().mockResolvedValue(null) },
      bankDayClose: { findUnique: jest.fn().mockResolvedValue(null), findFirst: jest.fn().mockResolvedValue(null) },
      staff: { findUnique: jest.fn().mockResolvedValue({ role: 'finance' }) },
    };
    const service = new FinanceBooksService(prisma as never, { log: jest.fn() } as never);
    await expect(service.closeDay({ day: '2026-11-10', bankClosingPaise: 0 }, 'fin', NOW)).rejects.toThrow('needs no closing');
  });
});

describe('P2-02: a corrected credit is matched again by its reference', () => {
  it('runs the reference match after the correction and audits the result', async () => {
    const credit = { id: 'bc1', bankUtr: '431212008877', amountPaise: 40_000, receivedAt: NOW, receivedDateOnly: false, status: 'unmatched', source: 'finance_manual', payerName: null, remark: 'UPI/CR/PAY-00003-5a9731ed', matchedPaymentId: null, updatedAt: NOW };
    const prisma = {
      staff: { findUnique: jest.fn().mockResolvedValue({ id: 'me', role: 'finance' }) },
      bankCredit: { findUnique: jest.fn().mockResolvedValue(credit), updateMany: jest.fn().mockResolvedValue({ count: 1 }), findUniqueOrThrow: jest.fn().mockResolvedValue({ ...credit, status: 'matched' }) },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([{ id: 'f1' }]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      bankDayClose: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const audit = { log: jest.fn() };
    const payments = { rematchCorrectedCredit: jest.fn().mockResolvedValue({ received: true, status: 'succeeded', paymentId: 'p3' }) };
    const service = new BankCreditFixService(prisma as never, audit as never, { assertOpenOn: jest.fn() } as never, { refreshBell: jest.fn() } as never, payments as never);
    const res = await service.correct('bc1', { amountPaise: 49_900, reason: 'Typed ₹400 for ₹499' }, 'me', NOW);
    expect(payments.rematchCorrectedCredit).toHaveBeenCalledWith('bc1', 'me', NOW);
    expect(res.match).toEqual({ status: 'succeeded', reason: null, paymentId: 'p3' });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'bank_credit.corrected', after: expect.objectContaining({ rematch: { status: 'succeeded', reason: null, paymentId: 'p3' } }) }));
  });
});

describe('P2-03: a duplicate ₹499 is "paid twice" on Money today and Bank, not "matched"', () => {
  it('movements say duplicate', async () => {
    const prisma = {
      bankCredit: {
        findMany: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(where.status === 'returned' ? [] : [{ id: 'c1', receivedAt: NOW, amountPaise: 49_900, status: 'matched', bankUtr: 'U', payerName: null, tdsReceivable: null, matchedPayment: { id: 'd1', code: 'PAY-D', type: 'duplicate_refund', jobSeeker: { code: 'JS-00006', name: 'Ravi' }, business: null, placement: null } }]),
        ),
      },
      payment: { findMany: jest.fn().mockResolvedValue([]) },
      expense: { findMany: jest.fn().mockResolvedValue([]) },
      payrollLine: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new FinanceBooksService(prisma as never, { log: jest.fn() } as never);
    const lines = await service.today(NOW);
    expect(lines[0].status).toBe('duplicate');
  });
});

describe('P2-04: credit corrections and voids are on the Month-end review', () => {
  it('lists them with who, why and before/after', async () => {
    const db = {
      payment: { findMany: jest.fn().mockResolvedValue([]) },
      expense: { findMany: jest.fn().mockResolvedValue([]) },
      payrollLine: { findMany: jest.fn().mockResolvedValue([]) },
      bankCredit: { findMany: jest.fn().mockResolvedValue([]) },
      monthReviewMark: { findMany: jest.fn().mockResolvedValue([]) },
      auditLog: {
        findMany: jest.fn().mockResolvedValue([
          { id: 'a1', action: 'bank_credit.voided', actorId: 'fin', entityCode: '534912050003', before: { bankUtr: '534912050003', amountPaise: 60_000, status: 'unmatched' }, after: { status: 'void', utrFreed: true, paymentKeepsConfirmation: false }, reason: 'TEST line not on the statement', createdAt: NOW },
          { id: 'a2', action: 'bank_credit.corrected', actorId: 'fin', entityCode: '431212008877', before: { bankUtr: '431212008877', amountPaise: 40_000, receivedAt: NOW.toISOString() }, after: { bankUtr: '431212008877', amountPaise: 49_900, receivedAt: NOW.toISOString(), payerNameChanged: false, remarkChanged: false }, reason: 'Typed ₹400', createdAt: NOW },
        ]),
      },
      staff: { findMany: jest.fn().mockResolvedValue([{ id: 'fin', name: 'Nisha', role: 'finance' }]) },
    };
    const service = new MonthEndService(db as never, { log: jest.fn() } as never, {} as never);
    const actions = await service.actions('2026-12');
    expect(actions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ subjectType: 'bank_credit_fix', type: 'credit_voided', record: 'Credit 534912050003', amountPaise: 60_000, proof: 'Why: TEST line not on the statement', doneBy: expect.objectContaining({ name: 'Nisha' }) }),
        expect.objectContaining({ type: 'credit_corrected', what: 'Statement credit corrected: amount ₹400 → ₹499', amountPaise: 49_900 }),
      ]),
    );
  });
});

describe('P2-05: Finance asks the CEO to cancel an approved refund', () => {
  function setup(over: { status?: string; role?: string; bankUtr?: string | null } = {}) {
    const payment = { id: '40b2613e-0000-4000-8000-000000000001', code: 'PAY-00018', type: 'refund', status: over.status ?? 'approved', amount: 49_900, bankUtr: over.bankUtr ?? null, approvalNote: null, ceoApprovalReason: null };
    const prisma = {
      staff: { findUnique: jest.fn().mockResolvedValue({ id: 'fin', role: over.role ?? 'finance' }) },
      payment: { findUnique: jest.fn().mockResolvedValue(payment), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      statusHistory: { create: jest.fn().mockResolvedValue({}) },
    };
    const audit = { log: jest.fn() };
    return { prisma, audit, service: new FinanceRefundsService(prisma as never, {} as never, {} as never, audit as never) };
  }
  it('puts it with the CEO (pending, sent by Finance) with the reason, audited', async () => {
    const { service, prisma, audit } = setup();
    await expect(service.askCeoToCancel('fin', 'pay-40b2613e-0000-4000-8000-000000000001', { reason: 'Raised by mistake' }, NOW)).resolves.toMatchObject({ status: 'pending', withCeo: true });
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({
      where: { id: '40b2613e-0000-4000-8000-000000000001', status: 'approved', bankUtr: null },
      data: { status: 'pending', ceoApprovalReason: 'sent_by_finance', sentToCeoByStaffId: 'fin', sentToCeoAt: NOW, approvalNote: 'Finance asks the CEO to cancel: Raised by mistake' },
    });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'refund.cancel_requested', reason: 'Raised by mistake' }));
  });
  it('refuses without a reason, a pending refund, one with a UTR, and other roles', async () => {
    await expect(setup().service.askCeoToCancel('fin', 'pay-40b2613e-0000-4000-8000-000000000001', {}, NOW)).rejects.toBeInstanceOf(BadRequestException);
    await expect(setup({ status: 'pending' }).service.askCeoToCancel('fin', 'pay-40b2613e-0000-4000-8000-000000000001', { reason: 'x' }, NOW)).rejects.toBeInstanceOf(ConflictException);
    await expect(setup({ bankUtr: '431212008877' }).service.askCeoToCancel('fin', 'pay-40b2613e-0000-4000-8000-000000000001', { reason: 'x' }, NOW)).rejects.toBeInstanceOf(ConflictException);
    await expect(setup({ role: 'manager' }).service.askCeoToCancel('fin', 'pay-40b2613e-0000-4000-8000-000000000001', { reason: 'x' }, NOW)).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('P2-08 / P2-09: Money in labels and counts', () => {
  it('a credit matched later by hand is not "by reference"; returned money is out of the received count', async () => {
    const pay = { id: 'p1', code: 'PAY-1', type: 'activation', confirmedBy: 'finance_manual', amount: 49_900, expectedAmountPaise: 49_900, upiReference: 'PAY-00003', jobSeeker: { id: 'j', code: 'JS-1', name: 'Ravi' }, business: null, placement: null };
    const base = { receivedAt: NOW, amountPaise: 49_900, source: 'finance_manual', payerName: null, payerVpaMasked: null, returnedUtr: null, ignoredReason: null, tdsReceivable: null, createdAt: new Date(NOW.getTime() - 3_600_000) };
    const prisma = {
      bankCredit: {
        findMany: jest.fn().mockResolvedValue([
          { ...base, id: 'a', bankUtr: 'A', status: 'matched', remark: 'PAY-00003', matchedPayment: pay, updatedAt: NOW },
          { ...base, id: 'b', bankUtr: 'B', status: 'matched', remark: 'PAY-00003', matchedPayment: { ...pay, id: 'p2' }, updatedAt: new Date(base.createdAt.getTime() + 1000) },
          { ...base, id: 'c', bankUtr: 'C', status: 'returned', remark: null, matchedPayment: null, updatedAt: NOW },
        ]),
      },
      payment: { findMany: jest.fn().mockResolvedValue([]) },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([]) },
      tdsReceivable: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new FinanceBooksService(prisma as never, { log: jest.fn() } as never);
    const res = await service.moneyIn({ from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-31T00:00:00Z') }, {}, NOW);
    expect(res.rows.find((r) => r.id === 'a')!.matchedByReference).toBe(false);
    expect(res.rows.find((r) => r.id === 'b')!.matchedByReference).toBe(true);
    expect(res.summary).toMatchObject({ receivedPaise: 99_800, receivedCount: 2, returnedPaise: 49_900, returnedCount: 1 });
  });
});
