/**
 * Bank statement CSV reader (10 Dec 2026). Finance used to type each credit; now the bank's statement file is read here and
 * every money-in line becomes one credit through the same checks as a typed one (UTR shape, no second credit for a UTR,
 * automatic matching by payment reference).
 *
 * Pure text in, rows out: no database, no guesses about the money. A line that cannot be read with certainty is reported as
 * `invalid` with the reason, never added half-right. Banks differ, so columns are found by their heading words:
 *   date          Date, Txn Date, Transaction Date, Value Date, Posting Date
 *   narration     Description, Narration, Particulars, Remarks, Details
 *   reference     Ref No, Reference, Chq/Ref No, UTR, Transaction ID
 *   money in      Credit, Deposit(s), Cr Amount     money out: Debit, Withdrawal(s), Dr Amount
 *   or one Amount column with a Dr/Cr or Type column
 */
export const MAX_STATEMENT_BYTES = 90_000;
export const MAX_STATEMENT_ROWS = 800;

export type StatementRowKind = 'credit' | 'debit' | 'invalid';

export interface StatementRow {
  /** 1-based line in the file, so Finance can find it. */
  line: number;
  kind: StatementRowKind;
  /** India date `YYYY-MM-DD`, or with a time `YYYY-MM-DDTHH:MM:SS+05:30`. */
  receivedAt: string | null;
  amountPaise: number | null;
  utr: string | null;
  /** The payer (never our own name: "LABOURA" on an AU line is the receiver). Money in only. */
  payerName: string | null;
  remark: string | null;
  /** Why a line is `invalid` (kept for debits too: empty). */
  problem: string | null;
  /** 28 Dec 2026 (B08): money in or out, also for a line that could not be read in full (its amount still counts in the balance check). */
  direction: 'credit' | 'debit' | null;
  /** The app the customer paid with ("Paid via PhonePe" on an AU line). */
  paidViaApp: string | null;
  /** Who the money went to (a money-out line: `UPI/DR/<utr>/<payee>/...`). */
  payeeName: string | null;
  /** The balance after this line, when the file has a balance column. */
  balancePaise: number | null;
}

export interface ParsedStatement {
  rows: StatementRow[];
  /** The heading names that were used, for the screen ("Date, Narration, Credit"). */
  columns: string[];
  /** Lines before the heading row and blank lines are not counted anywhere. */
  skippedLines: number;
  /** pdf or csv. */
  fileKind?: 'pdf' | 'csv';
  /** The statement's own opening and closing balance (its heading, or the balance column's chain); null when the file has neither. */
  openingPaise?: number | null;
  closingPaise?: number | null;
  /** The first and last day the statement covers (India days). */
  fromDay?: string | null;
  toDay?: string | null;
  /** The statement's own "Total" line (money out, money in), when it prints one. */
  totals?: { debitPaise: number | null; creditPaise: number | null } | null;
  /** Where the opening and closing balance came from, in words. */
  balanceSource?: string | null;
}

/** Our own names on a bank line: the receiver, never a payer. COMPANY_UPI_PAYEE_NAME is added when it is set. */
export function isOwnName(name: string | null | undefined): boolean {
  if (!name) return false;
  const clean = (x: string) => x.toUpperCase().replace(/[^A-Z0-9]+/g, ' ').trim();
  const n = clean(name);
  if (!n) return false;
  const own = ['LABOURA', 'LABOURA PRIVATE LIMITED', 'LABOURA PVT LTD', 'LABOURA PVT', 'LABOURA PRIVATE'];
  const fromEnv = process.env.COMPANY_UPI_PAYEE_NAME ? clean(process.env.COMPANY_UPI_PAYEE_NAME) : '';
  if (fromEnv) own.push(fromEnv);
  return own.includes(n);
}

/** "Paid via PhonePe" → "PhonePe". Null when the note is anything else. */
export function findPaidViaApp(note: string | null | undefined): string | null {
  if (!note) return null;
  const m = /^paid\s*via\s+([A-Za-z0-9][A-Za-z0-9 .&-]{1,30})$/i.exec(note.trim());
  return m ? m[1].trim() : null;
}

/** A money line `UPI/CR/<12-digit>/<name>/<bank>/<account>/<note>` (CR or DR), whitespace from a wrapped PDF cell tolerated. */
export function parseUpiNarration(narration: string): { direction: 'credit' | 'debit'; utr: string; name: string | null; note: string | null } | null {
  const parts = narration.replace(/\s*\/\s*/g, '/').split('/').map((p) => p.trim());
  if (parts.length < 4 || parts[0].toUpperCase() !== 'UPI') return null;
  const dir = parts[1].toUpperCase();
  if (dir !== 'CR' && dir !== 'DR') return null;
  const utr = parts[2].replace(/\s+/g, '');
  if (!/^\d{12}$/.test(utr)) return null;
  const name = parts[3] || null;
  const note = parts.length >= 7 ? parts.slice(6).join('/').trim() || null : null;
  return { direction: dir === 'CR' ? 'credit' : 'debit', utr, name, note };
}

