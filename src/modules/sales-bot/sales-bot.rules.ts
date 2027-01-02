import { BadRequestException } from '@nestjs/common';
import { matchTrade } from '../whatsapp-inbox/whatsapp-bot';
import { calculateAge } from '../job-seeker/job-seeker.validator';
import { TEAM_TOO, lakhsAMonth, nearLakh, onlyPolite } from './sales-bot-stay.rules';

/**
 * The WhatsApp sales bot's rules (owner, 28 Dec 2026), with no database and no network: who answers (small or big model),
 * what a reply may never say, when a link may go, and what the running cost is. The words the bot follows are in
 * sales-bot-prompt.ts; the flow is in sales-bot.service.ts.
 */
export const SALES_BOT_SWITCH = 'sales_bot';
/** Does it also answer new people who wrote in the last day and are still waiting (owner, 29 Dec 2026)? */
export const SALES_BOT_WAITING_SWITCH = 'sales_bot_waiting';
/** Does it write to people who went quiet (owner, 29 Dec 2026: "what is happening with the people who are not responding")? */
export const SALES_BOT_FOLLOW_UPS_SWITCH = 'sales_bot_follow_ups';
/** Does the small model read her finished chats and say what to improve (owner, 29 Dec 2026)? */
export const SALES_BOT_REVIEWS_SWITCH = 'sales_bot_reviews';
/** She writes herself lessons after every set of chats (owner, 31 Dec 2026). Reading the chats is part of it. */
export const SALES_BOT_LEARNING_SWITCH = 'sales_bot_learning';
/** People still waiting can be answered free until 23 hours after their last message (Meta: 24). */
export const WAITING_WINDOW_MS = 23 * 60 * 60_000;
/** At most how many people it takes in all. */
export const SALES_BOT_PEOPLE_SWITCH = 'sales_bot_people';
/** Written on its messages, so the chat page can tell it from the details bot. */
export const SALES_BOT_MESSAGE = 'sales_bot';

/** The step saved on the conversation while the sales bot has it, so the older details bot stays out. */
export const SALES_BOT_STEP = 'sales_bot';

export const SMALL_MODEL = 'claude-haiku-5-5';
export const BIG_MODEL = 'claude-sonnet-5-6';

export type BotSide = 'job_seeker' | 'business' | 'unknown';
/** Everybody pays the first part at registration (owner, 31 Dec 2026: "I don't want to see any free link"). 'at_interview' stands only on old chats that were told it is free. */
export type AskGroup = 'at_registration' | 'at_interview';
export type BotAction = 'none' | 'send_link' | 'handover' | 'stop' | 'under_age';
export type HandoverReason = 'asked_for_person' | 'says_paid' | 'refund' | 'angry_or_unsafe' | 'big_order' | 'unsure';

export const BOT_ACTIONS: readonly BotAction[] = ['none', 'send_link', 'handover', 'stop', 'under_age'];
export const HANDOVER_REASONS: readonly HandoverReason[] = ['asked_for_person', 'says_paid', 'refund', 'angry_or_unsafe', 'big_order', 'unsure'];

/** What the person has told us so far. Personal data: kept on the bot's chat row, wiped with the conversation. */
export interface SalesDetails {
  name?: string;
  work?: string;
  yearsExperience?: number;
  /** YYYY-MM-DD, typed by the person; never worked out from an age. */
  dateOfBirth?: string;
  age?: number;
  /** Where a job seeker stays, or where the business is. */
  area?: string;
  /** The least a job seeker wants, or what the business gives; whole rupees. */
  salaryRupees?: number;
  salaryPeriod?: 'monthly' | 'daily';
  shift?: 'day' | 'night' | 'rotational' | 'any';
  businessName?: string;
  contactRole?: 'owner' | 'manager' | 'hr' | 'supervisor' | 'other';
  headcount?: number;
  /** The real problem, in a few plain English words, for the team. */
  problem?: string;
}

/** The reply as the model gives it, already in the right shape. */
export interface SalesReply {
  messages: string[];
  side: BotSide;
  action: BotAction;
  handoverReason: HandoverReason;
  /** The small model says the next answer needs the careful one (doubt, money, upset, ready to pay). */
  needsCare: boolean;
  /** The code of the vacancy the text talks about, or ''. */
  vacancyCode: string;
  details: SalesDetails;
  summary: string;
}

