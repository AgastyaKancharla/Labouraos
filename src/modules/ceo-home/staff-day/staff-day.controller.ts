import { Controller, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequireRoles } from '../../../common/rbac/roles.decorator';

/** CEO Home section 3 "Staff day". CEO only. Its routes are added by the pull request that builds the section. */
@Controller('ceo/home/staff-day')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoHomeStaffDayController {}
