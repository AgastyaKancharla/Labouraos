import { Body, Controller, Get, HttpCode, HttpStatus, Post, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { PrismaService } from '../../common/prisma/prisma.service';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { RecordSectionsService, sectionScope } from './record-sections.service';

type AuthedRequest = Request & { user: JwtPayload };

/**
 * Owner, 21 Dec 2026: the CEO's "Assign" button on a job seeker, referral partner or business.
 * The same RecordSectionsService.assign as the Team Lead and the Manager, with no team or city
 * limit: any active call agent, field agent or Team Lead may receive it. Every assignment is
 * audited (record_assigned) and the receiver gets a bell.
 */
@Controller('ceo')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
@UseInterceptors(PiiMaskingInterceptor)
export class CeoAssignController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sections: RecordSectionsService,
  ) {}

  private async scope(req: AuthedRequest) {
    const people = await this.prisma.staff.findMany({
      where: { status: 'active', role: { in: ['call_agent', 'field_agent', 'team_lead'] } },
      select: { id: true },
    });
    return sectionScope(this.prisma, { id: req.user.sub, role: req.user.role }, [], [], people.map((p) => p.id));
  }

  /** The Assign picker: every active agent and Team Lead. */
  @Get('assignees')
  @RequireRoles('ceo')
  async assignees(@Req() req: AuthedRequest) {
    return this.sections.assigneeList(await this.scope(req));
  }

  @Post('assign')
  @HttpCode(HttpStatus.OK)
  @RequireRoles('ceo')
  async assign(@Req() req: AuthedRequest, @Body() body: { kind?: unknown; id?: unknown; toStaffId?: unknown }) {
    return this.sections.assign(await this.scope(req), body ?? {});
  }
}
