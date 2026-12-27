import { Module } from '@nestjs/common';
import { PrismaModule } from '../../../common/prisma/prisma.module';
import { CeoHomeVacanciesController } from './vacancies.controller';

/** CEO Home section 4 "Businesses, vacancies and matching": its providers are registered here, so sections never edit each other's files. */
@Module({
  imports: [PrismaModule],
  controllers: [CeoHomeVacanciesController],
})
export class CeoHomeVacanciesModule {}
