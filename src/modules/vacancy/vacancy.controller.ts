import { otpChannel } from '../../common/otp/otp.controller';
import { LINK_SENDING_ROLES, linkChannel } from '../message/link-channel';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Logger,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { Request } from 'express';
import { VacancyService } from './vacancy.service';
import { CreateVacancyDto } from './dto/create-vacancy.dto';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { MatchingService } from './matching.service';
import { CandidateIntroductionService } from './candidate-introduction.service';
import { VacancyConfirmationService } from './vacancy-confirmation.service';
import { InterviewChangeService } from './interview-change.service';
import { RegisterForAgentService } from '../register-for-agent/register-for-agent.service';

@Controller('vacancies')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class VacancyController {
  private readonly logger = new Logger(VacancyController.name);

  constructor(
    private readonly vacancyService: VacancyService,
    private readonly matchingService: MatchingService,
    private readonly candidateIntroductionService: CandidateIntroductionService,
    private readonly confirmationService: VacancyConfirmationService,
    private readonly registerFor: RegisterForAgentService,
    private readonly interviewChanges: InterviewChangeService,
  ) {}

  @Post()
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write', { kind: 'business', from: 'body:businessId' })
  async createVacancy(
    @Body() body: CreateVacancyDto & { businessId: string; forStaffId?: unknown },
    @Req() req: Request & { user: JwtPayload },
  ) {
    if (!body || !body.businessId) {
      throw new BadRequestException('businessId is required');
    }
    // Owner, 21 Dec 2026: a senior must pick the agent who follows the vacancy (forStaffId).
    const owner = await this.registerFor.resolve(req.user, 'vacancy', body);
    const created = await this.vacancyService.create(body.businessId, body, req.user.sub, { capturedForStaffId: owner.forStaffId });
    await this.registerFor.afterSaved(req.user, 'vacancy', { id: created.id, code: created.code, name: created.tradeSkill }, owner);
    return created;
  }

  /**
   * 26 Nov: several vacancies of one business saved together; the owner confirms them all with one
   * code. Declared before the `:id` routes so `batch` is never read as a vacancy id.
   */
  @Post('batch')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write', { kind: 'business', from: 'body:businessId' })
  async createVacancies(
    @Body() body: { businessId?: string; vacancies?: unknown; forStaffId?: unknown },
    @Req() req: Request & { user: JwtPayload },
  ) {
    if (!body?.businessId) throw new BadRequestException('businessId is required');
    const owner = await this.registerFor.resolve(req.user, 'vacancy', body);
    const created = await this.vacancyService.createBatch(body.businessId, body.vacancies, req.user.sub, owner.forStaffId);
    for (const v of created.vacancies ?? []) await this.registerFor.afterSaved(req.user, 'vacancy', { id: v.id, code: v.code, name: v.tradeSkill }, owner);
    return created;
  }

  @Post('batch/send-code')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write', { kind: 'business', from: 'body:businessId' })
  async sendBatchCode(
    @Body() body: { businessId?: string; vacancyIds?: unknown; otpRequestId?: string; channel?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    if (!body?.businessId) throw new BadRequestException('businessId is required');
    return this.confirmationService.sendBatchCode(body.businessId, body.vacancyIds, { id: req.user.sub, role: req.user.role }, body.otpRequestId, otpChannel(body.channel));
  }

  @Post('batch/confirm')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write', { kind: 'business', from: 'body:businessId' })
  async confirmBatch(
    @Body() body: { businessId?: string; vacancyIds?: unknown; otpRequestId?: string; code?: string; method?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    if (!body?.businessId) throw new BadRequestException('businessId is required');
    return this.confirmationService.confirmBatchWithCode(body.businessId, body, { id: req.user.sub, role: req.user.role });
  }

  @Get()
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'finance', 'team_lead')
  @RequirePermission('vacancy', 'read')
  async findAll(
    @Req() req: Request & { user: JwtPayload },
    @Query('status') status?: string,
  ) {
    return this.vacancyService.findAll(req.user.sub, status);
  }

  @Get('below-legal-minimum')
  @RequireRoles('team_lead', 'manager', 'ceo')
  @RequirePermission('vacancy', 'read')
  async belowLegalMinimum(@Req() req: Request & { user: JwtPayload }) {
    return this.confirmationService.belowLegalMinimum({ id: req.user.sub, role: req.user.role });
  }

  @Post(':id/submit-for-confirmation')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write')
  async submitForConfirmation(
    @Param('id') id: string,
    @Body() body: { ownerToldMinimumWage?: boolean },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.vacancyService.submitForConfirmation(id, body ?? {}, req.user.sub);
  }

  @Post(':id/confirmation/send-code')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write')
  async sendConfirmationCode(
    @Param('id') id: string,
    @Body() body: { otpRequestId?: string; channel?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.confirmationService.sendCode(id, { id: req.user.sub, role: req.user.role }, body?.otpRequestId, otpChannel(body?.channel));
  }

  @Post(':id/confirm')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write')
  async confirm(
    @Param('id') id: string,
    @Body() body: { otpRequestId?: string; code?: string; method?: string; acceptBelowMinimum?: unknown; note?: unknown; callRecordId?: unknown },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.confirmationService.confirmWithCode(id, body ?? {}, { id: req.user.sub, role: req.user.role });
  }

  @Post(':id/confirmation-link')
  // Owner, 21 Dec 2026: every agent and senior may press send buttons (HR and Finance never).
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('vacancy', 'write')
  async sendConfirmationLink(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
    @Body('channel') channel?: unknown,
  ) {
    return this.confirmationService.sendLink(id, { id: req.user.sub, role: req.user.role }, linkChannel(channel));
  }

  /** "Copy link" beside "Send confirmation link" (23 Dec 2026): same roles and checks; sends nothing. */
  @Post(':id/confirmation-link/copy')
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('vacancy', 'write')
  async copyConfirmationLink(@Param('id') id: string, @Req() req: Request & { user: JwtPayload }) {
    return this.confirmationService.copyLink(id, { id: req.user.sub, role: req.user.role });
  }

  @Get(':id/candidates')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'finance', 'team_lead')
  @RequirePermission('vacancy', 'read')
  async getCandidates(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.vacancyService.getCandidates(id, req.user.sub);
  }

  @Get(':id/shortlist')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'finance', 'team_lead')
  @RequirePermission('vacancy', 'read')
  async getShortlist(
    @Param('id') id: string,
    @Req() req: Request & { user: JwtPayload },
    @Query('page') pageQuery?: string,
  ) {
    const page = pageQuery === undefined ? 1 : Number(pageQuery);
    if (!Number.isInteger(page) || page < 1) {
      throw new BadRequestException('page must be a positive integer');
    }
    // A Team Lead sees only their own team's job seekers (owner decision, 14 Nov).
    return this.matchingService.match(id, { page, viewer: { id: req.user.sub, role: req.user.role } });
  }

  @Post(':id/introductions/in-person')
  @RequireRoles('field_agent', 'call_agent', 'team_lead', 'manager', 'ceo')
  // The vacancy, and each candidate shown (a Team Lead: their own team's).
  @RequirePermission('vacancy', 'write', [
    { kind: 'vacancy', from: 'param:id' },
    { kind: 'job_seeker', from: 'body:jobSeekerIds[]' },
  ])
  async showCandidatesInPerson(
    @Param('id') id: string,
    @Body() body: { jobSeekerIds?: string[] },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.candidateIntroductionService.showInPerson(id, body?.jobSeekerIds ?? [], req.user.sub);
  }

  @Post(':id/introductions')
  @RequireRoles('field_agent', 'call_agent', 'team_lead', 'manager', 'ceo')
  // The vacancy, and each candidate shared (a Team Lead: their own team's).
  @RequirePermission('vacancy', 'write', [
    { kind: 'vacancy', from: 'param:id' },
    { kind: 'job_seeker', from: 'body:jobSeekerIds[]' },
  ])
  async shareCandidates(
    @Param('id') id: string,
    @Body() body: { jobSeekerIds?: string[]; channel?: 'sms' | 'whatsapp' },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.candidateIntroductionService.shareByLink(
      id,
      body?.jobSeekerIds ?? [],
      req.user.sub,
      // WhatsApp first with SMS as backup unless 'Send by SMS' was picked (rev 211).
      body?.channel ?? 'whatsapp',
    );
  }

  @Get(':id')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'finance', 'team_lead')
  @RequirePermission('vacancy', 'read')
  async findById(
    @Param('id') id: string,
  ) {
    return this.vacancyService.findById(id);
  }

  /** 25 Nov (rev 211, B4): the Team Lead approves or rejects a vacancy held for an unusual salary or many openings. */
  @Post(':id/tl-check')
  @RequireRoles('manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write')
  async tlCheck(
    @Param('id') id: string,
    @Body() body: { decision?: 'approve' | 'reject'; reason?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.confirmationService.decideTeamLeadCheck(id, { id: req.user.sub, role: req.user.role }, body?.decision as 'approve' | 'reject', body?.reason);
  }

  /** Owner, 28 Dec 2026: agents close too (the service applies each role's rule). */
  @Post(':id/close')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write')
  async close(
    @Param('id') id: string,
    @Body() body: { reason?: string },
    @Req() req: Request & { user: JwtPayload },
  ) {
    const closed = await this.vacancyService.close(
      id,
      { id: req.user.sub, role: req.user.role, teamLeadId: req.user.teamLeadId },
      body?.reason,
    );
    // The close is saved: an error from here on would show "failed", and a second press is refused.
    let interviewsCancelled = 0;
    try {
      interviewsCancelled = await this.interviewChanges.cancelForClosedVacancy(req.user.sub, closed.id);
    } catch (error) {
      this.logger.error(`Vacancy ${closed.id} closed, but its interviews could not be cancelled`, error instanceof Error ? error.stack : String(error));
    }
    return { ...closed, interviewsCancelled };
  }

  @Patch(':id')
  @RequireRoles('field_agent', 'call_agent', 'manager', 'ceo', 'team_lead')
  @RequirePermission('vacancy', 'write')
  async update(
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { user: JwtPayload },
  ) {
    return this.vacancyService.update(id, body, {
      id: req.user.sub,
      role: req.user.role,
      teamLeadId: req.user.teamLeadId,
    });
  }
}

