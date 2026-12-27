import { createHash } from 'crypto';
import type { PdfItem } from './statement-pdf-text';
import {
  describeCredit,
  findUtr,
  maskLongNumbers,
  MAX_STATEMENT_ROWS,
  parseStatementDate,
  parseStatementPaise,
  parseUpiNarration,
  StatementFormatError,
  type ParsedStatement,
  type StatementRow,
} from './bank-statement-csv';

/**
 * AU Small Finance Bank statement PDF (28 Dec 2026, B08), read from the text positions pdf.js gives. The layout (checked on the two
 * statements Finance downloaded on 26 Dec; the sample used in the tests copies its column positions, not its numbers):
 *
 *   heading   Opening Balance(₹) : x    Closing Balance(₹) : y    Statement Period : 21 Dec 2026 to 26 Dec 2026
 *   columns   Transaction Date | Value Date | Description/ Narration | Cheque/ Reference No. | Debit (₹) | Credit (₹) | Balance (₹)
 *             (repeated at the top of every page; an empty Debit or Credit cell prints "-")
 *   a line    the date, the narration (wrapped over 2 or 3 rows, even in the middle of a word), the reference number, one amount
 *             and the balance after it, all on the first row
 *   end       a "Total" row with the statement's total money out and money in
 *
 * Money in or out is read from the column the amount stands in and checked against the balance (the balance after a line is the
 * balance before it plus or minus the amount). A line where the two disagree is reported as unreadable, never guessed.
 */
const MONEY = /^(?:\d{1,3}(?:,\d{2,3})+|\d+)\.\d{2}$/;
const DATE_ITEM = /^\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4}$/;
/** A wrapped row starts within this many points under the row above it (a new line starts about 19 or more below). */
const WRAP_GAP = 13;

interface Row {
  y: number;
  items: PdfItem[];
}

interface Columns {
  valueX: number;
  /** Where the narration column starts and the reference and money columns start. */
  narrLeft: number;
  refLeft: number;
  moneyLeft: number;
  debitCenter: number;
  creditCenter: number;
  balanceCenter: number;
}

function groupRows(items: PdfItem[]): Row[] {
  const sorted = [...items].filter((i) => i.s.trim() !== '').sort((a, b) => b.y - a.y || a.x - b.x);
  const rows: Row[] = [];
  for (const it of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last.y - it.y) <= 2.5) last.items.push(it);
    else rows.push({ y: it.y, items: [it] });
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x);
  return rows;
}

function findColumns(rows: Row[]): Columns | null {
  for (const row of rows) {
    const find = (re: RegExp) => row.items.find((i) => re.test(i.s.trim()));
    const debit = find(/^debit/i);
    const credit = find(/^credit/i);
    const balance = find(/^balance/i);
    const value = find(/^value\s*date/i);
    const cheque = find(/^cheque|^ref/i);
    if (debit && credit && balance && value && cheque) {
      return {
        valueX: value.x,
        narrLeft: value.x + value.w + 5,
        refLeft: cheque.x - 8,
        moneyLeft: debit.x - 15,
        debitCenter: debit.x + debit.w / 2,
        creditCenter: credit.x + credit.w / 2,
        balanceCenter: balance.x + balance.w / 2,
      };
    }
  }
  return null;
}

/** Wrapped narration rows are joined as the bank cut them: a cut inside a word or a number adds nothing; "from" + "PhonePe" adds a space. */
function joinWrapped(parts: string[]): string {
  let out = '';
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    if (out && /[a-z]$/.test(out) && /^[A-Z]/.test(part)) out += ' ';
    out += part;
  }
  return out;
}

function columnOf(item: PdfItem, cols: Columns): 'debit' | 'credit' | 'balance' {
  const c = item.x + item.w / 2;
  const d = (x: number) => Math.abs(c - x);
  const best = Math.min(d(cols.debitCenter), d(cols.creditCenter), d(cols.balanceCenter));
  return best === d(cols.debitCenter) ? 'debit' : best === d(cols.creditCenter) ? 'credit' : 'balance';
}

