import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { PricingModule } from '../../pricing/pricing.module';
import { MatchesModule } from '../../matches/matches.module';
import { PayGateModule } from '../../pay-gates/pay-gate.module';
import { CeoHomeVacanciesController } from './vacancies.controller';
import { CeoHomeVacanciesRead } from './vacancies.read';

/** CEO Home section 4 "Businesses, vacancies and matching": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule, PricingModule, MatchesModule, PayGateModule],
  controllers: [CeoHomeVacanciesController],
  providers: [CeoHomeVacanciesRead],
  exports: [CeoHomeVacanciesRead],
})
export class CeoHomeVacanciesModule {}
