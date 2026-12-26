import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { assertUtrShape } from '../../common/money/utr-registry';
import { decryptPayoutValue } from '../payout-account/payout-account-key';
import { BankCreditFixService } from './bank-credit-fix.service';
import { BankDaysService } from './bank-days.service';
import { FinanceBooksService } from './finance-books.service';
import { FinancePayoutsService } from './finance-payouts.service';
import { FinanceTaxService } from './finance-tax.service';
import { expenseNeedsCeo, checkExpenseApproval, initialExpenseStatus } from './finance-rules';
import { assertBankDayOpen, creditHasDateOnly, matchWindowEnd, parsePaidOn } from './money-dates';
import { StaffSalaryAccountService } from './staff-salary-account.service';

/** Finance must-haves and money fixes before go-live (5 Dec 2026). */

const NOW = new Date('2026-12-05T09:30:00.000Z'); // 5 Dec, 15:00 IST

async function rejects(p: Promise<unknown>): Promise<{ status: number; body: Record<string, unknown> }> {
  try {
    await p;
  } catch (e) {
    const err = e as { getStatus?: () => number; getResponse?: () => unknown };
    const body = err.getResponse?.();
    return { status: err.getStatus?.() ?? 0, body: (typeof body === 'object' && body ? body : { message: body }) as Record<string, unknown> };
  }
  throw new Error('expected a refusal');
}

describe('Paid on (5 Dec 2026)', () => {
  it('defaults to now and books today at the moment it is recorded', () => {
    expect(parsePaidOn(undefined, NOW)).toBe(NOW);
    expect(parsePaidOn('', NOW)).toBe(NOW);
    expect(parsePaidOn('2026-12-05', NOW)).toBe(NOW);
  });
  it('books an earlier day at the last moment of that IST day', () => {
    expect(parsePaidOn('2026-12-04', NOW).toISOString()).toBe('2026-12-04T18:29:59.999Z');
  });
  it('takes a date and time as it is, and refuses the future and nonsense', () => {
    expect(parsePaidOn('2026-12-05T10:00:00+05:30', NOW).toISOString()).toBe('2026-12-05T04:30:00.000Z');
    expect(() => parsePaidOn('2026-12-06', NOW)).toThrow(BadRequestException);
    expect(() => parsePaidOn('2026-12-05T20:00:00+05:30', NOW)).toThrow('cannot be in the future');
    expect(() => parsePaidOn('2026-02-31', NOW)).toThrow(BadRequestException);
    expect(() => parsePaidOn('yesterday', NOW)).toThrow(BadRequestException);
    expect(() => parsePaidOn(5, NOW)).toThrow(BadRequestException);
  });
});

describe('Closed bank days refuse money going out (5 Dec 2026)', () => {
  const db = (closed: string | null) => ({ bankDayClose: { findFirst: jest.fn().mockResolvedValue(closed ? { day: closed } : null) } });
  it('allows a day with no closed day on or after it', async () => {
    await expect(assertBankDayOpen(db(null), NOW, 'a payout')).resolves.toBeUndefined();
  });
  it('refuses the closed day itself, and a day a later closed day carries forward, with how to reopen', async () => {
    const same = await rejects(assertBankDayOpen(db('2026-12-05'), NOW, 'a payout'));
    expect(same.status).toBe(400);
    expect(same.body).toMatchObject({ code: 'bank_day_closed', day: '2026-12-05' });
    expect(String(same.body.message)).toContain('Reopen 2026-12-05 on Bank');
    const later = await rejects(assertBankDayOpen(db('2026-12-06'), new Date('2026-12-04T06:00:00Z'), 'a bill payment'));
    expect(String(later.body.message)).toContain('carries forward the balance of 2026-12-04');
  });
  it('asks for the earliest closed day on or after the payment day', async () => {
    const d = db(null);
    await assertBankDayOpen(d, NOW, 'x');
    expect(d.bankDayClose.findFirst).toHaveBeenCalledWith({ where: { day: { gte: '2026-12-05' } }, orderBy: { day: 'asc' }, select: { day: true } });
  });
});

describe('UTR shape (S9, 5 Dec 2026)', () => {
  it('accepts a 12-digit UPI UTR and a bank reference, spaces ignored', () => {
    expect(assertUtrShape('4312 1200 8877')).toBe('431212008877');
    expect(assertUtrShape('HDFCN52026120512345')).toBe('HDFCN52026120512345');
  });
  it('refuses "abc", punctuation and too long', () => {
    for (const bad of ['abc', '12345', 'UTR-123456', 'x'.repeat(31), '']) expect(() => assertUtrShape(bad)).toThrow(BadRequestException);
  });
});

