import type { MessageKey } from '../../../i18n/en';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { cleanMobileInput, isValidMobile } from '../../../lib/format/phone';

/**
 * The two staff routes behind "App sign-in help" (docs/customer-app-api.md 3.1b), for a Team Lead, Manager and the CEO:
 *  - join:   POST /customer-accounts/connect-records, joins the records the office made on a call to the app account;
 *  - forgot: POST /customer-accounts/pin-reset, for a person who forgot the PIN.
 * Both open the same 30 minutes in which the person sets a new PIN in the app. The server checks the role and writes the audit.
 */
export type HelpAction = 'join' | 'forgot';

const PATHS: Record<HelpAction, string> = {
  join: '/customer-accounts/connect-records',
  forgot: '/customer-accounts/pin-reset',
};

/** The same limits as the server (customer-pin.service.ts). */
export const REASON_MIN = 5;
export const REASON_MAX = 300;

export interface HelpAnswer {
  accountId: string;
  /** Until when (UTC) the person can set a new PIN. */
  allowedUntil: string;
  /** Join only: the records now in the app. */
  linked?: Array<{ kind: string; code: string }>;
}

export function sendHelp(action: HelpAction, body: { phone: string; reason: string }): Promise<HelpAnswer> {
  return api.post<HelpAnswer>(PATHS[action], body);
}

/** The server's stable error code (CUSTOMER_ERROR_CODES), which the error filter puts in `details`. */
function codeOf(details: unknown): string | null {
  const code = (details as { code?: unknown } | null | undefined)?.code;
  return typeof code === 'string' ? code : null;
}

/** We do not know if the request went through: the same request may be sent again. */
export function canRetry(error: unknown): boolean {
  return isApiError(error) && (error.isNetworkError || error.isServerError);
}

/** Every refusal of the two routes in plain words. */
export function errorKey(error: unknown, action: HelpAction): MessageKey {
  if (!isApiError(error)) return 'asi.err.other';
  if (error.isNetworkError) return 'asi.err.network';
  if (error.isServerError) return 'asi.err.server';
  if (error.isForbidden) return 'asi.err.noPermission';
  switch (codeOf(error.details)) {
    case 'PROFILE_NOT_FOUND':
      return action === 'join' ? 'asi.err.noRecord' : 'asi.err.noAccount';
    case 'NOT_ALLOWED':
      return 'asi.err.notActive';
    case 'PHONE_INVALID':
      return 'asi.err.phone';
    case 'VALIDATION_FAILED':
      return 'asi.err.reason';
    default:
      return 'asi.err.other';
  }
}

/**
 * A person's own page opens the form with the number filled in. The number travels in the router's state, never in the
 * address (an address is kept in the browser history and in logs).
 */
export interface SignInHelpState {
  signInHelpPhone: string;
}

/** The state for a link to the form, or null when the page has no whole mobile number to give. */
export function signInHelpState(phone: string | null | undefined): SignInHelpState | null {
  const digits = cleanMobileInput(phone ?? '');
  return isValidMobile(digits) ? { signInHelpPhone: digits } : null;
}

/** The number a link brought, or null. */
export function phoneFromState(state: unknown): string | null {
  const phone = (state as Partial<SignInHelpState> | null | undefined)?.signInHelpPhone;
  return typeof phone === 'string' && isValidMobile(phone) ? phone : null;
}
