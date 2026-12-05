import { afterEach, describe, expect, it, vi } from 'vitest';
import { canExportLists, csvRowCount, downloadTextFile, logExport, rowsText, toCsv } from './csv';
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
