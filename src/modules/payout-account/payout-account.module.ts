import { Module } from '@nestjs/common';
import { PrismaModule } from '../../common/prisma/prisma.module';
import { PublicLinkStoreModule } from '../../common/public-link-store.module';
import { PricingModule } from '../pricing/pricing.module';
import { IdModule } from '../../common/id/id.module';
import { AuditModule } from '../../common/audit/audit.module';
import { MessageModule } from '../message/message.module';
import { OtpModule } from '../../common/otp/otp.module';
import { ReviewFlagModule } from '../review-flag/review-flag.module';
import { CustomerNotificationModule } from '../customer-notification/customer-notification.module';
import { PayoutAccountService } from './payout-account.service';
import { PayoutAccountController } from './payout-account.controller';
import { NAME_CHECK_PROVIDER } from './name-check-provider.interface';
import { ManualNameCheckProvider } from './manual-name-check.provider';

@Module({
  imports: [
    PrismaModule,
    PublicLinkStoreModule,
    PricingModule,
    IdModule,
    AuditModule,
    MessageModule,
    OtpModule,
    ReviewFlagModule,
    CustomerNotificationModule,
  ],
  controllers: [PayoutAccountController],
  providers: [
    PayoutAccountService,
    {
      provide: NAME_CHECK_PROVIDER,
      useClass: ManualNameCheckProvider,
    },
    ManualNameCheckProvider,
  ],
  exports: [PayoutAccountService, NAME_CHECK_PROVIDER, ManualNameCheckProvider],
})
export class PayoutAccountModule {}