export const MAX_MESSAGE = 600;

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, max) : '');
const whole = (value: unknown, min: number, max: number): number | undefined => {
  const digits = typeof value === 'number' ? String(value) : typeof value === 'string' ? value.replace(/[,\s]/g, '') : '';
  if (!/^\d{1,8}$/.test(digits)) return undefined;
  const n = Number(digits);
  return n >= min && n <= max ? n : undefined;
};
/** A month's salary: "18000", "18k", "1.5 lakh" and "18.5 LPA" (30 Dec 2026: two people were dropped for "1.5 lac"). */
const monthSalary = (value: unknown): number | undefined => {
  if (typeof value !== 'string') return whole(value, 50, 1_000_000);
  const k = /^\s*(?:₹|rs\.?)?\s*(\d{1,3}(?:\.\d+)?)\s*k\s*$/i.exec(value);
  return whole(k ? Math.round(Number(k[1]) * 1000) : lakhsAMonth(value) ?? value.replace(/^\s*(?:₹|rs\.?)\s*/i, '').replace(/\.\d+$/, ''), 50, 1_000_000);
};
/** Whole years of work: "2.5" is 2 and "1.10" (one year, ten months) is 1. A half year must never stop the link (owner's live chats, 29 Dec 2026). */
const wholeYears = (value: unknown): number | undefined => whole(typeof value === 'number' || typeof value === 'string' ? String(value).trim().replace(/^(\d{1,2})\.\d+$/, '$1') : value, 0, 60);
const oneOf = <T extends string>(value: unknown, list: readonly T[]): T | undefined => list.find((item) => item === value);

function realDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value && d.getUTCFullYear() > 1930 ? value : undefined;
}

/** What the model read out of the chat: only values in range are kept, everything else is "not known". */
export function readDetails(raw: unknown): SalesDetails {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const all: SalesDetails = {
    name: text(r.name, 80) || undefined,
    work: text(r.work, 60) || undefined,
    yearsExperience: wholeYears(r.yearsExperience),
    dateOfBirth: realDate(r.dateOfBirth),
    age: whole(r.age, 1, 100),
    area: text(r.area, 80) || undefined,
    salaryRupees: monthSalary(r.salaryRupees),
    salaryPeriod: oneOf(r.salaryPeriod, ['monthly', 'daily'] as const),
    shift: oneOf(r.shift, ['day', 'night', 'rotational', 'any'] as const),
    businessName: text(r.businessName, 100) || undefined,
    contactRole: oneOf(r.contactRole, ['owner', 'manager', 'hr', 'supervisor', 'other'] as const),
    headcount: whole(r.headcount, 1, 1000),
    problem: text(r.problem, 200) || undefined,
  };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined)) as SalesDetails;
}

/** The model's JSON in the right shape, or null when it cannot be used. */
export function readReply(raw: unknown): SalesReply | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const messages = (Array.isArray(r.messages) ? r.messages : [])
    .filter((m): m is string => typeof m === 'string')
    .map((m) => m.trim())
    .filter(Boolean)
    .slice(0, 2);
  const action = oneOf(r.action, BOT_ACTIONS);
  if (!action || (messages.length === 0 && action !== 'stop')) return null;
  return {
    messages,
    side: oneOf(r.side, ['job_seeker', 'business', 'unknown'] as const) ?? 'unknown',
    action,
    handoverReason: oneOf(r.handoverReason, HANDOVER_REASONS) ?? 'unsure',
    needsCare: r.needsCare === true,
    vacancyCode: text(r.vacancyCode, 20),
    details: readDetails(r.details),
    summary: text(r.summary, 400),
  };
}

// ------------------------------------------------------------------ who answers

const CARE_WORDS = [
  // Money, charges, refund.
  /\b(charges?|fees?|pay(ing|ment|ed)?|paid|money|refund|rupees?|rs|cost|free|499|400|99|link|upi|gpay|phonepe|paisa|paise|rokda|duddu|dudd?|hana|kattu)\b/i, /₹|ಹಣ|ದುಡ್ಡು|ಚಾರ್ಜ್|ಫೀಸ್|ಪೇಮೆಂಟ್|ರಿಫಂಡ್|ಲಿಂಕ್|पैसा|पैसे|फीस|चार्ज|रिफंड|డబ్బు|பணம்/,
  // Doubt and anger.
  /\b(fake|fraud|scam|cheat(ed|ing)?|cheater|trust|proof|genuine|real|police|complaint|mosa|dhokha|farji|nakli|worst|useless|waste|angry)\b/i, /ಮೋಸ|ಫೇಕ್|ನಂಬ|धोखा|फर्जी|नकली|మోసం|மோசடி/,
];

/** True when this message needs the careful model: charges, a doubt, an upset person, or somebody ready to pay. */
export function needsCarefulModel(message: string): boolean {
  return CARE_WORDS.some((words) => words.test(message));
}

/** Who writes this reply. Past the first limit everyone gets the small model; past the second nobody is answered by the bot. */
export function pickModel(input: { careful: boolean; spentMicros: number; limits: SpendLimits }): string | null {
  if (input.spentMicros >= input.limits.stopMicros) return null;
  if (input.spentMicros >= input.limits.smallOnlyMicros) return SMALL_MODEL;
  return input.careful ? BIG_MODEL : SMALL_MODEL;
}

