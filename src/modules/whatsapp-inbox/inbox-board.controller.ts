import { Controller, Get, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { InboxBoardService } from './inbox-board.service';

type AuthRequest = Request & { user: JwtPayload };

/**
 * The flood board (21 Dec 2026): counts of what waits, with whom, for the Team Lead (own team), Manager (own tree) and
 * CEO (all). No phone numbers, no names of customers and no rupees; the scope is applied by the service from the sign-in.
 */
@Controller('inbox')
@UseGuards(JwtAuthGuard, RbacGuard)
@UseInterceptors(PiiMaskingInterceptor)
export class InboxBoardController {
  constructor(private readonly board: InboxBoardService) {}

  @Get('board')
  @RequireRoles('team_lead', 'manager', 'ceo')
  get(@Req() req: AuthRequest) {
    return this.board.board({ id: req.user.sub, role: req.user.role });
  }
}
