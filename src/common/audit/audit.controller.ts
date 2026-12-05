import { PrismaService } from '../prisma/prisma.service';
import { OwnTeam } from '../rbac/own-team';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { exportAuditFilters, exportListName, LIST_EXPORT_ACTION, LIST_EXPORT_ENTITY } from './export-audit';
import { Request } from 'express';
import { AuditScope, AuditService } from './audit.service';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { JwtPayload } from '../auth/jwt-payload.interface';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequireRoles } from '../rbac/roles.decorator';
import { auditRowForViewer } from '../rbac/money-visibility';
import { ReportingScopeService } from '../../modules/staff/reporting-scope.service';

type AuthenticatedRequest = Request & { user: JwtPayload };

/**
 * The CEO sees every audit row. A Manager sees only actions by, or on, staff
 * in their own reporting tree; a Team Lead only their own team (Master Guide,
 * CEO and founders vs. Manager).
 */
@Controller('audit-logs')
@UseGuards(JwtAuthGuard, RbacGuard)
export class AuditController {
  constructor(
    private readonly auditService: AuditService,
    private readonly reportingScope: ReportingScopeService,
    private readonly prisma: PrismaService,
  ) {}

  @Get()
  @RequireRoles('ceo', 'manager', 'team_lead')
  async getAuditLogs(
    @Req() req: AuthenticatedRequest,
    @Query('entityType') entityType?: string,
    @Query('entityCode') entityCode?: string,
  ) {
    const scope = await this.scopeFor(req.user);
    const rows = await this.auditService.getLogs({ entityType, entityCode }, scope);
    // AC-4: money in before/after only for the CEO (and Finance).
    return rows.map((row) => auditRowForViewer(row, req.user.role));
  }

  @Get(':id')
  @RequireRoles('ceo', 'manager', 'team_lead')
  async getAuditLogById(@Param('id') id: string, @Req() req: AuthenticatedRequest) {
    const scope = await this.scopeFor(req.user);
    const row = scope ? await this.auditService.getLogById(id, scope) : await this.auditService.getLogById(id);
    if (!row) {
      if (!scope) return row;
      throw new NotFoundException('Audit row not found');
    }
    return auditRowForViewer(row, req.user.role);
  }

  /**
   * A file the screen built from an ordinary answer (leaderboard, P&L, attendance…) and saved
   * (CEO export check 5 Dec, D5). Files the server makes, list downloads and marked export routes are
   * logged by the server itself (ListExportAuditInterceptor). Kept: the list (an API or screen path,
   * cleaned), the filters (no typed text, digit runs cut) and the row count — never a file name,
   * which could carry a person's name. CEO, Manager and Finance only.
   */
  @Post('exports')
  @RequireRoles('ceo', 'manager', 'finance')
  async logExport(@Req() req: AuthenticatedRequest, @Body() body: { list?: unknown; rows?: unknown; filters?: unknown }) {
    const raw = typeof body?.list === 'string' ? body.list.trim() : '';
    if (!raw.startsWith('/') || raw.length > 200) throw new BadRequestException('Say which list was downloaded');
    const list = exportListName(raw).replace(/\d{5,}/g, (run) => `…${run.slice(-4)}`);
    const rows = typeof body.rows === 'number' && Number.isInteger(body.rows) && body.rows >= 0 && body.rows <= 1_000_000 ? body.rows : null;
    const filters = body.filters && typeof body.filters === 'object' && !Array.isArray(body.filters) ? exportAuditFilters(body.filters as Record<string, unknown>) : {};
    await this.auditService.log({
      actorId: req.user.sub,
      action: LIST_EXPORT_ACTION,
      entityType: LIST_EXPORT_ENTITY,
      entityCode: list,
      after: { list, filters, rows, by: 'screen' },
    });
    return { logged: true };
  }

  /** null means everything (the CEO). */
  private async scopeFor(actor: JwtPayload): Promise<AuditScope | null> {
    if (actor.role === 'ceo') {
      return null;
    }
    // A Team Lead: the shared own-team definition (OwnTeam); a Manager: their tree.
    if (actor.role === 'team_lead') {
      return this.auditService.scopeForStaff(await new OwnTeam(this.prisma).memberIds(actor.sub));
    }
    const under = await this.reportingScope.peopleUnder(actor.sub);
    return this.auditService.scopeForStaff([actor.sub, ...under]);
  }

  // NOTE: Audit rows are strictly append-only.
  // There are deliberately NO PUT, PATCH, or DELETE routes in this controller or any other controller.
}
