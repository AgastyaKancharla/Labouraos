import { Body, Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { SalesBotPhotosService } from './sales-bot-photos.service';

type Authed = Request & { user: JwtPayload };

/** "Payments to check" on the CEO's Inyora tab (owner, 29 Dec 2026). CEO only; no phone number in any answer. */
@Controller('sales-bot/payments')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class SalesBotPhotosController {
  constructor(private readonly photos: SalesBotPhotosService) {}

  @Get()
  list() {
    return this.photos.list();
  }

  @Post(':id/received')
  @HttpCode(200)
  received(@Param('id') id: string, @Body() body: unknown, @Req() req: Authed) {
    return this.photos.received(id, body, req.user.sub);
  }

  @Post(':id/not-received')
  @HttpCode(200)
  notReceived(@Param('id') id: string, @Body() body: unknown, @Req() req: Authed) {
    return this.photos.notReceived(id, body, req.user.sub);
  }
}
