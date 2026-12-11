/**
 * How customers sign in (owner, 10 Dec 2026): `pin` while WhatsApp codes are not
 * approved by Meta (mobile number, then a 4-digit PIN the person sets; no code),
 * `otp` once they are (the default). The app reads it from GET /customer-api/v1/config,
 * so the same app switches back without a new build.
 *
 * In `pin` mode the number is NOT checked by a code: records the person creates
 * carry phoneVerified=false, and records the office made earlier with the same
 * number are never linked or shown to a PIN-only sign-in.
 */
export const CUSTOMER_SIGNIN_MODE_ENV = 'CUSTOMER_SIGNIN_MODE';

export type CustomerSignInMode = 'otp' | 'pin';

export function customerSignInMode(env: NodeJS.ProcessEnv = process.env): CustomerSignInMode {
  return env[CUSTOMER_SIGNIN_MODE_ENV]?.trim().toLowerCase() === 'pin' ? 'pin' : 'otp';
}

export function pinSignInOn(env: NodeJS.ProcessEnv = process.env): boolean {
  return customerSignInMode(env) === 'pin';
}

/** The account's mobile can be used (registration, reminders): checked by a code, or set with a PIN in pin mode. */
export function customerPhoneUsable(
  account: { phone?: string | null; phoneVerifiedAt?: Date | null; pinSetAt?: Date | null } | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  if (!account?.phone) return false;
  if (account.phoneVerifiedAt) return true;
  return pinSignInOn(env) && Boolean(account.pinSetAt);
}
