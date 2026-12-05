import { describe, expect, it } from 'vitest';
import { canExportLists, toCsv } from './csv';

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
