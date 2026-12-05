import { RECEIVED_STATUSES as RECEIVED } from '../ceo-portal/ceo-common';
import { istDay } from './finance-rules';

const OUT_TYPES = ['refund', 'duplicate_refund', 'referral_payout', 'joining_reward'];

type Row<K extends string> = Promise<Partial<Record<K, Date | null>> | null>;
type Db = {
  bankOpeningBalance?: { findUnique: (a: unknown) => Promise<{ day: string } | null> };
  bankCredit: { findFirst: (a: unknown) => Row<'receivedAt'> };
  payment: { findFirst: (a: unknown) => Row<'paidAt'> };
  expense: { findFirst: (a: unknown) => Row<'paidAt'> };
  payrollLine: { findFirst: (a: unknown) => Row<'paidAt'> };
};

/**
 * The IST day of the first movement in our books, of any kind the Bank view counts: a statement
 * credit, a payment out, a bill paid from the bank, a salary paid from the bank. Null when the books
 * hold nothing yet.
 */
export async function firstMovementDay(db: unknown): Promise<string | null> {
  const d = db as Db;
  const [credit, out, bill, salary] = await Promise.all([
    d.bankCredit.findFirst({ where: { NOT: { status: 'void' } }, orderBy: { receivedAt: 'asc' }, select: { receivedAt: true } }),
    d.payment.findFirst({ where: { type: { in: OUT_TYPES }, status: { in: RECEIVED }, paidAt: { not: null } }, orderBy: { paidAt: 'asc' }, select: { paidAt: true } }),
    d.expense?.findFirst ? d.expense.findFirst({ where: { status: 'paid', paidAt: { not: null }, NOT: { paidFrom: 'cash' } }, orderBy: { paidAt: 'asc' }, select: { paidAt: true } }) : null,
    d.payrollLine?.findFirst ? d.payrollLine.findFirst({ where: { status: 'paid', paidAt: { not: null }, netPaise: { gt: 0 }, NOT: { paidFrom: 'cash' } }, orderBy: { paidAt: 'asc' }, select: { paidAt: true } }) : null,
  ]);
  const firsts = [credit?.receivedAt, out?.paidAt, bill?.paidAt, salary?.paidAt].filter((x): x is Date => x instanceof Date).map((x) => istDay(x));
  return firsts.length ? firsts.sort()[0] : null;
}

/**
 * P2-01 (owner via the coordinator, 5 Dec 2026): the ONE rule for the first bank day that needs
 * closing — the opening balance's day when it is set, otherwise the first day with any money in
 * our books. Days before it need no closing (Bank, the close guard and the Month-end checklist all
 * use this), and it is the default day of the opening balance form.
 */
export async function booksStartDay(db: unknown): Promise<string | null> {
  const d = db as Db;
  const ob = d.bankOpeningBalance?.findUnique ? await d.bankOpeningBalance.findUnique({ where: { singleton: 'bank' }, select: { day: true } }) : null;
  return ob?.day ?? firstMovementDay(db);
}
