import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { MessageHealthService } from './message-health.service';

@Controller()
export class MessageHealthController {
  constructor(private readonly health: MessageHealthService) {}

  /** "WhatsApp message health" tile (21 Dec 2026): today's counts of sent and failed WhatsApp messages and the top Meta failure code. Counts only. */
  @Get('messages/health')
  @UseGuards(JwtAuthGuard, RbacGuard)
  @RequireRoles('team_lead', 'manager', 'ceo')
  messageHealth() {
    return this.health.today();
  }
}