describe('No-time credits on Match (S1, 5 Dec 2026)', () => {
  const at = (iso: string) => new Date(iso);
  it('knows a date-only credit by its flag, or by the made-up noon / end-of-day stamp of older ones', () => {
    expect(creditHasDateOnly({ source: 'finance_manual', receivedAt: at('2026-12-05T04:30:00Z'), receivedDateOnly: true })).toBe(true);
    expect(creditHasDateOnly({ source: 'finance_manual', receivedAt: at('2026-12-05T06:30:00.000Z') })).toBe(true); // 12:00 IST
    expect(creditHasDateOnly({ source: 'finance_manual', receivedAt: at('2026-12-05T18:29:59.999Z') })).toBe(true); // 23:59:59.999 IST
    expect(creditHasDateOnly({ source: 'finance_manual', receivedAt: at('2026-12-05T09:00:00.000Z') })).toBe(false); // typed 14:30
    expect(creditHasDateOnly({ source: 'bank_feed', receivedAt: at('2026-12-05T06:30:00.000Z') })).toBe(false);
  });
  it('offers requests made any time that IST day for a date-only credit; one minute after a timed one', () => {
    expect(matchWindowEnd({ source: 'finance_manual', receivedAt: at('2026-12-05T06:30:00.000Z') }).toISOString()).toBe('2026-12-05T18:29:59.999Z');
    expect(matchWindowEnd({ source: 'finance_manual', receivedAt: at('2026-12-05T09:00:00.000Z') }).toISOString()).toBe('2026-12-05T09:01:00.000Z');
  });
  it('asks the database for requests up to the end of the day', async () => {
    const credit = { id: 'bc1', bankUtr: '431212008877', amountPaise: 49_900, receivedAt: at('2026-12-05T06:30:00.000Z'), source: 'finance_manual', receivedDateOnly: true, status: 'unmatched', payerName: null, payerVpaMasked: null, remark: null, returnedUtr: null };
    const prisma = {
      bankCredit: { findUnique: jest.fn().mockResolvedValue(credit) },
      payment: { findMany: jest.fn().mockResolvedValue([{ id: 'p1', code: 'PAY-1', type: 'activation', amount: 49_900, expectedAmountPaise: 49_900, upiReference: 'LB1', createdAt: at('2026-12-05T09:30:00Z'), payerUtrHint: null, jobSeeker: { id: 'j', code: 'JS-00001', name: 'Ravi' }, business: null, placement: null }]) },
    };
    const service = new FinanceBooksService(prisma as never, { log: jest.fn() } as never);
    const res = await service.matches('bc1');
    const where = prisma.payment.findMany.mock.calls[0][0].where;
    expect(where.createdAt.lte.toISOString()).toBe('2026-12-05T18:29:59.999Z');
    expect(res.candidates.map((c) => c.paymentId)).toEqual(['p1']);
    expect(res.typedThisUtr).toEqual([]);
  });
  it('a payer who typed this UTR but paid another amount is named, never offered as a match', async () => {
    const credit = { id: 'bc2', bankUtr: '431212008877', amountPaise: 40_000, receivedAt: at('2026-12-05T09:00:00.000Z'), source: 'finance_manual', receivedDateOnly: false, status: 'unmatched', payerName: null, payerVpaMasked: null, remark: null, returnedUtr: null };
    const row = (over: Record<string, unknown>) => ({ id: 'p1', code: 'PAY-1', type: 'activation', amount: 49_900, expectedAmountPaise: 49_900, upiReference: 'LB1', createdAt: at('2026-12-05T08:30:00Z'), payerUtrHint: null, jobSeeker: { id: 'j', code: 'JS-00001', name: 'Ravi' }, business: null, placement: null, ...over });
    const prisma = {
      bankCredit: { findUnique: jest.fn().mockResolvedValue(credit) },
      payment: { findMany: jest.fn().mockImplementation(async (args: { where: { status: unknown } }) => (args.where.status === 'pending' ? [row({ payerUtrHint: '431212008877' }), row({ id: 'p2', code: 'PAY-2' })] : [])) },
    };
    const service = new FinanceBooksService(prisma as never, { log: jest.fn() } as never);
    const res = await service.matches('bc2');
    expect(prisma.payment.findMany.mock.calls[0][0].where.OR).toContainEqual({ payerUtrHint: '431212008877' });
    expect(res.candidates).toEqual([]);
    expect(res.typedThisUtr).toEqual([
      { paymentId: 'p1', paymentCode: 'PAY-1', type: 'activation', who: { code: 'JS-00001', name: 'Ravi' }, expectedPaise: 49_900, receivedPaise: 40_000 },
    ]);
  });
});

describe('Expense approval at exactly ₹10,000 (S8 / D3, owner 4 Dec 2026)', () => {
  const limit = 1_000_000;
  it('sends ₹10,000 and above to the CEO; Finance approves below', () => {
    expect(expenseNeedsCeo(1_000_000, limit)).toBe(true);
    expect(expenseNeedsCeo(999_999, limit)).toBe(false);
    expect(initialExpenseStatus('finance', 1_000_000, limit)).toBe('waiting_ceo');
    expect(checkExpenseApproval({ actorRole: 'finance', status: 'waiting_finance', amountPaise: 1_000_000, limitPaise: limit, hasBill: true })).toMatchObject({ ok: false, code: 'needs_ceo' });
    expect(checkExpenseApproval({ actorRole: 'finance', status: 'waiting_finance', amountPaise: 999_999, limitPaise: limit, hasBill: true })).toEqual({ ok: true });
  });
});

