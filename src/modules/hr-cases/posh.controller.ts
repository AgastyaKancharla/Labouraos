import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Req, UseGuards, UseInterceptors } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { JwtPayload } from '../../common/auth/jwt-payload.interface';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { PiiMaskingInterceptor } from '../../common/rbac/pii-masking.interceptor';
import { PoshCommitteeGuard } from './posh-committee.guard';
import { PoshService } from './posh.service';

type AuthedRequest = Request & { user: JwtPayload };
const actorOf = (req: AuthedRequest) => ({ id: req.user.sub, role: req.user.role });

/**
 * The POSH case log: its own route group. The role list names the roles that can be flagged Internal
 * Committee members (plus the CEO); `PoshCommitteeGuard` then admits only the CEO and flagged members, so an
 * HR person who is not on the committee gets 403. Every view is audited by the service (no generic HR
 * interceptor here: a POSH view writes its own row naming the case id only).
 */
@Controller('posh/cases')
@UseGuards(JwtAuthGuard, RbacGuard, PoshCommitteeGuard)
@RequireRoles('ceo', 'hr', 'manager')
@UseInterceptors(PiiMaskingInterceptor)
export class PoshController {
  constructor(private readonly posh: PoshService) {}

  @Get()
  @RequireRoles('ceo', 'hr', 'manager')
  list(@Req() req: AuthedRequest) {
    return this.posh.list(actorOf(req), new Date());
  }

  @Get(':id')
  @RequireRoles('ceo', 'hr', 'manager')
  one(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.posh.get(actorOf(req), id, new Date());
  }

  @Post()
  @RequireRoles('ceo', 'hr', 'manager')
  receive(@Req() req: AuthedRequest, @Body() body: Record<string, unknown>) {
    return this.posh.receive(actorOf(req), body, new Date());
  }

  @Post(':id/inquiry')
  @RequireRoles('ceo', 'hr', 'manager')
  startInquiry(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string) {
    return this.posh.startInquiry(actorOf(req), id, new Date());
  }

  @Post(':id/conclude')
  @RequireRoles('ceo', 'hr', 'manager')
  conclude(@Req() req: AuthedRequest, @Param('id', ParseUUIDPipe) id: string, @Body() body: Record<string, unknown>) {
    return this.posh.conclude(actorOf(req), id, body, new Date());
  }
}

/** Who is on the Internal Committee: the CEO alone sets and reads it. */
@Controller('posh/committee')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
@UseInterceptors(PiiMaskingInterceptor)
export class PoshCommitteeController {
  constructor(private readonly posh: PoshService) {}

  @Get()
  @RequireRoles('ceo')
  members(@Req() req: AuthedRequest) {
    return this.posh.members(actorOf(req));
  }

  @Put(':staffId')
  @RequireRoles('ceo')
  setMember(@Req() req: AuthedRequest, @Param('staffId', ParseUUIDPipe) staffId: string, @Body() body: Record<string, unknown>) {
    return this.posh.setMember(actorOf(req), staffId, body);
  }
}
