import { findPayerName, findUtr, parseStatementCsv, parseStatementDate, parseStatementPaise, splitCsv, StatementFormatError, MAX_STATEMENT_ROWS } from './bank-statement-csv';

const SAMPLE = [
  'Account Statement for 1234567890',
  'Period: 01/12/2026 to 10/12/2026',
  '',
  'Txn Date,Value Date,Description,Chq/Ref No,Withdrawal Amt,Deposit Amt,Balance',
  '04/12/2026,04/12/2026,"UPI/CR/412345678901/ASHA K/okaxis/Laboura, JS-00001",412345678901,,499.00,12499.00',
  '05/12/2026,05/12/2026,UPI/DR/500000000001/Tea Shop,500000000001,120.00,,12379.00',
  '06/12/2026,06/12/2026,NEFT CR HDFC N123456789012 ACME,N123456789012,,"1,23,456.50",135835.50',
  '07/12/2026,07/12/2026,Interest credit,,,10.00,135845.50',
  ',,Closing balance,,,,135845.50',
  '',
].join('\n');

describe('bank statement CSV', () => {
  it('finds the heading line after a preamble and reads money in, money out and skips totals', () => {
    const out = parseStatementCsv(SAMPLE);
    expect(out.rows.map((r) => [r.line, r.kind, r.receivedAt, r.amountPaise, r.utr])).toEqual([
      [5, 'credit', '2026-12-04', 49900, '412345678901'],
      [6, 'debit', '2026-12-05', 12000, '500000000001'],
      [7, 'credit', '2026-12-06', 12345650, 'N123456789012'],
      [8, 'invalid', '2026-12-07', 1000, null],
    ]);
    expect(out.rows[0]).toMatchObject({ payerName: 'ASHA K', remark: 'UPI/CR/412345678901/ASHA K/okaxis/Laboura, JS-00001' });
    expect(out.rows[3].problem).toMatch(/No UTR/);
    expect(out.columns).toEqual(['Txn Date', 'Description', 'Chq/Ref No', 'Deposit Amt', 'Withdrawal Amt']);
  });

  it('reads one Amount column with a Dr/Cr column, and a time on the date', () => {
    const csv = ['Date;Narration;Reference;Amount;Dr/Cr', '04-Dec-2026 10:15:30;UPI payment 412345678901;;499.00;CR', '04-Dec-2026;Fee;;20;DR', '04-Dec-2026;Odd;;20;XX'].join('\n');
    const out = parseStatementCsv(csv);
    expect(out.rows[0]).toMatchObject({ kind: 'credit', receivedAt: '2026-12-04T10:15:30+05:30', amountPaise: 49900, utr: '412345678901' });
    expect(out.rows[1]).toMatchObject({ kind: 'debit', amountPaise: 2000 });
    expect(out.rows[2]).toMatchObject({ kind: 'invalid' });
    expect(out.rows[2].problem).toMatch(/money in or out/);
  });

  it('reports a line it cannot read instead of guessing, and keeps going', () => {
    const csv = ['Date,Narration,Credit', '31/02/2026,bad day 412345678901,100', 'not a date,x 412345678902,100', '04/12/2026,ok 412345678903,100'].join('\n');
    const out = parseStatementCsv(csv);
    expect(out.rows.map((r) => r.kind)).toEqual(['invalid', 'invalid', 'credit']);
    expect(out.rows[0].problem).toMatch(/not a date/);
  });

  it('handles a byte-order mark, tabs, quotes with commas and doubled quotes', () => {
    expect(splitCsv('﻿a\tb\n"x,y"\t"he said ""hi"""')).toEqual([['a', 'b'], ['x,y', 'he said "hi"']]);
  });

  it('refuses a file with no recognisable heading, a file that is too big, and too many lines', () => {
    expect(() => parseStatementCsv('hello,world\n1,2')).toThrow(StatementFormatError);
    expect(() => parseStatementCsv('x'.repeat(100_000))).toThrow(/too big/);
    const many = ['Date,Narration,Credit', ...Array.from({ length: MAX_STATEMENT_ROWS + 1 }, (_, i) => `04/12/2026,${String(100000000000 + i)},1`)].join('\n');
    expect(() => parseStatementCsv(many)).toThrow(/More than/);
  });

  it('reads dates day first, in the common bank spellings, and refuses impossible ones', () => {
    expect(parseStatementDate('04/12/2026')).toEqual({ date: '2026-12-04', time: null });
    expect(parseStatementDate('4-12-26')).toEqual({ date: '2026-12-04', time: null });
    expect(parseStatementDate('04 Dec 2026')).toEqual({ date: '2026-12-04', time: null });
    expect(parseStatementDate('2026-12-04 09:05')).toEqual({ date: '2026-12-04', time: '09:05:00' });
    expect(parseStatementDate('04/12/2026 00:00:00')).toEqual({ date: '2026-12-04', time: null });
    expect(parseStatementDate('04/12/2026 25:00')).toBeNull();
    expect(parseStatementDate('31/04/2026')).toBeNull();
    expect(parseStatementDate('')).toBeNull();
  });

  it('turns amounts into whole paise without floating point', () => {
    expect(parseStatementPaise('499')).toBe(49900);
    expect(parseStatementPaise('499.5')).toBe(49950);
    expect(parseStatementPaise('₹ 1,23,456.07')).toBe(12345607);
    expect(parseStatementPaise('INR 10.00 Cr')).toBe(1000);
    expect(parseStatementPaise('0.29')).toBe(29);
    expect(parseStatementPaise('')).toBeNull();
    expect(parseStatementPaise('12.345')).toBeNull();
    expect(parseStatementPaise('abc')).toBeNull();
  });

  it('finds the UTR in the reference column or the narration, and the payer in a UPI narration', () => {
    expect(findUtr('412345678901', '')).toBe('412345678901');
    expect(findUtr('', 'UPI/CR/412345678901/X')).toBe('412345678901');
    expect(findUtr('n1234abcd', 'NEFT')).toBe('N1234ABCD');
    expect(findUtr('000123', 'UPI 412345678901')).toBe('412345678901');
    expect(findUtr('123', 'no number here')).toBeNull();
    expect(findUtr('', 'phone 9812300001')).toBeNull();
    expect(findPayerName('UPI/CR/412345678901/ASHA K/okaxis', '412345678901')).toBe('ASHA K');
    expect(findPayerName('UPI/CR/412345678901/123/okaxis', '412345678901')).toBeNull();
  });
});