describe('Correct or void a statement credit typed wrongly (M-1, 5 Dec 2026)', () => {
  const credit = {
    id: 'bc1', bankUtr: '431212008877', amountPaise: 499_000, receivedAt: new Date('2026-12-05T06:30:00.000Z'), receivedDateOnly: true,
    status: 'unmatched', source: 'finance_manual', payerName: 'RAVI', remark: 'LB1', matchedPaymentId: null, matchedPayment: null, updatedAt: new Date('2026-12-05T07:00:00Z'),
  };
  function setup(over: { role?: string; credit?: Record<string, unknown>; claimed?: number; utrTaken?: boolean } = {}) {
    const c = { ...credit, ...(over.credit ?? {}) };
    const prisma = {
      staff: { findUnique: jest.fn().mockResolvedValue({ id: 'me', role: over.role ?? 'finance' }) },
      bankCredit: {
        findUnique: jest.fn().mockResolvedValue(c),
        findFirst: jest.fn().mockResolvedValue(over.utrTaken ? { id: 'other', bankUtr: '431212008878', returnedUtr: null } : null),
        updateMany: jest.fn().mockResolvedValue({ count: over.claimed ?? 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(c),
      },
      payment: { findFirst: jest.fn().mockResolvedValue(null) },
      expense: { findFirst: jest.fn().mockResolvedValue(null) },
      payrollLine: { findFirst: jest.fn().mockResolvedValue(null) },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([{ id: 'f1' }]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
      bankDayClose: { findMany: jest.fn().mockResolvedValue([{ day: '2026-12-05' }]) },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const locks = { assertOpenOn: jest.fn().mockResolvedValue(undefined) };
    const flags = { refreshBell: jest.fn(), raise: jest.fn().mockResolvedValue({ id: 'f2' }) };
    return { prisma, audit, locks, flags, service: new BankCreditFixService(prisma as never, audit as never, locks as never, flags as never) };
  }

  it('corrects the amount of an unmatched credit with a reason: audited, its flags closed, closed day reported', async () => {
    const { service, prisma, audit, flags } = setup();
    const res = await service.correct('bc1', { amountPaise: 49_900, reason: 'Typed ₹4,990 for ₹499' }, 'me', NOW);
    expect(prisma.bankCredit.updateMany).toHaveBeenCalledWith({
      where: { id: 'bc1', status: 'unmatched', updatedAt: credit.updatedAt },
      data: { amountPaise: 49_900, receivedAt: credit.receivedAt, receivedDateOnly: true, bankUtr: '431212008877', payerName: 'RAVI', remark: 'LB1' },
    });
    expect(prisma.reviewFlag.updateMany).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ status: 'dismissed' }) }));
    expect(flags.refreshBell).toHaveBeenCalledWith('f1');
    const row = audit.log.mock.calls[0][0];
    expect(row).toMatchObject({ action: 'bank_credit.corrected', before: { amountPaise: 499_000 }, after: { amountPaise: 49_900 }, changedFields: ['amountPaise'], reason: 'Typed ₹4,990 for ₹499' });
    // No names or narration in the audit log.
    expect(JSON.stringify(row)).not.toContain('RAVI');
    expect(res.closedDays).toEqual(['2026-12-05']);
  });

  it('corrects the UTR (shape-checked, unused) and the date; a date alone is a date-only credit', async () => {
    const { service, prisma } = setup();
    await service.correct('bc1', { bankUtr: '4312 1200 8878', receivedAt: '2026-12-04', reason: 'UTR and day typo' }, 'me', NOW);
    const data = prisma.bankCredit.updateMany.mock.calls[0][0].data;
    expect(data.bankUtr).toBe('431212008878');
    expect(data.receivedDateOnly).toBe(true);
    expect(data.receivedAt.toISOString().slice(0, 10)).toBe('2026-12-04');
  });

  it('refuses without a reason, with nothing changed, a bad UTR, a UTR already used, and a matched credit', async () => {
    expect((await rejects(setup().service.correct('bc1', { amountPaise: 49_900 }, 'me', NOW))).status).toBe(400);
    expect((await rejects(setup().service.correct('bc1', { amountPaise: 499_000, reason: 'x' }, 'me', NOW))).status).toBe(400);
    expect((await rejects(setup().service.correct('bc1', { bankUtr: 'abc', reason: 'x' }, 'me', NOW))).status).toBe(400);
    expect((await rejects(setup({ utrTaken: true }).service.correct('bc1', { bankUtr: '431212008878', reason: 'x' }, 'me', NOW))).status).toBe(409);
    const matched = setup({ credit: { status: 'matched', matchedPaymentId: 'p1' } });
    expect((await rejects(matched.service.correct('bc1', { amountPaise: 49_900, reason: 'x' }, 'me', NOW))).status).toBe(409);
    expect(matched.prisma.bankCredit.updateMany).not.toHaveBeenCalled();
  });

  it('refuses anyone but Finance and the CEO', async () => {
    await expect(setup({ role: 'manager' }).service.correct('bc1', { amountPaise: 1, reason: 'x' }, 'me', NOW)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(setup({ role: 'team_lead' }).service.voidCredit('bc1', { reason: 'x' }, 'me', NOW)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('voids an unmatched credit with a reason and frees its UTR', async () => {
    const { service, prisma, audit } = setup();
    await service.voidCredit('bc1', { reason: 'Typed twice' }, 'me', NOW);
    expect(prisma.bankCredit.updateMany).toHaveBeenCalledWith({
      where: { id: 'bc1', status: 'unmatched', updatedAt: credit.updatedAt },
      data: { status: 'void', bankUtr: 'VOID-bc1', voidedUtr: '431212008877', voidedAt: NOW, voidedByStaffId: 'me', voidReason: 'Typed twice', matchedPaymentId: null, voidedMatchedPaymentId: null },
    });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'bank_credit.voided', reason: 'Typed twice' }));
  });

  it('a matched credit: Finance is refused (needs the CEO); the CEO voids it and the payment is flagged', async () => {
    const matched = { status: 'matched', matchedPaymentId: 'p1', matchedPayment: { id: 'p1', code: 'PAY-1', type: 'activation', status: 'succeeded' } };
    const fin = setup({ credit: matched });
    const refused = await rejects(fin.service.voidCredit('bc1', { reason: 'x' }, 'me', NOW));
    expect(refused).toMatchObject({ status: 403, body: { code: 'needs_ceo' } });
    const ceo = setup({ role: 'ceo', credit: matched });
    await ceo.service.voidCredit('bc1', { reason: 'Not on the statement' }, 'me', NOW);
    expect(ceo.prisma.bankCredit.updateMany.mock.calls[0][0].data).toMatchObject({ status: 'void', matchedPaymentId: null, voidedMatchedPaymentId: 'p1' });
    expect(ceo.flags.raise).toHaveBeenCalledWith(expect.objectContaining({ kind: 'payment_mismatch', subjectType: 'payment', subjectId: 'p1', details: expect.objectContaining({ reason: 'matched_credit_voided' }) }));
  });

  it('the CEO voids the credit of a payment from C-Payments; none matched is 404', async () => {
    const matched = { status: 'matched', matchedPaymentId: 'p1', matchedPayment: { id: 'p1', code: 'PAY-1', type: 'activation', status: 'succeeded' } };
    const ceo = setup({ role: 'ceo', credit: matched });
    ceo.prisma.bankCredit.findFirst.mockResolvedValueOnce({ id: 'bc1' });
    await ceo.service.voidCreditOfPayment('p1', { reason: 'Not on the statement' }, 'me', NOW);
    expect(ceo.prisma.bankCredit.findFirst).toHaveBeenCalledWith({ where: { matchedPaymentId: 'p1', status: 'matched' }, select: { id: true } });
    expect(ceo.prisma.bankCredit.updateMany.mock.calls[0][0].data).toMatchObject({ status: 'void', voidedMatchedPaymentId: 'p1' });
    const none = setup({ role: 'ceo' });
    expect((await rejects(none.service.voidCreditOfPayment('p9', { reason: 'x' }, 'me', NOW))).status).toBe(404);
  });

  it('never voids a duplicate ₹499 with its refund raised, a returned credit, or without a reason', async () => {
    const dup = setup({ role: 'ceo', credit: { status: 'matched', matchedPaymentId: 'd1', matchedPayment: { id: 'd1', code: 'PAY-D', type: 'duplicate_refund', status: 'pending' } } });
    expect((await rejects(dup.service.voidCredit('bc1', { reason: 'x' }, 'me', NOW))).status).toBe(409);
    expect((await rejects(setup({ credit: { status: 'returned' } }).service.voidCredit('bc1', { reason: 'x' }, 'me', NOW))).status).toBe(409);
    expect((await rejects(setup().service.voidCredit('bc1', {}, 'me', NOW))).status).toBe(400);
  });
});

