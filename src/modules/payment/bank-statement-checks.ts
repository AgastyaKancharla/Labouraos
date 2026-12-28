import type { ParsedStatement } from './bank-statement-csv';

/**
 * Checks on a whole statement and the words about it (28 Dec 2026, B08). Pure: numbers in, words out. All money is whole paise.
 */

/** "₹10,185.18", "₹499" (paise only when there are some), Indian grouping. */
export function inr(paise: number): string {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  const rupees = String(Math.floor(abs / 100));
  const rest = abs % 100;
  const last3 = rupees.slice(-3);
  const head = rupees.slice(0, -3);
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${sign}₹${grouped}${rest ? `.${String(rest).padStart(2, '0')}` : ''}`;
}

export type BalanceStatus = 'ok' | 'differs' | 'not_checked';

export interface BalanceCheck {
  status: BalanceStatus;
  openingPaise: number | null;
  closingPaise: number | null;
  /** All money in and all money out on the lines read. */
  creditsPaise: number;
  debitsPaise: number;
  /** opening + in - out. */
  expectedClosingPaise: number | null;
  /** closing - expected (0 when it adds up). */
  differencePaise: number | null;
  /** One plain sentence for the screen. */
  words: string;
}

/**
 * opening + money in - money out = closing, over every line of the file (a line already in the books counts too: it is the
 * statement's own arithmetic). Not claimed when the file has no opening and closing balance or a line could not be read. The
 * statement's own "Total" line, when it has one, must agree with the lines as well.
 */
export function checkBalance(parsed: ParsedStatement): BalanceCheck {
  const credits = parsed.rows.filter((r) => r.direction === 'credit' && r.amountPaise !== null).reduce((a, r) => a + (r.amountPaise as number), 0);
  const debits = parsed.rows.filter((r) => r.direction === 'debit' && r.amountPaise !== null).reduce((a, r) => a + (r.amountPaise as number), 0);
  const unknown = parsed.rows.filter((r) => r.direction === null || r.amountPaise === null).length;
  const opening = parsed.openingPaise ?? null;
  const closing = parsed.closingPaise ?? null;
  const base = { openingPaise: opening, closingPaise: closing, creditsPaise: credits, debitsPaise: debits };
  if (opening === null || closing === null) {
    return { ...base, status: 'not_checked', expectedClosingPaise: null, differencePaise: null, words: 'This file has no opening and closing balance, so the totals could not be checked against the bank.' };
  }
  const expected = opening + credits - debits;
  const difference = closing - expected;
  const totals = parsed.totals ?? null;
  const totalsOff = Boolean(totals && ((totals.debitPaise !== null && totals.debitPaise !== debits) || (totals.creditPaise !== null && totals.creditPaise !== credits)));
  if (unknown > 0) {
    return {
      ...base,
      status: 'not_checked',
      expectedClosingPaise: expected,
      differencePaise: difference,
      words: `${unknown} ${unknown === 1 ? 'line' : 'lines'} could not be read, so the balance could not be checked. Opening ${inr(opening)} + money in ${inr(credits)} − money out ${inr(debits)} on the lines that were read is ${inr(expected)}; the statement closes at ${inr(closing)}.`,
    };
  }
  if (difference === 0 && !totalsOff) {
    return { ...base, status: 'ok', expectedClosingPaise: expected, differencePaise: 0, words: `Balance check passed: opening ${inr(opening)} + money in ${inr(credits)} − money out ${inr(debits)} = closing ${inr(closing)}.` };
  }
  const why = difference !== 0
    ? `Opening ${inr(opening)} + money in ${inr(credits)} − money out ${inr(debits)} should give ${inr(expected)}, but the statement closes at ${inr(closing)} (${inr(Math.abs(difference))} ${difference > 0 ? 'more' : 'less'}).`
    : `The statement's own Total line (money out ${inr(totals?.debitPaise ?? 0)}, money in ${inr(totals?.creditPaise ?? 0)}) does not match the lines read (money out ${inr(debits)}, money in ${inr(credits)}).`;
  return { ...base, status: 'differs', expectedClosingPaise: expected, differencePaise: difference, words: `Balance check FAILED. ${why} A line may be missing or read wrongly: check before you add these lines.` };
}

const DAY_MS = 86_400_000;
const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const dayText = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * The days that no statement covers, between this statement and the ones already uploaded. Each earlier statement covers its first
 * to last day. Only the gaps right next to this statement are named (the stretch before it and the stretch after it).
 */