// ------------------------------------------------------------------ what it costs

export interface SpendLimits {
  smallOnlyMicros: number;
  stopMicros: number;
}
const MICROS = 1_000_000;

/** $80 and $95 of the owner's $100 (owner, 28 Dec 2026), unless the server says otherwise. A wrong value keeps the default. */
export function spendLimits(env: NodeJS.ProcessEnv = process.env): SpendLimits {
  const usd = (name: string, fallback: number) => {
    const n = Number(env[name]?.trim() || fallback);
    return Number.isFinite(n) && n >= 0 ? n : fallback;
  };
  const stop = usd('SALES_BOT_STOP_USD', 95);
  return { smallOnlyMicros: Math.min(usd('SALES_BOT_SMALL_ONLY_USD', 80), stop) * MICROS, stopMicros: stop * MICROS };
}

/** Millionths of a dollar per token (= dollars per million tokens): input, cache write (5 minutes), cache read, output. */
const PRICES: Record<string, { input: number; write: number; read: number; output: number }> = {
  [SMALL_MODEL]: { input: 0.1, write: 0.125, read: 0.01, output: 0.5 },
  [BIG_MODEL]: { input: 2, write: 2.5, read: 0.1, output: 10 },
};
/** A model we have no price for is counted high, so the limit comes early and never late. */
const UNKNOWN_PRICE = { input: 10, write: 12.5, read: 1, output: 50 };

export interface ModelUsage {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
}

export function costMicros(model: string, usage: ModelUsage): number {
  const p = PRICES[model] ?? UNKNOWN_PRICE;
  return Math.ceil(usage.input * p.input + usage.cacheWrite * p.write + usage.cacheRead * p.read + usage.output * p.output);
}

// ------------------------------------------------------------------ what may not be said

export interface ReplyFacts {
  /** Whole rupees the bot may name: the prices. */
  prices: number[];
  /** Everything the person and the bot said so far, and the open vacancies, as text: an amount in there may be repeated. */
  known: string;
  /** Vacancy codes that are really open for this person. */
  vacancyCodes: string[];
  /** The bank has confirmed a payment. */
  paid: boolean;
  /** Our own office number, digits only. */
  ownPhone: string;
}

