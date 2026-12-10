import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

type Db = {
  payment: { findFirst: (args: Prisma.PaymentFindFirstArgs) => Promise<{ id: string; code: string } | null> };
  bankCredit: { findFirst: (args: Prisma.BankCreditFindFirstArgs) => Promise<{ id: string; bankUtr: string; returnedUtr: string | null } | null> };
  expense: { findFirst: (args: Prisma.ExpenseFindFirstArgs) => Promise<{ code: string } | null> };
  payrollLine: { findFirst: (args: Prisma.PayrollLineFindFirstArgs) => Promise<{ staffCode: string } | null> };
  staffSettlement: { findFirst: (args: Prisma.StaffSettlementFindFirstArgs) => Promise<{ id: string } | null> };
};

/**
 * One bank or UPI reference (UTR) is one movement of money (Phase 22 Part B).
 * The one check every place that records a UTR uses: payments in and out
 * (Payment.bankUtr), bank credits and money returned (BankCredit.bankUtr /
 * returnedUtr), expenses paid from the bank, and salaries (PayrollLine.utr).
 * `allow` names the records that may already carry this UTR (a credit and the
 * payment it is matched to share the bank's UTR).
 */
export async function assertUtrUnused(
  db: unknown,
  utrValue: string,
  allow: { paymentId?: string; bankCreditId?: string } = {},
): Promise<void> {
  const utr = utrValue.trim();
  if (!utr) return;
  const d = db as Partial<Db>;
  // Every model is asked. Only under Jest (NODE_ENV=test) may a test double
  // that fakes some of them answer "none" for the rest; anywhere else a
  // missing model is a fault, so the check fails loudly instead of passing.
  const ask = <K extends keyof Db>(name: K): Db[K] | null => {
    if (d[name]?.findFirst) return d[name] as Db[K];
    if (process.env.NODE_ENV === 'test') return null;
    throw new Error(`UTR check: the database has no ${String(name)} model`);
  };
  const [paymentDb, creditDb, expenseDb, salaryDb, settlementDb] = [ask('payment'), ask('bankCredit'), ask('expense'), ask('payrollLine'), ask('staffSettlement')];
  const [paymentHit, creditHit, expense, salary, settlement] = await Promise.all([
    paymentDb ? paymentDb.findFirst({ where: { bankUtr: utr, ...(allow.paymentId ? { NOT: { id: allow.paymentId } } : {}) }, select: { id: true, code: true } }) : null,
    creditDb
      ? creditDb.findFirst({
          where: { OR: [{ bankUtr: utr }, { returnedUtr: utr }], ...(allow.bankCreditId ? { NOT: { id: allow.bankCreditId } } : {}) },
          select: { id: true, bankUtr: true, returnedUtr: true },
        })
      : null,
    expenseDb ? expenseDb.findFirst({ where: { paymentReference: utr, status: 'paid', NOT: { paidFrom: 'cash' } }, select: { code: true } }) : null,
    salaryDb ? salaryDb.findFirst({ where: { utr }, select: { staffCode: true } }) : null,
    settlementDb ? settlementDb.findFirst({ where: { paidRef: utr }, select: { id: true } }) : null,
  ]);
  // The records allowed to carry this UTR never count (checked again here, not only in the query).
  const payment = paymentHit && paymentHit.id !== allow.paymentId ? paymentHit : null;
  const credit = creditHit && creditHit.id !== allow.bankCreditId ? creditHit : null;
  const where = payment
    ? `payment ${payment.code}`
    : credit
      ? credit.returnedUtr === utr
        ? `money returned for credit ${credit.bankUtr}`
        : `bank credit ${credit.bankUtr}`
      : expense
        ? `expense ${expense.code}`
        : salary
          ? `the salary of ${salary.staffCode}`
          : settlement
            ? 'a final settlement'
            : null;
  if (where) throw utrUsed(utr, where);
}

export function utrUsed(utr: string, where?: string): ConflictException {
  return new ConflictException({
    statusCode: 409,
    error: 'Conflict',
    code: 'utr_already_used',
    message: `UTR '${utr}' has already been used${where ? ` on ${where}` : ''}. Check the reference from the bank or UPI app.`,
  });
}

/**
 * One spelling for a bank UTR / reference: no spaces anywhere, upper case.
 * "4312 1200 8877" typed from a statement and "431212008877" from the bank's
 * feed are the same credit.
 */
export function normaliseUtr(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, '').toUpperCase();
}

/** A unique-index clash on a UTR column (two saves racing) becomes the same 409. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002';
}

/** A UPI / IMPS reference (RRN) is 12 digits. */
export const UPI_UTR_PATTERN = /^\d{12}$/;
/** Any bank reference: 6 to 30 letters and numbers (the salary rule since Phase 22 Part B). */
export const UTR_PATTERN = /^[A-Za-z0-9]{6,30}$/;

/**
 * 5 Dec 2026: the one shape check for a UTR typed on any form (statement credit, payout, refund,
 * money returned, bill, salary) — the same rule salaries always had. Spaces typed from a statement
 * are ignored. A UPI / IMPS UTR is 12 digits; NEFT / RTGS and other bank references are 6 to 30
 * letters and numbers, so those pass too (the screen warns when it is not 12 digits).
 */
export function assertUtrShape(value: string, what = 'UTR'): string {
  const utr = (value ?? '').replace(/\s+/g, '');
  if (!UTR_PATTERN.test(utr)) {
    throw new BadRequestException({
      statusCode: 400,
      error: 'Bad Request',
      code: 'utr_shape',
      message: `A ${what} is 6 to 30 letters and numbers (a UPI / IMPS UTR is 12 digits). Check what you typed: '${utr.slice(0, 40)}'.`,
    });
  }
  return utr;
}
