import { Module } from '@nestjs/common';
import { CeoHomeAgentsModule } from './agents/agents.module';
import { CeoHomeStaffDayModule } from './staff-day/staff-day.module';
import { CeoHomeVacanciesModule } from './vacancies/vacancies.module';
import { CeoHomeInterviewsModule } from './interviews/interviews.module';
import { CeoHomeMoneyModule } from './money/money.module';
import { CeoHomeFieldModule } from './field/field.module';
import { CeoHomeQualityModule } from './quality/quality.module';

/** CEO Home sections 2 to 8 (section 1 is served by ceo-scoreboard). One folder, controller and module per section. */
@Module({
  imports: [CeoHomeAgentsModule, CeoHomeStaffDayModule, CeoHomeVacanciesModule, CeoHomeInterviewsModule, CeoHomeMoneyModule, CeoHomeFieldModule, CeoHomeQualityModule],
})
export class CeoHomeModule {}
