/**
 * Managers see no money at all (Master Guide, "CEO and founders vs. Manager",
 * reconfirmed 11 Nov): no rupee or paise figure in any answer the software
 * gives a Manager. Counts, rates, targets and trends stay.
 *
 * Exception (decided 11 Nov): job-related salary figures are work details, not
 * company money, so a Manager does see them — the salary on a vacancy, the
 * salary a job seeker expects or earned, a trade's usual salary range and the
 * legal minimum wage, and the salary agreed or selected for a placement (agents
 * and Team Leads keep it). Owner decision 5 Dec 2026: that agreed / selected
 * salary is NOT shown to a Manager (with the public 15% it gives the fee):
 * `stripManagerMoney` also removes `agreedSalary`, `agreedSalaryPaise` and
 * `selectedSalaryPaise`. The vacancy's offered range stays.
 * Company money (fees, payments, refunds, payouts, revenue, pricing, staff
 * salaries) stays hidden.
 *
 * Endpoints that are only about money (payments, refunds due, pricing,
 * invoices) refuse a Manager outright. Every other answer a Manager receives
 * passes through `stripMoney`, which removes every money field and hides any
 * rupee amount written inside text.
 */

/**
 * Set on a request whose answer is the caller's own pay (their payslip): a
 * Manager sees their own payslip, only that, and only once paid (owner
 * decision 11 Nov). Every other answer to a Manager is still stripped.
 */
export const OWN_PAY_ANSWER = '__labouraOwnPayAnswer';

/**
 * Set on a request whose answer is a joiner request's own two pay figures (probation pay and confirmed pay), for HR and
 * the CEO (owner decision 12 Dec 2026: HR sets the joining pay). Set only by `HrJoinersController`, only on routes that
 * answer joiner rows. `seesMoney('hr')` stays false: HR still never sees the salary sheet, payslips, payroll,
 * settlements, petrol, insurance sums or money in the audit log.
 */
export const JOINER_PAY_ANSWER = '__labouraJoinerPayAnswer';

/**
 * Set on a request whose answer is a person's letters (owner decision 15 Dec 2026: "HR makes offer and appointment
 * letters, so HR sees that person's pay on those letters"). Set only by `HrPersonLettersController`, on the list,
 * preview and make routes. The letters service itself lets HR read an amount only on an `offer_letter` or
 * `appointment_letter` of a person who has a joiner request; every other pay letter reaches HR with no text.
 * `seesMoney('hr')` stays false: nothing else changes for HR.
 */
export const JOINER_LETTER_ANSWER = '__labouraJoinerLetterAnswer';

/**
 * Set on a request whose answer is only private photo links (profile photos,
 * rev 194): no money in it, and the rupee-text rule could change characters
 * inside a signed link or a data: URI, so stripMoney is not run on it.
 */
export const PHOTO_LINK_ANSWER = '__labouraPhotoLinkAnswer';

/** Roles that never receive a money figure. */
export const MONEY_BLIND_ROLES: ReadonlySet<string> = new Set(['manager']);

const MONEY_KEY_SUFFIXES = [
  'paise',
  'rupees',
  'inr',
  'amount',
  'salary',
  'fee',
  'fees',
  'revenue',
];

/**
 * Job-related salary keys a Manager may see (lower-cased, exact match).
 * Staff pay must never be added here: name staff salary fields so they are
 * not in this list (e.g. `staffMonthlyPayPaise`, `netPayPaise`).
 */
export const JOB_SALARY_KEYS: ReadonlySet<string> = new Set([
  'salary',
  'minsalary',
  'maxsalary',
  'minsalarypaise',
  'maxsalarypaise',
  'salaryminpaise',
  'salarymaxpaise',
  'salarypaise',
  'salaryfrompaise',
  'salaryuptopaise',
  'monthlysalaryfrompaise',
  'expectedsalary',
  'lastsalarypaise',
  'currentsalarypaise',
  'selectedsalarypaise',
  'agreedsalary',
  'agreedsalarypaise',
  'monthlysalaryinr',
  'salaryrangerupees',
  'guaranteefloorpaise',
  'termsacceptedfloorpaise',
  'legalminimumpaise',
  'legalminimumwageunskilledpaise',
  'legalminimumwagesemiskilledpaise',
  'legalminimumwageskilledpaise',
  'legalminimumwagehighlyskilledpaise',
  // Owner, 20 Dec 2026: the pay tip on every trade (what Bengaluru pays a fresher / an experienced person).
  'fresherminpaise',
  'freshermaxpaise',
  'experiencedminpaise',
  'experiencedmaxpaise',
]);

/** True for a key holding a job-related salary figure (visible to Managers). */
export function isJobSalaryKey(key: string): boolean {
  return JOB_SALARY_KEYS.has(key.toLowerCase());
}

/**
 * True for a key that holds a money figure. Money in this codebase is named
 * `...Paise`, `...Rupees`, `...INR`, `amount`, `...Amount`, `...Salary`
 * (stored in paise), `placementFee` or `...Revenue`.
 */
