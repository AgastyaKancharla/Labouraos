import { Controller, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequireRoles } from '../../../common/rbac/roles.decorator';

/** CEO Home section 4 "Businesses, vacancies and matching". CEO only. Its routes are added by the pull request that builds the section. */
@Controller('ceo/home/vacancies')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoHomeVacanciesController {}
