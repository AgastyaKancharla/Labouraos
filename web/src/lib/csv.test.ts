import { afterEach, describe, expect, it, vi } from 'vitest';
import { canExportLists, csvRowCount, downloadTextFile, headerWords, istInCell, logExport, rowsText, toCsv, wordsInCell } from './csv';
import { mockApi, signInAs } from '../test/utils';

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
    expect(csv.split('\r\n')[1]).toBe('"05 Dec 2026, 12:03 AM","Signed in at 05 Dec 2026, 12:03 AM",2026-12-04');
    // The introductions register's legal proof time and a 10:30 interview (downloads check D6).
    expect(istInCell('2026-12-04T18:44:06.565Z')).toBe('05 Dec 2026, 12:14 AM');
    expect(istInCell('2026-12-05T05:00:00.000Z')).toBe('05 Dec 2026, 10:30 AM');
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

describe('export audit (CEO export check 5 Dec, D5)', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says "1 row" / "15 rows" and counts CSV rows without the header', () => {
    expect(rowsText(1)).toBe('1 row');
    expect(rowsText(15)).toBe('15 rows');
    expect(csvRowCount('A,B\r\n1,2\r\n3,4')).toBe(2);
    expect(csvRowCount('A,B')).toBe(0);
  });

  it('every saved file is reported to the audit log with its name and rows, once', async () => {
    const api = mockApi({ 'POST /audit-logs/exports': { logged: true } });
    signInAs('ceo');
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    downloadTextFile('salary-sheet-2026-11.csv', 'Name,Net\r\nA,1\r\nB,2', undefined, { list: '/finance/salaries', filters: { month: '2026-11' } });
    await vi.waitFor(() => expect(api.calls('POST /audit-logs/exports')).toHaveLength(1));
    // The list it came from, the filters and the rows — never the file name (Codex on #282).
    expect(api.calls('POST /audit-logs/exports')[0].body).toEqual({ rows: 2, list: '/finance/salaries', filters: { month: '2026-11' } });
    // A download the server already logged (a 5,000-row list page) is not reported twice.
    downloadTextFile('job-seekers.csv', 'A\r\n1', undefined, { serverLogged: true });
    logExport({ serverLogged: true });
    await new Promise((r) => setTimeout(r, 10));
    expect(api.calls('POST /audit-logs/exports')).toHaveLength(1);
  });

  it('nobody below Manager reports (they cannot export lists)', async () => {
    const api = mockApi({ 'POST /audit-logs/exports': { logged: true } });
    signInAs('team_lead');
    logExport({ rows: 3 });
    await new Promise((r) => setTimeout(r, 10));
    expect(api.calls('POST /audit-logs/exports')).toHaveLength(0);
  });
});
