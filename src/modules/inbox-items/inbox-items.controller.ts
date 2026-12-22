import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { InboxShadowCheckService } from './inbox-shadow-check.service';

/** Shadow mode only: the CEO compares the new table with the old ones. Nobody else sees it. */
@Controller('inbox')
@UseGuards(JwtAuthGuard, RbacGuard)
export class InboxItemsController {
  constructor(private readonly shadow: InboxShadowCheckService) {}

  @Get('shadow-check')
  @RequireRoles('ceo')
  shadowCheck() {
    return this.shadow.check();
  }
}
