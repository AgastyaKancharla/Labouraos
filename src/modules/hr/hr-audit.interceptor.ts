import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { Request } from 'express';
import { AuditService } from '../../common/audit/audit.service';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';

/**
 * HR rule (plan 4.3 and section 7): every HR route leaves an audit row, reads included, so who looked
 * at staff records and when can always be shown. Put on `HrController` (and every later HR controller)
 * so a new route is audited without anyone remembering to.
 *
 * The row names the route template ("GET /hr/overview"), never the values in it, a query string, a body or
 * anything from the answer: no personal data goes into the audit log. A refused request (401/403) never
 * reaches this interceptor and a route that throws writes nothing, so a row means the answer was given.
 * A failure to write the row is logged and never breaks the request that was already answered.
 */
@Injectable()
export class HrAuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(HrAuditInterceptor.name);

  constructor(private readonly audit: AuditService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context.switchToHttp().getRequest<Request & { user?: JwtPayload }>();
    const actorId = request.user?.sub;
    const template = `${request.method.toUpperCase()} ${request.baseUrl ?? ''}${(request.route as { path?: string } | undefined)?.path ?? ''}`.trim();
    return next.handle().pipe(
      mergeMap(async (response: unknown) => {
        if (actorId) {
          try {
            await this.audit.log({
              actorId,
              action: request.method.toUpperCase() === 'GET' ? 'hr.viewed' : 'hr.changed',
              entityType: 'HrRoute',
              entityCode: template.slice(0, 120),
            });
          } catch (error) {
            this.logger.error(`HR audit row not written for ${template}: ${error instanceof Error ? error.message : String(error)}`);
          }
        }
        return response;
      }),
    );
  }
}
