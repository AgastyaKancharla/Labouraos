import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { HrAuditInterceptor } from '../hr/hr-audit.interceptor';
import { HrTrainingService } from './hr-training.service';

type AuthedRequest = Request & { user: JwtPayload };

/** Training and certification (10 Dec 2026). HR and the CEO only; every route is audited by `HrAuditInterceptor`. */
@Controller('hr/training')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('hr', 'ceo')
@UseInterceptors(PiiMaskingInterceptor, HrAuditInterceptor)
export class HrTrainingController {
  constructor(private readonly training: HrTrainingService) {}

  private actor(req: AuthedRequest) {
    return { id: req.user.sub, role: req.user.role };
  }

  @Get('summary')
  @RequireRoles('hr', 'ceo')
  summary() {
    return this.training.summary(new Date());
  }

  @Get('courses')
  @RequireRoles('hr', 'ceo')
  courses(@Query('all') all?: string) {
    return this.training.listCourses(all === '1');
  }

  @Post('courses')
  @RequireRoles('hr', 'ceo')
  createCourse(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.training.createCourse(body, this.actor(req));
  }

  @Put('courses/:id')
  @RequireRoles('hr', 'ceo')
  updateCourse(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.training.updateCourse(id, body, this.actor(req));
  }

  @Post('assign')
  @RequireRoles('hr', 'ceo')
  assign(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.training.assign(body, this.actor(req), new Date());
  }

  @Get('records')
  @RequireRoles('hr', 'ceo')
  records(@Query('staffId') staffId?: string, @Query('courseId') courseId?: string, @Query('status') status?: string) {
    return this.training.listRecords({ staffId, courseId, status }, new Date());
  }

  @Put('records/:id/complete')
  @RequireRoles('hr', 'ceo')
  complete(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.training.complete(id, body, this.actor(req), new Date());
  }
}
