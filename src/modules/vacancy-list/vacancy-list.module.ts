import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { ConsentModule } from '../consent/consent.module';
import { PayGateModule } from '../pay-gates/pay-gate.module';
import { PricingModule } from '../pricing/pricing.module';
import { VacancyMarksModule } from '../vacancy-marks/vacancy-marks.module';
import { VacancyListController } from './vacancy-list.controller';
import { VacancyListService } from './vacancy-list.service';

@Module({
  imports: [PrismaModule, PricingModule, ConsentModule, PayGateModule, VacancyMarksModule],
  controllers: [VacancyListController],
  providers: [VacancyListService],
})
export class VacancyListModule {}
