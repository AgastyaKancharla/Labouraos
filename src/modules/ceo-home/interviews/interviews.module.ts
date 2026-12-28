import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { PricingModule } from '../../pricing/pricing.module';
import { PayGateModule } from '../../pay-gates/pay-gate.module';
import { ConsentModule } from '../../consent/consent.module';
import { CeoHomeVacanciesModule } from '../vacancies/vacancies.module';
import { CeoHomeInterviewsController } from './interviews.controller';
import { CeoHomeInterviewsRead } from './interviews.read';

/** CEO Home section 5 "Interviews and joinings": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule, PricingModule, PayGateModule, ConsentModule, CeoHomeVacanciesModule],
  controllers: [CeoHomeInterviewsController],
  providers: [CeoHomeInterviewsRead],
})
export class CeoHomeInterviewsModule {}