describe('Reopen a bank day and the opening balance (M-5, M-6, 5 Dec 2026)', () => {
  const close = { id: 'c1', day: '2026-12-04', openingPaise: 0, inPaise: 100, outPaise: 0, booksClosingPaise: 100, bankClosingPaise: 100, differencePaise: 0, note: null, closedByStaffId: 'fin', closedAt: NOW };
  function setup(over: { role?: string; later?: { day: string }[]; ob?: Record<string, unknown> | null } = {}) {
    const prisma = {
      staff: { findUnique: jest.fn().mockResolvedValue({ id: 'me', role: over.role ?? 'finance', name: 'Fin' }) },
      bankDayClose: {
        findUnique: jest.fn().mockResolvedValue(close),
        findMany: jest.fn().mockResolvedValue(over.later ?? []),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      bankOpeningBalance: {
        findUnique: jest.fn().mockResolvedValue(over.ob ?? null),
        upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve({ ...create })),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    const locks = { assertOpen: jest.fn().mockResolvedValue(undefined) };
    return { prisma, audit, locks, service: new BankDaysService(prisma as never, audit as never, locks as never) };
  }

  it('Finance reopens with a reason, audited with the close as it was', async () => {
    const { service, prisma, audit } = setup();
    expect((await rejects(service.reopenDay({ day: '2026-12-04' }, 'me', NOW))).status).toBe(400);
    await expect(service.reopenDay({ day: '2026-12-04', reason: 'Bank charge missed' }, 'me', NOW)).resolves.toEqual({ day: '2026-12-04', reopened: true });
    expect(prisma.bankDayClose.deleteMany).toHaveBeenCalledWith({ where: { id: 'c1', day: '2026-12-04' } });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'bank_day.reopened', before: expect.objectContaining({ bankClosingPaise: 100 }), reason: 'Bank charge missed' }));
  });

  it('the CEO reopens without a reason; later closed days are reopened first (newest first)', async () => {
    await expect(setup({ role: 'ceo' }).service.reopenDay({ day: '2026-12-04' }, 'me', NOW)).resolves.toMatchObject({ reopened: true });
    const later = await rejects(setup({ role: 'ceo', later: [{ day: '2026-12-05' }] }).service.reopenDay({ day: '2026-12-04' }, 'me', NOW));
    expect(later).toMatchObject({ status: 409, body: { code: 'later_days_closed', days: ['2026-12-05'] } });
  });

  it('refuses other roles', async () => {
    await expect(setup({ role: 'manager' }).service.reopenDay({ day: '2026-12-04', reason: 'x' }, 'me', NOW)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('sets the opening balance once (Finance or CEO); a change later is the CEO’s with a reason', async () => {
    const first = setup();
    await expect(first.service.setOpeningBalance({ day: '2026-12-01', amountPaise: 12_345_600 }, 'me', NOW)).resolves.toMatchObject({ day: '2026-12-01', amountPaise: 12_345_600 });
    expect(first.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'bank_opening_balance.set' }));
    const ob = { day: '2026-12-01', amountPaise: 12_345_600 };
    expect((await rejects(setup({ ob }).service.setOpeningBalance({ day: '2026-12-01', amountPaise: 1 }, 'me', NOW))).status).toBe(403);
    expect((await rejects(setup({ role: 'ceo', ob }).service.setOpeningBalance({ day: '2026-12-01', amountPaise: 1 }, 'me', NOW))).status).toBe(400);
    const changed = setup({ role: 'ceo', ob });
    await changed.service.setOpeningBalance({ day: '2026-12-01', amountPaise: 1, reason: 'Typed wrong' }, 'me', NOW);
    expect(changed.audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'bank_opening_balance.changed', before: { day: '2026-12-01', amountPaise: 12_345_600 }, reason: 'Typed wrong' }));
    expect((await rejects(setup().service.setOpeningBalance({ day: '2026-12-06', amountPaise: 1 }, 'me', NOW))).status).toBe(400);
  });
});

