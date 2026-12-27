import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { CustomerDeletionDeskService } from './customer-deletion-desk.service';

type AuthedRequest = Request & { user: JwtPayload };

/** Staff side of "Delete my account" from the Laboura app, beside the data request register (C-Privacy). CEO only. */
@Controller('data-requests/app-deletions')
@UseGuards(JwtAuthGuard, RbacGuard)
export class CustomerDeletionDeskController {
  constructor(private readonly desk: CustomerDeletionDeskService) {}

  @Get()
  @RequireRoles('ceo')
  list(@Req() req: AuthedRequest) {
    return this.desk.list({ id: req.user.sub, role: req.user.role });
  }

  @Post(':id/start')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('ceo')
  start(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.desk.start({ id: req.user.sub, role: req.user.role }, id);
  }

  @Post(':id/erase')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('ceo')
  erase(@Req() req: AuthedRequest, @Param('id') id: string) {
    return this.desk.erase({ id: req.user.sub, role: req.user.role }, id);
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('ceo')
  close(@Req() req: AuthedRequest, @Param('id') id: string, @Body() body: { outcome?: unknown; outcomeNote?: unknown }) {
    return this.desk.close({ id: req.user.sub, role: req.user.role }, id, body ?? {});
  }
}
