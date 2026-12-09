import { Global, Module } from '@nestjs/common';
import { OTP_PROVIDER } from './otp.interface';
import { MockOtpProvider } from './mock-otp.provider';
import { RealOtpProvider } from './real-otp.provider';
import { OffOtpProvider } from './off-otp.provider';
import { OtpService } from './otp.service';
import { OtpController } from './otp.controller';
import { AuditModule } from '../audit/audit.module';
import { PrismaModule } from '../prisma/prisma.module';
import { PrismaService } from '../prisma/prisma.service';
import { WHATSAPP_PROVIDER, WhatsAppProvider } from '../whatsapp/whatsapp.interface';
import { WhatsAppFirstOtpProvider } from './whatsapp-first-otp.provider';
import { safeRecipientsActive } from '../safe-recipients/safe-recipients';
import { SafeListOtpProvider } from '../safe-recipients/safe-recipient-gates';

/** WhatsApp is live (WHATSAPP_PROVIDER_MODE other than mock): codes go on WhatsApp first (rev 211). */
export function whatsappIsLive(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.WHATSAPP_PROVIDER_MODE?.trim().toLowerCase();
  return Boolean(raw) && raw !== 'undefined' && raw !== 'mock';
}

/**
 * Codes go on WhatsApp first only while WhatsApp is live, except on the test setup while codes
 * are shown on screen (LABOURA_SETUP=test, OTP_PROVIDER_MODE mock, CUSTOMER_OTP_TEST_MODE=on):
 * there the code stays on screen and every other WhatsApp message (registration, payment links)
 * still goes out for real (owner, 7 Dec 2026: the WhatsApp code template is still with Meta).
 */
export function codesOnWhatsApp(env: NodeJS.ProcessEnv = process.env): boolean {
  if (!whatsappIsLive(env)) return false;
  const otpRaw = env.OTP_PROVIDER_MODE?.trim().toLowerCase();
  const otpMock = !otpRaw || otpRaw === 'undefined' || otpRaw === 'mock';
  const testSetup = env.LABOURA_SETUP?.trim().toLowerCase() === 'test';
  const codesOnScreen = env.CUSTOMER_OTP_TEST_MODE?.trim().toLowerCase() === 'on';
  return !(testSetup && otpMock && codesOnScreen);
}

@Global()
@Module({
  imports: [AuditModule, PrismaModule],
  controllers: [OtpController],
  providers: [
    {
      provide: OTP_PROVIDER,
      inject: [PrismaService, { token: WHATSAPP_PROVIDER, optional: true }],
      useFactory: (prisma: PrismaService, whatsapp?: WhatsAppProvider) => {
        const rawProvider = process.env.OTP_PROVIDER_MODE;
        const providerName =
          rawProvider && rawProvider !== 'undefined' ? rawProvider : 'mock';
        let sms;
        if (providerName === 'mock') {
          sms = new MockOtpProvider();
        } else if (providerName === 'off') {
          // WhatsApp only (live, until SMS DLT is ready): no pretend sender behind WhatsApp.
          sms = new OffOtpProvider();
        } else if (
          providerName === 'real' ||
          providerName === 'msg91' ||
          providerName === 'dlt'
        ) {
          const provider = new RealOtpProvider();
          provider.setPrismaService(prisma);
          // Test site safety list (TEST_SAFE_RECIPIENTS): real codes only to listed numbers.
          sms = safeRecipientsActive() ? new SafeListOtpProvider(provider, prisma) : provider;
        } else {
          throw new Error(`Unsupported OTP provider: ${providerName}`);
        }
        // Rev 211: with a live WhatsApp, codes go on WhatsApp first and the SMS sender is the backup
        // (not on the test setup while codes are shown on screen: codesOnWhatsApp).
        return codesOnWhatsApp() && whatsapp ? new WhatsAppFirstOtpProvider(sms, whatsapp, prisma) : sms;
      },
    },
    OtpService,
  ],
  exports: [OTP_PROVIDER, OtpService],
})
export class OtpModule {}
