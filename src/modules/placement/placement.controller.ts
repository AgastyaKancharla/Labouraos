import { AuditedExport } from '../../common/audit/export-audit';
import { LINK_SENDING_ROLES, linkChannel } from '../message/link-channel';
import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { PlacementService } from './placement.service';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { seesMoney } from '../../common/rbac/money-visibility';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RecordJoinedDto } from './dto/record-joined.dto';
import { ReportClaimDto } from './dto/report-claim.dto';
import { DecideClaimDto } from './dto/decide-claim.dto';
import { ApprovePlacementRefundDto } from './dto/approve-refund.dto';
import { ExportPlacementsQueryDto, formatPlacementsCsv, placementsExportFileName } from './dto/export-placements.dto';
import { Public } from '../../common/rbac/public.decorator';
import { wantsHtml } from '../../common/public-pages';
import { isValidInvoiceToken } from './invoice-link';
import { renderInvoicePage } from './invoice-page';
import { JoiningDateChangeService } from './joining-date-change.service';
import { WorkerLeftService } from './worker-left.service';

/**
 * The business's copy of its GST invoice, opened from the signed link sent
 * after it paid (public, read-only). A placement id without the token opens
 * nothing; staff use GET /placements/:id/invoice with their login.
 */
@Controller('placements')
export class PlacementInvoiceCopyController {
  constructor(private readonly placementService: PlacementService) {}

  @Get(':id/invoice/copy')
  @Public('token page: the business opens its own invoice with the signed link token')
  async invoiceCopy(
    @Param('id') id: string,
    @Query('token') token: string | undefined,
    @Headers('accept') accept: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    if (!isValidInvoiceToken(id, token)) throw new ForbiddenException('This invoice link is not valid');
    const invoice = await this.placementService.getInvoiceForBusiness(id);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Robots-Tag', 'noindex');
    if (wantsHtml(accept)) {
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      return renderInvoicePage(invoice);
    }
    return invoice;
  }
}

@Controller('vacancies/:id/placements')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class VacancyPlacementController {
  constructor(private readonly placementService: PlacementService) {}

}

