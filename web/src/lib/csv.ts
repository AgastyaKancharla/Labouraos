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
import { clock12 } from './format/date';

export function canExportLists(role: StaffRole | undefined): boolean {
  return role === 'ceo' || role === 'manager' || role === 'finance';
}

export interface CsvColumn<Row> {
  header: string;
  value: (row: Row) => string | number | null | undefined;
}

/** A UTC timestamp from the API ("2026-12-04T18:33:29.150Z", "2026-12-04T18:33Z"). */
const ISO_UTC = /\b(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::\d{2}(?:\.\d{1,9})?)?Z\b/g;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Every UTC timestamp in a cell written as India time, "05 Dec 2026, 12:03 AM", as on the screen and in
 * the PDFs. Downloads showed "2026-12-04T18:33:29.150Z" for a 12:03 AM IST login, a day early (Manager
 * browser test B5, downloads check D6, 5 Dec); converting here covers every list's download at once.
 */
export function istInCell(text: string): string {
  return text.replace(ISO_UTC, (iso) => {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return iso;
    const d = new Date(ms + 330 * 60_000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${clock12(d.getUTCHours(), d.getUTCMinutes())}`;
  });
}

/** A stored code: lower case words joined by "_" ("odd_hour_login", "first_hire_credit"). */
const SNAKE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+$/;
const SNAKE_IN_TEXT = /(?<![\w/@.:-])[a-z][a-z0-9]*(?:_[a-z0-9]+)+(?![\w/@.:-])/g;
/** Columns that are meant for machines (a code, an id, a key, a link): their values stay as they are. */
const MACHINE_HEADER = /\bcode\b|\bid\b|\bkey\b|token|url|link|e-?mail|utr|reference/i;

function words(code: string): string {
  return code.replace(/_/g, ' ');
}
function capital(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * A cell's stored codes in words, as on the screen (downloads check D7, 5 Dec): "odd_hour_login" →
 * "Odd hour login", "confirmed" → "Confirmed", "agreement_terms agreement_authority" →
 * "Agreement terms, Agreement authority", and codes inside a sentence in lower-case words. Names,
 * staff and record codes (CA-00001), e-mails and links are left alone, and so is every value of a
 * machine column (a header naming a code, id, key, link, e-mail, UTR or reference).
 */
export function wordsInCell(text: string, header = ''): string {
  if (!text || MACHINE_HEADER.test(header) || /@|:\/\//.test(text)) return text;
  const value = text.trim();
  if (/^[a-z]+$/.test(value) && value.length <= 24) return capital(value);
  const tokens = value.split(/[\s,;]+/).filter(Boolean);
  if (tokens.length > 0 && tokens.every((t) => SNAKE.test(t) || /^[a-z]+$/.test(t)) && tokens.some((t) => SNAKE.test(t))) {
    return tokens.map((t) => capital(words(t))).join(', ');
  }
  return text.replace(SNAKE_IN_TEXT, words);
}

/** "placementCode" → "Placement code", "monthlySalaryINR" → "Monthly salary INR"; other headers as they are. */
export function headerWords(header: string): string {
  if (!/^[a-z]+(?:[A-Z][a-z0-9]*|[A-Z]+(?![a-z]))+$/.test(header)) return header;
  const parts = header.replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').split(' ');
  return capital(parts.map((w, i) => (i > 0 && !/^[A-Z]{2,}$/.test(w) ? w.toLowerCase() : w)).join(' '));
}

/** A plain number ("-150", "1234.50"): Excel reads it as a number and never as a formula. */
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * Cells starting with = + - @ are prefixed with ' so Excel never runs them as formulas. A number
 * (or text that is only a plain number, like "-150.00") is written as it is, so a negative amount
 * stays a number Excel can add up (S6, 5 Dec 2026: it used to become the text '-150). Text gets
 * India times and words for stored codes first (istInCell, wordsInCell).
 */
function escapeCell(raw: string | number | null | undefined, header = ''): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') return Number.isFinite(raw) ? String(raw) : '';
  let s = wordsInCell(istInCell(String(raw)), header);
  if (PLAIN_NUMBER.test(s)) return s;
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[",\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function toCsv<Row>(rows: readonly Row[], columns: readonly CsvColumn<Row>[]): string {
  const lines = [columns.map((c) => escapeCell(headerWords(c.header), 'header')).join(',')];
  for (const row of rows) lines.push(columns.map((c) => escapeCell(c.value(row), c.header)).join(','));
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
 * Every file a senior saves is audit-logged (CEO export check 5 Dec 2026, D5). Files the server
 * makes, 5,000-row list downloads and marked export routes are logged by the server itself
 * (`serverLogged`); for a file built here from an ordinary answer the screen reports the list it
 * came from (an API path, else this screen's path), the filters and the rows — never the file name.
 * Never blocks or fails the download.
 */
export function logExport(info: ExportLogInfo = {}): void {
  if (info.serverLogged) return;
  if (!canExportLists(sessionStore.get()?.staff.role)) return;
  const list = info.list ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  void api.post('/audit-logs/exports', { list, rows: info.rows, filters: info.filters }).catch(() => undefined);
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
  logExport({ ...info, rows: info.rows ?? (mime.startsWith('text/csv') ? csvRowCount(content) : undefined) });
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
