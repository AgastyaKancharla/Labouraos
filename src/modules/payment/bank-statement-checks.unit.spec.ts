import { checkBalance, describeMissingDays, inr, missingDaysBetween, missingDaysOverall, uploadSentence } from './bank-statement-checks';
import { chainBalances, describeCredit, findPaidViaApp, isOwnName, maskLongNumbers, parseStatementCsv, parseUpiNarration, type ParsedStatement, type StatementRow } from './bank-statement-csv';

const row = (over: Partial<StatementRow>): StatementRow => ({ line: 1, kind: 'credit', receivedAt: '2026-12-01', amountPaise: 100, utr: '600000000001', payerName: null, remark: null, problem: null, direction: 'credit', paidViaApp: null, payeeName: null, balancePaise: null, ...over });
const statement = (over: Partial<ParsedStatement>): ParsedStatement => ({ rows: [], columns: [], skippedLines: 0, ...over });

describe('balance check (28 Dec 2026, B08)', () => {
  it('opening + money in - money out = closing passes, in words', () => {
    const c = checkBalance(statement({ openingPaise: 1_018_518, closingPaise: 1_554_818, rows: [row({ amountPaise: 546_200 }), row({ direction: 'debit', kind: 'debit', amountPaise: 9_900 })] }));
    expect(c).toMatchObject({ status: 'ok', creditsPaise: 546_200, debitsPaise: 9_900, expectedClosingPaise: 1_554_818, differencePaise: 0 });
    expect(c.words).toBe('Balance check passed: opening ₹10,185.18 + money in ₹5,462 − money out ₹99 = closing ₹15,548.18.');
  });

  it('a difference is a clear warning with how far apart it is', () => {
    const c = checkBalance(statement({ openingPaise: 100_000, closingPaise: 120_000, rows: [row({ amountPaise: 9_900 })] }));
    expect(c.status).toBe('differs');
    expect(c.differencePaise).toBe(10_100);
    expect(c.words).toContain('Balance check FAILED');
    expect(c.words).toContain('should give ₹1,099');
    expect(c.words).toContain('₹101 more');
  });

  it('the statement\'s own Total line must agree with the lines too', () => {
    const c = checkBalance(statement({ openingPaise: 0, closingPaise: 9_900, totals: { debitPaise: 0, creditPaise: 19_900 }, rows: [row({ amountPaise: 9_900 })] }));
    expect(c.status).toBe('differs');
    expect(c.words).toContain('Total line');
  });

  it('is not claimed when there is no balance in the file or a line could not be read', () => {
    expect(checkBalance(statement({ rows: [row({})] })).status).toBe('not_checked');
    const c = checkBalance(statement({ openingPaise: 0, closingPaise: 100, rows: [row({}), row({ kind: 'invalid', direction: null, amountPaise: null })] }));
    expect(c.status).toBe('not_checked');
    expect(c.words).toContain('1 line could not be read');
  });
});

describe('days missing between statements', () => {
  const earlier = [{ fromDay: '2026-12-01', toDay: '2026-12-18' }];
  it('names the days in words: "19 and 20 Dec are missing"', () => {
    const days = missingDaysBetween(earlier, { fromDay: '2026-12-21', toDay: '2026-12-26' });
    expect(days).toEqual(['2026-12-19', '2026-12-20']);
    expect(describeMissingDays(days)).toBe('19 and 20 Dec are missing');
  });
  it('nothing is missing when the next statement starts the day after, or overlaps, or there is no earlier one', () => {
    expect(missingDaysBetween(earlier, { fromDay: '2026-12-19', toDay: '2026-12-26' })).toEqual([]);
    expect(missingDaysBetween(earlier, { fromDay: '2026-12-10', toDay: '2026-12-26' })).toEqual([]);
    expect(missingDaysBetween([], { fromDay: '2026-12-21', toDay: '2026-12-26' })).toEqual([]);
    expect(missingDaysBetween(earlier, { fromDay: null, toDay: null })).toEqual([]);
  });
  it('also the stretch after this statement when an earlier upload was of a later period', () => {
    expect(missingDaysBetween([{ fromDay: '2026-12-21', toDay: '2026-12-26' }], { fromDay: '2026-12-01', toDay: '2026-12-18' })).toEqual(['2026-12-19', '2026-12-20']);
  });
  it('words for one day, three days, two stretches and a month change', () => {
    expect(describeMissingDays(['2026-12-19'])).toBe('19 Dec is missing');
    expect(describeMissingDays(['2026-12-19', '2026-12-20', '2026-12-21'])).toBe('19 to 21 Dec are missing');
    expect(describeMissingDays(['2026-12-19', '2026-12-24'])).toBe('19 Dec, 24 Dec are missing');
    expect(describeMissingDays(['2026-12-31', '2027-01-01'])).toBe('31 Dec and 1 Jan are missing');
    expect(describeMissingDays([])).toBe('');
  });
  it('every gap between the uploads so far', () => {
    expect(missingDaysOverall([{ fromDay: '2026-12-01', toDay: '2026-12-18' }, { fromDay: '2026-12-21', toDay: '2026-12-26' }, { fromDay: '2026-12-10', toDay: '2026-12-12' }])).toEqual(['2026-12-19', '2026-12-20']);
    expect(missingDaysOverall([{ fromDay: '2026-12-01', toDay: '2026-12-18' }])).toEqual([]);
  });
});