export function isMoneyKey(key: string): boolean {
  const lower = key.toLowerCase();
  return MONEY_KEY_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

/** "lakh", "crore", "k" … after a number: part of the amount, hidden with it. */
const AMOUNT_SCALE = String.raw`(?:\s?(?:lakhs?|lacs?|crores?|cr|k|thousand)\b)?`;
const AMOUNT_NUMBER = String.raw`\d[\d,]*(?:\.\d+)?`;
/**
 * Rupee amounts in free text, any case: "₹500", "₹ 1,500.50", and (security L7)
 * "Rs 500", "Rs. 500", "Rs.500", "rs: 500", "Rs-500", "INR 500", "रु 500",
 * "rupees 500", "500 rupees", "500 Rs", "500 INR", "500/-", and with a scale
 * ("₹ 5 lakh", "Rs 2 crore") the whole amount. A bare number is left alone.
 */
const RUPEE_TEXT = new RegExp(
  [
    String.raw`(?:₹|रु|\b(?:rs|inr|rupees?)(?![a-z]))(?=[\s:.\-]*\d)[\s:.\-]*${AMOUNT_NUMBER}${AMOUNT_SCALE}(?:\s?\/-)?`,
    String.raw`\b${AMOUNT_NUMBER}${AMOUNT_SCALE}\s?(?:rupees?|rs|inr)\b\.?`,
    String.raw`\b${AMOUNT_NUMBER}\s?\/-`,
  ].join('|'),
  'gi',
);
export const HIDDEN_AMOUNT_TEXT = '₹ (hidden)';

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

/**
 * Keys whose text is a one-time credential shown to the senior (staff temporary passwords such
 * as `K7M4-RS9C`), never money: their text is passed through whole. 5 Dec (CI, PR 273): a Manager
 * reactivating an account got "YHTX-₹ (hidden)C" because "RS9" read as "Rs 9".
 */
const CREDENTIAL_TEXT_KEYS = new Set(['temppassword']);

/** Returns a copy of `data` with every money field removed and rupee text hidden. */
export function stripMoney<T>(data: T, seen = new WeakSet<object>()): T {
  if (typeof data === 'string') {
    return data.replace(RUPEE_TEXT, HIDDEN_AMOUNT_TEXT) as unknown as T;
  }
  if (Array.isArray(data)) {
    if (seen.has(data)) {
      return data;
    }
    seen.add(data);
    return data.map((item) => stripMoney(item, seen)) as unknown as T;
  }
  if (!isPlainObject(data)) {
    return data;
  }
  if (seen.has(data)) {
    return data;
  }
  seen.add(data);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (isJobSalaryKey(key)) {
      // A job salary may be a number or a range object ({ minPaise, maxPaise });
      // keep it whole.
      out[key] = value;
      continue;
    }
    if (isMoneyKey(key)) {
      continue;
    }
    if (typeof value === 'string' && CREDENTIAL_TEXT_KEYS.has(key.toLowerCase())) {
      out[key] = value;
      continue;
    }
    out[key] = stripMoney(value, seen);
  }
  return out as unknown as T;
}

/** 5 Dec 2026 (owner): placement salaries a Manager never sees (lower-cased keys). */
export const MANAGER_HIDDEN_SALARY_KEYS: ReadonlySet<string> = new Set(['agreedsalary', 'agreedsalarypaise', 'selectedsalarypaise']);

function withoutPlacementSalary<T>(data: T, seen = new WeakSet<object>()): T {
  if (Array.isArray(data)) {
    if (seen.has(data)) return data;
    seen.add(data);
    return data.map((item) => withoutPlacementSalary(item, seen)) as unknown as T;
  }
  if (!isPlainObject(data) || seen.has(data)) return data;
  seen.add(data);
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (MANAGER_HIDDEN_SALARY_KEYS.has(key.toLowerCase())) continue;
    out[key] = withoutPlacementSalary(value, seen);
  }
  return out as unknown as T;
}

/** What a Manager receives: no money (stripMoney) and no agreed / selected placement salary (owner, 5 Dec). */
export function stripManagerMoney<T>(data: T): T {
  return withoutPlacementSalary(stripMoney(data));
}

/**
 * Roles whose answers are not run through the money strip: the roles the code
 * knows (each limits money by its own route rules). Any other role string —
 * a future or unknown role — is money-blind by default, so adding a role can
 * never leak money by omission. A request with no role (public route) is unchanged.
 */
export const MONEY_KNOWN_ROLES: ReadonlySet<string> = new Set(['ceo', 'finance', 'team_lead', 'call_agent', 'field_agent']);

export function seesMoney(role: string | undefined | null): boolean {
  if (!role) return true;
  if (MONEY_BLIND_ROLES.has(role)) return false;
  return MONEY_KNOWN_ROLES.has(role);
}

/**
 * Roles that read payments (AGENTS.md §7, "Payments" column): the CEO and
 * Finance. Team Leads, call agents and field agents have "none", so a record
 * they may read (a job seeker, a referral partner) reaches them with its
 * payment amounts removed (job salaries stay), like a placement does
 * (PLACEMENT_MONEY_ROLES). Managers are stripped by the interceptor anyway.
 */
export const PAYMENT_READ_ROLES: ReadonlySet<string> = new Set(['ceo', 'finance']);

/** The record as a viewer without payment access may read it: money fields removed. */
export function withoutPaymentAmounts<T>(data: T, role: string | undefined | null): T {
  return role && PAYMENT_READ_ROLES.has(role) ? data : stripMoney(data);
}

/**
 * Security AC-4: audit rows record before/after values, which can hold money
 * (fees, payouts, refunds). Only the CEO and Finance see money in them; for
 * every other viewer (Managers, Team Leads) the money fields are removed from
 * before/after and rupee amounts in the reason are hidden, like stripMoney.
 */
export const AUDIT_MONEY_ROLES: ReadonlySet<string> = new Set(['ceo', 'finance']);

export function auditRowForViewer<T extends { before?: unknown; after?: unknown; reason?: unknown }>(
  row: T,
  role: string | undefined | null,
): T {
  if (role && AUDIT_MONEY_ROLES.has(role)) return row;
  const strip = role === 'manager' ? stripManagerMoney : stripMoney;
  return {
    ...row,
    before: strip(row.before),
    after: strip(row.after),
    ...(typeof row.reason === 'string' ? { reason: stripMoney(row.reason) } : {}),
  };
}
