import { LINK_SENDING_ROLES, linkChannel } from '../message/link-channel';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Request } from 'express';
import { JobSeekerService } from './job-seeker.service';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { withoutPaymentAmounts } from '../../common/rbac/money-visibility';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { CreateJobSeekerDto } from './dto/create-job-seeker.dto';
import { RecordHitDto } from './dto/record-hit.dto';
import { ApproveJobSeekerRefundDto } from './dto/approve-refund.dto';
import { UpdateJobSeekerProfileDto } from './dto/update-job-seeker-profile.dto';
import {
  CreateJobSeekerTradeDto,
  UpdateJobSeekerTradeDto,
} from './dto/job-seeker-trade.dto';
import {
  CreateJobSeekerLanguageDto,
  UpdateJobSeekerLanguageDto,
} from './dto/job-seeker-language.dto';
import { STAFF_PHOTO_MAX_BYTES } from '../../common/upload-limits';
import { IdCheckAccessService } from '../aadhaar-qr/id-check-access.service';
import { RegisterForAgentService } from '../register-for-agent/register-for-agent.service';

@Controller('job-seekers')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class JobSeekerController {
  constructor(
    private readonly jobSeekerService: JobSeekerService,
    private readonly idCheckAccess: IdCheckAccessService,
    private readonly registerFor: RegisterForAgentService,
  ) {}

  /**
   * ANTI-FRAUD NOTE: Candidate onboarding already carries mobile-number OTP verification,
   * which is the control that makes field-agent candidate capture safe.
   * Do not remove or weaken it, and do not add a bypass for field agents.
   */
  @Post()
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async create(
    @Body() body: CreateJobSeekerDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    // Owner, 21 Dec 2026: a senior must pick the agent (forStaffId); the agent is the registrar.
    const owner = await this.registerFor.resolve(req.user, 'job_seeker', body);
    const created = await this.jobSeekerService.create(body, req.user.sub, { registeredForStaffId: owner.forStaffId });
    await this.registerFor.afterSaved(req.user, 'job_seeker', created, owner);
    return created;
  }

  @Get()
  @RequireRoles('call_agent', 'manager', 'ceo', 'finance', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'read')
  async findAll(
    @Req() req: Request & { user: JwtPayload },
    @Query('limit') limit?: string,
    @Query('offset') offset?: string,
  ) {
    const num = (v?: string) => (v !== undefined && v !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
    return this.jobSeekerService.findAll(
      { id: req.user.sub, role: req.user.role },
      { limit: num(limit), offset: num(offset) },
    );
  }

  @Get(':id')
  @RequireRoles('call_agent', 'manager', 'ceo', 'finance', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'read')
  async findById(@Param('id') id: string, @Req() req: Request & { user: JwtPayload }) {
    // Payments column (AGENTS.md §7): only the CEO and Finance read payment amounts.
    return withoutPaymentAmounts(await this.jobSeekerService.findById(id), req.user.role);
  }

  @Post(':id/activation-payment')
  // Owner, 21 Dec 2026: every agent and senior may send the payment link (HR and Finance never).
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'write')
  async createActivationPayment(
    @Param('id') id: string,
    @Req() req: Request & { user?: JwtPayload },
    @Body('channel') channel?: unknown,
  ) {
    return this.jobSeekerService.createActivationPayment(id, req.user?.sub, linkChannel(channel));
  }

  @Post(':id/resend-payment')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'write')
  async resendPayment(
    @Param('id') id: string,
    @Req() req: Request & { user?: JwtPayload },
    @Body('channel') channel?: unknown,
    @Body('kind') kind?: unknown,
    @Body('to') to?: unknown,
  ) {
    return this.jobSeekerService.resendPayment(id, this.paymentKind(kind, req.user?.role), req.user?.sub, linkChannel(channel), to);
  }

  /**
   * The ID checks of a job seeker (no references, no consent ids): the Team
   * Lead, Manager (registrations in their teams) and the CEO. Staff can't
   * record or mark an ID check themselves (rev 154): the Aadhaar QR is checked
   * against UIDAI's signature and another ID by the Team Lead in T-Verify.
   */
  @Get(':id/identity-verifications')
  @RequireRoles('team_lead', 'manager', 'ceo')
  @RequirePermission('job_seeker', 'read')
  async listIdentityVerifications(@Param('id') id: string, @Req() req: Request & { user: JwtPayload }) {
    return this.jobSeekerService.getIdentityVerifications(id, { id: req.user.sub, role: req.user.role }, this.idCheckAccess);
  }

  @Get(':id/registration-status')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'read')
  async registrationStatus(@Param('id') id: string) {
    return this.jobSeekerService.getRegistrationStatus(id);
  }

  /** "Copy link" beside "Resend payment" (23 Dec 2026; kept 28 Dec): same amount choice, roles and checks; sends nothing. */
  @Post(':id/resend-payment/copy')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'write')
  async copyResendPayment(
    @Param('id') id: string,
    @Req() req: Request & { user?: JwtPayload },
    @Body('kind') kind?: unknown,
    @Body('to') to?: unknown,
  ) {
    return this.jobSeekerService.resendPayment(id, this.paymentKind(kind, req.user?.role), req.user?.sub, undefined, to, true);
  }

  /** "Copy link" beside "Send payment-only link" (23 Dec 2026): same roles and checks; sends nothing. */
  @Post(':id/payment-only-link/copy')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'write')
  async copyPaymentOnlyLink(
    @Param('id') id: string,
    @Body('phone') phone: string,
    @Req() req: Request & { user: JwtPayload },
    @Body('relation') relation?: string,
  ) {
    return this.jobSeekerService.createPaymentOnlyLink(id, phone, req.user.sub, relation, undefined, req.user.role !== 'field_agent', true);
  }

  @Post(':id/payment-only-link')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'write')
  async createPaymentOnlyLink(
    @Param('id') id: string,
    @Body('phone') phone: string,
    @Req() req: Request & { user: JwtPayload },
    @Body('relation') relation?: string,
    @Body('channel') channel?: unknown,
  ) {
    return this.jobSeekerService.createPaymentOnlyLink(id, phone, req.user.sub, relation, linkChannel(channel), req.user.role !== 'field_agent');
  }

  @Post(':id/hits')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async recordHit(
    @Param('id') id: string,
    @Body() body: RecordHitDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.recordHit(
      id,
      body.reason,
      body.note,
      req.user.sub,
      req.user.role,
      { interviewId: body.interviewId, callRecordId: body.callRecordId },
    );
  }

  /** Owner, 26 Dec 2026: the manual "Add hit" button. A reason and a note are required; no three-attempt proof. */
  @Post(':id/manual-hit')
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('job_seeker', 'write')
  async recordManualHit(
    @Param('id') id: string,
    @Body() body: { reason?: string; note?: string; interviewId?: string; callRecordId?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    const meta = {
      interviewId: typeof body?.interviewId === 'string' ? body.interviewId : undefined,
      callRecordId: typeof body?.callRecordId === 'string' ? body.callRecordId : undefined,
    };
    return this.jobSeekerService.recordManualHit(id, String(body?.reason ?? ''), body?.note, req.user.sub, req.user.role, meta);
  }

  @Get(':id/hits')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead', 'finance')
  @RequirePermission('job_seeker', 'read')
  async listHits(@Param('id') id: string) {
    return this.jobSeekerService.listHits(id);
  }

  @Post(':id/reactivate')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async reactivate(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.reactivate(id, req.user.sub);
  }

  @Post(':id/found-own-job')
  @RequireRoles('call_agent', 'field_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('job_seeker', 'write')
  async recordFoundOwnJob(
    @Param('id') id: string,
    @Body() body: { reason?: string; callRecordId?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.recordFoundOwnJob(id, req.user.sub, {
      reason: body?.reason,
      callRecordId: body?.callRecordId,
    });
  }

  @Post(':id/refund')
  @RequireRoles('ceo', 'finance')
  @RequirePermission('payment', 'write')
  async approveRefund(
    @Param('id') id: string,
    @Body() body: ApproveJobSeekerRefundDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.approveRefund(id, body, req.user.sub);
  }

  @Post(':id/erase')
  @RequireRoles('ceo', 'manager')
  @RequirePermission('job_seeker', 'write')
  async erase(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.erase(id, req.user.sub);
  }

  @Patch(':id')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async update(
    @Param('id') id: string,
    @Body() body: UpdateJobSeekerProfileDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.update(id, body, {
      id: req.user.sub,
      role: req.user.role,
      teamLeadId: req.user.teamLeadId,
    });
  }

  @Patch(':id/profile')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async updateProfile(
    @Param('id') id: string,
    @Body() body: UpdateJobSeekerProfileDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.update(id, body, {
      id: req.user.sub,
      role: req.user.role,
      teamLeadId: req.user.teamLeadId,
    });
  }

  @Post(':id/photo')
  // L1: a size limit like every other upload, so a huge file cannot fill the memory.
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: STAFF_PHOTO_MAX_BYTES, files: 1 } }))
  @RequireRoles('field_agent', 'call_agent', 'team_lead', 'manager', 'ceo')
  @RequirePermission('job_seeker', 'write')
  async uploadPhoto(
    @Param('id') id: string,
    @UploadedFile() photo: { buffer: Buffer; mimetype: string } | undefined,
    @Req() req: Request & { user: JwtPayload },
  ) {
    if (!photo) throw new BadRequestException('A photo file is required');
    return this.jobSeekerService.uploadPhoto(id, photo, req.user.sub);
  }

  @Post(':id/status')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async transitionStatus(
    @Param('id') id: string,
    @Body('status') status: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.transitionStatus(id, status, req.user.sub);
  }

  // --- Trades (Phase 12 Task 3) ---

  @Post(':id/trades')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async addTrade(
    @Param('id') id: string,
    @Body() body: CreateJobSeekerTradeDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.addTrade(id, body, req.user.sub);
  }

  @Get(':id/trades')
  @RequireRoles('call_agent', 'manager', 'ceo', 'finance', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'read')
  async getTrades(@Param('id') id: string) {
    return this.jobSeekerService.getTrades(id);
  }

  @Patch(':id/trades/:tradeId')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async updateTrade(
    @Param('id') id: string,
    @Param('tradeId') tradeId: string,
    @Body() body: UpdateJobSeekerTradeDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.updateTrade(id, tradeId, body, req.user.sub);
  }

  @Delete(':id/trades/:tradeId')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async deleteTrade(
    @Param('id') id: string,
    @Param('tradeId') tradeId: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.deleteTrade(id, tradeId, req.user.sub);
  }

  // --- Languages (Phase 12 Task 3) ---

  @Post(':id/languages')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async addLanguage(
    @Param('id') id: string,
    @Body() body: CreateJobSeekerLanguageDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.addLanguage(id, body, req.user.sub);
  }

  @Get(':id/languages')
  @RequireRoles('call_agent', 'manager', 'ceo', 'finance', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'read')
  async getLanguages(@Param('id') id: string) {
    return this.jobSeekerService.getLanguages(id);
  }

  @Patch(':id/languages/:languageId')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async updateLanguage(
    @Param('id') id: string,
    @Param('languageId') languageId: string,
    @Body() body: UpdateJobSeekerLanguageDto,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.updateLanguage(id, languageId, body, req.user.sub);
  }

  @Delete(':id/languages/:languageId')
  @RequireRoles('call_agent', 'manager', 'ceo', 'field_agent', 'team_lead')
  @RequirePermission('job_seeker', 'write')
  async deleteLanguage(
    @Param('id') id: string,
    @Param('languageId') languageId: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.jobSeekerService.deleteLanguage(id, languageId, req.user.sub);
  }

  /** Owner, 28 Dec 2026: say which amount. A field agent's button asks the full fee as before. */
  private paymentKind(kind: unknown, role?: string): 'first' | 'full' {
    const asked = kind === undefined && role === 'field_agent' ? 'full_payment' : kind;
    if (asked !== 'first_payment' && asked !== 'full_payment' && asked !== 'payment') {
      throw new BadRequestException("kind must be 'first_payment' or 'full_payment'");
    }
    return asked === 'first_payment' ? 'first' : 'full';
  }
}



