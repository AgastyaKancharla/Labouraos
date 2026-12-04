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

/** A UTC timestamp from the API ("2026-12-04T18:33:29.150Z", "2026-12-04T18:33Z"). */
const ISO_UTC = /\b(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d{1,9})?)?Z\b/g;

/**
 * Every UTC timestamp in a cell written as India time, "2026-12-05 00:03" (Excel reads it as a
 * date and time). Downloads showed "2026-12-04T18:33:29.150Z" for a 00:03 IST login, a day early
 * (Manager browser test B5, 5 Dec); converting here covers every list's download at once.
 */
export function istInCell(text: string): string {
  return text.replace(ISO_UTC, (iso) => {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return iso;
    const d = new Date(ms + 330 * 60_000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
  });
}

/** Cells starting with = + - @ are prefixed with ' so Excel never runs them as formulas. */
function escapeCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let s = typeof raw === 'string' ? istInCell(raw) : String(raw);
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