describe('Books start from the opening balance; closing a newer day warns about earlier open days', () => {
  function books(over: { ob?: { day: string; amountPaise: number } | null; lastClose?: Record<string, unknown> | null; firstBill?: Date } = {}) {
    const prisma = {
      bankDayClose: {
        findFirst: jest.fn().mockResolvedValue(over.lastClose ?? null),
        findUnique: jest.fn().mockResolvedValue(null),
        findMany: jest.fn().mockResolvedValue([]),
        create: jest.fn().mockImplementation(({ data }) => Promise.resolve(data)),
      },
      bankOpeningBalance: { findUnique: jest.fn().mockResolvedValue(over.ob ? { ...over.ob, note: null, setAt: NOW, setByStaffId: 'x' } : null) },
      bankCredit: {
        findMany: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.status === 'returned' ? [] : [{ id: 'c', receivedAt: new Date('2026-12-02T06:00:00Z'), amountPaise: 10_000, status: 'matched', bankUtr: 'U', payerName: null, matchedPayment: null, tdsReceivable: null }])),
        count: jest.fn().mockResolvedValue(0),
        findFirst: jest.fn().mockResolvedValue({ receivedAt: new Date('2026-11-28T06:00:00Z') }),
      },
      payment: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      expense: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(over.firstBill ? { paidAt: over.firstBill } : null) },
      payrollLine: { findMany: jest.fn().mockResolvedValue([]), findFirst: jest.fn().mockResolvedValue(null) },
      staff: { findUnique: jest.fn().mockResolvedValue({ role: 'finance' }), findMany: jest.fn().mockResolvedValue([]) },
    };
    return { prisma, service: new FinanceBooksService(prisma as never, { log: jest.fn() } as never) };
  }

  it('our books = opening balance + movements since that day (not ₹0)', async () => {
    const { service } = books({ ob: { day: '2026-12-01', amountPaise: 500_000 } });
    await expect(service.booksBalance(NOW)).resolves.toBe(510_000);
    const { service: none } = books();
    await expect(none.booksBalance(NOW)).resolves.toBe(10_000);
  });

  it('Bank starts its days on the opening balance and marks the days before it', async () => {
    const { service } = books({ ob: { day: '2026-12-02', amountPaise: 500_000 } });
    const view = await service.bank({ from: new Date('2026-11-30T18:30:00Z'), to: new Date('2026-12-02T18:29:59.999Z') }, NOW);
    const d1 = view.days.find((d) => d.day === '2026-12-01')!;
    const d2 = view.days.find((d) => d.day === '2026-12-02')!;
    expect(d1.beforeOpening).toBe(true);
    expect(d2).toMatchObject({ beforeOpening: false, openingPaise: 500_000, inPaise: 10_000, booksClosingPaise: 510_000 });
    expect(view.summary.openingBalance).toMatchObject({ day: '2026-12-02', amountPaise: 500_000 });
  });

  it('refuses to close a day before the opening balance', async () => {
    const { service } = books({ ob: { day: '2026-12-02', amountPaise: 0 } });
    const res = await rejects(service.closeDay({ day: '2026-12-01', bankClosingPaise: 0 }, 'me', NOW));
    expect(res.status).toBe(400);
    expect(String(res.body.message)).toContain('opening balance');
  });

  it('NB-02: only the oldest open day can be closed (no override); Bank says which one', async () => {
    const { service, prisma } = books({ ob: { day: '2026-12-01', amountPaise: 0 } });
    const view = await service.bank({ from: new Date('2026-12-02T18:30:00Z'), to: new Date('2026-12-03T18:29:59.999Z') }, NOW);
    expect(view.summary.nextDayToClose).toBe('2026-12-01');
    const d3 = view.days.find((d) => d.day === '2026-12-03')!;
    for (const confirm of [undefined, true]) {
      const refused = await rejects(service.closeDay({ day: '2026-12-03', bankClosingPaise: d3.booksClosingPaise, confirmEarlierOpen: confirm }, 'me', NOW));
      expect(refused).toMatchObject({ status: 409, body: { code: 'earlier_days_open', nextDay: '2026-12-01', days: ['2026-12-01', '2026-12-02'] } });
      expect(String(refused.body.message)).toContain('Close 2026-12-01 first');
    }
    expect(prisma.bankDayClose.create).not.toHaveBeenCalled();
    const d1 = (await service.bank({ from: new Date('2026-11-30T18:30:00Z'), to: new Date('2026-12-01T18:29:59.999Z') }, NOW)).days.find((d) => d.day === '2026-12-01')!;
    await service.closeDay({ day: '2026-12-01', bankClosingPaise: d1.booksClosingPaise }, 'me', NOW);
    expect(prisma.bankDayClose.create).toHaveBeenCalled();
  });

  it('Codex on #283: the first day to close counts a bill paid from the bank, not only credits and payouts', async () => {
    const { service, prisma } = books({ firstBill: new Date('2026-11-20T06:00:00Z') });
    await expect(service.nextDayToClose(null)).resolves.toBe('2026-11-20');
    expect(prisma.expense.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ status: 'paid', NOT: { paidFrom: 'cash' } }) }));
    expect(prisma.payrollLine.findFirst).toHaveBeenCalled();
  });

  it('NB-05: a period longer than 62 days keeps the newest 62 days and says where it was cut', async () => {
    const { service } = books();
    const view = await service.bank({ from: new Date('2026-08-31T18:30:00Z'), to: new Date('2026-12-05T18:29:59.999Z') }, NOW);
    expect(view.days[0].day).toBe('2026-12-05');
    expect(view.days[view.days.length - 1].day).toBe('2026-10-05');
    expect(view.days).toHaveLength(62);
    expect(view.summary.cutBeforeDay).toBe('2026-10-05');
  });

  it('says rupees, not paise, when the bank and the books differ', async () => {
    const { service } = books({ ob: { day: '2026-12-01', amountPaise: 0 } });
    const res = await rejects(service.closeDay({ day: '2026-12-01', bankClosingPaise: 1_234_550 }, 'me', NOW));
    expect(String(res.body.message)).toContain('₹12,345.50');
    expect(String(res.body.message)).not.toContain('paise');
  });
});

