import { Request } from 'express';
import { Body, Controller, Get, Post, Query, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequirePermission } from '../../common/rbac/permissions.decorator';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { LINK_SENDING_ROLES, linkChannel } from '../message/link-channel';
import { TwoPartFeeService } from './two-part-fee.service';

type Req_ = Request & { user: JwtPayload };

/**
 * Owner, 22 Dec 2026: "Rs 400 balance" for a job seeker who paid the Rs 99. Same roles and the same own-team rules as the other
 * link buttons. The agent shows no rupee totals here: only whether the button is due.
 */
@Controller('two-part-fee')
export class TwoPartFeeController {
  constructor(private readonly service: TwoPartFeeService) {}

  /** Is the "Rs 400 balance" button due for this person? (no amounts of money in the answer beyond that) */
  @Get('balance')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'read', { kind: 'job_seeker', from: 'query:jobSeekerId' })
  async balance(@Query('jobSeekerId') jobSeekerId: string) {
    const state = await this.service.state(jobSeekerId);
    return { balanceDue: state.balanceDue, reason: state.reason };
  }

  @Post('balance-link')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'write', { kind: 'job_seeker', from: 'body:jobSeekerId' })
  send(@Body('jobSeekerId') jobSeekerId: string, @Body('channel') channel: unknown, @Req() req: Req_, @Body('to') to?: unknown) {
    return this.service.send(jobSeekerId, { id: req.user.sub, role: req.user.role }, linkChannel(channel), { to });
  }

  @Post('balance-link/copy')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles(...LINK_SENDING_ROLES)
  @RequirePermission('job_seeker', 'write', { kind: 'job_seeker', from: 'body:jobSeekerId' })
  copy(@Body('jobSeekerId') jobSeekerId: string, @Req() req: Req_) {
    return this.service.copy(jobSeekerId, { id: req.user.sub, role: req.user.role });
  }
}
