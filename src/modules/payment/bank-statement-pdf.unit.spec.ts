import { auSamplePdf, SAMPLE_ACCOUNT, upiCredit, type SampleLine } from '../../test-support/au-statement-sample';
import { makePdf } from '../../test-support/statement-pdf';
import { parseAuStatementPdf } from './bank-statement-pdf';
import { checkBalance } from './bank-statement-checks';
import { StatementFormatError } from './bank-statement-csv';
import { PdfReadError, readPdfItems } from './statement-pdf-text';

/** The AU statement PDF, in the real layout with invented numbers (28 Dec 2026, B08). No real account, name or UTR is used. */
const U = (n: number) => `6000000000${String(n).padStart(2, '0')}`;

const LINES: SampleLine[] = [
  upiCredit('21 Dec 2026', U(11), 9_900, 'PhonePe'),
  upiCredit('21 Dec 2026', U(12), 49_900, 'Google Pay'),
  { date: '22 Dec 2026', narration: `UPI/CR/${U(13)}/MEENA K/ICIC/${SAMPLE_ACCOUNT}/UPI`, reference: U(13), creditPaise: 9_900 },
  { date: '22 Dec 2026', narration: `UPI/DR/${U(14)}/RAVI T/CNRB/${SAMPLE_ACCOUNT}/Payment from PhonePe`, reference: U(14), debitPaise: 9_900 },
  { date: '23 Dec 2026', narration: 'Debit Card Fee FY26-27 XX0000', reference: '9900887766554433221100', debitPaise: 4_118 },
  { date: '23 Dec 2026', narration: 'IMPS-600000000099 -TESTBANK Service -TB0000001 -********0000 -OPS Internal use Bank details validation', reference: '0000111122223333', creditPaise: 100 },
];

const build = (over: Partial<Parameters<typeof auSamplePdf>[0]> = {}) => auSamplePdf({ openingPaise: 100_000, periodFrom: '21 Dec 2026', periodTo: '23 Dec 2026', lines: LINES, ...over });