describe('Money in Type filter (S7, 5 Dec 2026)', () => {
  it('filters by ₹499 first hire and guarantee added', async () => {
    const credit = (id: string, type: string) => ({ id, receivedAt: NOW, amountPaise: 49_900, status: 'matched', source: 'finance_manual', bankUtr: id, payerName: null, payerVpaMasked: null, remark: null, returnedUtr: null, ignoredReason: null, tdsReceivable: null, matchedPayment: { id: `p${id}`, code: `P${id}`, type, confirmedBy: 'finance_manual', amount: 49_900, expectedAmountPaise: 49_900, upiReference: null, jobSeeker: null, business: { id: 'b', code: 'BZ-1', name: 'Shop' }, placement: null } });
    const prisma = {
      bankCredit: { findMany: jest.fn().mockResolvedValue([credit('a', 'first_hire_fee'), credit('b', 'guarantee_upgrade'), credit('c', 'activation')]) },
      payment: { findMany: jest.fn().mockResolvedValue([]) },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([]) },
      tdsReceivable: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
    };
    const service = new FinanceBooksService(prisma as never, { log: jest.fn() } as never);
    const range = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-31T00:00:00Z') };
    expect((await service.moneyIn(range, { type: 'first_hire_fee' }, NOW)).rows.map((r) => r.id)).toEqual(['a']);
    expect((await service.moneyIn(range, { type: 'guarantee_upgrade' }, NOW)).rows.map((r) => r.id)).toEqual(['b']);
    // A voided credit is never money in.
    expect(prisma.bankCredit.findMany.mock.calls[0][0].where.AND).toEqual(expect.arrayContaining([{ NOT: { status: 'void' } }]));
  });
});

describe('Payouts and refunds: UTR, Paid on and closed days before anything changes', () => {
  function setup(closed: string | null = null) {
    const prisma = {
      payment: { findUnique: jest.fn().mockResolvedValue({ id: 'p1', code: 'PAY-1', type: 'referral_payout', status: 'pending', referralId: 'r1', subjectId: 'r1', payoutAccountId: null }) },
      payoutAccount: { findUnique: jest.fn(), findFirst: jest.fn().mockResolvedValue({ id: 'a1', status: 'verified', activeFrom: new Date('2026-11-01T00:00:00Z') }) },
      bankDayClose: { findFirst: jest.fn().mockResolvedValue(closed ? { day: closed } : null) },
    };
    const payments = { approvePayment: jest.fn().mockResolvedValue({}), recordPayout: jest.fn().mockResolvedValue({ code: 'PAY-1' }) };
    return { prisma, payments, service: new FinancePayoutsService(prisma as never, { log: jest.fn() } as never, {} as never, payments as never) };
  }
  it('refuses a bad UTR or a closed day without approving the payout half-way', async () => {
    const bad = setup();
    await expect(bad.service.pay('p1', { utr: 'abc', receiverNameShown: 'Ravi' }, 'fin', NOW)).rejects.toBeInstanceOf(BadRequestException);
    expect(bad.payments.approvePayment).not.toHaveBeenCalled();
    const closed = setup('2026-12-05');
    const res = await rejects(closed.service.pay('p1', { utr: '431212008877', receiverNameShown: 'Ravi' }, 'fin', NOW));
    expect(res.body).toMatchObject({ code: 'bank_day_closed' });
    expect(closed.payments.approvePayment).not.toHaveBeenCalled();
  });
  it('Codex P2: a closed month refuses before the payout is approved', async () => {
    const t = setup();
    const locks = { assertOpenOn: jest.fn().mockRejectedValue(new ForbiddenException({ code: 'month_closed' })) };
    const service = new FinancePayoutsService(t.prisma as never, { log: jest.fn() } as never, {} as never, t.payments as never, locks as never);
    await expect(service.pay('p1', { utr: '431212008877', receiverNameShown: 'Ravi', paidOn: '2026-11-28' }, 'fin', NOW)).rejects.toBeInstanceOf(ForbiddenException);
    expect(locks.assertOpenOn).toHaveBeenCalledWith(new Date('2026-11-28T18:29:59.999Z'), 'its payouts');
    expect(t.payments.approvePayment).not.toHaveBeenCalled();
  });
  it('records the Paid on day', async () => {
    const ok = setup();
    await ok.service.pay('p1', { utr: '4312 1200 8877', receiverNameShown: 'Ravi', paidOn: '2026-12-04' }, 'fin', NOW);
    expect(ok.payments.recordPayout).toHaveBeenCalledWith('p1', 'fin', { bankUtr: '431212008877', receiverNameShown: 'Ravi', paidAt: new Date('2026-12-04T18:29:59.999Z') }, NOW);
  });
});