export function parseAuStatementPdf(pages: PdfItem[][]): ParsedStatement {
  let cols: Columns | null = null;
  let openingPaise: number | null = null;
  let closingPaise: number | null = null;
  let periodFrom: string | null = null;
  let periodTo: string | null = null;
  let totals: { debitPaise: number | null; creditPaise: number | null } | null = null;
  const rows: StatementRow[] = [];
  let seq = 0;
  let sawTransaction = false;

  for (const items of pages) {
    const pageRows = groupRows(items);
    cols = findColumns(pageRows) ?? cols;
    // The heading block sits on the first page only, but is looked for everywhere.
    // The heading block (read from the text of each row, so it does not matter how pdf.js cut the row into pieces).
    for (const row of pageRows) {
      if (row.items.some((i) => i.x < 20 && DATE_ITEM.test(i.s.trim()))) continue;
      const text = row.items.map((i) => i.s.trim()).join(' ');
      const balanceOf = (word: string) => {
        const m = new RegExp(`${word}\\s*balance[^:\\d]*:\\s*(?:₹\\s*)?((?:\\d{1,3}(?:,\\d{2,3})+|\\d+)\\.\\d{2})`, 'i').exec(text);
        return m ? parseStatementPaise(m[1]) : null;
      };
      if (openingPaise === null) openingPaise = balanceOf('opening');
      if (closingPaise === null) closingPaise = balanceOf('closing');
      if (periodFrom === null) {
        const m = /statement\s*period\s*:\s*(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\s+to\s+(\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/i.exec(text);
        if (m) {
          periodFrom = parseStatementDate(m[1])?.date ?? null;
          periodTo = parseStatementDate(m[2])?.date ?? null;
        }
      }
    }
    if (!cols) continue;
    const c = cols;
    let current: { rows: Row[]; date: string } | null = null;
    const flush = () => {
      if (!current) return;
      seq += 1;
      if (rows.length >= MAX_STATEMENT_ROWS) throw new StatementFormatError(`More than ${MAX_STATEMENT_ROWS} lines. Upload it in parts (a week or two of lines each).`);
      rows.push(buildLine(current.rows, current.date, seq, c));
      current = null;
    };
    let prevY = Number.POSITIVE_INFINITY;
    for (const row of pageRows) {
      const first = row.items[0];
      const isStart = Boolean(first) && first.x < c.valueX - 20 && DATE_ITEM.test(first.s.trim()) && parseStatementDate(first.s) !== null;
      const narrText = row.items.filter((i) => i.x >= c.narrLeft && i.x < c.refLeft).map((i) => i.s.trim()).join(' ');
      if (isStart) {
        flush();
        sawTransaction = true;
        current = { rows: [row], date: first.s.trim() };
      } else if (/^total$/i.test(narrText) && !row.items.some((i) => i.x < c.narrLeft)) {
        flush();
        const money = row.items.filter((i) => i.x >= c.moneyLeft && MONEY.test(i.s.trim()));
        const t = { debitPaise: null as number | null, creditPaise: null as number | null };
        for (const m of money) {
          const col = columnOf(m, c);
          if (col === 'debit') t.debitPaise = parseStatementPaise(m.s.trim());
          if (col === 'credit') t.creditPaise = parseStatementPaise(m.s.trim());
        }
        totals = t;
      } else if (current && prevY - row.y <= WRAP_GAP && row.items.every((i) => i.x >= c.narrLeft)) {
        current.rows.push(row);
      } else {
        flush();
      }
      prevY = row.y;
    }
    flush();
  }
  if (!cols || !sawTransaction) {
    throw new StatementFormatError('This PDF does not look like the AU Small Finance Bank statement (no Transaction Date, Debit, Credit and Balance heading was found). Download the account statement PDF from AU again, or upload the CSV.');
  }
  markBrokenChains(rows, openingPaise);
  const days = rows.map((r) => r.receivedAt?.slice(0, 10)).filter((d): d is string => Boolean(d)).sort();
  const fromDay = periodFrom ?? days[0] ?? null;
  const toDay = periodTo ?? days[days.length - 1] ?? null;
  return {
    rows,
    columns: ['Transaction Date', 'Description/ Narration', 'Cheque/ Reference No.', 'Debit', 'Credit', 'Balance'],
    skippedLines: 0,
    fileKind: 'pdf',
    openingPaise,
    closingPaise,
    fromDay,
    toDay,
    totals,
    balanceSource: openingPaise !== null && closingPaise !== null ? "the statement's own heading" : null,
  };
}

function buildLine(lineRows: Row[], dateText: string, line: number, c: Columns): StatementRow {
  const base: StatementRow = { line, kind: 'invalid', receivedAt: null, amountPaise: null, utr: null, payerName: null, remark: null, problem: null, direction: null, paidViaApp: null, payeeName: null, balancePaise: null };
  const date = parseStatementDate(dateText);
  if (!date) return { ...base, problem: `The date '${dateText.slice(0, 30)}' is not a date I can read` };
  const receivedAt = date.date;
  const all = lineRows.flatMap((r) => r.items);
  const narrParts = lineRows.map((r) => r.items.filter((i) => i.x >= c.narrLeft && i.x < c.refLeft).map((i) => i.s.trim()).join(' '));
  const narration = joinWrapped(narrParts).slice(0, 500);
  const reference = lineRows
    .flatMap((r) => r.items.filter((i) => i.x >= c.refLeft && i.x < c.moneyLeft))
    .map((i) => i.s.trim())
    .join('')
    .replace(/\s+/g, '');
  const moneyItems = all.filter((i) => i.x >= c.moneyLeft).map((i) => ({ item: i, text: i.s.trim() }));
  const amounts: Record<'debit' | 'credit' | 'balance', number[]> = { debit: [], credit: [], balance: [] };
  for (const m of moneyItems) {
    if (!MONEY.test(m.text)) continue;
    const paise = parseStatementPaise(m.text);
    if (paise !== null) amounts[columnOf(m.item, c)].push(paise);
  }
  if (amounts.balance.length !== 1) return { ...base, receivedAt, remark: narration || null, problem: 'The balance on this line could not be read' };
  const balancePaise = amounts.balance[0];
  const hasDebit = amounts.debit.length === 1 && amounts.debit[0] > 0;
  const hasCredit = amounts.credit.length === 1 && amounts.credit[0] > 0;
  if (amounts.debit.length > 1 || amounts.credit.length > 1 || (hasDebit && hasCredit) || (!hasDebit && !hasCredit)) {
    return { ...base, receivedAt, balancePaise, remark: narration || null, problem: 'Could not tell if this line is money in or out' };
  }
  const direction = hasCredit ? 'credit' : 'debit';
  const amountPaise = hasCredit ? amounts.credit[0] : amounts.debit[0];
  const upi = parseUpiNarration(narration);
  const withDirection: StatementRow = { ...base, receivedAt, amountPaise, direction, balancePaise };
  // The UPI number in the note and the one in the reference column must be the same number.
  if (upi && /^\d{12}$/.test(reference) && reference !== upi.utr) {
    return { ...withDirection, remark: maskLongNumbers(narration, []) || null, problem: 'The UPI number in the note and the one in the reference column are different' };
  }
  if (upi && ((direction === 'credit') !== (upi.direction === 'credit'))) {
    return { ...withDirection, remark: maskLongNumbers(narration, [upi.utr]) || null, problem: 'The note says money ' + (upi.direction === 'credit' ? 'in' : 'out') + ' but the amount is in the ' + (direction === 'credit' ? 'Credit' : 'Debit') + ' column' };
  }
  const utr = upi?.utr ?? findUtr(reference, narration);
  if (direction === 'debit') {
    return { ...withDirection, kind: 'debit', utr, payeeName: upi?.name ?? null, remark: maskLongNumbers(narration, utr ? [utr] : []) || null };
  }
  if (!utr) return { ...withDirection, remark: maskLongNumbers(narration, []) || null, problem: 'No UTR / reference found on this line' };
  return { ...withDirection, kind: 'credit', utr, ...describeCredit(narration, utr, true) };
}

/**
 * The balance after a line is the balance before it plus (money in) or minus (money out) the amount. A line whose column and balance
 * disagree, where the other direction would fit exactly, is not trusted: it is reported as unreadable. A line that fits neither way
 * has a line missing before it (the balance check at the end says so); it is left as it is.
 */
function markBrokenChains(rows: StatementRow[], opening: number | null) {
  let before = opening;
  for (const r of rows) {
    if (r.balancePaise === null) {
      before = null;
      continue;
    }
    if (before !== null && r.amountPaise !== null && r.direction !== null && r.kind !== 'invalid') {
      const fits = (d: 'credit' | 'debit') => before! + (d === 'credit' ? 1 : -1) * r.amountPaise! === r.balancePaise;
      const other = r.direction === 'credit' ? 'debit' : 'credit';
      if (!fits(r.direction) && fits(other)) {
        r.kind = 'invalid';
        r.problem = 'The amount column says money ' + (r.direction === 'credit' ? 'in' : 'out') + ' but the balance moved the other way';
      }
    }
    before = r.balancePaise;
  }
}

/** A key for a statement line with no UTR (a card fee, a charge): the same line read again gives the same key. */
export function lineFingerprint(parts: { receivedAt: string; amountPaise: number; balancePaise: number | null; narration: string | null }, occurrence: number): string {
  const text = [parts.receivedAt.slice(0, 10), parts.amountPaise, parts.balancePaise ?? '', (parts.narration ?? '').replace(/\s+/g, '').toUpperCase()].join('|');
  return `line:${createHash('sha256').update(text).digest('hex').slice(0, 24)}#${occurrence}`;
}
