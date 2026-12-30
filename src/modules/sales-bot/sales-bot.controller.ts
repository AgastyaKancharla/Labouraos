import { Body, Controller, Get, HttpCode, Post, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { SalesBotTileService } from './sales-bot-tile.service';
import { SalesBotService } from './sales-bot.service';

/** CEO only: how far the sales bot's people came and what it has cost (counts and dollars, no names), and the practice chat. */
@Controller('sales-bot')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class SalesBotController {
  constructor(
    private readonly bot: SalesBotService,
    private readonly inyora: SalesBotTileService,
  ) {}

  @Get('summary')
  summary() {
    return this.bot.summary();
  }

  /** The Inyora tile on the CEO's Home: the people of these days (IST, both included), the waiting chats and the Claude money. */
  @Get('tile')
  tile(@Query('from') from?: string, @Query('to') to?: string) {
    return this.inyora.tile(from, to);
  }

  /** The "Inyora" tab: the tile's numbers, and the messages, the hours or days, where people stopped and who waits for our team. */
  @Get('report')
  report(@Query('from') from?: string, @Query('to') to?: string) {
    return this.inyora.report(from, to);
  }

  /** The people behind a number of the tile or the tab. */
  @Get('people')
  people(@Query('from') from?: string, @Query('to') to?: string, @Query('line') line?: string) {
    return this.inyora.list(from, to, line);
  }

  /** The practice chat: the real brain, and nothing sent, saved or registered. */
  @Post('practice')
  @HttpCode(200)
  practice(@Body() body: unknown) {
    return this.bot.practice(body);
  }
}
