import type { MessageKey } from '@/i18n';
import { isApiError } from './errors';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

/** Contract error codes (docs/customer-app-api.md 1.4) → the app's own words. */
const CODE_KEYS: Record<string, MessageKey> = {
  PHONE_INVALID: 'otp.invalidMobile',
  PHONE_IN_USE: 'error.phoneInUse',
  PHONE_NOT_VERIFIED: 'error.phoneNotVerified',
  OTP_INVALID: 'error.otpInvalid',
  OTP_EXPIRED: 'error.otpExpired',
  OTP_LIMIT: 'error.otpLimit',
  CODE_NOT_DELIVERED: 'error.codeNotDelivered',
  GOOGLE_TOKEN_INVALID: 'signIn.failed',
  GOOGLE_NOT_CONFIGURED: 'signIn.google.not_configured',
  UNDER_18: 'jobSeeker.under18',
  PROFILE_EXISTS: 'error.profileExists',
  NOT_ALLOWED: 'error.notAllowed',
  REFERRAL_UNUSABLE: 'error.referralUnusable',
  REFERRAL_SELF: 'error.referralSelf',
  REFERRAL_PAUSED: 'error.referralPaused',
  DELETION_PENDING: 'error.deletionPending',
  CUSTOMER_ACCOUNT_BLOCKED: 'error.blocked',
  NOT_IMPLEMENTED: 'error.notYet',
  STEP_UP_REQUIRED: 'error.stepUp',
  LIMIT_REACHED: 'error.limitReached',
  FIELD_LOCKED: 'details.lockedError',
  PIN_INVALID: 'pin.wrongNoCount',
  PIN_ALREADY_SET: 'pin.alreadySet',
  PIN_NEEDS_HELP: 'pin.needsHelp',
  SIGN_IN_BY_PIN: 'pin.signInByPin',
  // 21 Dec 2026: the number is on a record our team made; the server asked a call-back (replaces "Already registered — open it").
  ALREADY_REGISTERED_CALL_BACK: 'pin.alreadyRegisteredCallBack',
  // In-app chat (21 Dec 2026): a button from an older bot message.
  CHAT_BUTTON_STALE: 'appchat.ui.stale',
};

/** "2:05 PM" (12-hour, India time) for a PIN lock's end; the server sends an ISO time. */
function lockTime(iso: string | undefined): string {
  const when = iso ? new Date(iso) : null;
  if (!when || Number.isNaN(when.getTime())) return '';
  const ist = new Date(when.getTime() + 330 * 60_000);
  const hour = ist.getUTCHours();
  return `${hour % 12 === 0 ? 12 : hour % 12}:${String(ist.getUTCMinutes()).padStart(2, '0')} ${hour < 12 ? 'AM' : 'PM'}`;
}

/**
 * What to show for a failed call, in the person's language. The server's
 * `message` is English for testers; the one exception is VALIDATION_FAILED
 * from the existing forms, whose message names the field (shown as is).
 */
export function errorText(t: T, err: unknown): string {
  if (!isApiError(err)) return t('common.error');
  if (err.isNetworkError) return t('common.networkError');
  const code = err.code;
  if (code === 'OTP_INVALID') {
    const left = err.field<number>('attemptsLeft');
    if (typeof left === 'number') return t('error.otpInvalidLeft', { left });
  }
  if (code === 'OTP_LIMIT') {
    const seconds = err.field<number>('retryAfterSeconds');
    if (typeof seconds === 'number') return t('error.otpLimitWait', { minutes: Math.max(1, Math.ceil(seconds / 60)) });
  }
  if (code === 'PIN_INVALID') {
    const left = err.field<number>('attemptsLeft');
    if (typeof left === 'number') return t('pin.wrong', { left });
  }
  if (code === 'PIN_LOCKED') return t('pin.locked', { time: lockTime(err.field<string>('lockedUntil')) });
  if (code && CODE_KEYS[code]) return t(CODE_KEYS[code]);
  if (code === 'VALIDATION_FAILED' && err.message) return err.message;
  if (err.status === 404 || err.status === 501) return t('error.notYet');
  return t('common.error');
}
