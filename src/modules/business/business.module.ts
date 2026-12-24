import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { IdModule } from '../../common/id/id.module';
import { AuditModule } from '../../common/audit/audit.module';
import { OtpModule } from '../../common/otp/otp.module';
import { VacancyModule } from '../vacancy/vacancy.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { BusinessController } from './business.controller';
import { BusinessService } from './business.service';
import { GST_LOOKUP_PROVIDER, MockGstLookupProvider } from './gst-lookup.provider';
import {
  BUSINESS_PHOTO_STORAGE,
  MemoryBusinessPhotoStorage,
  SupabaseBusinessPhotoStorage,
} from './storefront-photo.storage';
import { PricingModule } from '../pricing/pricing.module';
import { TradeModule } from '../trade/trade.module';
import { ConsentModule } from '../consent/consent.module';
import { BusinessVerificationModule } from './business-verification.module';
import { FieldVisitModule } from '../field-visit/field-visit.module';
import { MessageModule } from '../message/message.module';
import { MapsLinkModule } from '../maps-link/maps-link.module';
import { RegisterForAgentModule } from '../register-for-agent/register-for-agent.module';
import { BusinessOwnerCheckModule } from './business-owner-check.module';

import { BusinessShiftController } from './business-shift.controller';
import { BusinessShiftService } from './business-shift.service';

@Module({
  imports: [
    PrismaModule,
    IdModule,
    AuditModule,
    OtpModule,
    VacancyModule,
    ReviewFlagModule,
    PricingModule,
    TradeModule,
    ConsentModule,
    BusinessVerificationModule,
    FieldVisitModule,
    // M3: the old number is told when the owner's number changes.
    MessageModule,
    // 25 Nov (rev 211, B2): the Google Maps link proof is read to its pin.
    MapsLinkModule,
    BusinessOwnerCheckModule,
    RegisterForAgentModule,
  ],
  controllers: [BusinessController, BusinessShiftController],
  providers: [
    BusinessShiftService,
    BusinessService,
    { provide: GST_LOOKUP_PROVIDER, useClass: MockGstLookupProvider },
    {
      provide: BUSINESS_PHOTO_STORAGE,
      useFactory: () => {
        const mode = process.env.BUSINESS_PHOTO_STORAGE_MODE || 'mock';
        if (mode === 'mock') return new MemoryBusinessPhotoStorage();
        if (mode === 'supabase') return new SupabaseBusinessPhotoStorage();
        throw new Error(`Unsupported business photo storage mode: ${mode}`);
      },
    },
  ],
  exports: [BusinessService, BusinessShiftService],
})
export class BusinessModule {}
