import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../../common/auth/jwt-auth.guard';
import { RbacGuard } from '../../../common/rbac/rbac.guard';
import { RequireRoles } from '../../../common/rbac/roles.decorator';
import { JwtPayload } from '../../../common/auth/jwt-payload.interface';
import { CeoHomeVacanciesRead } from './vacancies.read';
import { homeVacancies } from './vacancies.rules';

/** CEO Home section 4 "Businesses, vacancies and matching". CEO only: it carries rupee totals. Right now, whatever days are chosen. */
@Controller('ceo/home/vacancies')
@UseGuards(JwtAuthGuard, RbacGuard)
@RequireRoles('ceo')
export class CeoHomeVacanciesController {
  constructor(private readonly reader: CeoHomeVacanciesRead) {}

  @Get()
  @RequireRoles('ceo')
  async get(@Req() req: { user: JwtPayload }) {
    const universe = await this.reader.universe(req.user);
    return homeVacancies(universe, universe.now);
  }
}
