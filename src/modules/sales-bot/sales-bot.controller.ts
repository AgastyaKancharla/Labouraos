import { Controller, Get, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { SalesBotService } from './sales-bot.service';

/** CEO only: how far the sales bot's people came and what it has cost (counts and dollars, no names). */
@Controller('sales-bot')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class SalesBotController {
  constructor(private readonly bot: SalesBotService) {}

  @Get('summary')
  summary() {
    return this.bot.summary();
  }
}
