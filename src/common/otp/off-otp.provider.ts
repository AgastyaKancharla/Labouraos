import { ServiceUnavailableException } from '@nestjs/common';
import { OtpProvider, OtpSendResult } from './otp.interface';

/** What the person and the agent see when a code cannot go out by SMS (3 Dec, item 33). */
export const OTP_SMS_OFF_MESSAGE = "We couldn't send the code on WhatsApp, and SMS codes are not set up yet. Check that this number uses WhatsApp, or ask your Laboura agent for help.";

/**
 * OTP_PROVIDER_MODE=off (3 Dec, item 33): no SMS code sender yet (DLT not done).
 * With a live WhatsApp, codes go on WhatsApp only (WhatsAppFirstOtpProvider) and
 * this is its backup: it refuses with a clear message instead of pretending a
 * code went by SMS. It never knows or accepts a code of its own.
 */
export class OffOtpProvider implements OtpProvider {
  async sendOtp(): Promise<OtpSendResult> {
    throw new ServiceUnavailableException(OTP_SMS_OFF_MESSAGE);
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
