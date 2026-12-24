import { BadRequestException, Controller, Get, Header, Query, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { ContactSummaryService } from './contact-summary.service';

type AuthRequest = Request & { user: JwtPayload };
function text(v: unknown): string | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.length > 64) throw new BadRequestException('Not a valid reference');
  return v;
}

/** The "same person" strip: one person across chat, missed calls and calls. Read-only, no number and no money in the answer. */
@Controller('contact-summary')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('call_agent', 'team_lead', 'manager', 'ceo')
export class ContactSummaryController {
  constructor(private readonly summaries: ContactSummaryService) {}

  /** Exactly one of `phone` (a typed number), `conversationId`, `callbackTaskId` or `callRecordId`. */
  @Get()
  @Header('Cache-Control', 'no-store')
  get(
    @Req() req: AuthRequest,
    @Query('phone') phone?: string,
    @Query('conversationId') conversationId?: string,
    @Query('callbackTaskId') callbackTaskId?: string,
    @Query('callRecordId') callRecordId?: string,
  ) {
    return this.summaries.summary(
      { id: req.user.sub, role: req.user.role },
      { phone: text(phone), conversationId: text(conversationId), callbackTaskId: text(callbackTaskId), callRecordId: text(callRecordId) },
    );
  }
}
