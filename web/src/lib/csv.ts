/**
 * List downloads. The designs label them "Download (Excel)"; the file is a
 * UTF-8 CSV with a byte-order mark, which Excel opens directly with ₹ and
 * any other non-ASCII text intact.
 *
 * Only the CEO, Managers and Finance may download lists (guide: "nobody below
 * Manager can download or export lists"). The API enforces it; the UI hides
 * the button through canExportLists().
 */
import type { StaffRole } from '../auth/roles';

export function canExportLists(role: StaffRole | undefined): boolean {
  return role === 'ceo' || role === 'manager' || role === 'finance';
}

export interface CsvColumn<Row> {
  header: string;
  value: (row: Row) => string | number | null | undefined;
}

/** A plain number ("-150", "1234.50"): Excel reads it as a number and never as a formula. */
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Cells starting with = + - @ are prefixed with ' so Excel never runs them as formulas. A number
 * (or text that is only a plain number, like "-150.00") is written as it is, so a negative amount
 * stays a number Excel can add up (S6, 5 Dec 2026: it used to become the text '-150).
 */
function escapeCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') return Number.isFinite(raw) ? String(raw) : '';
  let s = String(raw);
  if (PLAIN_NUMBER.test(s)) return s;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv<Row>(rows: readonly Row[], columns: readonly CsvColumn<Row>[]): string {
  const lines = [columns.map((c) => escapeCell(c.header)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => escapeCell(c.value(row))).join(','));
  return lines.join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8'): void {
  const blob = new Blob(['﻿', content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
