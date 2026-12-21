import { Body, Controller, Get, Param, Put, Req, UseGuards } from '@nestjs/common';
import { Request } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { JwtPayload } from '../auth/jwt-payload.interface';
import { RbacGuard } from '../rbac/rbac.guard';
import { RequireRoles } from '../rbac/roles.decorator';
import { SIGNED_IN_STAFF_ROLES } from '../rbac/rbac.types';
import { RuntimeSwitchService } from './runtime-switch.service';

type Authed = Request & { user: JwtPayload };

/**
 * Runtime switches (owner, 21 Dec 2026). The CEO (and the Manager, for flood mode only) turns new features on and off; every
 * signed-in staff member can read what applies to him. A change needs a reason and is audited.
 */
@Controller('runtime-switches')
@UseGuards(JwtAuthGuard, RbacGuard)
export class RuntimeSwitchController {
  constructor(private readonly switches: RuntimeSwitchService) {}

  @Get()
  @RequireRoles('ceo', 'manager')
  async list() {
    return { switches: await this.switches.list() };
  }

  /** Declared before ':key' so "mine" is never read as a key. */
  @Get('mine')
  @RequireRoles(...SIGNED_IN_STAFF_ROLES)
  mine(@Req() req: Authed) {
    return this.switches.mine(req.user.code);
  }

  /** The service refuses a Manager for every key but flood_mode. */
  @Put(':key')
  @RequireRoles('ceo', 'manager')
  set(@Param('key') key: string, @Body() body: Record<string, unknown>, @Req() req: Authed) {
    return this.switches.set({ id: req.user.sub, role: req.user.role }, key, body?.value, body?.reason);
  }
}