@Controller('placements')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class PlacementController {
  constructor(
    private readonly placementService: PlacementService,
    private readonly workerLeft: WorkerLeftService,
    private readonly joiningDate: JoiningDateChangeService,
  ) {}

  /** "Report worker left" finder (Manager, Team Lead, call agent, CEO): active placements by code, worker or business. */
  @Get('worker-left/search')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('placement', 'read')
  async searchWorkerLeft(@Query('q') q: string | undefined, @Req() req: Request & { user: JwtPayload }) {
    return this.workerLeft.search(req.user.sub, q);
  }

  /** What the "Report worker left" form needs: guarantee dates, answered owner calls, reasons. The claim itself is POST :id/claims. */
  @Get(':id/worker-left')
  @RequireRoles('field_agent', 'call_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('placement', 'read')
  async workerLeftForm(@Param('id') id: string, @Req() req: Request & { user: JwtPayload }) {
    return this.workerLeft.form(id, req.user.sub);
  }

  @Post(':id/joined')
  @RequireRoles('field_agent', 'call_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('placement', 'write')
  async recordJoined(
    @Param('id') id: string,
    @Body() dto: RecordJoinedDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.placementService.recordJoined(id, dto, req.user.sub);
  }

  /** Office change of a confirmed placement's joining date (call agent, Team Lead, Manager, CEO): the new day and why. Both people are told. */
  @Post(':id/joining-date')
  @RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('placement', 'write')
  async changeJoiningDate(
    @Param('id') id: string,
    @Body() body: { joiningDate?: unknown; reason?: unknown },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.joiningDate.change(id, body ?? {}, req.user.sub);
  }

  @Get(':id/claims')
  @RequireRoles('field_agent', 'call_agent', 'team_lead', 'manager', 'ceo', 'finance')
  @RequirePermission('placement', 'read')
  async listClaims(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.placementService.listClaims(id, { id: req.user.sub, role: req.user.role });
  }

  @Post(':id/claims')
  @RequireRoles('field_agent', 'call_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('placement', 'write')
  async reportClaim(
    @Param('id') id: string,
    @Body() dto: ReportClaimDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.placementService.reportClaim(id, dto, req.user.sub);
  }

  @Post(':id/claims/:claimId/decide')
  @RequireRoles('team_lead', 'manager', 'ceo')
  @RequirePermission('placement', 'write')
  async decideClaim(
    @Param('id') id: string,
    @Param('claimId') claimId: string,
    @Body() dto: DecideClaimDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.placementService.decideClaim(id, claimId, dto, req.user.sub);
  }

  @Post(':id/resend-payment')
  // Owner, 21 Dec 2026: every agent and senior may press send buttons (HR and Finance never).
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('placement', 'write')
  async resendPayment(@Param('id') id: string, @Body('channel') channel?: unknown) {
    return this.placementService.resendPaymentLink(id, linkChannel(channel));
  }

  /** "Copy link" beside "Resend payment link" (23 Dec 2026): same roles and permission; sends nothing. */
  @Post(':id/resend-payment/copy')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('placement', 'write')
  async copyPayment(@Param('id') id: string, @Req() req: Request & { user: JwtPayload }) {
    return this.placementService.copyPaymentLink(id, req.user.sub);
  }

  @Post(':id/refund')
  @RequireRoles('ceo', 'finance')
  @RequirePermission('payment', 'write')
  async approveRefund(
    @Param('id') id: string,
    @Body() dto: ApprovePlacementRefundDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.placementService.approveRefund(id, dto, req.user.sub);
  }

  @Get()
  @RequireRoles('ceo', 'manager', 'finance', 'call_agent', 'field_agent', 'team_lead')
  @RequirePermission('placement', 'read')
  async findAll(@Req() req: Request & { user: JwtPayload }) {
    return this.placementService.findAll(req.user.sub);
  }

  /** M10 (rev 178): claims paused because the business is suspended for good. */
  @Get('claims/suspended-businesses')
  @RequireRoles('ceo', 'manager')
  @RequirePermission('placement', 'read')
  async suspendedBusinessClaims() {
    return this.placementService.suspendedBusinessClaims();
  }

  /** M2 (rev 178): "Cancel now" for a replacement waiting for its salary difference (Manager / CEO, audited). */
  @Post(':id/upgrade/cancel')
  @RequireRoles('ceo', 'manager')
  @RequirePermission('placement', 'write')
  async cancelUpgrade(@Param('id') id: string, @Body() body: { reason?: string }, @Req() req: Request & { user: JwtPayload }) {
    return this.placementService.cancelUpgradeNow(id, req.user.sub, body ?? {});
  }

  @Get('claims/pending')
  @RequireRoles('ceo', 'manager', 'team_lead')
  @RequirePermission('placement', 'read')
  async listPendingClaims(@Req() req: Request & { user: JwtPayload }) {
    return this.placementService.listPendingClaims(req.user.sub);
  }

  @Get('export')
  // Every answer is an export (CSV or the JSON the screen saves): audit-logged by the server (export check 5 Dec).
  @AuditedExport()
  @RequireRoles('ceo', 'manager', 'finance')
  @RequirePermission('placement', 'read')
  async exportPlacements(
    @Query() query: ExportPlacementsQueryDto,
    @Req() req: Request & { user: JwtPayload },
    @Res({ passthrough: true }) res: Response,
  ) {
    const rows = await this.placementService.exportPlacements(query, req.user.sub);

    const acceptHeader = req.headers['accept'] || '';
    if (acceptHeader.includes('application/json')) {
      res.setHeader('Content-Type', 'application/json');
      return rows;
    }

    // A Manager may export lists but never sees money: the salary and fee
    // columns are left out of the file (JSON answers are stripped globally).
    const csvData = formatPlacementsCsv(rows, { includeMoney: seesMoney(req.user.role), viewerRole: req.user.role });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${placementsExportFileName(new Date())}"`);
    return csvData;
  }

  @Get(':id')
  @RequireRoles('ceo', 'manager', 'finance', 'call_agent', 'field_agent', 'team_lead')
  @RequirePermission('placement', 'read')
  async findById(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.placementService.findById(id, req.user.sub);
  }

  @Patch(':id')
  @RequireRoles('ceo', 'manager', 'call_agent', 'field_agent', 'team_lead')
  @RequirePermission('placement', 'write')
  async update(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.placementService.update(id, body, {
      id: req.user.sub,
      role: req.user.role,
      teamLeadId: req.user.teamLeadId,
    });
  }

  @Get(':id/invoice')
  @RequireRoles('ceo', 'finance')
  @RequirePermission('placement', 'read')
  async getInvoice(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.placementService.getInvoice(id, req.user.sub);
  }
}




