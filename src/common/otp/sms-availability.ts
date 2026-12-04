import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * "Send by SMS" on the code screens (rev 211) works only while SMS is on. With
 * SMS_PROVIDER_MODE=off (production, owner 3 Dec 2026: WhatsApp only until SMS
 * DLT is ready) nothing would reach the phone, so the screens hide the option
 * (`smsCodes` on GET /health and on the customer app's GET /config) and the
 * server refuses a code asked for by SMS with a clear 409 instead of pretending
 * to send it. The test server (SMS mock) keeps "Send by SMS" as today.
 */
export function smsCodesAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = env.SMS_PROVIDER_MODE?.trim().toLowerCase();
  return mode !== 'off';
}

export const SMS_NOT_AVAILABLE_CODE = 'SMS_NOT_AVAILABLE';
export const SMS_NOT_AVAILABLE_MESSAGE = 'SMS is not available. The code goes on WhatsApp: tap Resend to get it there.';

export class SmsNotAvailableException extends HttpException {
  constructor() {
    super({ statusCode: HttpStatus.CONFLICT, code: SMS_NOT_AVAILABLE_CODE, message: SMS_NOT_AVAILABLE_MESSAGE }, HttpStatus.CONFLICT);
  }
}

/** Refuses a code asked for by SMS ("Send by SMS") while SMS is off. Any other channel passes. */
export function assertSmsCodeAllowed(channel: unknown, env: NodeJS.ProcessEnv = process.env): void {
  if (channel === 'sms' && !smsCodesAvailable(env)) throw new SmsNotAvailableException();
}
