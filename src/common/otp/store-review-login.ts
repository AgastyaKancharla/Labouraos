import { nationalMobileDigits } from '../phone/indian-mobile';

/**
 * Store review sign-in (3 Dec 2026). Google Play and the App Store review the Laboura app with a
 * person who cannot receive our WhatsApp or SMS codes, so they need a number and a code to type.
 *
 * Off unless BOTH are set on the server (Render environment, never in git):
 *   STORE_REVIEW_PHONE  one or two dedicated mobile numbers kept only for the store reviewers (not a real
 *                       customer's and not a staff member's), with a comma between them: 9XXXXXXXXX,9YYYYYYYYY
 *                       (26 Dec 2026: one signs up as a job seeker, the other as a business)
 *   STORE_REVIEW_CODE   6 digits, given to the reviewers in the store forms; not a weak pattern
 *
 * For those numbers only, every code the server would send (sign-in, registration, step-up and the
 * link pages) is that fixed code and nothing is sent. Everything else stays: 5 minutes, 5 wrong
 * tries per code, the customer app's per-phone and per-device limits, and the code is single-use.
 * Remove both settings once the review is done. What was registered with these numbers keeps
 * `storeReview = true` (JobSeeker, Business), so it never meets a real person or shop, also afterwards.
 */
export const STORE_REVIEW_PHONE_ENV = 'STORE_REVIEW_PHONE';
export const STORE_REVIEW_CODE_ENV = 'STORE_REVIEW_CODE';

/** One job seeker and one business. */
const MAX_REVIEW_PHONES = 2;

const WEAK_CODES = new Set(['123456', '654321', '123123', '112233', '121212', '000000', '111111', '999999']);

function isWeak(code: string): boolean {
  if (WEAK_CODES.has(code) || /^(\d)\1{5}$/.test(code)) return true;
  const digits = code.split('').map(Number);
  const steps = digits.slice(1).map((d, i) => d - digits[i]!);
  return steps.every((s) => s === 1) || steps.every((s) => s === -1);
}

export interface StoreReviewLogin {
  /** The 10-digit national numbers, one or two. */
  phones: string[];
  code: string;
}

/** The store review number and code when switched on and valid; null otherwise. */
export function storeReviewLogin(env: NodeJS.ProcessEnv = process.env): StoreReviewLogin | null {
  const rawPhone = env[STORE_REVIEW_PHONE_ENV]?.trim();
  const code = env[STORE_REVIEW_CODE_ENV]?.trim();
  if (!rawPhone || !code) return null;
  let phones: string[];
  try {
    phones = rawPhone.split(',').map((one) => nationalMobileDigits(one.trim()));
  } catch {
    return null;
  }
  if (phones.length > MAX_REVIEW_PHONES || new Set(phones).size !== phones.length || phones.some((one) => !/^[6-9]\d{9}$/.test(one))) return null;
  if (!/^\d{6}$/.test(code) || isWeak(code)) return null;
  return { phones, code };
}

/** True for a store review number while the store review sign-in is on. */
export function isStoreReviewPhone(phone: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const review = storeReviewLogin(env);
  if (!review) return false;
  try {
    return review.phones.includes(nationalMobileDigits(phone));
  } catch {
    return false;
  }
}

/** What staff see behind the name of a record that a store reviewer's number made. */
export const STORE_REVIEW_NAME_MARK = ' (store review test)';

/** The name with the mark, for a record made with a store review number. */
export function storeReviewName(name: string): string {
  return name.endsWith(STORE_REVIEW_NAME_MARK) ? name : `${name}${STORE_REVIEW_NAME_MARK}`;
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
    throw new Error(`${STORE_REVIEW_PHONE_ENV} must be one or two different 10-digit Indian mobile numbers (a comma between them) and ${STORE_REVIEW_CODE_ENV} 6 digits that are not an easy pattern (like 123456 or 111111).`);
  }
}
