import { APP_CODE_SIGN_IN_SWITCH, APP_SIGNUP_CODE_SWITCH } from '../runtime-switch/runtime-switch.keys';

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

/** The account's mobile was proven by a code. A number that only has a PIN is not proven. */
export function customerPhoneProven(account: { phone?: string | null; phoneVerifiedAt?: Date | null } | null | undefined): boolean {
  return Boolean(account?.phone && account.phoneVerifiedAt);
}

/**
 * CustomerIdentity.provider of a number a Team Lead, Manager or the CEO checked on a call: the person set the PIN in
 * the 30 minutes staff opened, so no code is asked for (people without WhatsApp). It is no way to sign in, and it
 * does not count as proven by a code.
 */
export const STAFF_CHECKED_IDENTITY = 'staff_call';

/** The `identities` select that `customerPhoneStaffChecked` reads. */
export const STAFF_CHECKED_SELECT = { where: { provider: STAFF_CHECKED_IDENTITY }, select: { subject: true } } as const;

/** Staff checked on a call that the account's CURRENT number is this person's. */
export function customerPhoneStaffChecked(account: { phone?: string | null; identities?: ReadonlyArray<{ subject: string }> } | null | undefined): boolean {
  return Boolean(account?.phone && account.identities?.some((i) => i.subject === account.phone));
}

/**
 * PIN sign-in asks for a WhatsApp code once, before the PIN is set (CEO switch app_signup_code, off by default).
 * Never in `otp` mode, where every sign-in is a code already. A failed read throws: it is not taken as "off",
 * which would let anyone set a PIN on any number.
 */
/**
 * PIN sign-in on the server and the CEO's switch app_code_sign_in on (the new app): a WhatsApp code opens a session every time,
 * and sensitive steps take a code. The PIN ways keep working beside it. A switch that cannot be read counts as off.
 */
export async function appCodeSignInOn(switches: { isOn(key: string): Promise<boolean> } | undefined | null): Promise<boolean> {
  return pinSignInOn() && Boolean(switches) && (await switches!.isOn(APP_CODE_SIGN_IN_SWITCH).catch(() => false));
}

export async function signupCodeOn(switches: { isOn(key: string): Promise<boolean> } | undefined): Promise<boolean> {
  return pinSignInOn() && Boolean(switches) && (await switches!.isOn(APP_SIGNUP_CODE_SWITCH));
}
