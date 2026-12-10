import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../common/rbac/rbac.guard';
import { RequireRoles } from '../../common/rbac/roles.decorator';
import { TeleCmiAgentsService } from './telecmi-agents.service';

/** C-CallAgents (10 Dec 2026): the CEO adds, replaces and removes TeleCMI calling agents. CEO only. */
@Controller('ceo/telecmi-agents')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class TeleCmiAgentsController {
  constructor(private readonly agents: TeleCmiAgentsService) {}

  @Get()
  list() {
    return this.agents.list();
  }

  @Post()
  add(@Req() req: { user: { sub: string } }, @Body() body: { callingPhone?: unknown; agentId?: unknown }) {
    return this.agents.save({ id: req.user.sub }, body);
  }

  @Put(':id')
  change(@Req() req: { user: { sub: string } }, @Param('id', ParseUUIDPipe) id: string, @Body() body: { callingPhone?: unknown; agentId?: unknown }) {
    return this.agents.save({ id: req.user.sub }, body, id);
  }

  @Delete(':id')
  remove(@Req() req: { user: { sub: string } }, @Param('id', ParseUUIDPipe) id: string) {
    return this.agents.remove({ id: req.user.sub }, id);
  }
}
