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
import { sessionStore } from '../auth/session';
import { api } from './api/client';

export function canExportLists(role: StaffRole | undefined): boolean {
  return role === 'ceo' || role === 'manager' || role === 'finance';
}

export interface CsvColumn<Row> {
  header: string;
  value: (row: Row) => string | number | null | undefined;
}

/** Cells starting with = + - @ are prefixed with ' so Excel never runs them as formulas. */
function escapeCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  let s = String(raw);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv<Row>(rows: readonly Row[], columns: readonly CsvColumn<Row>[]): string {
  const lines = [columns.map((c) => escapeCell(c.header)).join(',')];
  for (const row of rows) lines.push(columns.map((c) => escapeCell(c.value(row))).join(','));
  return lines.join('\r\n');
}

export interface ExportLogInfo {
  /** Rows in the file (counted from a CSV when left out). */
  rows?: number;
  /** The list or endpoint it came from, e.g. "/ceo/job-seekers". */
  list?: string;
  /** The filters it was taken with (search text is never kept by the server). */
  filters?: Record<string, unknown>;
  /** The server already logged this download (a paged list read of 500+ rows, or "Export record"). */
  serverLogged?: boolean;
}

/**
 * Every file a senior saves is audit-logged: who, which file, the filters and the rows (CEO export
 * check 5 Dec 2026, D5). Never blocks or fails the download.
 */
export function logExport(file: string, info: ExportLogInfo = {}): void {
  if (info.serverLogged) return;
  if (!canExportLists(sessionStore.get()?.staff.role)) return;
  void api
    .post('/audit-logs/exports', { file: file.slice(0, 160), rows: info.rows, list: info.list, filters: info.filters })
    .catch(() => undefined);
}

/** Data rows in a CSV text (header line not counted). */
export function csvRowCount(content: string): number {
  return Math.max(0, content.split(/\r\n/).filter((line) => line.length > 0).length - 1);
}

/** "1 row", "15 rows". */
export function rowsText(n: number): string {
  return `${n} ${n === 1 ? 'row' : 'rows'}`;
}

export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8', info: ExportLogInfo = {}): void {
  logExport(filename, { ...info, rows: info.rows ?? (mime.startsWith('text/csv') ? csvRowCount(content) : undefined) });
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