describe('books.csv (S4, S5, 5 Dec 2026)', () => {
  it('has the In line of a returned credit and of a duplicate ₹499, and names a business first-hire refund', async () => {
    const dec = (d: number) => new Date(Date.UTC(2026, 11, d, 6));
    const prisma = {
      payment: {
        findMany: jest.fn().mockImplementation(({ where }) =>
          Promise.resolve(
            where.type?.in?.includes('refund')
              ? [
                  { code: 'RF-1', type: 'refund', amount: 49_900, paidAt: dec(3), bankUtr: '111111111111', refundKind: 'first_hire_unfilled', jobSeeker: null, referral: null, business: { name: 'Sri Sai Hotel' }, placement: null },
                  { code: 'DR-1', type: 'duplicate_refund', amount: 49_900, paidAt: dec(4), bankUtr: '222222222222', refundKind: null, jobSeeker: { code: 'JS-00002', name: 'Ravi' }, referral: null, business: null, placement: null },
                ]
              : [],
          ),
        ),
      },
      expense: { findMany: jest.fn().mockResolvedValue([]) },
      payrollLine: { findMany: jest.fn().mockResolvedValue([]) },
      bypassCharge: { findMany: jest.fn().mockResolvedValue([]) },
      bankCredit: {
        findMany: jest.fn().mockImplementation(({ where }) => {
          if (where.status === 'returned' && where.receivedAt) return Promise.resolve([{ bankUtr: '333333333333', amountPaise: 15_000, receivedAt: dec(2), payerName: 'Stranger', returnedUtr: '444444444444' }]);
          if (where.status === 'returned') return Promise.resolve([{ bankUtr: '333333333333', amountPaise: 15_000, returnedAt: dec(2), returnedUtr: '444444444444', payerName: 'Stranger' }]);
          if (where.status === 'matched' && where.matchedPayment?.type === 'duplicate_refund') return Promise.resolve([{ bankUtr: '555555555555', amountPaise: 49_900, receivedAt: dec(1), payerName: null, matchedPayment: { code: 'DR-1', jobSeeker: { code: 'JS-00002', name: 'Ravi' } } }]);
          return Promise.resolve([]);
        }),
      },
    };
    const service = new FinanceTaxService(prisma as never, { current: jest.fn().mockResolvedValue({ gstPercent: 0 }) } as never);
    const { csv } = await service.booksCsv('2026-12');
    const lines = csv.split(/\r?\n/);
    expect(lines.some((l) => l.includes('Unclaimed money (returned to the payer)') && l.includes('150.00'))).toBe(true);
    expect(lines.some((l) => l.includes('Unclaimed money returned') && l.includes('-150.00'))).toBe(true);
    expect(lines.some((l) => l.includes('Paid twice (₹499 again, to refund)') && l.includes('499.00'))).toBe(true);
    expect(lines.some((l) => l.includes('Business first-hire refund') && l.includes('Sri Sai Hotel'))).toBe(true);
    expect(lines.some((l) => l.includes('Registration refund'))).toBe(false);
  });
});

describe('Staff salary accounts (M-2, 5 Dec 2026)', () => {
  beforeAll(() => {
    process.env.PAYOUT_ACCOUNT_KEY = process.env.PAYOUT_ACCOUNT_KEY || 'unit_test_payout_account_key_32_chars_min';
  });
  function setup(role = 'finance', saved: Record<string, unknown> | null = null) {
    const prisma = {
      staff: { findUnique: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.id === 'me' ? { id: 'me', role } : { id: where.id, code: 'CA-00001', role: 'call_agent' })), findMany: jest.fn().mockResolvedValue([]) },
      staffSalaryAccount: {
        findUnique: jest.fn().mockResolvedValue(saved),
        findMany: jest.fn().mockResolvedValue([]),
        upsert: jest.fn().mockImplementation(({ create }) => Promise.resolve({ ...create })),
      },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    return { prisma, audit, service: new StaffSalaryAccountService(prisma as never, audit as never) };
  }
  it('saves a UPI ID encrypted, shows it masked, and audits only the masked value', async () => {
    const { service, prisma, audit } = setup();
    const res = await service.set('s1', { method: 'upi', upiId: 'ravi.k@okaxis', holderName: 'Ravi K' }, 'me', NOW);
    expect(res.account).toMatchObject({ method: 'upi', masked: 'r***@okaxis', holderName: 'Ravi K' });
    const create = prisma.staffSalaryAccount.upsert.mock.calls[0][0].create;
    expect(create.upiIdEncrypted).not.toContain('ravi');
    expect(decryptPayoutValue(create.upiIdEncrypted)).toBe('ravi.k@okaxis');
    expect(JSON.stringify(audit.log.mock.calls[0][0])).not.toContain('ravi.k');
  });
  it('checks a bank account and IFSC', async () => {
    await expect(setup().service.set('s1', { method: 'bank', accountNumber: '12', ifsc: 'HDFC0001234', holderName: 'Ravi' }, 'me', NOW)).rejects.toBeInstanceOf(BadRequestException);
    await expect(setup().service.set('s1', { method: 'bank', accountNumber: '123456789012', ifsc: 'HDFC1234', holderName: 'Ravi' }, 'me', NOW)).rejects.toBeInstanceOf(BadRequestException);
    const ok = await setup().service.set('s1', { method: 'bank', accountNumber: '1234 5678 9012', ifsc: 'hdfc0001234', holderName: 'Ravi' }, 'me', NOW);
    expect(ok.account).toMatchObject({ method: 'bank', masked: '••••••••9012', ifsc: 'HDFC0001234' });
  });
  it('Finance never sets its own salary account; other roles are refused', async () => {
    expect((await rejects(setup().service.set('me', { method: 'upi', upiId: 'me@okaxis', holderName: 'Me' }, 'me', NOW))).body).toMatchObject({ code: 'own_salary_account' });
    await expect(setup('manager').service.set('s1', { method: 'upi', upiId: 'a@okaxis', holderName: 'A' }, 'me', NOW)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(setup('manager').service.list('me')).rejects.toBeInstanceOf(ForbiddenException);
    await expect(setup('call_agent').service.reveal('s1', 'me')).rejects.toBeInstanceOf(ForbiddenException);
  });
  it('reveals the full value to Finance (audited) and only the masked one to the person', async () => {
    const { service: s0, prisma: p0 } = setup();
    await s0.set('s1', { method: 'upi', upiId: 'ravi.k@okaxis', holderName: 'Ravi K' }, 'me', NOW);
    const saved = { ...p0.staffSalaryAccount.upsert.mock.calls[0][0].create };
    const { service, audit } = setup('finance', saved);
    await expect(service.reveal('s1', 'me')).resolves.toEqual({ method: 'upi', upiId: 'ravi.k@okaxis', holderName: 'Ravi K' });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'staff_salary_account.revealed' }));
    const mine = await service.mine('s1');
    expect(JSON.stringify(mine)).not.toContain('ravi.k');
    expect(mine.account).toMatchObject({ masked: 'r***@okaxis' });
  });
});

