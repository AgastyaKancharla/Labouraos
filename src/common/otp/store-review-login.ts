import { nationalMobileDigits } from '../phone/indian-mobile';

/**
 * Store review sign-in (3 Dec 2026). Google Play and the App Store review the Laboura app with a
 * person who cannot receive our WhatsApp or SMS codes, so they need a number and a code to type.
 *
 * Off unless BOTH are set on the server (Render environment, never in git):
 *   STORE_REVIEW_PHONE  one dedicated mobile number kept only for the store reviewers (not a real
 *                       customer's and not a staff member's), e.g. 9XXXXXXXXX
 *   STORE_REVIEW_CODE   6 digits, given to the reviewers in the store forms; not a weak pattern
 *
 * For that number only, every code the server would send (sign-in, registration, step-up and the
 * link pages) is that fixed code and nothing is sent. Everything else stays: 5 minutes, 5 wrong
 * tries per code, the customer app's per-phone and per-device limits, and the code is single-use.
 * Remove both settings once the review is done.
 */
export const STORE_REVIEW_PHONE_ENV = 'STORE_REVIEW_PHONE';
export const STORE_REVIEW_CODE_ENV = 'STORE_REVIEW_CODE';

const WEAK_CODES = new Set(['123456', '654321', '123123', '112233', '121212', '000000', '111111', '999999']);

function isWeak(code: string): boolean {
  if (WEAK_CODES.has(code) || /^(\d)\1{5}$/.test(code)) return true;
  const digits = code.split('').map(Number);
  const steps = digits.slice(1).map((d, i) => d - digits[i]!);
  return steps.every((s) => s === 1) || steps.every((s) => s === -1);
}

export interface StoreReviewLogin {
  /** The 10-digit national number. */
  phone10: string;
  code: string;
}

/** The store review number and code when switched on and valid; null otherwise. */
export function storeReviewLogin(env: NodeJS.ProcessEnv = process.env): StoreReviewLogin | null {
  const rawPhone = env[STORE_REVIEW_PHONE_ENV]?.trim();
  const code = env[STORE_REVIEW_CODE_ENV]?.trim();
  if (!rawPhone || !code) return null;
  let phone10: string;
  try {
    phone10 = nationalMobileDigits(rawPhone);
  } catch {
    return null;
  }
  if (!/^[6-9]\d{9}$/.test(phone10) || !/^\d{6}$/.test(code) || isWeak(code)) return null;
  return { phone10, code };
}

/** True for the store review number while the store review sign-in is on. */
export function isStoreReviewPhone(phone: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const review = storeReviewLogin(env);
  if (!review) return false;
  try {
    return nationalMobileDigits(phone) === review.phone10;
  } catch {
    return false;
  }
}

/** Start-up check: half a setting, a bad number or a weak code stops the server instead of being ignored. */
export function assertStoreReviewLoginSafe(env: NodeJS.ProcessEnv = process.env): void {
  const rawPhone = env[STORE_REVIEW_PHONE_ENV]?.trim();
  const code = env[STORE_REVIEW_CODE_ENV]?.trim();
  if (!rawPhone && !code) return;
  if (!rawPhone || !code) {
    throw new Error(`${STORE_REVIEW_PHONE_ENV} and ${STORE_REVIEW_CODE_ENV} go together: set both for the store review, or remove both.`);
  }
  if (!storeReviewLogin(env)) {
    throw new Error(`${STORE_REVIEW_PHONE_ENV} must be a 10-digit Indian mobile number and ${STORE_REVIEW_CODE_ENV} 6 digits that are not an easy pattern (like 123456 or 111111).`);
  }
}
