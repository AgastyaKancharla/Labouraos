import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';
import { Request, Response } from 'express';
import { JwtPayload } from '../auth/jwt-payload.interface';
import { AuditService } from './audit.service';

/**
 * Every list download is audit-logged: who, which list, the filters and how many rows (CEO export
 * check 5 Dec 2026, D5 — only the single "Export record" was logged, not job-seekers.csv with full
 * phone numbers, payments, the salary sheet, staff, flags, consent records or the audit log itself).
 *
 * The server logs it itself (ListExportAuditInterceptor), so a direct API call is logged too:
 *   - a list read with a page of EXPORT_PAGE_SIZE rows or more (the "Download (Excel)" of every paged
 *     list asks for 5,000);
 *   - a file the server makes (an answer sent as an attachment or as text/csv: Finance's books,
 *     salary sheet, month-end, GST, the government placement export…);
 *   - a route marked @AuditedExport() (the government export's JSON answer the screen turns into a file).
 * A file the screen builds from an ordinary answer (leaderboard, P&L, attendance…) is reported by the
 * screen (POST /audit-logs/exports) with the list it came from, its filters and rows — never a file
 * name, which could carry a person's name.
 *
 * Personal data never goes into the audit log (AGENTS.md §6): a search box's text is not kept
 * (only that there was one), digits runs are cut to their last 4, and values are short.
 */
export const LIST_EXPORT_ACTION = 'list.exported';
export const LIST_EXPORT_ENTITY = 'list_export';
/** A list read of this many rows or more is a download (screens page 25–100 at a time). */
export const EXPORT_PAGE_SIZE = 500;

export const AUDITED_EXPORT_KEY = 'audited_export';
/** Marks a route whose every answer is an export (logged like a list download). */
export const AuditedExport = () => SetMetadata(AUDITED_EXPORT_KEY, true);

const SKIP_KEYS = new Set(['page', 'pageSize', 'format']);
const TEXT_KEYS = /^(search|q|query|name|phone|text)$/i;

/** The filters of an export, safe for the audit log. */
export function exportAuditFilters(query: Record<string, unknown> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(query ?? {}).slice(0, 20)) {
    if (SKIP_KEYS.has(key) || raw === undefined || raw === null || raw === '') continue;
    const value = Array.isArray(raw) ? raw.join(',') : String(raw);
    if (TEXT_KEYS.test(key)) {
      out[key] = '(typed text)';
      continue;
    }
    out[key.slice(0, 40)] = value.replace(/\d{5,}/g, (run) => `…${run.slice(-4)}`).slice(0, 60);
  }
  return out;
}

/** The list a path names, without ids or the query: "/ceo/job-seekers". */
export function exportListName(path: string): string {
  return (path.split('?')[0] ?? '').replace(/[^A-Za-z0-9/_.-]/g, '').slice(0, 120) || '/';
}

/** Rows in a list answer: `{ rows: [...] }`, a bare array or CSV text (lines after the header); null otherwise. */
export function rowsInAnswer(body: unknown): number | null {
  if (Array.isArray(body)) return body.length;
  if (typeof body === 'string') return Math.max(0, body.split(/\r?\n/).filter((line) => line.length > 0).length - 1);
  if (body && typeof body === 'object' && Array.isArray((body as { rows?: unknown }).rows)) return (body as { rows: unknown[] }).rows.length;
  return null;
}

/** True when the answer went out as a file: an attachment, or CSV. */
export function isFileAnswer(contentDisposition: unknown, contentType: unknown): boolean {
  return /attachment/i.test(String(contentDisposition ?? '')) || /^text\/csv/i.test(String(contentType ?? ''));
}

/** True when this request is a list download the server logs itself. */
export function isListDownload(method: string, query: Record<string, unknown> | undefined): boolean {
  if (method !== 'GET') return false;
  const size = Number(Array.isArray(query?.pageSize) ? query?.pageSize[0] : query?.pageSize);
  return Number.isFinite(size) && size >= EXPORT_PAGE_SIZE;
}

@Injectable()
export class ListExportAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(ListExportAuditInterceptor.name);

  constructor(
    private readonly audit: AuditService,
    private readonly reflector: Reflector = new Reflector(),
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: JwtPayload }>();
    if (req.method !== 'GET') return next.handle();
    const query = req.query as Record<string, unknown>;
    const marked = Boolean(this.reflector.getAllAndOverride<boolean>(AUDITED_EXPORT_KEY, [context.getHandler(), context.getClass()]));
    const bigPage = isListDownload(req.method, query);
    return next.handle().pipe(
      tap((body) => {
        const user = req.user;
        // Staff sign-ins only (a customer token never reaches a staff list).
        if (!user?.sub || !user.role) return;
        const res = http.getResponse<Response>();
        const file = isFileAnswer(res?.getHeader?.('Content-Disposition'), res?.getHeader?.('Content-Type'));
        if (!bigPage && !marked && !file) return;
        const rows = rowsInAnswer(body);
        // A big page that is not a list (an object answer) is not an export.
        if (!marked && !file && rows === null) return;
        const list = exportListName(req.originalUrl ?? req.url);
        void this.audit
          .log({
            actorId: user.sub,
            action: LIST_EXPORT_ACTION,
            entityType: LIST_EXPORT_ENTITY,
            entityCode: list,
            after: { list, filters: exportAuditFilters(query), rows, by: 'server', kind: file ? 'file' : marked ? 'export' : 'list' },
          })
          .catch((error: unknown) => this.logger.warn(`Export audit row not written: ${(error as Error).message}`));
      }),
    );
  }
}
