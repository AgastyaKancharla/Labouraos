import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { WhatsAppHealthService } from './whatsapp-health.service';

/** 3 Dec 2026 (item 34): the CEO's WhatsApp health screen. */
@Controller('whatsapp-health')
@UseGuards(JwtAuthGuard, RbacGuard)
export class WhatsAppHealthController {
  constructor(private readonly health: WhatsAppHealthService) {}

  @Get()
  @RequireRoles('ceo')
  get() {
    return this.health.health();
  }
}
