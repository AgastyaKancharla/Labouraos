import { Body, Controller, Get, HttpCode, Post, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { SalesBotService } from './sales-bot.service';

/** CEO only: how far the sales bot's people came and what it has cost (counts and dollars, no names), and the practice chat. */
@Controller('sales-bot')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class SalesBotController {
  constructor(private readonly bot: SalesBotService) {}

  @Get('summary')
  summary() {
    return this.bot.summary();
  }

  /** The practice chat: the real brain, and nothing sent, saved or registered. */
  @Post('practice')
  @HttpCode(200)
  practice(@Body() body: unknown) {
    return this.bot.practice(body);
  }
}
