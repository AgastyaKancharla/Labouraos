import { checkIdName, nameWords } from './id-name-check';

/**
 * "Aadhaar partly verified" (owner request, 4 Dec 2026; docs/design/aadhaar-partly-verified-design-2026-12-04.md).
 *
 * A genuine Aadhaar (UIDAI's signature passed, 18 or over) whose name does not match the registered
 * name waits for the Team Lead (team-lead-review.ts). This file says WHY, in words staff can read out:
 *
 *   - classifyIdName: how the two names differ (spelling, initials, word order or missing words, a
 *     different surname, or very different);
 *   - compareDateOfBirth / compareGender / comparePincode: the typed details against the Aadhaar;
 *   - comparisonSummary: one line, e.g. "2 of 4 details match · name looks like initials";
 *   - staffWording / JOB_SEEKER_WORDING: the status lines of §3 of the design.
 *
 * Nothing here decides anything: the Team Lead does (§5). The classifier is only a hint.
 */

export type NameKind = 'matched' | 'spelling' | 'initials' | 'order_or_missing_words' | 'different_surname' | 'very_different';
/** §5 of the design: A (spelling, initials, order) approve after the photo; B and C need a call and a reason. */
export type DecisionClass = 'A' | 'B' | 'C';

/** Common short forms written on Indian IDs, read as the full word they stand for. */
const SHORT_FORMS: Record<string, string> = { md: 'mohammad', mohd: 'mohammad', mohamad: 'mohammad', muhammad: 'mohammad', mohammed: 'mohammad', muhammed: 'mohammad' };

const VOWELS = /[aeiou]/;

/**
 * A spelling key for Indian names written in English letters, so the usual variants compare equal:
 * "Chaudhary" / "Chowdary", "Sreenivas" / "Srinivas", "Lakshmi" / "Laxmi", "Mohammad" / "Mohammed".
 */
export function spellingKey(word: string): string {
  let w = SHORT_FORMS[word] ?? word;
  w = w.replace(/x/g, 'ks').replace(/ph/g, 'f').replace(/q/g, 'k').replace(/ck/g, 'k').replace(/z/g, 'j');
  // An "h" after a consonant is only breath: bh, ch, dh, gh, jh, kh, sh, th.
  w = w.replace(/([bcdgjkst])h/g, '$1');
  w = w.replace(/(au|ou|aw|ow)(?=[^aeiou]|$)/g, 'o');
  w = w.replace(/ee|ie|ea/g, 'i').replace(/oo/g, 'u').replace(/aa/g, 'a');
  w = w.replace(/w/g, 'v');
  w = w.replace(/(?<=.)y/g, 'i');
  w = w.replace(/(.)\1+/g, '$1');
  return w;
}

function editDistance(a: string, b: string): number {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]!;
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j]!;
      row[j] = Math.min(row[j]! + 1, row[j - 1]! + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length]!;
}

/** Two whole words that are the same name spelt differently (never two short different names like Ram / Rao). */
export function sameSpelling(a: string, b: string): boolean {
  if (a === b) return true;
  const ka = spellingKey(a);
  const kb = spellingKey(b);
  if (ka === kb) return true;
  const longest = Math.max(ka.length, kb.length);
  if (longest < 5 || ka[0] !== kb[0]) return false;
  return editDistance(ka, kb) <= Math.max(1, Math.floor(longest / 4));
}

interface Token {
  text: string;
  /** A single letter, or a run of letters standing for initials ("RK", "TS"). */
  initial: boolean;
}

/** The words of a name; "R.K." and "RK" (letters without a vowel, at most 3) become initials R and K. */
export function nameTokens(value: string): Token[] {
  const out: Token[] = [];
  for (const word of nameWords(value)) {
    if (word.length === 1) out.push({ text: word, initial: true });
    else if (word.length <= 3 && !VOWELS.test(word) && !SHORT_FORMS[word]) for (const letter of word) out.push({ text: letter, initial: true });
    else out.push({ text: word, initial: false });
  }
  return out;
}

interface Pairing {
  exact: number;
  spelling: number;
  initials: number;
  /** Words of the registered name with no counterpart on the Aadhaar, and the other way round. */
  unmatchedRegistered: Token[];
  unmatchedAadhaar: Token[];
  /** Index (in the registered name) of each word that found a counterpart. */
  pairedRegistered: Set<number>;
  sameOrder: boolean;
}

