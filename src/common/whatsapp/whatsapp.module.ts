import { Global, Module } from '@nestjs/common';
import { WHATSAPP_PROVIDER } from './whatsapp.interface';
import { MockWhatsAppProvider } from './mock-whatsapp.provider';
import { RealWhatsAppProvider } from './real-whatsapp.provider';
import { WhatsAppService } from './whatsapp.service';
import { AuditModule } from '../audit/audit.module';
import { PrismaService } from '../prisma/prisma.service';
import { safeRecipientsActive } from '../safe-recipients/safe-recipients';
import { SafeListWhatsAppProvider } from '../safe-recipients/safe-recipient-gates';

@Global()
@Module({
  imports: [AuditModule],
  providers: [
    {
      provide: WHATSAPP_PROVIDER,
      inject: [{ token: PrismaService, optional: true }],
      useFactory: (prisma?: PrismaService) => {
        const rawProvider = process.env.WHATSAPP_PROVIDER_MODE;
        const providerName =
          rawProvider && rawProvider !== 'undefined' ? rawProvider : 'mock';
        if (providerName === 'mock') {
          return new MockWhatsAppProvider();
        }
        if (
          providerName === 'real' ||
          providerName === 'meta' ||
          providerName === 'gupshup'
        ) {
          const real = new RealWhatsAppProvider();
          // Test site safety list (TEST_SAFE_RECIPIENTS): real messages only to listed numbers.
          return safeRecipientsActive() ? new SafeListWhatsAppProvider(real, prisma) : real;
        }
        throw new Error(`Unsupported WhatsApp provider: ${providerName}`);
      },
    },
    WhatsAppService,
  ],
  exports: [WHATSAPP_PROVIDER, WhatsAppService],
})
export class WhatsAppModule {}