export function missingDaysBetween(earlier: Array<{ fromDay: string | null; toDay: string | null }>, current: { fromDay: string | null; toDay: string | null }): string[] {
  if (!current.fromDay || !current.toDay) return [];
  const ranges = earlier.filter((r): r is { fromDay: string; toDay: string } => Boolean(r.fromDay && r.toDay)).map((r) => [dayNumber(r.fromDay), dayNumber(r.toDay)] as const);
  if (ranges.length === 0) return [];
  const from = dayNumber(current.fromDay);
  const to = dayNumber(current.toDay);
  const covered = (d: number) => ranges.some(([a, b]) => d >= a && d <= b);
  const days: number[] = [];
  // Before this statement: back to the end of the nearest earlier statement.
  const endsBefore = ranges.map(([, b]) => b).filter((b) => b < from);
  if (endsBefore.length && !covered(from - 1)) {
    for (let d = Math.max(...endsBefore) + 1; d < from; d += 1) if (!covered(d)) days.push(d);
  }
  // After this statement: up to the start of the nearest later statement.
  const startsAfter = ranges.map(([a]) => a).filter((a) => a > to);
  if (startsAfter.length && !covered(to + 1)) {
    for (let d = to + 1; d < Math.min(...startsAfter); d += 1) if (!covered(d)) days.push(d);
  }
  return [...new Set(days)].sort((a, b) => a - b).map(dayText);
}

/** `['2026-12-19','2026-12-20']` → "19 and 20 Dec are missing". */
export function describeMissingDays(days: string[]): string {
  if (days.length === 0) return '';
  const nums = days.map(dayNumber).sort((a, b) => a - b);
  const runs: Array<[number, number]> = [];
  for (const n of nums) {
    const last = runs[runs.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else runs.push([n, n]);
  }
  const part = (n: number, withMonth: boolean) => {
    const d = new Date(n * DAY_MS);
    return `${d.getUTCDate()}${withMonth ? ` ${MONTHS[d.getUTCMonth()]}` : ''}`;
  };
  const sameMonth = (a: number, b: number) => new Date(a * DAY_MS).getUTCMonth() === new Date(b * DAY_MS).getUTCMonth();
  const words = runs.map(([a, b]) => {
    if (a === b) return part(a, true);
    if (b === a + 1) return sameMonth(a, b) ? `${part(a, false)} and ${part(b, true)}` : `${part(a, true)} and ${part(b, true)}`;
    return sameMonth(a, b) ? `${part(a, false)} to ${part(b, true)}` : `${part(a, true)} to ${part(b, true)}`;
  });
  const joined = words.join(', ');
  return `${joined} ${days.length === 1 ? 'is' : 'are'} missing`;
}

export interface UploadCounts {
  lines: number;
  newCredits: number;
  linkedByThemselves: number;
  stillWaiting: number;
  alreadyInBooks: number;
  newMoneyOut: number;
  unreadable: number;
}

/** "40 lines: 17 new, 9 linked by themselves, 14 still waiting (22 already in the books, 2 money out kept)". */
export function uploadSentence(c: UploadCounts): string {
  const main = `${c.lines} ${c.lines === 1 ? 'line' : 'lines'}: ${c.newCredits} new, ${c.linkedByThemselves} linked by themselves, ${c.stillWaiting} still waiting`;
  const extra: string[] = [];
  if (c.alreadyInBooks > 0) extra.push(`${c.alreadyInBooks} already in the books`);
  if (c.newMoneyOut > 0) extra.push(`${c.newMoneyOut} money out kept`);
  if (c.unreadable > 0) extra.push(`${c.unreadable} had a problem and ${c.unreadable === 1 ? 'was' : 'were'} not added`);
  return extra.length ? `${main} (${extra.join(', ')})` : main;
}

/** Every day between the first and the last uploaded statement that no statement covers (days inside a statement's own period count as covered). */
export function missingDaysOverall(ranges: Array<{ fromDay: string | null; toDay: string | null }>): string[] {
  const list = ranges.filter((r): r is { fromDay: string; toDay: string } => Boolean(r.fromDay && r.toDay)).map((r) => [dayNumber(r.fromDay), dayNumber(r.toDay)] as const).sort((a, b) => a[0] - b[0]);
  const days: number[] = [];
  let end = list.length ? list[0][1] : 0;
  for (const [a, b] of list.slice(1)) {
    for (let d = end + 1; d < a && days.length < 366; d += 1) days.push(d);
    end = Math.max(end, b);
  }
  return days.map(dayText);
}