/** Pairs the words of the two names: same word first, then the same name spelt differently, then initials. */
function pairNames(registered: Token[], aadhaar: Token[]): Pairing {
  const usedR = new Set<number>();
  const usedA = new Set<number>();
  const pairs: [number, number][] = [];
  let exact = 0;
  let spelling = 0;
  let initials = 0;
  const pass = (test: (r: Token, a: Token) => boolean, count: () => void) => {
    registered.forEach((r, i) => {
      if (usedR.has(i)) return;
      const j = aadhaar.findIndex((a, k) => !usedA.has(k) && test(r, a));
      if (j < 0) return;
      usedR.add(i);
      usedA.add(j);
      pairs.push([i, j]);
      count();
    });
  };
  pass((r, a) => r.initial === a.initial && r.text === a.text, () => (exact += 1));
  pass((r, a) => !r.initial && !a.initial && sameSpelling(r.text, a.text), () => (spelling += 1));
  // An initial on either side stands for a whole word starting with that letter on the other.
  pass((r, a) => (r.initial && !a.initial && a.text.startsWith(r.text)) || (a.initial && !r.initial && r.text.startsWith(a.text)), () => (initials += 1));
  const order = pairs.sort((x, y) => x[0] - y[0]).map(([, j]) => j);
  return {
    exact,
    spelling,
    initials,
    unmatchedRegistered: registered.filter((_, i) => !usedR.has(i)),
    unmatchedAadhaar: aadhaar.filter((_, j) => !usedA.has(j)),
    pairedRegistered: usedR,
    sameOrder: order.every((j, n) => n === 0 || j > order[n - 1]!),
  };
}

/**
 * How the registered name differs from the name on the Aadhaar (a hint for the Team Lead):
 *
 *   - matched: the rule of 3 Dec passes (two words of 3+ letters in common, id-name-check.ts);
 *   - initials: every word on both sides is accounted for, at least one by its initial
 *     ("R Rao" / "Ravi Kumar Rao", "T S Krishnan" / "Thiru Subramanian Krishnan");
 *   - spelling: the same words, at least one spelt differently ("Chaudhary" / "Chowdary");
 *   - order_or_missing_words: every word of the shorter name is in the longer one, in another
 *     order or with words missing ("Ravi" / "Ravi Kumar", surname first, no father's name);
 *   - different_surname: the first name is the same, the surname is not ("Priya Sharma" / "Priya Reddy");
 *   - very_different: anything else (no word in common, a different first name, a nickname).
 */
export function classifyIdName(registeredName: string, nameOnId: string): NameKind {
  if (checkIdName(registeredName, nameOnId).matches) return 'matched';
  const registered = nameTokens(registeredName);
  const aadhaar = nameTokens(nameOnId);
  if (!registered.length || !aadhaar.length) return 'very_different';
  const p = pairNames(registered, aadhaar);
  const paired = p.exact + p.spelling + p.initials;
  if (!paired) return 'very_different';
  const missingOnOneSide = !p.unmatchedRegistered.length || !p.unmatchedAadhaar.length;
  if (missingOnOneSide) {
    // An unmatched initial is not "a missing word": "R K Rao" / "Ravi Rao" has a K that stands for nothing.
    const strayInitial = [...p.unmatchedRegistered, ...p.unmatchedAadhaar].some((t) => t.initial);
    const fullWords = registered.filter((t) => !t.initial).length + aadhaar.filter((t) => !t.initial).length;
    if (p.initials && !strayInitial) return 'initials';
    if (!strayInitial && !p.unmatchedRegistered.length && !p.unmatchedAadhaar.length) return p.spelling ? 'spelling' : 'order_or_missing_words';
    // Only a single shared word and nothing else of substance on one side ("Ravi" / "Ravi Kumar") is still a missing word.
    if (!strayInitial && fullWords > 0) return 'order_or_missing_words';
  }
  const firstNamePaired = p.pairedRegistered.has(0) && !registered[0]!.initial;
  const lastIndex = registered.length - 1;
  if (firstNamePaired && lastIndex > 0 && !p.pairedRegistered.has(lastIndex) && p.unmatchedAadhaar.some((t) => !t.initial)) return 'different_surname';
  return 'very_different';
}

/** §5: very different names (nickname, married surname) need a call first. */
export function nameNeedsCall(kind: NameKind): boolean {
  return kind === 'different_surname' || kind === 'very_different';
}

// ---------------------------------------------------------------- details

