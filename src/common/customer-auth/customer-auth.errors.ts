import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Machine-readable error codes for the customer API, so the app can show the
 * right screen without parsing English. Listed in docs/customer-app-api.md.
 * Every error body is { statusCode, code, message, ...extra }.
 */
export const CUSTOMER_ERROR_CODES = {
  TOKEN_MISSING: 'CUSTOMER_TOKEN_MISSING',
  TOKEN_INVALID: 'CUSTOMER_TOKEN_INVALID',
  TOKEN_EXPIRED: 'CUSTOMER_TOKEN_EXPIRED',
  SESSION_ENDED: 'CUSTOMER_SESSION_ENDED',
  ACCOUNT_BLOCKED: 'CUSTOMER_ACCOUNT_BLOCKED',
  ACCOUNT_DELETED: 'CUSTOMER_ACCOUNT_DELETED',
  REFRESH_INVALID: 'CUSTOMER_REFRESH_INVALID',
  PHONE_REQUIRED: 'PHONE_NOT_VERIFIED',
  PHONE_INVALID: 'PHONE_INVALID',
  PHONE_IN_USE: 'PHONE_IN_USE',
  OTP_INVALID: 'OTP_INVALID',
  OTP_EXPIRED: 'OTP_EXPIRED',
  OTP_LIMIT: 'OTP_LIMIT',
  GOOGLE_TOKEN_INVALID: 'GOOGLE_TOKEN_INVALID',
  GOOGLE_NOT_CONFIGURED: 'GOOGLE_NOT_CONFIGURED',
  STEP_UP_REQUIRED: 'STEP_UP_REQUIRED',
  PROFILE_NOT_FOUND: 'PROFILE_NOT_FOUND',
  PROFILE_KIND_MISMATCH: 'PROFILE_KIND_MISMATCH',
  PROFILE_EXISTS: 'PROFILE_EXISTS',
  ALREADY_REGISTERED_OTHER_KIND: 'ALREADY_REGISTERED_OTHER_KIND',
  UNDER_18: 'UNDER_18',
  VALIDATION: 'VALIDATION_FAILED',
  /** INF-14: one answer for an unknown, paused or own referral code (no oracle). */
  REFERRAL_UNUSABLE: 'REFERRAL_UNUSABLE',
  REFERRAL_SELF: 'REFERRAL_SELF',
  REFERRAL_PAUSED: 'REFERRAL_PAUSED',
  NOT_ALLOWED: 'NOT_ALLOWED',
  GUARANTEE_WARNING_REQUIRED: 'GUARANTEE_WARNING_REQUIRED',
  BELOW_MINIMUM_WAGE_TICK_REQUIRED: 'BELOW_MINIMUM_WAGE_TICK_REQUIRED',
  DELETION_PENDING: 'DELETION_PENDING',
  /** "Delete now": something is in the way (`blockers`). */
  DELETE_BLOCKED: 'DELETE_BLOCKED',
  SERVICE_LOCKED: 'SERVICE_LOCKED',
  INSTALLATION_REQUIRED: 'INSTALLATION_REQUIRED',
  HUMAN_CHECK_REQUIRED: 'HUMAN_CHECK_REQUIRED',
  OTP_PAUSED: 'OTP_PAUSED',
  APPLE_TOKEN_INVALID: 'APPLE_TOKEN_INVALID',
  APPLE_NOT_CONFIGURED: 'APPLE_NOT_CONFIGURED',
  LIMIT_REACHED: 'LIMIT_REACHED',
  NOT_IMPLEMENTED: 'NOT_IMPLEMENTED',
  /** Legal documents (rev 176): accept the updated terms first ("We've updated our terms"). */
  RECONSENT_REQUIRED: 'RECONSENT_REQUIRED',
  /** "Send by SMS" while SMS is off (SMS_PROVIDER_MODE=off, production): the code goes on WhatsApp only (409). */
  SMS_NOT_AVAILABLE: 'SMS_NOT_AVAILABLE',
  /** "Edit my details" (owner, 6 Dec 2026): this field is locked (ID checked, ₹499 paid, agreement signed, owner only). */
  FIELD_LOCKED: 'FIELD_LOCKED',
  /** Customer app v3 (owner, 6 Dec 2026): not one of this business's vacancies (404, same as one that does not exist). */
  VACANCY_NOT_FOUND: 'VACANCY_NOT_FOUND',
  /** The owner's "Close vacancy": already closed or filled, or someone selected has not joined yet (409, `why`). */
  VACANCY_NOT_CLOSABLE: 'VACANCY_NOT_CLOSABLE',
  /** Customer app v3 (6 Dec 2026): saying "no" to an offer counts as a hit; send again with confirmHit: true (409). */
  CONFIRM_HIT: 'CONFIRM_HIT',
  /** PIN sign-in (CUSTOMER_SIGNIN_MODE=pin, owner 10 Dec 2026): codes are off, use the PIN (409). */
  SIGN_IN_BY_PIN: 'SIGN_IN_BY_PIN',
  /** Wrong PIN; `attemptsLeft` says how many before the lock (400). */
  PIN_INVALID: 'PIN_INVALID',
  /** Too many wrong PINs: locked until `lockedUntil` (429). */
  PIN_LOCKED: 'PIN_LOCKED',
  /** This number already has a PIN: enter it (409). */
  PIN_ALREADY_SET: 'PIN_ALREADY_SET',
  /** This number has profiles but no PIN: Laboura checks the person on a call first (403). */
  PIN_NEEDS_HELP: 'PIN_NEEDS_HELP',
  /** Switch app_signup_code: the number is not proven yet, a code (POST auth/pin/code/send) comes before the PIN (403). */
  PIN_CODE_NEEDED: 'PIN_CODE_NEEDED',
  /** "Jobs for me" / "People for my vacancy" (switch app_jobs_and_people) is off (404; `GET /config` says jobsAndPeople: false). */
  FEATURE_OFF: 'FEATURE_OFF',
  /** Interested needs a finished sign-up: paid and ID checked (409). */
  SIGN_UP_NOT_FINISHED: 'SIGN_UP_NOT_FINISHED',
  /** The job seeker and the vacancy no longer pass the matching rules (409): load the list again. */
  NO_LONGER_SUITABLE: 'NO_LONGER_SUITABLE',
  // Interested on a job of a work he has not added ("other openings", 28 Dec 2026).
  WORK_NOT_ADDED: 'WORK_NOT_ADDED',
  /** Both already said Interested, so it cannot be taken back in the app (409): Laboura calls both. */
  ALREADY_BOTH: 'ALREADY_BOTH',
  /** Paying in the app is off (switch app_upi_payment; `GET /config` says appPayments: false): no request is made (409). */
  PAYMENTS_OFF: 'PAYMENTS_OFF',
  /** Paid interviews (switch app_interviews): not one of this profile's interviews (404). */
  MEETING_NOT_FOUND: 'MEETING_NOT_FOUND',
  /** The interview moved on meanwhile, so this step is no longer open (409): load the list again. */
  MEETING_CHANGED: 'MEETING_CHANGED',
  /** The last interview of this position still waits for an answer, so the next person stays locked (409). */
  POSITION_LOCKED: 'POSITION_LOCKED',
  /** The owner signs the agreement before paying for a position (409). */
  AGREEMENT_NEEDED: 'AGREEMENT_NEEDED',
  /** This person cannot take an interview now (409). */
  PERSON_NOT_AVAILABLE: 'PERSON_NOT_AVAILABLE',
  /** The shop check (or the look at an unusual vacancy) is not done: nothing is paid before that (switch app_business_check). */
  CHECK_FIRST: 'CHECK_FIRST',
  /** An earlier first-hire fee is paid and not used yet: Laboura uses it first, so nobody pays twice (409). */
  FIRST_HIRE_NOT_USED: 'FIRST_HIRE_NOT_USED',
  /** Switch app_pay_to_apply: the registration fee comes before the application (409, `missing`, `held`). */
  PAY_FIRST: 'PAY_FIRST',
  /** Switch app_pay_to_apply: the fee is paid, the ID check is not passed yet (409, `missing`, `held`). */
  ID_FIRST: 'ID_FIRST',
  /** The selfie comes before the payment, as on a registration link (409). */
  SELFIE_FIRST: 'SELFIE_FIRST',
  /** A permission that this step needs is not given (409, `missing`: permission names). */
  PERMISSION_FIRST: 'PERMISSION_FIRST',
  /** The text on the screen is not the text the server would record: load it again (409). */
  TEXT_CHANGED: 'TEXT_CHANGED',
} as const;

export type CustomerErrorCode = (typeof CUSTOMER_ERROR_CODES)[keyof typeof CUSTOMER_ERROR_CODES];

export class CustomerApiError extends HttpException {
  constructor(status: HttpStatus, code: CustomerErrorCode, message: string, extra: Record<string, unknown> = {}) {
    super({ statusCode: status, code, message, ...extra }, status);
  }
}

export function customerUnauthorized(code: CustomerErrorCode, message: string): CustomerApiError {
  return new CustomerApiError(HttpStatus.UNAUTHORIZED, code, message);
}
