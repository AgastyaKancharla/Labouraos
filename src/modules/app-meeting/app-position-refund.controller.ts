import { Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { AppMeetingService } from './app-meeting.service';

/** Staff: a position fee (paid interviews in the app) given back by hand, from the Refunds page. */
@Controller('refunds')
@UseGuards(JwtAuthGuard, RbacGuard)
export class AppPositionRefundController {
  constructor(private readonly meetings: AppMeetingService) {}

  @Post('position-fee')
  @RequireRoles('finance', 'ceo')
  refund(@Req() req: Request & { user: JwtPayload }, @Body() body: { paymentCode?: unknown; reason?: unknown }) {
    return this.meetings.refundPosition({ id: req.user.sub }, body);
  }
}