/**
 * Who paid, the note and the paying app of a money-in line. On an AU line (`UPI/CR/<utr>/LABOURA/AUBL/<our account>/Paid via PhonePe`)
 * the word after the number is the receiver, so there is no payer, the note is only what the customer wrote ("Paid via PhonePe" when
 * nothing was written) and the app goes in its own field. Any other line keeps its whole narration as the note.
 * `mask`: hide long numbers (account numbers) in the note, as the PDF reader does.
 */
export function describeCredit(narration: string, utr: string, mask: boolean): { payerName: string | null; remark: string | null; paidViaApp: string | null } {
  const upi = parseUpiNarration(narration);
  const tidy = (t: string | null) => (t ? (mask ? maskLongNumbers(t, [utr]) : t) || null : null);
  if (upi && upi.direction === 'credit' && isOwnName(upi.name)) {
    return { payerName: null, remark: tidy(upi.note), paidViaApp: findPaidViaApp(upi.note) };
  }
  return { payerName: findPayerName(narration, utr), remark: tidy(narration || null), paidViaApp: findPaidViaApp(upi?.note) };
}

/** Long numbers (account numbers, card numbers) are never kept in the books: all but the last 4 digits are hidden. The UTR stays. */
export function maskLongNumbers(text: string, keep: string[] = []): string {
  return text.replace(/\d[\d ]{7,}\d/g, (run) => {
    const digits = run.replace(/\s+/g, '');
    if (digits.length < 9 || keep.includes(digits)) return run;
    return `••••${digits.slice(-4)}`;
  });
}

export class StatementFormatError extends Error {}

/** Split one CSV text into rows of cells: quotes, doubled quotes, and `,` `;` or tab as the separator. */
export function splitCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const firstLines = clean.split('\n').slice(0, 15).join('\n');
  const count = (c: string) => (firstLines.match(new RegExp(c === '\t' ? '\t' : `\\${c}`, 'g')) ?? []).length;
  const delimiter = [',', ';', '\t'].map((d) => ({ d, n: count(d) })).sort((a, b) => b.n - a.n)[0].d;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9/ ]+/g, ' ').replace(/\s+/g, ' ').trim();

interface Columns {
  date: number;
  narration: number;
  ref: number;
  credit: number;
  debit: number;
  amount: number;
  type: number;
  balance: number;
}

