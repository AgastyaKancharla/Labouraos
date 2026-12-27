import { BANK_COLLECTION_PROVIDER, NoBankApiProvider } from './bank-collection-provider';
import { Module } from '@nestjs/common';
import { PaymentController } from './payment.controller';
import { TwoPartFeeController } from './two-part-fee.controller';
import { TwoPartFeeService } from './two-part-fee.service';
import { PaymentService } from './payment.service';
import { BankStatementImportService } from './bank-statement-import.service';
import { PAYMENT_PROVIDER } from './payment-provider.interface';
import { MockPaymentProvider } from './mock-payment.provider';
import { RealPaymentProvider } from './real-payment.provider';
import { BANK_FEED_PROVIDER } from './bank-feed-provider.interface';
import { MockBankFeedProvider } from './mock-bank-feed.provider';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PublicLinkStoreModule } from '../../common/public-link-store.module';
import { AuditModule } from '../../common/audit/audit.module';
import { IdModule } from '../../common/id/id.module';
import { PricingModule } from '../pricing/pricing.module';
import { MessageModule } from '../message/message.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { UpiCollectionService } from './upi-collection.service';
import { PaymentSucceededHooks } from './payment-succeeded-hooks';
import { PaymentProofService } from '../payment-proof/payment-proof.service';
import { paymentProviderMode } from './payment-mode';
import { RuntimeSwitchModule } from '../../common/runtime-switch/runtime-switch.module';
import { MonthLockModule } from '../month-lock/month-lock.module';
import { CustomerNotificationModule } from '../customer-notification/customer-notification.module';

@Module({
  imports: [
    PrismaModule,
    PublicLinkStoreModule,
    AuditModule,
    IdModule,
    PricingModule,
    MessageModule,
    ReviewFlagModule,
    MonthLockModule,
    CustomerNotificationModule,
    RuntimeSwitchModule,
  ],
  controllers: [PaymentController, TwoPartFeeController],
  providers: [
    TwoPartFeeService,
    BankStatementImportService,
    {
      provide: PAYMENT_PROVIDER,
      useFactory: () => {
        const providerName = paymentProviderMode();
        if (providerName === 'mock') {
          return new MockPaymentProvider();
        }
        if (
          providerName === 'real' ||
          providerName === 'razorpay'
        ) {
          return new RealPaymentProvider();
        }
        throw new Error(`Unsupported payment provider: ${providerName}`);
      },
    },
    {
      provide: BANK_FEED_PROVIDER,
      useClass: MockBankFeedProvider,
    },
    // 21 Nov (rev 204): the seam for a future HDFC/ICICI bank API; no bank integration yet.
    {
      provide: BANK_COLLECTION_PROVIDER,
      useClass: NoBankApiProvider,
    },
    PaymentService,
    UpiCollectionService,
    PaymentSucceededHooks,
    PaymentProofService,
  ],
  exports: [TwoPartFeeService, PaymentService, PAYMENT_PROVIDER, BANK_FEED_PROVIDER, BANK_COLLECTION_PROVIDER, UpiCollectionService, PaymentSucceededHooks, PaymentProofService],
})
export class PaymentModule {}
