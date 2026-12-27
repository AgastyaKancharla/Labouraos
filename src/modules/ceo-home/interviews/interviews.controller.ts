import { Controller, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequireRoles } from '../../../common/rbac/roles.decorator';

/** CEO Home section 5 "Interviews and joinings". CEO only. Its routes are added by the pull request that builds the section. */
@Controller('ceo/home/interviews')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoHomeInterviewsController {}
