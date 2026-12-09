import { HttpException, HttpStatus } from '@nestjs/common';
import { OtpProvider, OtpSendResult } from './otp.interface';

export const CODE_NOT_DELIVERED_CODE = 'CODE_NOT_DELIVERED';
/** Shown on every code screen when WhatsApp did not take the code and there is no SMS to fall back on. */
export const CODE_NOT_DELIVERED_MESSAGE =
  'Code not received on WhatsApp. Check the number has WhatsApp, then try again or ask your Team Lead.';

export class CodeNotDeliveredException extends HttpException {
  constructor() {
    super({ statusCode: HttpStatus.CONFLICT, code: CODE_NOT_DELIVERED_CODE, message: CODE_NOT_DELIVERED_MESSAGE }, HttpStatus.CONFLICT);
  }
}

/**
 * Code sender switched off (OTP_PROVIDER_MODE=off): the setting for the live site while SMS is not set up
 * (owner, 9 Dec 2026: codes go by WhatsApp only). It sits behind the WhatsApp-first sender as the "backup":
 * when WhatsApp does not take a code, nothing is recorded as sent and the person gets an honest refusal,
 * never a code that goes nowhere. It cannot check a code, because it never made one.
 */
export class OffOtpProvider implements OtpProvider {
  async sendOtp(): Promise<OtpSendResult> {
    throw new CodeNotDeliveredException();
  }

  async verifyOtp(): Promise<boolean> {
    return false;
  }

  async isVerified(): Promise<boolean> {
    return false;
  }

  async consumeVerified(): Promise<boolean> {
    return false;
  }

  async getPurpose(): Promise<string | null> {
    return null;
  }

  async getPhoneLast4(): Promise<string | null> {
    return null;
  }
}