describe('AU statement PDF reader', () => {
  it('reads the text of the PDF on the server, in the real layout, over two pages', async () => {
    const { pdf } = build({ perPage: 4 });
    const pages = await readPdfItems(pdf);
    expect(pages).toHaveLength(2);
    expect(pages[0].some((i) => i.s.includes('Opening Balance'))).toBe(true);
    // The heading row is on every page.
    expect(pages[1].some((i) => i.s.includes('Transaction Date'))).toBe(true);
  });

  it('turns each line into one row: money in or out from its column, the UTR, the app in its own field, and never LABOURA as the payer', async () => {
    const { pdf, closingPaise } = build({ perPage: 4 });
    const parsed = parseAuStatementPdf(await readPdfItems(pdf));
    expect(parsed).toMatchObject({ fileKind: 'pdf', openingPaise: 100_000, closingPaise, fromDay: '2026-12-21', toDay: '2026-12-23', totals: { debitPaise: 14_018, creditPaise: 69_800 } });
    expect(parsed.rows.map((r) => [r.line, r.kind, r.direction, r.receivedAt, r.amountPaise, r.utr ? r.utr.slice(-4) : null])).toEqual([
      [1, 'credit', 'credit', '2026-12-21', 9_900, '0011'],
      [2, 'credit', 'credit', '2026-12-21', 49_900, '0012'],
      [3, 'credit', 'credit', '2026-12-22', 9_900, '0013'],
      [4, 'debit', 'debit', '2026-12-22', 9_900, '0014'],
      [5, 'debit', 'debit', '2026-12-23', 4_118, '1100'],
      [6, 'credit', 'credit', '2026-12-23', 100, '0099'],
    ]);
    // The word after the UTR is us on a Paid via line: no payer, the app apart, the note is only what the customer wrote.
    expect(parsed.rows[0]).toMatchObject({ payerName: null, paidViaApp: 'PhonePe', remark: 'Paid via PhonePe' });
    // The narration wrapped in the middle of "Google Pay" is joined back.
    expect(parsed.rows[1]).toMatchObject({ payerName: null, paidViaApp: 'Google Pay' });
    // A real payer name stays; her account number is hidden except its last 4 digits.
    expect(parsed.rows[2]).toMatchObject({ payerName: 'MEENA K', paidViaApp: null });
    expect(parsed.rows[2].remark).toContain('••••4444');
    expect(parsed.rows[2].remark).not.toContain(SAMPLE_ACCOUNT);
    expect(parsed.rows[3]).toMatchObject({ payeeName: 'RAVI T', payerName: null });
    // A fee with no UTR keeps the long reference it wrapped over two cells.
    expect(parsed.rows[4].remark).toBe('Debit Card Fee FY26-27 XX0000');
    // The bank's own IMPS name check has its 12-digit number as the key.
    expect(parsed.rows[5].utr).toBe('600000000099');
    for (const r of parsed.rows) expect(JSON.stringify(r)).not.toContain(SAMPLE_ACCOUNT);
  });

  it('the balance adds up: opening + money in - money out = closing, and the statement\'s own Total line agrees', async () => {
    const { pdf, closingPaise } = build();
    const check = checkBalance(parseAuStatementPdf(await readPdfItems(pdf)));
    expect(check).toMatchObject({ status: 'ok', openingPaise: 100_000, closingPaise, creditsPaise: 69_800, debitsPaise: 14_018, differencePaise: 0 });
    expect(check.words).toMatch(/^Balance check passed/);
  });

  it('a statement that does not add up is called out in words (the printed closing balance is wrong)', async () => {
    const { pdf } = build({ closingOverridePaise: 999_999 });
    const check = checkBalance(parseAuStatementPdf(await readPdfItems(pdf)));
    expect(check.status).toBe('differs');
    expect(check.differencePaise).not.toBe(0);
    expect(check.words).toMatch(/Balance check FAILED/);
    expect(check.words).toMatch(/should give/);
  });

  it('a line whose amount column and balance disagree is reported as unreadable, never guessed', async () => {
    const lines: SampleLine[] = [upiCredit('21 Dec 2026', U(21), 9_900), { date: '21 Dec 2026', narration: 'Cash handling charge', reference: '0000000000000001', debitPaise: 5_000 }];
    const { pdf } = auSamplePdf({ openingPaise: 100_000, periodFrom: '21 Dec 2026', periodTo: '21 Dec 2026', lines });
    const pages = await readPdfItems(pdf);
    expect(parseAuStatementPdf(pages).rows.map((r) => r.kind)).toEqual(['credit', 'debit']);
    // The charge's amount is moved into the Credit column while its balance still goes down.
    const moved = pages.map((items) => items.map((i) => (i.s === '50.00' ? { ...i, x: i.x + 57 } : i)));
    const rows = parseAuStatementPdf(moved).rows;
    expect(rows.map((r) => r.kind)).toEqual(['credit', 'invalid']);
    expect(rows[1].problem).toMatch(/balance moved the other way/);
    // It still counts in the balance check as a line that could not be read: the check says it was not made.
    expect(checkBalance(parseAuStatementPdf(moved)).status).toBe('differs');
  });

  it('refuses a PDF that is not an AU statement, and a file that is not a PDF', async () => {
    const other = makePdf([[{ x: 40, y: 800, text: 'Hello, this is a letter' }]]);
    expect(() => parseAuStatementPdf([[{ s: 'Hello', x: 40, y: 800, w: 20 }]])).toThrow(StatementFormatError);
    expect(parseAuStatementPdf.length).toBe(1);
    await expect(readPdfItems(other)).resolves.toHaveLength(1);
    await expect(readPdfItems(Buffer.from('this is not a pdf'))).rejects.toBeInstanceOf(PdfReadError);
    await expect(readPdfItems(Buffer.alloc(0))).rejects.toBeInstanceOf(PdfReadError);
  });
});