function findColumns(header: string[]): Columns | null {
  const names = header.map(norm);
  const pick = (patterns: RegExp[]): number => {
    for (const p of patterns) {
      const i = names.findIndex((n) => p.test(n));
      if (i >= 0) return i;
    }
    return -1;
  };
  const cols: Columns = {
    date: pick([/^(transaction|txn|posting) date/, /^date$/, /^date /, /^value date/, / date$/]),
    narration: pick([/^(narration|description|particulars|transaction remarks|remarks|details)/, /narration|description|particulars/]),
    ref: pick([/^(chq|cheque)?\/?\s?ref/, /^utr/, /reference|ref no|utr|transaction id|txn id/]),
    credit: pick([/^(credit|deposit|cr)( amount| amt)?s?$/, /^credit/, /^deposit/, /\bcr amount|amount credited/]),
    debit: pick([/^(debit|withdrawal|dr)( amount| amt)?s?$/, /^debit/, /^withdrawal/, /\bdr amount|amount debited/]),
    amount: pick([/^amount$/, /^txn amount|^transaction amount/]),
    type: pick([/^(dr\/cr|cr\/dr|type|transaction type|txn type)$/, /dr\/cr|cr\/dr/]),
    balance: pick([/^(closing |running |available )?balance( \(.*\))?$/, /^balance/]),
  };
  if (cols.date < 0) return null;
  const hasMoney = cols.credit >= 0 || (cols.amount >= 0 && cols.type >= 0);
  return hasMoney ? cols : null;
}

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/** `04/12/2026`, `04-12-26`, `4 Dec 2026`, `04-Dec-2026`, `2026-12-04`, with an optional `HH:MM(:SS)`. India dates are day first. */
export function parseStatementDate(raw: string): { date: string; time: string | null } | null {
  const text = raw.trim().replace(/\s+/g, ' ');
  if (!text) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(text);
  let y: number, mo: number, d: number, rest: RegExpExecArray | null;
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    rest = m;
  } else if ((m = /^(\d{1,2})[/\-. ](\d{1,2})[/\-. ](\d{4}|\d{2})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(text))) {
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (y < 100) y += 2000;
    rest = m;
  } else if ((m = /^(\d{1,2})[ \-/]([A-Za-z]{3})[A-Za-z]*[ \-/,]+(\d{4}|\d{2})(?:[ T,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(text))) {
    const month = MONTHS[m[2].toLowerCase()];
    if (!month) return null;
    [d, mo, y] = [Number(m[1]), month, Number(m[3])];
    if (y < 100) y += 2000;
    rest = m;
  } else return null;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  if (probe.getUTCFullYear() !== y || probe.getUTCMonth() !== mo - 1 || probe.getUTCDate() !== d) return null;
  const date = `${String(y).padStart(4, '0')}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  let time: string | null = null;
  if (rest && rest[4] !== undefined && rest[5] !== undefined) {
    const hh = Number(rest[4]);
    const mm = Number(rest[5]);
    const ss = Number(rest[6] ?? 0);
    if (hh > 23 || mm > 59 || ss > 59) return null;
    // A time of exactly 00:00:00 is how many exports say "no time": the date alone is safer.
    if (hh + mm + ss > 0) time = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  }
  return { date, time };
}

/** "1,23,456.50", "₹ 500", "INR 499.00" → paise as a whole number, with no floating point. Null when it is not an amount. */
export function parseStatementPaise(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const text = raw.replace(/[₹,\s]|inr|rs\.?/gi, '').replace(/(cr|dr)$/i, '');
  if (text === '') return null;
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!m) return null;
  const rupees = Number(m[1]);
  const paise = Number((m[2] ?? '').padEnd(2, '0') || '0');
  const total = rupees * 100 + paise;
  return Number.isSafeInteger(total) ? total : null;
}

/** The bank's reference: the reference column when it looks like one, else the 12-digit UPI/IMPS number inside the narration. */
export function findUtr(ref: string, narration: string): string | null {
  const refText = ref.replace(/\s+/g, '').toUpperCase();
  if (/^\d{12}$/.test(refText)) return refText;
  // NEFT / RTGS / IMPS style references carry letters: 8 to 30 letters and numbers.
  if (/^[A-Z0-9]{8,30}$/.test(refText) && /[A-Z]/.test(refText) && /\d/.test(refText)) return refText;
  const inNarration = /(?<!\d)\d{12}(?!\d)/.exec(narration);
  if (inNarration) return inNarration[0];
  const inRef = /(?<!\d)\d{12}(?!\d)/.exec(ref);
  if (inRef) return inRef[0];
  // A plain number of 9 to 30 digits in the reference column (a cheque number is shorter).
  if (/^\d{9,30}$/.test(refText) && !/^0+$/.test(refText)) return refText;
  return null;
}

/** `UPI/CR/412345678901/ASHA K/...` → `ASHA K`. Null when the narration is not in that shape. */
export function findPayerName(narration: string, utr: string | null): string | null {
  if (!utr) return null;
  const parts = narration.split('/').map((p) => p.trim());
  const at = parts.indexOf(utr);
  const next = at >= 0 ? parts[at + 1] : undefined;
  // 28 Dec 2026 (B08): on an AU line the word after the number is the receiver (us), not the payer.
  if (next && /^[A-Za-z][A-Za-z .'-]{1,59}$/.test(next) && !isOwnName(next)) return next;
  return null;
}

export function parseStatementCsv(text: string): ParsedStatement {
  if (Buffer.byteLength(text, 'utf8') > MAX_STATEMENT_BYTES) {
    throw new StatementFormatError('That file is too big for one go. Upload it in parts (a week or two of lines each).');
  }
  const table = splitCsv(text);
  let headerAt = -1;
  let cols: Columns | null = null;
  for (let i = 0; i < Math.min(table.length, 40); i += 1) {
    const found = findColumns(table[i]);
    if (found) {
      headerAt = i;
      cols = found;
      break;
    }
  }
  if (!cols || headerAt < 0) {
    throw new StatementFormatError('Could not find the heading line. It needs a Date column and a Credit (or Amount with Dr/Cr) column.');
  }
  const header = table[headerAt];
  const columns = [cols.date, cols.narration, cols.ref, cols.credit, cols.debit, cols.amount, cols.type].filter((i) => i >= 0).map((i) => header[i].trim());
  const rows: StatementRow[] = [];
  let skippedLines = headerAt;
  for (let i = headerAt + 1; i < table.length; i += 1) {
    const cells = table[i];
    if (cells.every((c) => c.trim() === '')) {
      skippedLines += 1;
      continue;
    }
    const get = (idx: number) => (idx >= 0 ? (cells[idx] ?? '').trim() : '');
    const dateText = get(cols.date);
    // Closing balance, totals and legal footers carry no date: they are not lines.
    if (!dateText) {
      skippedLines += 1;
      continue;
    }
    if (rows.length >= MAX_STATEMENT_ROWS) {
      throw new StatementFormatError(`More than ${MAX_STATEMENT_ROWS} lines. Upload it in parts (a week or two of lines each).`);
    }
    const base: StatementRow = { line: i + 1, kind: 'invalid', receivedAt: null, amountPaise: null, utr: null, payerName: null, remark: null, problem: null, direction: null, paidViaApp: null, payeeName: null, balancePaise: cols.balance >= 0 ? parseStatementPaise(get(cols.balance)) : null };
    const date = parseStatementDate(dateText);
    if (!date) {
      rows.push({ ...base, problem: `The date '${dateText.slice(0, 30)}' is not a date I can read` });
      continue;
    }
    let credit = cols.credit >= 0 ? parseStatementPaise(get(cols.credit)) : null;
    let debit = cols.debit >= 0 ? parseStatementPaise(get(cols.debit)) : null;
    if (cols.credit < 0 && cols.amount >= 0) {
      const amount = parseStatementPaise(get(cols.amount));
      const kind = get(cols.type).toLowerCase();
      if (amount !== null && /^(cr|credit|c)\b/.test(kind)) credit = amount;
      else if (amount !== null && /^(dr|debit|d)\b/.test(kind)) debit = amount;
      else if (amount !== null) {
        rows.push({ ...base, problem: `Cannot tell if this line is money in or out ('${kind.slice(0, 12)}')` });
        continue;
      }
    }
    if (credit === null && debit !== null && debit > 0) {
      // 28 Dec 2026 (B08): a money-out line is kept (its UTR when it has one, who it went to, the balance after it).
      const out = get(cols.narration).slice(0, 500);
      const upi = parseUpiNarration(out);
      rows.push({
        ...base,
        kind: 'debit',
        direction: 'debit',
        receivedAt: date.time ? `${date.date}T${date.time}+05:30` : date.date,
        amountPaise: debit,
        utr: findUtr(get(cols.ref), out),
        payeeName: upi?.name ?? null,
        remark: out || null,
      });
      continue;
    }
    if (credit === null || credit <= 0) {
      if (debit === null || debit === 0) {
        // A line with neither: a heading repeated, an opening balance. Not money.
        skippedLines += 1;
        continue;
      }
    }
    if (credit === null || credit <= 0) {
      rows.push({ ...base, problem: 'No amount in the credit column' });
      continue;
    }
    const narration = get(cols.narration).slice(0, 500);
    const utr = findUtr(get(cols.ref), narration);
    const receivedAt = date.time ? `${date.date}T${date.time}+05:30` : date.date;
    if (!utr) {
      rows.push({ ...base, direction: 'credit', receivedAt, amountPaise: credit, remark: narration || null, problem: 'No UTR / reference found on this line' });
      continue;
    }
    rows.push({ ...base, kind: 'credit', direction: 'credit', receivedAt, amountPaise: credit, utr, ...describeCredit(narration, utr, false) });
  }
  const days = rows.map((r) => r.receivedAt?.slice(0, 10)).filter((d): d is string => Boolean(d)).sort();
  const balances = chainBalances(rows);
  return { rows, columns, skippedLines, fileKind: 'csv', openingPaise: balances?.openingPaise ?? null, closingPaise: balances?.closingPaise ?? null, fromDay: days[0] ?? null, toDay: days[days.length - 1] ?? null, totals: null, balanceSource: balances ? "the file's balance column" : null };
}

/**
 * Opening and closing balance from a balance column: only when every line has an amount, a direction and a balance and each
 * balance follows from the one before it (oldest line first, or newest first). Any gap and nothing is claimed (null).
 */
export function chainBalances(rows: StatementRow[]): { openingPaise: number; closingPaise: number } | null {
  if (rows.length === 0) return null;
  if (rows.some((r) => r.amountPaise === null || r.direction === null || r.balancePaise === null)) return null;
  const signed = (r: StatementRow) => (r.direction === 'credit' ? 1 : -1) * (r.amountPaise as number);
  const walk = (list: StatementRow[]): { openingPaise: number; closingPaise: number } | null => {
    const opening = (list[0].balancePaise as number) - signed(list[0]);
    let balance = opening;
    for (const r of list) {
      balance += signed(r);
      if (balance !== r.balancePaise) return null;
    }
    return { openingPaise: opening, closingPaise: balance };
  };
  return walk(rows) ?? walk([...rows].reverse());
}