describe('the words after an upload', () => {
  it('"40 lines: 17 new, 9 linked by themselves, 14 still waiting"', () => {
    expect(uploadSentence({ lines: 40, newCredits: 17, linkedByThemselves: 9, stillWaiting: 14, alreadyInBooks: 0, newMoneyOut: 0, unreadable: 0 })).toBe('40 lines: 17 new, 9 linked by themselves, 14 still waiting');
    expect(uploadSentence({ lines: 41, newCredits: 0, linkedByThemselves: 0, stillWaiting: 3, alreadyInBooks: 38, newMoneyOut: 0, unreadable: 0 })).toBe('41 lines: 0 new, 0 linked by themselves, 3 still waiting (38 already in the books)');
    expect(uploadSentence({ lines: 1, newCredits: 1, linkedByThemselves: 0, stillWaiting: 1, alreadyInBooks: 0, newMoneyOut: 2, unreadable: 1 })).toBe('1 line: 1 new, 0 linked by themselves, 1 still waiting (2 money out kept, 1 had a problem and was not added)');
  });
  it('rupees in Indian grouping', () => {
    expect(inr(1_554_818)).toBe('₹15,548.18');
    expect(inr(49_900)).toBe('₹499');
    expect(inr(-100)).toBe('-₹1');
  });
});

describe('what an AU line says (28 Dec 2026, B08)', () => {
  it('LABOURA is the receiver, never the payer; the app has its own field', () => {
    expect(isOwnName('LABOURA')).toBe(true);
    expect(isOwnName(' Laboura Staffing Pvt Ltd ')).toBe(true);
    expect(isOwnName('MEENA K')).toBe(false);
    expect(findPaidViaApp('Paid via Google Pay')).toBe('Google Pay');
    expect(findPaidViaApp('paid via PhonePe')).toBe('PhonePe');
    expect(findPaidViaApp('UPI')).toBeNull();
    const au = describeCredit('UPI/CR/600000000001/LABOURA/AUBL/1111222233334444/Paid via PhonePe', '600000000001', true);
    expect(au).toEqual({ payerName: null, remark: 'Paid via PhonePe', paidViaApp: 'PhonePe' });
    // A customer who typed a note keeps it as the note (a payment code in it still matches).
    expect(describeCredit('UPI/CR/600000000001/LABOURA/AUBL/1111222233334444/PAY-00036', '600000000001', true)).toEqual({ payerName: null, remark: 'PAY-00036', paidViaApp: null });
    const other = describeCredit('UPI/CR/600000000001/MEENA K/ICIC/1111222233334444/UPI', '600000000001', true);
    expect(other.payerName).toBe('MEENA K');
    expect(other.remark).not.toContain('1111222233334444');
  });
  it('reads a UPI line with spaces from a wrapped cell and hides long numbers', () => {
    expect(parseUpiNarration('UPI/CR/600000000001/LABOURA/AUBL/1111 2222/Paid via PhonePe')).toMatchObject({ direction: 'credit', utr: '600000000001', name: 'LABOURA', note: 'Paid via PhonePe' });
    expect(parseUpiNarration('UPI/DR/600000000002/RAVI T/CNRB/1111/Payment from PhonePe')).toMatchObject({ direction: 'debit', name: 'RAVI T' });
    expect(parseUpiNarration('NEFT/CR/123')).toBeNull();
    expect(maskLongNumbers('acct 1111222233334444 utr 600000000001', ['600000000001'])).toBe('acct ••••4444 utr 600000000001');
  });
  it('the CSV reader also stops treating LABOURA as the payer, keeps money out with its balance, and finds the balance chain', () => {
    const csv = [
      'Txn Date,Description,Chq/Ref No,Withdrawal Amt,Deposit Amt,Balance',
      '21/12/2026,UPI/CR/600000000001/LABOURA/AUBL/1111222233334444/Paid via PhonePe,600000000001,,99.00,1099.00',
      '22/12/2026,UPI/DR/600000000002/RAVI T/CNRB/1111/Payment from PhonePe,600000000002,99.00,,1000.00',
    ].join('\n');
    const out = parseStatementCsv(csv);
    expect(out.rows[0]).toMatchObject({ kind: 'credit', payerName: null, paidViaApp: 'PhonePe', remark: 'Paid via PhonePe', balancePaise: 109_900 });
    expect(out.rows[1]).toMatchObject({ kind: 'debit', direction: 'debit', amountPaise: 9_900, payeeName: 'RAVI T', utr: '600000000002', balancePaise: 100_000 });
    expect(out).toMatchObject({ fileKind: 'csv', openingPaise: 100_000, closingPaise: 100_000, fromDay: '2026-12-21', toDay: '2026-12-22' });
    expect(chainBalances([row({ amountPaise: 100, balancePaise: 500 }), row({ amountPaise: 50, balancePaise: 999 })])).toBeNull();
  });
});