describe('Codex P1: the real line of a payment whose matched credit was voided goes back to it', () => {
  function setup(over: { voided?: boolean; live?: boolean; payment?: Record<string, unknown> } = {}) {
    const credit = { id: 'bc2', bankUtr: '431212008899', amountPaise: 49_900, receivedAt: NOW, status: 'unmatched', source: 'finance_manual', updatedAt: NOW };
    const prisma = {
      staff: { findUnique: jest.fn().mockResolvedValue({ id: 'me', role: 'finance' }) },
      bankCredit: {
        findUnique: jest.fn().mockResolvedValue(credit),
        findFirst: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.status === 'void' ? (over.voided === false ? null : { id: 'bc1' }) : where.matchedPaymentId ? (over.live ? { id: 'bcx' } : null) : null)),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({ ...credit, status: 'matched', matchedPaymentId: 'p1' }),
        findMany: jest.fn().mockResolvedValue([{ voidedMatchedPaymentId: 'p1', voidedAt: NOW, voidedUtr: '431212008877' }]),
      },
      payment: {
        findUnique: jest.fn().mockResolvedValue({ id: 'p1', code: 'PAY-1', status: 'succeeded', amount: 49_900, expectedAmountPaise: 49_900, ...(over.payment ?? {}) }),
        findMany: jest.fn().mockResolvedValue([{ id: 'p1', code: 'PAY-1', type: 'activation', amount: 49_900, expectedAmountPaise: 49_900, jobSeeker: { code: 'JS-00001', name: 'Ravi' }, business: null }]),
        findFirst: jest.fn().mockResolvedValue(null),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        create: jest.fn(),
      },
      expense: { findFirst: jest.fn().mockResolvedValue(null) },
      payrollLine: { findFirst: jest.fn().mockResolvedValue(null) },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([{ id: 'f1' }]), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    };
    const audit = { log: jest.fn().mockResolvedValue(undefined) };
    return { prisma, audit, service: new BankCreditFixService(prisma as never, audit as never, { assertOpenOn: jest.fn() } as never, { refreshBell: jest.fn() } as never) };
  }

  it('Match lists the payment waiting for its real line, and linking it creates no payment', async () => {
    const { service, prisma, audit } = setup();
    const list = await service.voidedPayments('bc2', 'me');
    expect(list.rows).toEqual([expect.objectContaining({ paymentId: 'p1', paymentCode: 'PAY-1', voidedUtr: '431212008877' })]);
    await service.relinkVoided('bc2', { paymentId: 'p1' }, 'me', NOW);
    expect(prisma.bankCredit.updateMany).toHaveBeenCalledWith({ where: { id: 'bc2', status: 'unmatched', matchedPaymentId: null }, data: { status: 'matched', matchedPaymentId: 'p1' } });
    expect(prisma.payment.updateMany).toHaveBeenCalledWith({ where: { id: 'p1', status: 'succeeded' }, data: { bankUtr: '431212008899' } });
    expect(prisma.payment.create).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'bank_credit.relinked_after_void' }));
  });

  it('refuses a payment that still has a live credit or never had one voided, or a different amount', async () => {
    expect((await rejects(setup({ live: true }).service.relinkVoided('bc2', { paymentId: 'p1' }, 'me', NOW))).status).toBe(400);
    expect((await rejects(setup({ voided: false }).service.relinkVoided('bc2', { paymentId: 'p1' }, 'me', NOW))).status).toBe(400);
    expect((await rejects(setup({ payment: { amount: 50_000, expectedAmountPaise: 50_000 } }).service.relinkVoided('bc2', { paymentId: 'p1' }, 'me', NOW))).status).toBe(400);
  });
});

describe('Codex P1: adding the real line by its reference relinks instead of a duplicate refund', () => {
  it('matchNewCredit links the voided payment before the duplicate ₹499 path', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { PaymentService } = require('../payment/payment.service');
    const paid = { id: 'p1', code: 'PAY-1', type: 'activation', method: 'upi_direct', status: 'succeeded', jobSeekerId: 'j1', amount: 49_900, expectedAmountPaise: 49_900, upiReference: 'LB-JS1', city: 'Bengaluru' };
    const prisma = {
      payment: { findMany: jest.fn().mockResolvedValue([paid]), updateMany: jest.fn().mockResolvedValue({ count: 1 }), create: jest.fn() },
      bankCredit: {
        findFirst: jest.fn().mockImplementation(({ where }) => Promise.resolve(where.status === 'void' ? { id: 'bc1' } : null)),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      reviewFlag: { findMany: jest.fn().mockResolvedValue([]), updateMany: jest.fn() },
    };
    const service = Object.create(PaymentService.prototype);
    Object.assign(service, { prisma, auditService: { log: jest.fn() }, reviewFlagService: { raise: jest.fn() } });
    const refund = jest.spyOn(service, 'refundDuplicateActivationPayment');
    const res = await service.matchNewCredit('bc2', { bankUtr: '431212008899', amountPaise: 49_900, receivedAt: NOW, remark: 'UPI LB-JS1' }, { at: NOW, note: null }, 'finance_manual', 'fin');
    expect(res).toMatchObject({ status: 'succeeded', reason: 'relinked_after_void', paymentId: 'p1' });
    expect(refund).not.toHaveBeenCalled();
    expect(prisma.payment.create).not.toHaveBeenCalled();
  });
});

void ConflictException;
