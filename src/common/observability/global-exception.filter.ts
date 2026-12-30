import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { AlertService } from './alert.service';
import { getRequestId } from './request-context';

/**
 * The matched route pattern (`/registration/:token/id-check`), or, when no
 * route matched, the path without its query and with every long id-like
 * segment replaced by `:value`.
 */
export function safeRoutePath(request: { route?: { path?: unknown }; baseUrl?: string; path?: string; url?: string }): string {
  const pattern = request.route?.path;
  if (typeof pattern === 'string' && pattern) return `${request.baseUrl ?? ''}${pattern}`;
  const raw = request.path ?? (request.url ?? '').split('?')[0];
  return raw.replace(/[A-Za-z0-9_-]{16,}/g, ':value');
}

/** The stable UPPER_SNAKE `code` of a coded error's body (src/common/http/coded-error.ts), if any. */
function codeOf(details: unknown): string | null {
  if (typeof details !== 'object' || details === null) return null;
  const code = (details as Record<string, unknown>).code;
  return typeof code === 'string' && /^[A-Z][A-Z0-9_]{2,63}$/.test(code) ? code : null;
}

/** 4xx of Express' body reader (http-errors: `type` like "entity.too.large"), which is no HttpException of Nest. */
function requestFault(exception: unknown): number | null {
  const e = exception as { type?: unknown; statusCode?: unknown } | null;
  // Text with a zero byte in it, which the database refuses to keep: no keyboard types that.
  if (exception instanceof Error && /invalid byte sequence for encoding .{1,8}UTF8.{1,8} 0x00/.test(exception.message)) return HttpStatus.BAD_REQUEST;
  // Half of an emoji (a lone surrogate): Prisma cannot read it.
  if (exception instanceof Error && /unexpected end of hex escape|lone leading surrogate/.test(exception.message)) return HttpStatus.BAD_REQUEST;
  const ours = typeof e?.type === 'string' && /^(entity|request|encoding|charset|parameters|stream)\./.test(e.type);
  return ours && typeof e?.statusCode === 'number' && e.statusCode >= 400 && e.statusCode < 500 ? e.statusCode : null;
}

/** The database does not answer, or every connection to it is busy: P1001/P1002 not reached, P1008/P1017 cut, P2024/P2028 no free connection. */
function databaseAway(exception: unknown): boolean {
  const e = exception as { code?: unknown; name?: unknown; errorCode?: unknown } | null;
  return ['P1001', 'P1002', 'P1008', 'P1017', 'P2024', 'P2028'].includes(String(e?.code ?? e?.errorCode ?? '')) || e?.name === 'PrismaClientInitializationError';
}
/** One alarm a minute while the database is away, not one for every person who asks. */
const AWAY_ALARM_EVERY_MS = 60_000;

@Injectable()
@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(GlobalExceptionFilter.name);
  private lastAwayAlarm = 0;

  constructor(private readonly alertService: AlertService) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const requestId = getRequestId() || (request.headers['x-request-id'] as string) || undefined;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Internal server error';
    let errorDetails: unknown = undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (typeof res === 'object' && res !== null) {
        const resObj = res as Record<string, unknown>;
        message = (resObj.message as string) || exception.message;
        errorDetails = resObj;
      }
    } else if (requestFault(exception)) {
      // The body reader's own answers (too big, not JSON, cut off): the sender's fault, never an alarm for us.
      status = requestFault(exception)!;
      message = status === HttpStatus.PAYLOAD_TOO_LARGE ? 'This is too much text or too big a file' : 'The request could not be read';
    } else if (exception instanceof Error) {
      message = exception.message;
    }

    if (!(exception instanceof HttpException) && databaseAway(exception)) {
      const where = safeRoutePath(request);
      this.logger.error(`Database away on ${request.method} ${where}: ${message.slice(-160)}`);
      if (Date.now() - this.lastAwayAlarm > AWAY_ALARM_EVERY_MS) {
        this.lastAwayAlarm = Date.now();
        void this.alertService.notifyException(exception, { method: request.method, path: where });
      }
      if (response.headersSent) return;
      response.setHeader('Retry-After', '10');
      response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        message: 'Laboura is busy right now. Try again in a minute.',
        requestId,
        timestamp: new Date().toISOString(),
      });
      return;
    }

    if (status >= 500) {
      // L2: the route pattern, never the full address: public addresses carry
      // link tokens, and this line goes to the log and the alert webhook.
      const where = safeRoutePath(request);
      this.logger.error(
        `Unhandled error on ${request.method} ${where}: ${message}`,
        exception instanceof Error ? exception.stack : undefined,
      );

      // Trigger error tracking / alert
      void this.alertService.notifyException(exception, {
        method: request.method,
        path: where,
      });

      // Avoid leaking server internals in 500 responses. A deliberate coded error
      // (codedError, e.g. 502 AGREEMENT_SMS_FAILED) keeps only its stable code, so the
      // apps can show their own words for it; never its text or anything else.
      const code = codeOf(errorDetails);
      response.status(status).json({
        statusCode: status,
        message: 'Internal server error',
        ...(code ? { details: { code } } : {}),
        requestId,
        timestamp: new Date().toISOString(),
      });
    } else {
      response.status(status).json({
        statusCode: status,
        message,
        details: errorDetails,
        requestId,
        timestamp: new Date().toISOString(),
      });
    }
  }
}
