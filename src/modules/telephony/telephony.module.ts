import { ContactOutcomeModule } from '../contact-outcome/contact-outcome.module';
import { Module } from '@nestjs/common';
import { LiveModule } from '../../common/live/live.module';
import { TelephonyController } from './telephony.controller';
import { TelephonyService } from './telephony.service';
import { TELEPHONY_PROVIDER, TelephonyProvider } from './telephony.interface';
import { MockTelephonyProvider } from './mock-telephony.provider';
import { AttendanceModule } from '../attendance/attendance.module';
import { RealTelephonyProvider } from './real-telephony.provider';
import { InboundCallRouter } from './inbound-call-router.service';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditModule } from '../../common/audit/audit.module';
import { AuditService } from '../../common/audit/audit.service';
import { ReportingScopeModule } from '../staff/reporting-scope.module';
import { PricingModule } from '../pricing/pricing.module';
import { NotificationModule } from '../notification/notification.module';
import { MessageModule } from '../message/message.module';
import { MissedCallRuleModule } from '../missed-call-rule/missed-call-rule.module';
import { MissedCallAssigner } from './missed-call-assigner.service';
import { TeleCmiTelephonyProvider } from './telecmi';
import { TeleCmiAgentsController } from './telecmi-agents.controller';
import { TeleCmiAgentsService } from './telecmi-agents.service';
import { safeRecipientsActive } from '../../common/safe-recipients/safe-recipients';
import { SafeListTelephonyProvider } from '../../common/safe-recipients/safe-recipient-gates';

/** Test site safety list (TEST_SAFE_RECIPIENTS): real calls only to listed numbers (the agent's leg is never checked). */
function gated(real: TelephonyProvider, prisma: PrismaService): TelephonyProvider {
  return safeRecipientsActive() ? new SafeListTelephonyProvider(real, prisma) : real;
}

@Module({
  imports: [PrismaModule, AuditModule, AttendanceModule, LiveModule, ReportingScopeModule, PricingModule, NotificationModule, MessageModule, ContactOutcomeModule, MissedCallRuleModule],
  controllers: [TelephonyController, TeleCmiAgentsController],
  providers: [
    {
      provide: TELEPHONY_PROVIDER,
      useFactory: (prisma: PrismaService, auditService: AuditService) => {
        const rawProvider = process.env.TELEPHONY_PROVIDER_MODE;
        const providerName =
          rawProvider && rawProvider !== 'undefined' ? rawProvider : 'mock';
        if (providerName === 'mock') {
          return new MockTelephonyProvider(prisma);
        }
        if (providerName === 'telecmi') {
          return gated(new TeleCmiTelephonyProvider(prisma, auditService), prisma);
        }
        if (
          providerName === 'real' ||
          providerName === 'exotel' ||
          providerName === 'twilio'
        ) {
          return gated(new RealTelephonyProvider(prisma, auditService), prisma);
        }
        throw new Error(`Unsupported telephony provider: ${providerName}`);
      },
      inject: [PrismaService, AuditService],
    },
    TelephonyService,
    InboundCallRouter,
    MissedCallAssigner,
    TeleCmiAgentsService,
  ],
  exports: [TelephonyService, TELEPHONY_PROVIDER, InboundCallRouter, MissedCallAssigner, TeleCmiAgentsService],
})
export class TelephonyModule {}
