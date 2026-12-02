import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PublicLinkStoreModule } from '../../common/public-link-store.module';
import { MessageModule } from '../message/message.module';
import { OtpModule } from '../../common/otp/otp.module';
import { ConsentService } from './consent.service';
import { ConsentClock } from './consent-clock';
import { ConsentLinkService } from './consent-link.service';
import { ConsentController } from './consent.controller';
import { LegalCopyController } from './legal-copy.controller';
import { LegalCopyService } from './legal-copy.service';
import { ConsentWithdrawalService } from './consent-withdrawal.service';
import { PricingModule } from '../pricing/pricing.module';
import { AuditModule } from '../../common/audit/audit.module';
import {
  AGREEMENT_DOCUMENT_STORAGE,
  SupabaseAgreementDocumentStorage,
  sharedMemoryAgreementDocumentStorage,
} from './agreement-document.storage';
import { BusinessVerificationModule } from '../business/business-verification.module';
import { BusinessOwnerCheckModule } from '../business/business-owner-check.module';
import { LegalModule } from '../legal/legal.module';

@Module({
  imports: [PrismaModule, PublicLinkStoreModule, MessageModule, OtpModule, PricingModule, AuditModule, BusinessVerificationModule, BusinessOwnerCheckModule, LegalModule],
  controllers: [ConsentController, LegalCopyController],
  providers: [
    ConsentService,
    ConsentClock,
    ConsentLinkService,
    ConsentWithdrawalService,
    LegalCopyService,
    {
      provide: AGREEMENT_DOCUMENT_STORAGE,
      useFactory: () =>
        process.env.AGREEMENT_STORAGE_MODE === 'supabase'
          ? new SupabaseAgreementDocumentStorage()
          : sharedMemoryAgreementDocumentStorage,
    },
  ],
  exports: [ConsentService, ConsentClock, ConsentLinkService, AGREEMENT_DOCUMENT_STORAGE, LegalCopyService],
})
export class ConsentModule {}
