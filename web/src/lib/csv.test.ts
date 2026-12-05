import { describe, expect, it } from 'vitest';
import { canExportLists, headerWords, istInCell, toCsv, wordsInCell } from './csv';

describe('list downloads', () => {
  it('only lets the CEO, Managers and Finance export lists', () => {
    expect(canExportLists('ceo')).toBe(true);
    expect(canExportLists('manager')).toBe(true);
    expect(canExportLists('finance')).toBe(true);
    expect(canExportLists('team_lead')).toBe(false);
    expect(canExportLists('call_agent')).toBe(false);
    expect(canExportLists('field_agent')).toBe(false);
    expect(canExportLists(undefined)).toBe(false);
  });

  it('escapes quotes, commas and new lines', () => {
    const csv = toCsv([{ name: 'Sri "Sai", Hotel', note: 'a\nb' }], [
      { header: 'Name', value: (r) => r.name },
      { header: 'Note', value: (r) => r.note },
    ]);
    expect(csv).toBe('Name,Note\r\n"Sri ""Sai"", Hotel","a\nb"');
  });

  it('neutralises spreadsheet formulas', () => {
    const csv = toCsv([{ v: '=HYPERLINK("x")' }, { v: '-5+A1' }, { v: '+cmd' }, { v: '@SUM(A1)' }, { v: null }], [{ header: 'V', value: (r) => r.v }]);
    expect(csv.split('\r\n')).toEqual(['V', `"'=HYPERLINK(""x"")"`, "'-5+A1", "'+cmd", "'@SUM(A1)", '']);
  });

  it('writes negative amounts as numbers Excel can add up (S6, 5 Dec 2026)', () => {
    const csv = toCsv([{ v: -150 as number | string }, { v: '-150.00' }, { v: -0.5 }, { v: '1234.5' }, { v: Number.NaN }], [{ header: 'V', value: (r) => r.v }]);
    expect(csv.split('\r\n')).toEqual(['V', '-150', '-150.00', '-0.5', '1234.5', '']);
  });

  it('writes every UTC time as India time, the day it happened there (Manager browser test B5, 5 Dec)', () => {
    const csv = toCsv([{ at: '2026-12-04T18:33:29.150Z', note: 'Signed in at 2026-12-04T18:33Z', day: '2026-12-04' }], [
      { header: 'Login', value: (r) => r.at },
      { header: 'Note', value: (r) => r.note },
      { header: 'Day', value: (r) => r.day },
    ]);
    expect(csv.split('\r\n')[1]).toBe('"05 Dec 2026, 00:03","Signed in at 05 Dec 2026, 00:03",2026-12-04');
    // The introductions register's legal proof time and a 10:30 interview (downloads check D6).
    expect(istInCell('2026-12-04T18:44:06.565Z')).toBe('05 Dec 2026, 00:14');
    expect(istInCell('2026-12-05T05:00:00.000Z')).toBe('05 Dec 2026, 10:30');
  });

  it('writes stored codes as words, as on the screen, but leaves names, record codes and machine columns alone (D7, 5 Dec)', () => {
    expect(wordsInCell('odd_hour_login')).toBe('Odd hour login');
    expect(wordsInCell('confirmed')).toBe('Confirmed');
    expect(wordsInCell('job_seeker')).toBe('Job seeker');
    expect(wordsInCell('agreement_terms agreement_authority call_recording')).toBe('Agreement terms, Agreement authority, Call recording');
    expect(wordsInCell('Ticks agreement_terms · call_recording')).toBe('Ticks agreement terms · call recording');
    expect(wordsInCell('FL-00080 Odd hour login')).toBe('FL-00080 Odd hour login');
    expect(wordsInCell('CA-00001')).toBe('CA-00001');
    expect(wordsInCell('can test')).toBe('can test');
    expect(wordsInCell('Sri Sai Tea Stall')).toBe('Sri Sai Tea Stall');
    expect(wordsInCell('first_hire_credit', 'Match code')).toBe('first_hire_credit');
    expect(wordsInCell('ravi_k@example.com')).toBe('ravi_k@example.com');
    expect(wordsInCell('https://app.laboura.com/p/fee/a_b')).toBe('https://app.laboura.com/p/fee/a_b');
    expect(headerWords('placementCode')).toBe('Placement code');
    expect(headerWords('monthlySalaryINR')).toBe('Monthly salary INR');
    expect(headerWords('Joined')).toBe('Joined');
    const csv = toCsv([{ kind: 'odd_hour_login', status: 'open', code: 'FL-00080' }], [
      { header: 'Kind', value: (r) => r.kind },
      { header: 'Status', value: (r) => r.status },
      { header: 'placementCode', value: (r) => r.code },
    ]);
    expect(csv).toBe('Kind,Status,Placement code\r\nOdd hour login,Open,FL-00080');
  });
});