export type DobPart = 'day' | 'month' | 'year';
export interface DobComparison {
  result: 'same' | 'differs' | 'unknown';
  /** Which parts differ (empty when the same or unknown). */
  parts: DobPart[];
  /** The Aadhaar shows only a year: only the year was compared. */
  yearOnly: boolean;
  /** The Aadhaar shows 1 January, often written when no birth certificate was given. */
  firstOfJanuary: boolean;
}

function dateParts(value: string | Date | null | undefined): { year: number; month: number | null; day: number | null } | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : { year: value.getUTCFullYear(), month: value.getUTCMonth() + 1, day: value.getUTCDate() };
  const full = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (full) return { year: Number(full[1]), month: Number(full[2]), day: Number(full[3]) };
  const year = /^(\d{4})$/.exec(value.trim());
  return year ? { year: Number(year[1]), month: null, day: null } : null;
}

/** The typed date of birth against the Aadhaar's (YYYY-MM-DD, or only YYYY on some cards). */
export function compareDateOfBirth(typed: string | Date | null | undefined, onAadhaar: string | null | undefined): DobComparison {
  const t = dateParts(typed);
  const a = dateParts(onAadhaar);
  const firstOfJanuary = Boolean(a && a.month === 1 && a.day === 1);
  if (!t || !a) return { result: 'unknown', parts: [], yearOnly: Boolean(a && a.month === null), firstOfJanuary };
  const parts: DobPart[] = [];
  if (a.day !== null && t.day !== a.day) parts.push('day');
  if (a.month !== null && t.month !== a.month) parts.push('month');
  if (t.year !== a.year) parts.push('year');
  return { result: parts.length ? 'differs' : 'same', parts, yearOnly: a.month === null, firstOfJanuary };
}

export type SimpleComparison = 'same' | 'differs' | 'unknown';

/** Typed female / male / other against the Aadhaar's F / M / T. */
export function compareGender(typed: string | null | undefined, onAadhaar: string | null | undefined): SimpleComparison {
  const t = (typed ?? '').trim().toLowerCase();
  const a = (onAadhaar ?? '').trim().toUpperCase();
  const typedLetter = t === 'female' || t === 'f' ? 'F' : t === 'male' || t === 'm' ? 'M' : t === 'other' || t === 'transgender' || t === 't' ? 'T' : null;
  if (!typedLetter || !['M', 'F', 'T'].includes(a)) return 'unknown';
  return typedLetter === a ? 'same' : 'differs';
}

/** Pincodes: the same, near (the same first 3 digits: the same sorting district), or different. */
export function comparePincode(typed: string | null | undefined, onAadhaar: string | null | undefined): 'same' | 'near' | 'differs' | 'unknown' {
  const t = (typed ?? '').replace(/\D/g, '');
  const a = (onAadhaar ?? '').replace(/\D/g, '');
  if (t.length !== 6 || a.length !== 6) return 'unknown';
  if (t === a) return 'same';
  return t.slice(0, 3) === a.slice(0, 3) ? 'near' : 'differs';
}

// ---------------------------------------------------------------- wording

/** The short hint (§3), said the same way everywhere. */
export const NAME_HINT: Record<NameKind, string> = {
  matched: 'The names match',
  spelling: 'Looks like a spelling difference',
  initials: 'Initials used instead of full name',
  order_or_missing_words: 'Words in a different order, or some missing',
  different_surname: 'Different surname',
  very_different: 'Names are very different',
};

/** The name part of the one-line summary. */
const NAME_IN_SUMMARY: Record<NameKind, string> = {
  matched: 'name matches',
  spelling: 'name looks like a spelling difference',
  initials: 'name looks like initials',
  order_or_missing_words: 'name has words in another order or missing',
  different_surname: 'name has a different surname',
  very_different: 'names are very different',
};

export const PARTLY_VERIFIED_STATUS = 'Aadhaar partly verified · waiting for Team Lead';
export const PARTLY_VERIFIED_TELL_HIM =
  "Your Aadhaar is fine. Our team is checking that the name is yours, because it is written differently. We'll call you once it's done. If your name is spelt differently, we'll use the name on your Aadhaar.";

/** §3: what the job seeker sees on his link and in the app (never the Aadhaar name). */
export const JOB_SEEKER_PARTLY_VERIFIED =
  "Your Aadhaar is genuine. Our team is checking your name, because it is written differently from the name you gave. We'll tell you when it's done. Your 30 days start then.";

export interface StaffPartlyVerified {
  status: string;
  reason: string;
  hint: string;
  tellHim: string;
  nameKind: NameKind;
  registeredName: string;
  nameOnAadhaar: string;
}