const NOT = /\b(not|never|no|nobody|don'?t|doesn'?t|can'?t|cannot|won'?t|without)\b|ಬೇಡ|ಇಲ್ಲ|ಆಗಲ್ಲ|नहीं|मत/i;
const sentences = (value: string) => value.split(/(?<=[.!?।\n])\s+|\n/);
/** "Don't worry, you will surely get it" is still a promise: these are not a "no". */
const EMPTY_NO = /\b(don'?t worry|no (?:problem|worries|tension|issue)|not to worry|no doubt|without fail|why not)\b/gi;
const says = (value: string, pattern: RegExp) => sentences(value).some((s) => pattern.test(s) && !NOT.test(s.replace(EMPTY_NO, '')));

/** Whole rupees named in a text: ₹18,000, Rs 99, 499 rupees, 18k. */
export function amountsIn(value: string): number[] {
  const out: number[] = [];
  const read = (digits: string, k?: string) => out.push(Math.round(Number(digits.replace(/,/g, '')) * (!k ? 1 : /^(la|ಲ|ला)/i.test(k) ? 100_000 : 1000)));
  for (const m of value.matchAll(/(?:₹|\brs\.?|\binr)\s*(\d+(?:,\d+)*(?:\.\d+)?)\s*(k\b|ಸಾವಿರ|हज़ार|हजार|la(?:kh|c)s?\b|ಲಕ್ಷ|लाख)?/gi)) read(m[1], m[2]);
  for (const m of value.matchAll(/(\d+(?:,\d+)*(?:\.\d+)?)\s*(k\b)?\s*(?:rupees|rs\b|\/-|ರೂಪಾಯಿ|रुपये)/gi)) read(m[1], m[2]);
  return out;
}

/** Every number in a text as whole rupees ("18k" and "18 thousand" are 18000), to check an amount against what was said. */
function numbersIn(value: string): Set<number> {
  const out = new Set<number>();
  for (const m of value.matchAll(/(\d+(?:,\d+)*(?:\.\d+)?)\s*(k\b|thousand|ಸಾವಿರ|हज़ार|हजार|savira|hazaa?r)?/gi)) {
    const n = Number(m[1].replace(/,/g, ''));
    out.add(n);
    if (m[2] || (n >= 5 && n < 100)) out.add(Math.round(n * 1000));
  }
  return out;
}

/**
 * Why this reply may not be sent, in words the model can act on; null when it is fine. The prompt already says all of
 * this: here it is checked, because a sales text that promises a job or names a wrong amount must never go out.
 */
export function replyProblem(reply: Pick<SalesReply, 'messages' | 'vacancyCode'>, facts: ReplyFacts): string | null {
  const all = reply.messages.join('\n');
  if (reply.messages.some((m) => m.length > MAX_MESSAGE)) return 'A message is too long: one or two short lines.';
  if (/https?:|www\.|wa\.me/i.test(all)) return 'No web address in the text: the software sends the link itself.';
  const phones = (all.match(/\+?\d(?:[\s-]?\d){7,}/g) ?? []).map((n) => n.replace(/\D/g, '').replace(/^0/, ''));
  if (phones.some((n) => n !== facts.ownPhone.replace(/\D/g, '').replace(/^0/, ''))) return 'No phone number except the office number.';
  if (says(all, /\b(guarantee[ds]? (?:a |you a |your )?(?:job|interview|placement)|(?:job|placement) guarantee|100\s?% |(?:surely|definitely|certainly) (?:get|find|give)|assured job|confirmed job|pakka job)/i)) {
    return 'Never promise a job, an interview or a date.';
  }
  if (says(all, /\b(verified|id[- ]checked|background[- ](?:checked|verified)|police[- ]verified)\b/i)) return 'Never call a person verified or ID-checked.';
  if (says(all, /\b(?:we|our team|laboura)(?:'ll| will| can| also)? (?:also )?(?:do|does|get|gets|provide|provides|handle|handles|arrange|arranges|include|includes|take care of|check|checks) (?!not\b)[^.?!\n]{0,40}\b(?:police|background|criminal|antecedent)/i)) {
    return 'We do not do police, court or background checks (our agreement says so): say that straight.';
  }
  if (says(all, /\b(send|share|tell|give|type)\b.{0,30}\b(otp|upi pin|aadhaa?r|card number|cvv|password)\b/i)) return 'Never ask for an OTP, UPI PIN, Aadhaar or card number.';
  if (!facts.paid && says(all, /\b(got|received)\b.{0,20}(₹|payment(?! (?:photo|screenshot))|money)|payment (is |has been )?(received|done|confirmed|successful)/i)) {
    return 'The bank has not confirmed any payment: do not say it is received.';
  }
  if (reply.vacancyCode && !facts.vacancyCodes.includes(reply.vacancyCode)) return 'That vacancy is not in the list: speak only of the open vacancies given.';
  const known = numbersIn(facts.known);
  const wrong = amountsIn(all).find((n) => !facts.prices.includes(n) && !known.has(n) && !nearLakh(n, facts.known));
  if (wrong !== undefined) return `₹${wrong} is not one of our prices and nobody said it: use only the amounts given.`;
  return null;
}

// ------------------------------------------------------------------ when a link may go

/** What still has to be known before the profile and link can be made, in plain words for the model. */
export function missingForLink(side: BotSide, d: SalesDetails): string[] {
  const missing: string[] = [];
  const need = (ok: unknown, what: string) => { if (ok === undefined || ok === '') missing.push(what); };
  if (side === 'job_seeker') {
    need(d.name, 'full name'); // first, so she can call them by it (owner, 30 Dec 2026)
    need(d.work, 'kind of work');
    need(d.area, 'area they stay in');
    // From here only after their yes to the charge (see neededFirst).
    need(d.yearsExperience, 'years of experience (0 for a fresher)');
    need(d.salaryRupees, 'lowest salary they want');
    need(d.dateOfBirth, 'date of birth (day, month and year)');
  } else if (side === 'business') {
    // Their name, then what they came for; the role comes last (29 Dec 2026: a car spa with a full order stopped at "are you the owner?").
    need(d.name, 'name of the person writing');
    need(d.work, 'which staff they need');
    need(d.headcount, 'how many people');
    need(d.area, 'area of the business');
    need(d.businessName, 'business name');
    need(d.contactRole, 'whether they are the owner, manager, HR or supervisor');
  } else {
    need(d.name, 'full name');
    missing.push('whether they want a job or need staff');
  }
  return missing;
}

/**
 * What she asks before the charge is told: for a job seeker only name, work and area (owner, 31 Dec 2026: on 30 Dec 78 of 357 people
 * stopped in the middle of six questions and never heard the charge). Experience, salary and the date of birth come after their yes.
 */
export function neededFirst(side: BotSide, d: SalesDetails): string[] {
  const missing = missingForLink(side, d);
  return side === 'job_seeker' ? missing.filter((m) => /^(full name|kind of work|area)/.test(m)) : missing;
}

export interface TermsNumbers {
  totalRupees: number;
  firstRupees: number;
  refundDays: number;
}

/**
 * The full cost and the refund were told in the chat BEFORE the link: the total, the first part and the refund days all
 * stand in what the bot said. (The link message repeats them in fixed words as well.)
 */
export function termsWereTold(botSaid: string, t: TermsNumbers): boolean {
  const has = (n: number) => new RegExp(`(?<![\\d,])${n}(?!\\d)`).test(botSaid.replace(/(\d),(?=\d{3})/g, '$1'));
  return has(t.totalRupees) && has(t.firstRupees) && has(t.refundDays);
}

/** Nobody this young writes to us for work: the date is a slip (this year, or the day they joined a company). */
const YOUNGEST_BELIEVED = 10;
const ageOn = (dateOfBirth: string, now: Date) => calculateAge(new Date(`${dateOfBirth}T00:00:00.000Z`), now);

/** A date of birth that cannot be right: in the future, a small child, or a minor with years of work behind them. It is asked again. */
export function birthDateLooksWrong(d: SalesDetails, minimumAge: number, now: Date): boolean {
  if (!d.dateOfBirth) return false;
  const age = ageOn(d.dateOfBirth, now);
  return age < YOUNGEST_BELIEVED || (age < minimumAge && age - (d.yearsExperience ?? 0) < YOUNGEST_BELIEVED);
}

/** Under the adult age by a believable date of birth. A bare number is not enough to refuse anyone ("16+" was years of work, 29 Dec 2026). */
export function isUnderAge(d: SalesDetails, minimumAge: number, now: Date): boolean {
  return Boolean(d.dateOfBirth) && !birthDateLooksWrong(d, minimumAge, now) && ageOn(d.dateOfBirth!, now) < minimumAge;
}

/** They seem under age, but only by a number: the date of birth comes before any refusal, and before any money. */
export function ageToConfirm(d: SalesDetails, minimumAge: number): boolean {
  return !d.dateOfBirth && d.age !== undefined && d.age < minimumAge;
}

/**
 * "stop", "not interested" and the like, alone in a message. Needs no model. A bare "beda" right after a question of ours is
 * the answer to that question, not a stop (29 Dec 2026: "send the link?" "beda", then "beku" a minute later, and nobody answered).
 */
export function saysStop(message: string, ourLast = ''): boolean {
  const t = message.trim().toLowerCase().replace(/[.!,\s]+$/g, '').replace(/^(please|pls)\s+/, '');
  if (/[?？]\s*$/.test(ourLast.trim()) && /^(beda|ಬೇಡ|nahi chahiye|नहीं चाहिए)$/.test(t)) return false;
  return /^(stop|unsubscribe|not interested|no interest|don'?t (message|msg|text)( me)?( again)?|do not (message|contact)( me)?|beda|interest illa|ಬೇಡ|ಆಸಕ್ತಿ ಇಲ್ಲ|nahi chahiye|नहीं चाहिए)$/.test(t);
}

/** Five or more people goes to the owner himself. */
export const BIG_ORDER = 5;

// ------------------------------------------------------------------ who may be answered

const TEST_PHONES_ENV = 'SALES_BOT_TEST_PHONES';
const MAX_PEOPLE_ENV = 'SALES_BOT_MAX_PEOPLE';
const NEW_PER_DAY_ENV = 'SALES_BOT_NEW_PER_DAY';

/** 10 digits of each number in SALES_BOT_TEST_PHONES (comma list): the only people answered while the switch is on "test". */
export function testPhones(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env[TEST_PHONES_ENV] ?? '').split(',').map((p) => p.replace(/\D/g, '').slice(-10)).filter((p) => p.length === 10);
}
export const isTestPhone = (phone: string, env: NodeJS.ProcessEnv = process.env) => testPhones(env).includes(phone.replace(/\D/g, '').slice(-10));

const countFrom = (raw: string | undefined, fallback: number) => (/^\d{1,6}$/.test(raw?.trim() ?? '') ? Number(raw) : fallback);
/** Meta's "too many messages" for our whole number (131056 is about one person only). */
export const META_TOO_MANY = ['130429', '131048', '80007'] as const;

/** Switch "on": at most this many people in all. The CEO raises it on the System page (switch sales_bot_people); the server's own number, when set, wins. */
export const maxPeople = (chosen = '50', env: NodeJS.ProcessEnv = process.env) => countFrom(env[MAX_PEOPLE_ENV], countFrom(chosen, 50));
/**
 * New people on one India day: no limit of its own (owner, 29 Dec 2026: "Don't set any limit"). It only answers people who wrote to
 * us, which Meta does not count as conversations we start. The server can still set one (SALES_BOT_NEW_PER_DAY).
 */
export const newPeoplePerDay = (env: NodeJS.ProcessEnv = process.env) => countFrom(env[NEW_PER_DAY_ENV], 999_999);

/** The trade of our list this work means, else the person's own words. */
export const tradeOf = (work: string, trades: readonly string[]) => matchTrade(work, trades)?.trade ?? work;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/**
 * "15-08-1997 18000" reads as one long number and would be hidden as if it were an ID number. A date of birth is written
 * out first ("15 Aug 1997, 18000"); everything else is left as it is.
 */
export function spellOutDates(message: string): string {
  return message.replace(/(?<![\d-])(\d{1,2})([-/. ])(\d{1,2})\2((?:19|20)\d{2})(?!\d)/g, (all, day: string, _sep: string, month: string, year: string) =>
    Number(day) >= 1 && Number(day) <= 31 && Number(month) >= 1 && Number(month) <= 12 ? `${Number(day)} ${MONTHS[Number(month) - 1]} ${year},` : all);
}

// ------------------------------------------------------------------ the owner's practice chat

export interface PracticeState {
  details: SalesDetails;
  side: BotSide;
  group: AskGroup;
  termsTold: boolean;
  linkKind: 'registration' | 'payment' | 'agreement' | 'hire_payment' | null;
  linksSent: number;
  needsCare: boolean;
}
export const MAX_PRACTICE_TURNS = 80;
export const MAX_PRACTICE_TEXT = 1000;

/** The talk the practice page sends along: only the known fields, in range. */
export function readPractice(body: unknown): { turns: { from: 'person' | 'us'; text: string }[]; state: PracticeState } {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const s = (b.state && typeof b.state === 'object' ? b.state : {}) as Record<string, unknown>;
  if (!Array.isArray(b.turns) || b.turns.length === 0 || b.turns.length > MAX_PRACTICE_TURNS) throw new BadRequestException(`Between 1 and ${MAX_PRACTICE_TURNS} messages. Start a new practice chat.`);
  const turns = b.turns.map((turn: unknown) => {
    const t = (turn && typeof turn === 'object' ? turn : {}) as Record<string, unknown>;
    const words = typeof t.text === 'string' ? t.text.trim() : '';
    if ((t.from !== 'person' && t.from !== 'us') || !words || words.length > MAX_PRACTICE_TEXT) throw new BadRequestException(`Each message needs 1 to ${MAX_PRACTICE_TEXT} letters.`);
    return { from: t.from as 'person' | 'us', text: words };
  });
  if (turns[turns.length - 1].from !== 'person') throw new BadRequestException('Type a message as the customer first.');
  return {
    turns,
    state: {
      details: readDetails(s.details),
      side: oneOf(s.side, ['job_seeker', 'business', 'unknown'] as const) ?? 'unknown',
      group: 'at_registration',
      termsTold: s.termsTold === true,
      linkKind: oneOf(s.linkKind, ['registration', 'payment', 'agreement', 'hire_payment'] as const) ?? null,
      linksSent: whole(s.linksSent, 0, 100) ?? 0,
      needsCare: s.needsCare === true,
    },
  };
}

/** We offered the call back already (in any of her languages): only then a call request goes to the team (owner, 30 Dec 2026). */
export function callBackWasOffered(ours: readonly string[]): boolean {
  return ours.some((text) => /call\s*-?back|ಕಾಲ್\s*ಬ್ಯಾಕ್|कॉल\s*बैक|కాల్\s*బ్యాక్|கால்\s*பேக்/i.test(text));
}

/** Waiting for our team, and now they want to register here after all. */
export const comesBackToRegister = (message: string) => /regist|\blink\b|\bhere\b|\bchat\b|\billi\b|illē|ಇಲ್ಲೇ|ಇಲ್ಲಿ|ರಿಜಿಸ್ಟ|ಲಿಂಕ್|ಚಾಟ್|यहीं|यहां|लिंक|रजिस्ट|yahi/i.test(message);

/** They write again after a stop or an age refusal: worth answering, unless it is only "ok", "thanks" or another stop. */
export function wantsUsAgain(message: string, endedAs: string, reason: string | null = null): boolean {
  const t = message.trim().toLowerCase().replace(/[.!,\s]+$/g, '');
  if (!t || saysStop(t)) return false;
  // The team has it too, and nobody is left without an answer meanwhile (owner, 31 Dec 2026). Someone angry or asking for money back is a person's to answer.
  if (endedAs === 'handed_over') return (reason !== null && comesBackToRegister(t)) || ((reason === 'unsure' || TEAM_TOO.includes(reason as HandoverReason)) && !onlyPolite(t));
  // Paid and confirmed: a question of theirs still gets an answer.
  if (endedAs === 'finished') return !onlyPolite(t);
  if (endedAs === 'under_age') return /\d|age|experience|born|birth|joining|ವಯಸ್ಸು|ಅನುಭವ|ವರ್ಷ|उम्र|साल/.test(t);
  return endedAs === 'stopped' && !/^(ok|okay|k|sari|ಸರಿ|thanks|thank you|thank u|tq|ಧನ್ಯವಾದ|ಥ್ಯಾಂಕ್ಸ್|ठीक है|bye|👍|🙏)( sir| madam)?$/.test(t);
}

// ------------------------------------------------------------------ not interested, too many questions, the call back (owner, 30 Dec 2026)

/** "Not interested", alone in a message. The first time she asks why; the second time it is a stop. */
export function saysNotInterested(message: string): boolean {
  const t = message.trim().toLowerCase().replace(/[.!,\s]+$/g, '').replace(/\s+(sir|madam|mam|bro|now|in this|thanks|thank you)$/g, '');
  return /^(no[, ]+)?((sorry[, ]+)?(i am|i'm|im|am) )?(not interested|no interest|not intrested|interest(ed)? illa|ಆಸಕ್ತಿ ಇಲ್ಲ|ಇಂಟರೆಸ್ಟ್ ಇಲ್ಲ|interest nahi( hai)?|रुचि नहीं( है)?|इंटरेस्ट नहीं( है)?)$/.test(t);
}

/** Questions that register nobody (12 of 26 people stopped at them on 29 Dec 2026). */
const IDLE_QUESTION = /why (did|have) (you|u) (leave|left|quit)|reason (for|of) leaving|how (are|r|have|do) (you|u)( been)? (search|look)|what (is|was|has been) the (problem|difficulty)|ಬಿಡ(ಲು|ೋಕೆ) ಕಾರಣ|(ಯಾಕೆ|ಏಕೆ) (ಕೆಲಸ )?ಬಿಟ್ಟ|ಹೇಗೆ (ಕೆಲಸ )?ಹುಡುಕ|yaake bittri|yake bitt|hege hudu?k/i;

/** A draft that would tire the person: rewritten once, never a reason to send nothing. */
export function tiringQuestion(messages: readonly string[], missing: readonly string[]): string | null {
  const text = messages.join('\n');
  const next = missing.length ? ' Ask only what the line NEXT QUESTION says.' : '';
  if (IDLE_QUESTION.test(text)) return `Do not ask why they left or how they search: it registers nobody.${next}`;
  // "Which business is it? A shop, a hotel, a factory?" is one question with its choices.
  const asked = text.replace(/\?\s+(an?|like|or)\s[^?.!\n]{1,60}\?/gi, '?');
  if ((asked.match(/[?？]/g) ?? []).length > 1) return `Ask ONE question only, not two or three.${next}`;
  return null;
}

/** They ask what it costs: then the money is told at once, not one turn later. */
const ASKS_MONEY = /₹|\b(rs|rupees?|fees?|charges?|pay(ment|ing)?|money|cost|price|free|duddu|paisa|paise|kitna|estu|eshtu)\b|ಹಣ|ದುಡ್ಡು|ಎಷ್ಟು|ಫೀಸ್|ಚಾರ್ಜ್|पैसा|पैसे|कितना|फीस|चार्ज/i;

/**
 * The profile first, the money after their answer (owner, 30 Dec 2026: right after "no job today" the ₹99 sounded like paying for
 * nothing). True for the reply that has just got the last detail and already speaks of our charge. Written again once, never a refusal.
 */
export function moneyTooSoon(messages: readonly string[], justComplete: boolean, newWords: string, t: TermsNumbers): boolean {
  return justComplete && !ASKS_MONEY.test(newWords) && amountsIn(messages.join('\n')).some((n) => n === t.firstRupees || n === t.totalRupees);
}

/**
 * Their profile is made, and now they correct a detail ("sorry, 25000", another date of birth). Only what they typed just now and
 * what we had saved before: a small difference in how the model writes an old detail never changes the record.
 */
export function correctedDetails(record: SalesDetails, saved: SalesDetails, now: SalesDetails, newWords: string): Partial<Pick<SalesDetails, 'name' | 'area' | 'salaryRupees' | 'dateOfBirth'>> {
  const out: ReturnType<typeof correctedDetails> = {};
  const known = <K extends 'name' | 'area' | 'salaryRupees' | 'dateOfBirth'>(key: K) => now[key] !== undefined && saved[key] === record[key] && now[key] !== record[key];
  const typed = newWords.toLowerCase();
  if (known('name') && typed.includes(now.name!.toLowerCase())) out.name = now.name;
  if (known('area') && typed.includes(now.area!.toLowerCase())) out.area = now.area;
  if (/\d/.test(newWords)) {
    if (known('salaryRupees')) out.salaryRupees = now.salaryRupees;
    if (known('dateOfBirth')) out.dateOfBirth = now.dateOfBirth;
  }
  return out;
}

/**
 * "Registering is free today, nothing is paid now", to somebody who pays at registration. On 30 Dec 2026 she said it to about twenty
 * people and took it back a minute later. "It is not free" and "earlier we registered people for free" are fine.
 */
export function saysFreeToday(text: string): boolean {
  const free = /\bfree\b|\bfre\b|ಉಚಿತ|ಫ್ರೀ|मुफ़?्त|फ्री|नि:शुल्क/i;
  const about = /regist|join|link|list|profile|today|\bnow\b|charge|ರಿಜಿಸ್ಟ|ನೋಂದಣಿ|ಲಿಂಕ್|ಇವತ್ತು|ಈಗ|रजिस्|लिंक|आज|अभी/i;
  const notFree = /\b(not|isn'?t|never|wrong|tappu|alla)\b[^.?!\n]{0,40}\bfree\b|\bfree\b[^.?!\n]{0,20}\b(alla|nahi)\b|\bfree\b[^.?!\n]{0,40}\b(tappu|wrong)\b|(ಉಚಿತ|ಫ್ರೀ)[^.?!\n]{0,12}(ಅಲ್ಲ|ತಪ್ಪು)|(मुफ़?्त|फ्री)[^.?!\n]{0,12}नहीं/i;
  const before = /\b(earlier|before|used to|registered|modalu|munche|pehle)\b|ಮೊದಲು|ಮುಂಚೆ|पहले/i;
  const other = /\b(replacement|call|toll|visit|reply)s?\b/i;
  const nothingNow = /\bnothing (is |has |needs? )?(to be |to )?(paid|pay)\b[^.?!\n]{0,20}\b(now|today)\b|\b(no|any) (money|payment)\b[^.?!\n]{0,15}\b(now|today)\b|ಈಗ (ಯಾವ |ಏನೂ )?(ಹಣ|ದುಡ್ಡು)[^.?!\n]{0,14}(ಬೇಡ|ಬೇಕಾಗಿಲ್ಲ|ಕಟ್ಟಬೇಕಾಗಿಲ್ಲ)|अभी (कोई |कुछ )?(पैसा|पैसे)[^.?!\n]{0,12}नहीं/i;
  return sentences(text).some((one) => nothingNow.test(one) || (free.test(one) && about.test(one) && !notFree.test(one) && !before.test(one) && !other.test(one)));
}

/** Our words already said that there is a charge. */
export function saysCharge(ours: string): boolean {
  return /\b(charges?|fees?)\b|₹|ಚಾರ್ಜ್|ಫೀ|चार्ज|फीस/i.test(ours);
}

/** "Your profile is created/ready", in the words she uses: only sent once the software really made it. */
export function saysProfileMade(text: string): boolean {
  return /\bprofile\b[^.?!\n]{0,30}\b(created|ready|made|done|set up|ban ga(yi|ya)|ready ide|aagide|agide)\b|\b(created|made|set up)\b[^.?!\n]{0,20}\bprofile\b|(ಪ್ರೊಫೈಲ್|प्रोफ़?ाइल)[^.?!\n]{0,30}(ರೆಡಿ|ಆಗಿದೆ|ಆಯ್ತು|ಮಾಡಿದ್ದೀ|रेडी|तैयार|बन गई|बन गया|बना दी)/i.test(text);
}

/** The same meaning in five ways: each person gets one of them all through the talk. */
export function versionOf(seed: string): number {
  let sum = 0;
  for (const c of seed) sum = (sum * 31 + (c.codePointAt(0) ?? 0)) % 9973;
  return (sum % 5) + 1;
}

/** Call backs in one hour before the next hour is offered. */
export const CALL_BACKS_PER_HOUR = 10;
const IST_MS = 5.5 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

export interface CallBackSlot { start: Date; words: string }

/** Whole hours a call back can be in, from the next one: Monday to Saturday, 9 AM to 7 PM IST, never less than 30 minutes away. */
export function callBackSlots(now: Date, count: number): CallBackSlot[] {
  const slots: CallBackSlot[] = [];
  const local = (at: number) => new Date(at + IST_MS);
  const today = local(now.getTime()).toISOString().slice(0, 10);
  const tomorrow = local(now.getTime() + 24 * HOUR_MS).toISOString().slice(0, 10);
  const clock = (hour: number) => `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`;
  let at = Math.ceil((now.getTime() + IST_MS + HOUR_MS / 2) / HOUR_MS) * HOUR_MS - IST_MS;
  for (let i = 0; slots.length < count && i < 24 * 14; i += 1, at += HOUR_MS) {
    const day = local(at);
    const hour = day.getUTCHours();
    if (day.getUTCDay() === 0 || hour < 9 || hour >= 19) continue;
    const date = day.toISOString().slice(0, 10);
    const when = date === today ? 'today' : date === tomorrow ? 'tomorrow' : `on ${day.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}`;
    slots.push({ start: new Date(at), words: `${when} between ${clock(hour)} and ${clock(hour + 1)}` });
  }
  return slots;
}
