import { makePdf, type PdfRun } from './statement-pdf';

/**
 * Test helper (28 Dec 2026, B08): a made-up AU Small Finance Bank statement PDF in the real layout (column positions, wrapped
 * narration cut anywhere, "-" in the empty money column, the Opening and Closing Balance heading, the Total line, the heading row
 * on every page). Every name, number and amount is invented. Nothing here is a real account or a real UTR.
 */
export interface SampleLine {
  /** "21 Dec 2026" */
  date: string;
  /** What the bank prints in the narration cell (it is wrapped by this helper). */
  narration: string;
  /** The reference column (the 12-digit UTR for UPI lines). */
  reference: string;
  /** Money in (credit) or out (debit), in paise. */
  creditPaise?: number;
  debitPaise?: number;
}

export const SAMPLE_ACCOUNT = '1111222233334444';

/** `UPI/CR/<utr>/LABOURA/AUBL/<account>/Paid via PhonePe` as the AU statement prints it. */
export const upiCredit = (date: string, utr: string, creditPaise: number, app = 'PhonePe'): SampleLine => ({
  date,
  narration: `UPI/CR/${utr}/LABOURA/AUBL/${SAMPLE_ACCOUNT}/Paid via ${app}`,
  reference: utr,
  creditPaise,
});

const money = (paise: number) => {
  const rupees = String(Math.floor(paise / 100));
  const last3 = rupees.slice(-3);
  const head = rupees.slice(0, -3);
  const grouped = head ? `${head.replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${last3}` : last3;
  return `${grouped}.${String(paise % 100).padStart(2, '0')}`;
};

const wrap = (text: string, width: number): string[] => {
  const rows: string[] = [];
  for (let i = 0; i < text.length; i += width) rows.push(text.slice(i, i + width));
  return rows;
};

/** The text of a right-aligned number: x is where its first character starts, so shift left by its width (about 4.45 per character at 8 pt). */
const rightAt = (right: number, text: string) => Math.round((right - text.length * 4.45) * 10) / 10;

export interface SampleOptions {
  openingPaise: number;
  periodFrom: string;
  periodTo: string;
  lines: SampleLine[];
  /** Print this closing balance instead of the right one (a statement that does not add up). */
  closingOverridePaise?: number;
  /** Lines per page. */
  perPage?: number;
}

export function auSamplePdf(opts: SampleOptions): { pdf: Buffer; closingPaise: number } {
  let balance = opts.openingPaise;
  let debitTotal = 0;
  let creditTotal = 0;
  for (const l of opts.lines) {
    balance += (l.creditPaise ?? 0) - (l.debitPaise ?? 0);
    debitTotal += l.debitPaise ?? 0;
    creditTotal += l.creditPaise ?? 0;
  }
  const closing = balance;
  const printedClosing = opts.closingOverridePaise ?? closing;
  const perPage = opts.perPage ?? 9;
  const pages: PdfRun[][] = [];
  const header = (runs: PdfRun[], y: number) => {
    runs.push({ x: 17, y, text: 'Transaction Date' }, { x: 103, y, text: 'Value Date' }, { x: 196, y, text: 'Description/ Narration' }, { x: 321, y, text: 'Cheque/ Reference No.' }, { x: 425, y, text: 'Debit (₹)' }, { x: 481, y, text: 'Credit (₹)' }, { x: 535, y, text: 'Balance (₹)' });
  };
  let running = opts.openingPaise;
  for (let start = 0; start < Math.max(opts.lines.length, 1); start += perPage) {
    const runs: PdfRun[] = [{ x: 30, y: 802, text: 'ACCOUNT STATEMENT', size: 14 }];
    let y: number;
    if (start === 0) {
      runs.push(
        { x: 11, y: 752, text: 'Account Name' }, { x: 107, y: 752, text: ':' }, { x: 115, y: 752, text: 'LABOURA' },
        { x: 309, y: 752, text: 'Account Number' }, { x: 405, y: 752, text: ':' }, { x: 412, y: 752, text: 'XXXXXXXXXXXX4444' },
        { x: 309, y: 670, text: 'Opening Balance(₹)' }, { x: 405, y: 670, text: ':' }, { x: 412, y: 670, text: money(opts.openingPaise) },
        { x: 11, y: 655, text: 'Statement Date' }, { x: 107, y: 655, text: ':' }, { x: 115, y: 655, text: opts.periodTo },
        { x: 309, y: 653, text: 'Closing Balance(₹)' }, { x: 405, y: 653, text: ':' }, { x: 412, y: 653, text: money(printedClosing) },
        { x: 11, y: 638, text: 'Statement Period' }, { x: 107, y: 638, text: ':' }, { x: 115, y: 638, text: `${opts.periodFrom} to ${opts.periodTo}` },
      );
      header(runs, 596);
      y = 577;
    } else {
      header(runs, 755);
      y = 736;
    }
    for (const l of opts.lines.slice(start, start + perPage)) {
      const rows = wrap(l.narration, 34);
      running += (l.creditPaise ?? 0) - (l.debitPaise ?? 0);
      runs.push({ x: 27, y, text: l.date }, { x: 102, y, text: l.date }, { x: 165, y, text: rows[0] });
      // The reference column wraps too when it is longer than 16 digits.
      const ref = wrap(l.reference, 16);
      runs.push({ x: 320, y, text: ref[0] });
      if (l.debitPaise) {
        runs.push({ x: rightAt(464, money(l.debitPaise)), y, text: money(l.debitPaise) }, { x: 461, y, text: '-' });
        // the "-" belongs to the credit cell
        runs.pop();
        runs.push({ x: 518, y, text: '-' });
      } else {
        runs.push({ x: 461, y, text: '-' }, { x: rightAt(521, money(l.creditPaise ?? 0)), y, text: money(l.creditPaise ?? 0) });
      }
      runs.push({ x: rightAt(578, money(running)), y, text: money(running) });
      rows.slice(1).forEach((row, i) => runs.push({ x: 165, y: y - 9 * (i + 1), text: row }));
      ref.slice(1).forEach((row, i) => runs.push({ x: 320, y: y - 9 * (i + 1), text: row }));
      y -= 19 + 9 * (Math.max(rows.length, ref.length) - 1);
    }
    if (start + perPage >= opts.lines.length) {
      runs.push({ x: 165, y: y - 2, text: 'Total' }, { x: rightAt(464, money(debitTotal)), y: y - 2, text: money(debitTotal) }, { x: rightAt(521, money(creditTotal)), y: y - 2, text: money(creditTotal) });
    }
    runs.push({ x: 143, y: 77, text: 'This is an auto generated statement and requires no signature' }, { x: 510, y: 77, text: `Page ${pages.length + 1} of ${Math.ceil(Math.max(opts.lines.length, 1) / perPage)}` }, { x: 47, y: 54, text: 'Please review the information provided in the statement. In case of any discrepancy, please inform the Bank immediately' });
    pages.push(runs);
  }
  return { pdf: makePdf(pages), closingPaise: closing };
}