/** §3: what the call agent, field agent, Team Lead, Manager and CEO see (only staff who may see this person). */
export function staffWording(registeredName: string, nameOnAadhaar: string): StaffPartlyVerified {
  const nameKind = classifyIdName(registeredName, nameOnAadhaar);
  return {
    status: PARTLY_VERIFIED_STATUS,
    reason: `The Aadhaar is genuine (checked with UIDAI) and he is 18 or over. But the name on it, ${nameOnAadhaar}, is different from the name registered, ${registeredName}. A Team Lead will compare the photo and details today.`,
    hint: NAME_HINT[nameKind],
    tellHim: PARTLY_VERIFIED_TELL_HIM,
    nameKind,
    registeredName,
    nameOnAadhaar,
  };
}

// ---------------------------------------------------------------- side by side (§4)

export interface ComparisonInput {
  registered: { name: string; dateOfBirth: Date | string | null; gender: string | null; area: string | null; pincode: string | null; phoneLast4: string | null };
  aadhaar: { name: string; dateOfBirth: string | null; gender: string | null; area: string | null; pincode: string | null; phoneLinked: string | null };
}

export interface Comparison {
  name: { registered: string; aadhaar: string; kind: NameKind; hint: string };
  dateOfBirth: { registered: string | null; aadhaar: string | null } & DobComparison;
  gender: { registered: string | null; aadhaar: string | null; result: SimpleComparison };
  area: { registered: string | null; aadhaar: string | null; registeredPincode: string | null; aadhaarPincode: string | null; result: 'same' | 'near' | 'differs' | 'unknown' };
  mobile: { last4: string | null; linkedToAadhaar: string | null };
  /** e.g. "2 of 4 details match · name looks like initials". */
  summary: string;
  /** §5: A (approve after the photo), B (very different name: call first), C (date of birth differs: call first). */
  decisionClass: DecisionClass;
  /** B or C: "I spoke to him" and a reason are required to approve. */
  needsCall: boolean;
  /** On approval the registered date of birth becomes the Aadhaar's (UIDAI-signed): only for a full date that differs or was not typed. */
  dateOfBirthChanges: boolean;
}

function isoDay(value: Date | string | null): string | null {
  if (!value) return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  return value.slice(0, 10);
}

/** §4: the registered details next to the Aadhaar's, with the match of each and the summary line. */
export function compareDetails(input: ComparisonInput): Comparison {
  const kind = classifyIdName(input.registered.name, input.aadhaar.name);
  const dob = compareDateOfBirth(input.registered.dateOfBirth, input.aadhaar.dateOfBirth);
  const gender = compareGender(input.registered.gender, input.aadhaar.gender);
  const pin = comparePincode(input.registered.pincode, input.aadhaar.pincode);
  const checks: boolean[] = [kind === 'matched'];
  if (dob.result !== 'unknown') checks.push(dob.result === 'same');
  if (gender !== 'unknown') checks.push(gender === 'same');
  if (pin !== 'unknown') checks.push(pin === 'same');
  const matching = checks.filter(Boolean).length;
  const decisionClass: DecisionClass = dob.result === 'differs' ? 'C' : nameNeedsCall(kind) ? 'B' : 'A';
  const aadhaarFullDate = Boolean(input.aadhaar.dateOfBirth && /^\d{4}-\d{2}-\d{2}$/.test(input.aadhaar.dateOfBirth));
  return {
    name: { registered: input.registered.name, aadhaar: input.aadhaar.name, kind, hint: NAME_HINT[kind] },
    dateOfBirth: { registered: isoDay(input.registered.dateOfBirth), aadhaar: input.aadhaar.dateOfBirth, ...dob },
    gender: { registered: input.registered.gender, aadhaar: input.aadhaar.gender, result: gender },
    area: { registered: input.registered.area, aadhaar: input.aadhaar.area, registeredPincode: input.registered.pincode, aadhaarPincode: input.aadhaar.pincode, result: pin },
    mobile: { last4: input.registered.phoneLast4, linkedToAadhaar: input.aadhaar.phoneLinked },
    summary: `${matching} of ${checks.length} details match · ${NAME_IN_SUMMARY[kind]}${dob.result === 'differs' ? ' · date of birth differs' : ''}`,
    decisionClass,
    needsCall: decisionClass !== 'A',
    dateOfBirthChanges: aadhaarFullDate && (dob.result === 'differs' || dob.result === 'unknown') && !dob.yearOnly,
  };
}
