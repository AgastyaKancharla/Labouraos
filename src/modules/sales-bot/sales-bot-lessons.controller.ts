import { Controller, Get, HttpCode, Param, Post, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { SalesBotLessonsService } from './sales-bot-lessons.service';

/** What Inyora taught herself (owner, 31 Dec 2026), in "What to improve". CEO only. */
@Controller('sales-bot/lessons')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class SalesBotLessonsController {
  constructor(private readonly lessons: SalesBotLessonsService) {}

  @Get()
  overview() {
    return this.lessons.overview();
  }

  /** Takes one lesson out of her script at once; she never learns the same line again. */
  @Post(':lessonId/remove')
  @HttpCode(200)
  remove(@Req() req: Request & { user: JwtPayload }, @Param('lessonId') lessonId: string) {
    return this.lessons.remove(req.user.sub, lessonId);
  }
}
