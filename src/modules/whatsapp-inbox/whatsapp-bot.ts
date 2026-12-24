import { BOT_BUTTONS, BOT_ITEMS, BOT_WORDS, ButtonWords, Words, buttonTitle, joinWords, numberedList, render, stackWords } from './whatsapp-bot-text';

/**
 * The WhatsApp details bot, v2 (owner, 18 Dec 2026; v1 was 16 Dec): a new person (no job seeker,
 * business or partner record on the number) writes to Laboura on WhatsApp and the bot takes the
 * basic details, one typed answer at a time; the agent's call takes the rest.
 *
 *   start   from an ad: the job comes from the ad; from typed text ("I want a car wash job",
 *           "need 2 cooks"): job or staff and the trade from their words; "hi" or unclear:
 *           welcome with Job / Staff buttons.
 *   job     kind of job (skipped if known) → name → age (under 18: polite stop) → where you stay
 *           → where you want to work → when can you start (3 buttons) → thank you.
 *   staff   business name → which staff and how many → area → your name → thank you (office number).
 *   any     "call me" / "agent" stops the bot (the chat is marked "Wants a call"); a voice note is
 *           acknowledged once per question; one nudge after 30 minutes of quiet (service + sweep);
 *           an agent's message stops the bot (service).
 *
 * The next question is always the first one of the flow not answered yet, so anything already
 * known is skipped. A chat in the middle of a v1 flow when v2 shipped carries on: its waiting step
 * is mapped to the v2 one and the remaining v2 questions follow (upgradeV1).
 *
 * v3 (owner, 22 Dec 2026: Meta charges for every message): a NEW chat gets ALL the questions in one
 * numbered message (step job_details / staff_details) instead of one at a time; what they send back
 * is added up and read (readDetails) until all items, or all but one, are there. Silence in between.
 * The nudge asks only for what is missing. Switch `bot_one_message` (default on); a chat that started
 * one at a time (v1, v2) finishes that way.
 *
 * Rules only (no database, no clock, no wording): the service in whatsapp-bot.service.ts stores the
 * state and sends; every word is in whatsapp-bot-text.ts.
 */
export type BotKind = 'job' | 'staff' | 'unsure';

export type BotStep =
  | 'kind'
  | 'trade'
  | 'name'
  | 'age'
  | 'stay_area'
  | 'work_area'
  | 'start'
  | 'business'
  | 'staff_needed'
  | 'biz_area'
  | 'owner_name'
  | 'job_details'
  | 'staff_details';

/** The two steps of v3 that wait for the one details message. */
export type DetailsStep = 'job_details' | 'staff_details';

/** One item of the details message: the BotAnswers field it fills ('start' is startWhen / startText). */
export type DetailItem = 'name' | 'work' | 'age' | 'stayArea' | 'workArea' | 'start' | 'businessName' | 'staffNeeded' | 'area';

const BOT_STEPS: readonly BotStep[] = ['kind', 'trade', 'name', 'age', 'stay_area', 'work_area', 'start', 'business', 'staff_needed', 'biz_area', 'owner_name', 'job_details', 'staff_details'];

/** v1's waiting steps (16 Dec 2026) and the v2 step each one becomes. */
const V1_STEPS: Record<string, BotStep> = {
  kind: 'kind',
  name: 'name',
  work: 'trade',
  job_area: 'stay_area',
  business: 'business',
  staff_needed: 'staff_needed',
  biz_area: 'biz_area',
};

/** How the bot ended (stored as botStep). `stopped` (an agent's message, a record, a block) is the service's. */
export type BotEnd = 'done' | 'under_age' | 'call_me';

export type StartWhen = 'soon' | 'this_week' | 'later';

/** What the person answered. Personal data: kept on the conversation only, never in the audit log; cleared by retention. */
export interface BotAnswers {
  /** 3 for the one-message flow, 2 for one question at a time; missing on a v1 chat. */
  v?: 2 | 3;
  /** v3: the items asked for in the last details message, in the order they were numbered. */
  askedItems?: DetailItem[];
  /** v3: the text they sent since that message, newest kept (MAX_DETAILS_TEXT). Personal data, as the answers. */
  detailsText?: string;
  /** v3: the nudge for the missing items went: the next usable answer closes the chat. */
  detailsNudged?: boolean;
  kind?: BotKind;
  /** v1: how many times the first question was not understood (read as `tries`). */
  kindTries?: number;
  /** How many times the waiting question was not understood. */
  tries?: number;
  /** A trade named before they said job or staff ("car wash?"): becomes the job if they then choose a job. */
  tradeHint?: string;
  name?: string;
  /** The job wanted: a trade from the software's list when it matched, else their words. */
  work?: string;
  /** The job was taken from the ad the chat came from. */
  fromAd?: boolean;
  age?: number;
  /** The age they typed when it was not a number we could read (asked twice). */
  ageText?: string;
  stayArea?: string;
  workArea?: string;
  startWhen?: StartWhen;
  /** Their words when "when can you start" was not understood (asked twice). */
  startText?: string;
  businessName?: string;
  staffNeeded?: string;
  /** The business's area (v1: also a job seeker's home area, read as stayArea). */
  area?: string;
  /** The step a voice note was last acknowledged on (one acknowledgement per question). */
  voiceAckStep?: string;
  /** Why the bot ended early. */
  ended?: 'under_age' | 'call_me';
}

/** The longest answer kept (a name, a trade, an area). */
export const MAX_BOT_ANSWER = 120;

/** v3: the longest accumulated reply kept. */
export const MAX_DETAILS_TEXT = 1000;

/** One message the bot sends: its text and, for a question with choices, up to 3 reply buttons. */
export interface BotReply {
  text: string;
  buttons?: Array<{ id: string; title: string }>;
}

export interface BotTurn {
  /** The step the bot now waits on; null when it ended (see `end`). */
  step: BotStep | null;
  end?: BotEnd;
  answers: BotAnswers;
  replies: BotReply[];
  /** They asked for a call: the chat is marked "Wants a call". */
  urgent?: boolean;
}

/** One incoming message as the rules see it. */
export interface BotInput {
  kind: 'text' | 'other';
  body: string;
  /** The id of the reply button tapped. */
  interactiveId?: string | null;
  /** A voice note, photo...: Meta's media type. */
  mediaType?: string | null;
}

/** What else the rules need: the ad the chat came from, the trade list, office hours, the adult age, the time. */
export interface BotContext {
  ad?: { headline: string | null; body: string | null } | null;
  /** The active trades (Trade table: the list job seeker registration uses). */
  trades: readonly string[];
  officeOpen: boolean;
  /** PricingPolicy.adultMinimumAge (18). */
  minAge: number;
  now: Date;
  /** Switch bot_one_message: a new chat gets all the questions in one message. */
  oneMessage?: boolean;
}

// ------------------------------------------------------------------ reading words

const KANNADA_ZERO = 0x0ce6;
const DEVANAGARI_ZERO = 0x0966;

/** Lower case, Kannada / Devanagari digits as 0-9, single spaces. */
function normalise(text: string): string {
  return text
    .replace(/[\u0ce6-\u0cef]/g, (d) => String(d.charCodeAt(0) - KANNADA_ZERO))
    .replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - DEVANAGARI_ZERO))
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/** Words of a text: letters (with Kannada vowel signs) and digits. */
function tokens(text: string): string[] {
  return normalise(text).split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
}

/** One free-text answer: one line, single spaces, at most MAX_BOT_ANSWER characters. */
export function cleanAnswer(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, MAX_BOT_ANSWER);
}

/** The first word of the name, or null when we have none. */
export function botFirstName(name: string | undefined): string | null {
  return (name ?? '').trim().split(/\s+/)[0] || null;
}

const STAFF_WORDS = /\b(staff|employees?|hire|hiring|manpower|recruit\w*|candidates?|kelasagar\w*|kelasadavar\w*)\b/;
const STAFF_WORDS_KN = ['ಸ್ಟಾಫ್', 'ಕೆಲಸದವರು', 'ಕೆಲಸಗಾರರು', 'ಸಿಬ್ಬಂದಿ'];
const JOB_WORDS = /\b(jobs?|work|kelasa|kelsa|kelasakke|naukri|kaam|vacancy|employment)\b/;
const JOB_WORDS_KN = ['ಕೆಲಸ'];
/** "workers", "boys": staff only when nothing says job. */
const WEAK_STAFF_WORDS = /\b(workers?|labou?rs?|boys)\b/;

/**
 * Job or staff from their words (English, Kannada, Kanglish, Hinglish). With `numbers` (the
 * default), a leading 1 / 2 answers the Job / Staff question. Null when it cannot be told, or when
 * both are said.
 */
export function parseKindAnswer(text: string, options: { numbers?: boolean } = {}): 'job' | 'staff' | null {
  const t = normalise(text);
  if (!t) return null;
  if (options.numbers !== false) {
    if (/^(1|one|ondu)\b/.test(t)) return 'job';
    if (/^(2|two|eradu)\b/.test(t)) return 'staff';
  }
  // "ಕೆಲಸದವರು" (workers) holds "ಕೆಲಸ" (work): the staff words are taken out before looking for the job word.
  const rest = STAFF_WORDS_KN.reduce((s, w) => s.split(w).join(' '), t);
  const staff = STAFF_WORDS.test(t) || STAFF_WORDS_KN.some((w) => t.includes(w));
  const job = JOB_WORDS.test(t) || JOB_WORDS_KN.some((w) => rest.includes(w));
  if (staff && !job) return 'staff';
  if (job && !staff) return 'job';
  if (!job && !staff && WEAK_STAFF_WORDS.test(t)) return 'staff';
  return null;
}

/**
 * Other words for the trades of the list (and Kannada spellings). Each counts only when the trade
 * it points to (by name, any case) is in the active list.
 */
const TRADE_ALIASES: Array<{ words: string; trade: string }> = [
  { words: 'chef', trade: 'cook' },
  { words: 'aduge', trade: 'cook' },
  { words: 'adige', trade: 'cook' },
  { words: 'ಅಡುಗೆ', trade: 'cook' },
  { words: 'ಅಡುಗೆಯವರು', trade: 'cook' },
  { words: 'ಕುಕ್', trade: 'cook' },
  { words: 'cleaning', trade: 'housekeeping' },
  { words: 'cleaner', trade: 'housekeeping' },
  { words: 'housekeeper', trade: 'housekeeping' },
  { words: 'ಕ್ಲೀನಿಂಗ್', trade: 'housekeeping' },
  { words: 'ಕ್ಲೀನರ್', trade: 'housekeeping' },
  { words: 'ಹೌಸ್ ಕೀಪಿಂಗ್', trade: 'housekeeping' },
  { words: 'ಡ್ರೈವರ್', trade: 'driver' },
  { words: 'security', trade: 'security guard' },
  { words: 'watchman', trade: 'security guard' },
  { words: 'ಸೆಕ್ಯೂರಿಟಿ', trade: 'security guard' },
  { words: 'delivery', trade: 'delivery rider' },
  { words: 'ಡೆಲಿವರಿ', trade: 'delivery rider' },
  { words: 'ವೇಟರ್', trade: 'waiter' },
  { words: 'ಎಲೆಕ್ಟ್ರಿಷಿಯನ್', trade: 'electrician' },
  { words: 'ಪ್ಲಂಬರ್', trade: 'plumber' },
  { words: 'ಕಾರ್ಪೆಂಟರ್', trade: 'carpenter' },
  { words: 'ಪೇಂಟರ್', trade: 'painter' },
  { words: 'ಹೆಲ್ಪರ್', trade: 'helper / loader' },
  { words: 'babysitter', trade: 'caretaker / nanny' },
  { words: 'ayah', trade: 'caretaker / nanny' },
];

/** A text word is a trade word, or the trade word with a short ending ("cooks", "washer", "drivers"). */
function wordMatches(textWord: string, tradeWord: string): boolean {
  return textWord === tradeWord || (tradeWord.length >= 3 && textWord.startsWith(tradeWord) && textWord.length - tradeWord.length <= 3);
}

interface TradeHit {
  trade: string;
  start: number;
  end: number;
}

/** Where the words of one trade name stand in the text (also run together or split: "carwash", "hair stylist" for "Hairstylist"). */
function hitsOf(words: string[], phrase: string, trade: string): TradeHit[] {
  const parts = tokens(phrase);
  if (!parts.length) return [];
  const out: TradeHit[] = [];
  const compact = parts.join('');
  for (let i = 0; i < words.length; i += 1) {
    if (i + parts.length <= words.length && parts.every((p, j) => wordMatches(words[i + j], p))) {
      out.push({ trade, start: i, end: i + parts.length });
      continue;
    }
    for (let n = 1; n <= 3 && i + n <= words.length; n += 1) {
      if (wordMatches(words.slice(i, i + n).join(''), compact)) {
        out.push({ trade, start: i, end: i + n });
        break;
      }
    }
  }
  return out;
}

/**
 * The one trade of the list their words name, or null (none, or more than one: "cook and waiter").
 * A trade inside a longer one ("Helper" inside "Kitchen helper") gives way to the longer one.
 */
export function matchTrade(text: string, trades: readonly string[]): { trade: string; start: number; end: number } | null {
  const words = tokens(text);
  if (!words.length || !trades.length) return null;
  const byKey = new Map(trades.map((t) => [t.trim().toLowerCase(), t.trim()]));
  const hits: TradeHit[] = [];
  for (const trade of trades) {
    const name = trade.trim();
    hits.push(...hitsOf(words, name, name));
    // "Helper / loader", "Caretaker / nanny": each half is a name of the trade too.
    if (name.includes('/')) for (const half of name.split('/')) hits.push(...hitsOf(words, half, name));
  }
  for (const alias of TRADE_ALIASES) {
    const trade = byKey.get(alias.trade);
    if (trade) hits.push(...hitsOf(words, alias.words, trade));
  }
  const kept = hits.filter((h) => !hits.some((o) => o.trade !== h.trade && o.start <= h.start && o.end >= h.end && o.end - o.start > h.end - h.start));
  const names = [...new Set(kept.map((h) => h.trade))];
  if (names.length !== 1) return null;
  const first = kept.find((h) => h.trade === names[0])!;
  return { trade: names[0], start: first.start, end: first.end };
}

/** What a first message (or a typed answer to Job / Staff) says: job or staff, the trade, and whether it says which staff. */
export function readIntent(text: string, trades: readonly string[], options: { numbers?: boolean } = {}): { kind: 'job' | 'staff' | null; trade: string | null; saysStaff: boolean } {
  let kind = parseKindAnswer(text, { numbers: options.numbers ?? false });
  const hit = matchTrade(text, trades);
  const words = tokens(text);
  // "need 2 cooks", "3 drivers": a number right before the trade is staff.
  const countBefore = hit !== null && hit.start > 0 && /^\d{1,3}$/.test(words[hit.start - 1]);
  if (!kind && countBefore) kind = 'staff';
  return { kind, trade: hit?.trade ?? null, saysStaff: kind === 'staff' && (hit !== null || /\d/.test(normalise(text))) };
}

/**
 * Owner, 19 Dec 2026 (a reply "Manasa Chikkalasandra 29 House keeping" to the Job / Staff question got "Sorry, we did
 * not understand"): an answer to that question that names a trade of the list and says nothing about staff is a job
 * seeker telling us about himself. A small count right before the trade ("2 cooks") is still staff; a number of 18 or
 * more there is read as an age. Null when no trade is named.
 */
export function tradeOnlyIsJob(text: string, trades: readonly string[]): 'job' | 'staff' | null {
  const hit = matchTrade(text, trades);
  if (!hit) return null;
  const t = normalise(text);
  if (STAFF_WORDS.test(t) || STAFF_WORDS_KN.some((w) => t.includes(w)) || /\b(need|needed|want(ed)?|require[sd]?|beku|chahiye|venum)\b|ಬೇಕು/.test(t) && !JOB_WORDS.test(t)) {
    return null;
  }
  const before = hit.start > 0 ? tokens(text)[hit.start - 1] : '';
  if (/^\d{1,3}$/.test(before) && Number(before) < 18) return 'staff';
  return 'job';
}

/** An ad meant for businesses ("Need staff? Hire with Laboura"); every other ad is a job ad. */
export function adIsForBusinesses(text: string): boolean {
  const t = normalise(text);
  return /\b(need|find|get|hire)\s+(staff|workers|employees)\b|\bfor your (business|shop|restaurant|hotel|company)\b|ಸ್ಟಾಫ್ ಬೇಕಾ/.test(t);
}

const CALL_ME = [
  /\bcall\s*(me|back)\b/,
  /\bcallback\b/,
  /\b(call|phone)\s*(madi|maadi|maadu|madu|maado|mado|karo|kar do|kijiye|karein|please|pls|plz)\b/,
  /\bcall\s*beku\b/,
  /\bplease\s+call\b/,
  /\b(talk|speak)\s+to\s+(an?\s+)?(agent|person|human|someone)\b/,
  /ಕಾಲ್ ಮಾಡಿ|ಕರೆ ಮಾಡಿ|ಫೋನ್ ಮಾಡಿ|ಕಾಲ್ ಬೇಕು|ಕಾಲ್ ಮಾಡ್ತೀರಾ/,
];
/** "agent" alone ("agent", "agent beku", "need agent"), not "delivery agent job". */
const AGENT_ONLY = /^(i\s+)?(want|need|give|connect)?\s*(an?\s+|to\s+)?(agent|human|executive)\s*(beku|please|pls|plz|kavali|chahiye|venum)?$/;

/** They ask for a call or a person: "call me", "agent", "call madi", "agent beku", "ಕಾಲ್ ಮಾಡಿ". */
export function asksForCall(text: string): boolean {
  const plain = normalise(text).replace(/[^\p{L}\p{M}\p{N} ]+/gu, ' ').replace(/\s+/g, ' ').trim();
  if (!plain) return false;
  return CALL_ME.some((re) => re.test(plain)) || AGENT_ONLY.test(plain) || /^ಏಜೆಂಟ್( ಬೇಕು)?$/.test(plain);
}

/**
 * The age in a typed answer: "25", "25 years", "I am 25", "೨೫", a birth year ("1999"). Null when there is no believable one.
 * It errs young, so a minor never passes the adult check by mistake: a birth year counts as if this year's birthday
 * has not come yet (2008 in 2026 is 17), and a small number ("5") is kept as an age, which stops the bot as under age.
 */
export function parseAge(text: string, now: Date): number | null {
  const t = normalise(text);
  const year = t.match(/\b(19[3-9]\d|20\d\d)\b/);
  const age = year ? now.getUTCFullYear() - Number(year[1]) - 1 : Number(t.match(/\b(\d{1,3})\b/)?.[1] ?? NaN);
  return Number.isFinite(age) && age >= 0 && age <= 90 ? age : null;
}

/** "When can you start" from a tap or typed words. */
export function parseStart(text: string, interactiveId: string | null | undefined): StartWhen | null {
  const byId: Record<string, StartWhen> = { start_soon: 'soon', start_week: 'this_week', start_later: 'later' };
  if (interactiveId && byId[interactiveId]) return byId[interactiveId];
  const t = normalise(text);
  if (/^1\b/.test(t)) return 'soon';
  if (/^2\b/.test(t)) return 'this_week';
  if (/^3\b/.test(t)) return 'later';
  if (/\b(later|next|month|amele|aamele|baad|baadme)\b|ಆಮೇಲೆ|ಮುಂದಿನ/.test(t)) return 'later';
  if (/\b(today|tomorrow|tmrw|tmw|now|immediately|asap|ivattu|ivathu|indu|naale|nale|aaj|kal|abhi|right away)\b|ಇವತ್ತು|ಇಂದು|ನಾಳೆ|ತಕ್ಷಣ|ಈಗಲೇ/.test(t)) return 'soon';
  if (/\b(week|vaara|vara|hafta)\b|ವಾರ/.test(t)) return 'this_week';
  return null;
}

// ------------------------------------------------------------------ reading the one details reply (v3)

/** What one reply to the details message says, by item. */
export interface DetailsRead {
  name?: string;
  work?: string;
  age?: number;
  ageText?: string;
  stayArea?: string;
  workArea?: string;
  startWhen?: StartWhen;
  startText?: string;
  businessName?: string;
  staffNeeded?: string;
  area?: string;
}

/** Words that alone answer nothing ("hi sir", "ok", "interested"). "any" and "no" + something else stay. */
const FILLER = new Set(
  ('hi hii hello helo hey ok okay okey k yes yeah no s sir madam mam maam ji bro anna akka thanks thank you u please pls plz ' +
    'hmm interested namaste namaskara namaskar good morning afternoon evening night job jobs work beku details send sent done ' +
    'ಸರಿ ಓಕೆ ಹಾಯ್ ಹಲೋ ನಮಸ್ಕಾರ ಧನ್ಯವಾದ ಧನ್ಯವಾದಗಳು ಸರ್ ಮೇಡಂ ಹೌದು ಇಲ್ಲ ಕೆಲಸ ಬೇಕು').split(' '),
);

/** Kannada / Devanagari digits as 0-9, the rest as written. */
function asciiDigits(text: string): string {
  return text
    .replace(/[\u0ce6-\u0cef]/g, (d) => String(d.charCodeAt(0) - KANNADA_ZERO))
    .replace(/[\u0966-\u096f]/g, (d) => String(d.charCodeAt(0) - DEVANAGARI_ZERO));
}

const trimPart = (s: string) => s.replace(/^[\s,;]+|[\s,;]+$/g, '');

/** Something that can be an answer: not only greetings, punctuation or emoji, and not a question back to us. */
function isAnswer(part: string): boolean {
  if (/\?\s*$/.test(part)) return false;
  return tokens(part).some((t) => !FILLER.has(t));
}

/** Label words a person writes before a value ("Name: Ravi", "ವಯಸ್ಸು 25"). The longer ones come first. */
const LABELS: Array<{ item: DetailItem; kind?: 'job' | 'staff'; re: RegExp }> = [
  { item: 'businessName', kind: 'staff', re: /^(?:(?:business|shop|hotel|company|restaurant)\s*name(?:\s+is)?\s*[:=-]?|(?:business|shop|company)\s*[:=-])\s*/i },
  { item: 'staffNeeded', kind: 'staff', re: /^(?:staff(?:\s+(?:needed|required))?|requirement)\s*[:=-]\s*/i },
  { item: 'workArea', kind: 'job', re: /^(?:(?:work(?:ing)?\s+(?:area|location|place)|job\s+(?:area|location)|ಕೆಲಸದ\s+ಏರಿಯಾ)(?:\s+is)?\s*[:=-]?|work(?:ing)?\s+in\s)\s*/i },
  { item: 'stayArea', kind: 'job', re: /^(?:(?:i\s+)?(?:(?:am\s+)?(?:stay(?:ing)?|liv(?:e|ing))(?:\s+(?:area|in|at))?|address|area|location|ಏರಿಯಾ|ವಿಳಾಸ))(?=$|[\s:=-])(?:\s+is(?=\s))?\s*[:=-]?\s*/i },
  { item: 'area', kind: 'staff', re: /^(?:area|location|address|ಏರಿಯಾ|ವಿಳಾಸ)(?=$|[\s:=-])(?:\s+is(?=\s))?\s*[:=-]?\s*/i },
  { item: 'name', re: /^(?:(?:my|your)\s+)?(?:name|hesaru|ಹೆಸರು)(?=$|[\s:=-])(?:\s+is(?=\s))?\s*[:=-]?\s*/i },
  { item: 'age', kind: 'job', re: /^(?:my\s+)?(?:age|vayassu|ವಯಸ್ಸು)(?=$|[\s:=-])(?:\s+is(?=\s))?\s*[:=-]?\s*/i },
  { item: 'work', kind: 'job', re: /^(?:work|job|kelasa|ಕೆಲಸ)\s*[:=-]\s*/i },
  { item: 'start', kind: 'job', re: /^(?:(?:start(?:ing)?|joining)(?:\s+date)?|can\s+start|join|ಯಾವಾಗ)(?=$|[\s:=-])\s*[:=-]?\s*/i },
];

function labelOf(part: string, kind: 'job' | 'staff'): { item: DetailItem; value: string } | null {
  for (const label of LABELS) {
    if (label.kind && label.kind !== kind) continue;
    const m = part.match(label.re);
    if (m) return { item: label.item, value: trimPart(part.slice(m[0].length)) };
  }
  return null;
}

/** "1. x", "1) x", "1-x", "1:x" (strong: there is a mark) or "1 x" (weak) at the start of a line. */
function markerOf(line: string, count: number): { n: number; value: string; strong: boolean } | null {
  const m = line.match(/^\s*\(?([1-9])(?!\d)(\s*[).:=-]\s*|\s+)(.*)$/);
  if (!m) return null;
  const n = Number(m[1]);
  const strong = m[2].trim() !== '';
  const value = trimPart(m[3]);
  if (n > count || !value) return null;
  // "1-2 days", "2.5 years", "3 months" are an amount, not item 1, 2 or 3 ("3.25 years" stays item 3).
  if (strong && !/\s/.test(m[2]) && /^\d\s*(?:years?|yrs?|months?|days?|weeks?|km|kms|k|lakhs?)\b/i.test(value)) return null;
  if (!strong && /^(?:years?|yrs?|months?|days?|weeks?|hours?|km|kms|to|or)\b/i.test(value)) return null;
  return { n, value, strong };
}

/** "1) Ravi 2) cook 3) 25" on one line: the next number with a mark starts the next item. */
function splitInline(first: { n: number; value: string }, count: number): Array<{ n: number; value: string }> {
  const out: Array<{ n: number; value: string }> = [];
  let { n, value } = first;
  while (n < count) {
    const m = value.match(new RegExp(`[\\s,;]\\(?${n + 1}(?!\\d)\\s*[).:-]\\s*(?=\\S)`));
    if (!m || m.index === undefined) break;
    out.push({ n, value: trimPart(value.slice(0, m.index)) });
    value = trimPart(value.slice(m.index + m[0].length));
    n += 1;
  }
  out.push({ n, value });
  return out;
}

/** The numbered answers (by item number) and the lines that carry no number. A later line with a number corrects an earlier one. */
function numberedParts(lines: string[], count: number, kind: 'job' | 'staff', trades: readonly string[]): { byNumber: Map<number, string>; rest: string[] } {
  const marks = lines.map((line) => markerOf(line, count));
  const strong = marks.some((m) => m?.strong);
  // "1 x" without a mark counts only as a list: beside a marked line, or two or more counting upwards.
  // "1 cook / 2 helpers" from a business is how many of each, not item numbers.
  const weak = marks.filter((m) => m && !m.strong) as Array<{ n: number; value: string }>;
  const upwards = weak.length >= 2 && weak.every((m, i) => i === 0 || m.n > weak[i - 1].n);
  const counts = kind === 'staff' && weak.every((m) => matchTrade(m.value, trades) !== null);
  const takeWeak = strong || (upwards && !counts);
  const byNumber = new Map<number, string>();
  const rest: string[] = [];
  lines.forEach((line, i) => {
    const mark = marks[i];
    if (!mark || (!mark.strong && !takeWeak)) {
      rest.push(line);
      return;
    }
    for (const part of splitInline(mark, count)) if (part.value) byNumber.set(part.n, part.value);
  });
  return { byNumber, rest };
}

/** Money, distance, experience or a phone number: never an age. */
const NOT_AN_AGE = /(?:\bexp\b|experience|salary|ಅನುಭವ|ಸಂಬಳ|₹|\brs\b|rupees|per month|\bkm|\d\s*k\b|\d{5,})/i;

/**
 * The value standing in the age's place (numbered, by position or labelled). parseAge errs young, so a minor never
 * passes by mistake; a length of experience, pay or distance is no age at all, so it never stops anyone.
 */
function ageInSlot(value: string, now: Date): { age?: number; ageText?: string } {
  const t = normalise(value);
  const saysOld = /\b(?:years?|yrs?)\s*old\b|\bage\b|ವಯಸ್ಸು/.test(t);
  if (!saysOld && (NOT_AN_AGE.test(t) || /\bmonths?\b|\b[0-9]\s*(?:\+\s*)?(?:years?|yrs?)\b/.test(t))) return {};
  const age = parseAge(value, now);
  if (age !== null) return { age };
  return /\d/.test(t) || !isAnswer(value) ? {} : { ageText: cleanAnswer(value) };
}

/** An age said among other words: one number from 14 to 75 that is clearly not something else. */
function ageInText(parts: string[]): number | null {
  const found = new Set<number>();
  for (const part of parts) {
    const t = normalise(part);
    if (t.replace(/\D/g, '').length >= 7) continue;
    for (const m of t.matchAll(/(?<!\d)\d{2}(?!\d)/g)) {
      const n = Number(m[0]);
      if (n < 14 || n > 75) continue;
      const before = t.slice(0, m.index);
      const after = t.slice((m.index ?? 0) + m[0].length);
      // A unit, a time, a date, an ordinal or an amount around the number.
      if (/^\s*(?:[.:/-]\s*\d|st\b|nd\b|rd\b|th\b|k\b|km|kms|months?|days?|weeks?|hours?|hrs?\b|mins?\b|minutes?|am\b|pm\b|thousand|lakhs?|rs\b|rupees|\+?\s*(?:years?|yrs?)\s*(?:of\s+)?(?:exp|\w+\s+exp))/.test(after)) continue;
      if (/(?:[₹.:/-]|\d\s*(?:to|or)|\b(?:rs|sector|phase|block|stage|cross|main|road|no|number|ward|flat|door|after|in|within|salary|exp|experience|need|for))\s*$/.test(before)) continue;
      const explicit = /(?:\bage[d]?(?:\s+is)?\s*[:=-]?|ವಯಸ್ಸು\s*[:=-]?|\bi\s*am|\bi'?m)\s*$/.test(before) || /^\s*(?:years?|yrs?)\s*old\b/.test(after);
      if (!explicit) {
        if (NOT_AN_AGE.test(t)) continue;
        // "15 years" inside a longer sentence is more likely a length of time than an age.
        if (/^\s*(?:years?|yrs?)\b/.test(after) && !/^\s*$/.test(before)) continue;
      }
      found.add(n);
    }
  }
  return found.size === 1 ? [...found][0] : null;
}

/** "When can you start" from words in a sentence: a bare leading number is not one of the three choices here. */
function startInText(parts: string[]): StartWhen | null {
  for (const part of parts) {
    const t = normalise(part);
    if (/experience|\bexp\b|salary|next to|\bworking\b|a week\b|per (week|month)/.test(t)) continue;
    const when = parseStart(t.replace(/^[\d\s.)-]+/, ''), null);
    if (when) return when;
  }
  return null;
}

function setItem(read: DetailsRead, item: DetailItem, raw: string, trades: readonly string[], now: Date) {
  const value = cleanAnswer(trimPart(raw));
  if (!value || !tokens(value).length) return;
  if (item === 'age') {
    Object.assign(read, ageInSlot(value, now));
  } else if (item === 'start') {
    const when = parseStart(value, null);
    if (when) read.startWhen = when;
    else read.startText = value;
  } else if (item === 'work') {
    read.work = matchTrade(value, trades)?.trade ?? value;
  } else {
    read[item] = value;
  }
}

function hasItem(a: DetailsRead, item: DetailItem): boolean {
  if (item === 'age') return a.age !== undefined || a.ageText !== undefined;
  if (item === 'start') return a.startWhen !== undefined || a.startText !== undefined;
  return a[item] !== undefined;
}

/** No numbers and no labels: at least as many lines, or comma-separated parts, as items asked: taken in order. */
function byPosition(lines: string[], asked: readonly DetailItem[], kind: 'job' | 'staff', trades: readonly string[]): string[] | null {
  const usable = lines.map(trimPart).filter(isAnswer);
  let parts = usable.length >= asked.length ? usable : usable.flatMap((l) => l.split(/[,;]/)).map(trimPart).filter(isAnswer);
  if (parts.length < asked.length) return null;
  // The work was known already (the ad) and they wrote it anyway: it is not one of the answers.
  if (kind === 'job' && !asked.includes('work') && parts.length > asked.length) {
    parts = parts.filter((p) => {
      const hit = matchTrade(p, trades);
      return !hit || hit.end - hit.start < tokens(p).length;
    });
    if (parts.length < asked.length) return null;
  }
  const fits = asked.every((item, i) => {
    if (item === 'name') return !/\d/.test(parts[i]);
    if (item !== 'age') return true;
    const t = normalise(parts[i]);
    return /^(?:(?:i am|i'm|im|age)\s*[:=-]?\s*)?\d{1,2}(?:\s*(?:years?|yrs?)(?:\s*old)?)?\.?$/.test(t) || /^(?:19|20)\d\d$/.test(t);
  });
  return fits ? parts.slice(0, asked.length) : null;
}

/**
 * Reads everything they sent since the details message. In order of trust: numbered answers; labelled ones
 * ("Name: x"); else by position; and for what is left only what is certain (the trade, the start words, an age).
 * A name or an area is never guessed.
 */
export function readDetails(text: string, asked: readonly DetailItem[], kind: 'job' | 'staff', trades: readonly string[], now: Date): DetailsRead {
  const read: DetailsRead = {};
  const lines = asciiDigits(text).split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const { byNumber, rest } = numberedParts(lines, asked.length, kind, trades);
  for (const [n, value] of byNumber) {
    const item = asked[n - 1];
    const label = labelOf(value, kind);
    setItem(read, item, label && label.item === item ? label.value : value, trades, now);
  }
  const unlabelled: string[] = [];
  let labelled = false;
  for (const part of rest.flatMap((l) => l.split(/[,;|]/)).map(trimPart).filter(Boolean)) {
    const label = labelOf(part, kind);
    if (label && label.value && asked.includes(label.item) && isAnswer(label.value)) {
      labelled = true;
      if (!hasItem(read, label.item)) setItem(read, label.item, label.value, trades, now);
    } else if (isAnswer(part)) {
      unlabelled.push(part);
    }
  }
  if (!byNumber.size && !labelled) {
    const parts = byPosition(lines, asked, kind, trades);
    if (parts) {
      parts.forEach((value, i) => setItem(read, asked[i], value, trades, now));
      return read;
    }
  }
  const missing = (item: DetailItem) => asked.includes(item) && !hasItem(read, item);
  if (missing('work')) {
    const trade = matchTrade(unlabelled.join(' , '), trades)?.trade;
    if (trade) read.work = trade;
  }
  if (missing('age')) {
    const age = ageInText(unlabelled);
    if (age !== null) read.age = age;
  }
  if (missing('start')) {
    const when = startInText(unlabelled);
    if (when) read.startWhen = when;
  }
  if (missing('staffNeeded')) {
    const named = unlabelled.filter((p) => matchTrade(p, trades) !== null || /^\d{1,2}\s+(?:cooks?|helpers?|cleaners?|drivers?|waiters?|staff|boys|workers?)\b/i.test(p));
    if (named.length) read.staffNeeded = cleanAnswer(named.join(', '));
  }
  return read;
}

/** The accumulated reply: the new message added, the newest MAX_DETAILS_TEXT characters kept. */
export function addDetailsText(previous: string | undefined, message: string): string {
  const all = previous ? `${previous}\n${message.trim()}` : message.trim();
  return all.slice(-MAX_DETAILS_TEXT);
}

// ------------------------------------------------------------------ the one-message flow (v3)

const JOB_ITEMS: readonly DetailItem[] = ['name', 'work', 'age', 'stayArea', 'workArea', 'start'];
const STAFF_ITEMS: readonly DetailItem[] = ['businessName', 'staffNeeded', 'area', 'name'];

export function isDetailsStep(step: string): step is DetailsStep {
  return step === 'job_details' || step === 'staff_details';
}

function itemWords(kind: 'job' | 'staff', items: readonly DetailItem[]): Words[] {
  const all: Partial<Record<DetailItem, Words>> = BOT_ITEMS[kind];
  return items.map((i) => all[i]!);
}

/** All the questions still open, in one numbered message. */
function askDetails(answers: BotAnswers, kind: 'job' | 'staff', opening?: Words): BotTurn {
  delete answers.tries;
  answers.askedItems = (kind === 'job' ? JOB_ITEMS : STAFF_ITEMS).filter((i) => !hasItem(answers, i));
  const list = numberedList(BOT_WORDS.sendTogether, itemWords(kind, answers.askedItems));
  return { step: `${kind}_details`, answers, replies: [reply(opening ? stackWords(opening, list) : list)] };
}

/** What this message adds, into the answers. */
function takeDetails(step: DetailsStep, answers: BotAnswers, text: string, ctx: BotContext) {
  const kind = step === 'job_details' ? 'job' : 'staff';
  answers.detailsText = addDetailsText(answers.detailsText, text);
  const read = readDetails(answers.detailsText, answers.askedItems ?? [], kind, ctx.trades, ctx.now);
  if (read.age !== undefined) delete answers.ageText;
  if (read.ageText !== undefined) delete answers.age;
  if (read.startWhen !== undefined) delete answers.startText;
  if (read.startText !== undefined) delete answers.startWhen;
  Object.assign(answers, read);
}

/** A text while the bot waits for the details: nothing is sent until all, or all but one, are there. */
function detailsNext(step: DetailsStep, answers: BotAnswers, text: string, ctx: BotContext): BotTurn {
  takeDetails(step, answers, text, ctx);
  if (answers.age !== undefined && answers.age < ctx.minAge) {
    answers.ended = 'under_age';
    return { step: null, end: 'under_age', answers, replies: [reply(BOT_WORDS.underAge(ctx.minAge))] };
  }
  const asked = answers.askedItems ?? [];
  const filled = asked.filter((i) => hasItem(answers, i)).length;
  // After the nudge the next usable answer is enough.
  const enough = answers.detailsNudged ? 1 : Math.max(1, asked.length - 1);
  if (filled >= enough) return { step: null, end: 'done', answers, replies: [closing(answers, ctx.officeOpen)] };
  return { step, answers, replies: [] };
}

/**
 * A message after the thank-you of a v3 chat: people who send one answer per message are still typing the last
 * one. It fills only what is still empty, and nothing is sent. Null when it adds nothing.
 */
export function lateDetails(previous: BotAnswers, text: string, ctx: BotContext): BotAnswers | null {
  if (previous.v !== 3 || !previous.askedItems || (previous.kind !== 'job' && previous.kind !== 'staff')) return null;
  const open = previous.askedItems.filter((i) => !hasItem(previous, i));
  if (!open.length) return null;
  const answers: BotAnswers = { ...previous, detailsText: addDetailsText(previous.detailsText, text) };
  const read = readDetails(answers.detailsText!, previous.askedItems, previous.kind, ctx.trades, ctx.now);
  let added = false;
  for (const item of open) {
    if (!hasItem(read, item)) continue;
    added = true;
    if (item === 'age') Object.assign(answers, read.age !== undefined ? { age: read.age } : { ageText: read.ageText });
    else if (item === 'start') Object.assign(answers, read.startWhen !== undefined ? { startWhen: read.startWhen } : { startText: read.startText });
    else Object.assign(answers, { [item]: read[item] });
  }
  if (!added) return null;
  if (answers.age !== undefined && answers.age < ctx.minAge) answers.ended = 'under_age';
  return answers;
}

// ------------------------------------------------------------------ the flow

/** The question waiting after these answers (the first not answered), or null when the flow is complete. */
export function nextStep(a: BotAnswers): BotStep | null {
  if (!a.kind) return 'kind';
  if (a.kind === 'job') {
    if (a.work === undefined) return 'trade';
    if (a.name === undefined) return 'name';
    if (a.age === undefined && a.ageText === undefined) return 'age';
    if (a.stayArea === undefined) return 'stay_area';
    if (a.workArea === undefined) return 'work_area';
    if (a.startWhen === undefined && a.startText === undefined) return 'start';
    return null;
  }
  if (a.kind === 'staff') {
    if (a.businessName === undefined) return 'business';
    if (a.staffNeeded === undefined) return 'staff_needed';
    if (a.area === undefined) return 'biz_area';
    if (a.name === undefined) return 'owner_name';
    return null;
  }
  return a.name === undefined ? 'name' : null;
}

function buttonsOf(list: readonly ButtonWords[]): Array<{ id: string; title: string }> {
  return list.map((b) => ({ id: b.id, title: buttonTitle(b) }));
}

function reply(words: Words, buttons?: readonly ButtonWords[]): BotReply {
  return buttons ? { text: render(words), buttons: buttonsOf(buttons) } : { text: render(words) };
}

const QUESTION: Record<Exclude<BotStep, DetailsStep>, Words> = {
  kind: BOT_WORDS.welcome,
  trade: BOT_WORDS.askTrade,
  name: BOT_WORDS.askName,
  age: BOT_WORDS.askAge,
  stay_area: BOT_WORDS.askStayArea,
  work_area: BOT_WORDS.askWorkArea,
  start: BOT_WORDS.askStart,
  business: BOT_WORDS.askBusiness,
  staff_needed: BOT_WORDS.askStaffNeeded,
  biz_area: BOT_WORDS.askBizArea,
  owner_name: BOT_WORDS.askOwnerName,
};

const STEP_BUTTONS: Partial<Record<BotStep, readonly ButtonWords[]>> = { kind: BOT_BUTTONS.kind, start: BOT_BUTTONS.start };

/** The question of a step as a message (with its buttons), optionally after an opening line. */
export function questionFor(step: Exclude<BotStep, DetailsStep>, opening?: Words): BotReply {
  const words = opening ? joinWords(opening, QUESTION[step]) : QUESTION[step];
  return reply(words, STEP_BUTTONS[step]);
}

function closing(a: BotAnswers, officeOpen: boolean): BotReply {
  const first = botFirstName(a.name);
  return reply(a.kind === 'staff' ? BOT_WORDS.thanksStaff(first, officeOpen) : BOT_WORDS.thanksJob(first, officeOpen));
}

/** Asks the next question, or ends with the thank-you when nothing is left. */
function proceed(answers: BotAnswers, ctx: BotContext, opening?: Words): BotTurn {
  delete answers.tries;
  if (answers.v === 3 && (answers.kind === 'job' || answers.kind === 'staff')) return askDetails(answers, answers.kind, opening);
  const step = nextStep(answers) as Exclude<BotStep, DetailsStep> | null;
  if (!step) return { step: null, end: 'done', answers, replies: [closing(answers, ctx.officeOpen)] };
  return { step, answers, replies: [questionFor(step, opening)] };
}

function callMe(answers: BotAnswers, ctx: BotContext): BotTurn {
  answers.ended = 'call_me';
  delete answers.tries;
  return { step: null, end: 'call_me', answers, replies: [reply(BOT_WORDS.callMeOk(ctx.officeOpen))], urgent: true };
}

/** The first message of a new chat. */
export function botStart(input: BotInput, ctx: BotContext): BotTurn {
  const answers: BotAnswers = { v: ctx.oneMessage ? 3 : 2 };
  const text = input.kind === 'text' ? input.body : '';
  if (asksForCall(text)) return callMe(answers, ctx);
  const said = readIntent(text, ctx.trades);
  const adText = ctx.ad ? `${ctx.ad.headline ?? ''} ${ctx.ad.body ?? ''}`.trim() : '';
  const ad = ctx.ad ? { kind: adIsForBusinesses(adText) ? ('staff' as const) : ('job' as const), trade: readIntent(adText, ctx.trades).trade } : null;
  const kind = said.kind ?? ad?.kind ?? null;
  if (kind === 'job') {
    answers.kind = 'job';
    if (said.trade) answers.work = said.trade;
    else if (ad?.kind === 'job' && ad.trade) {
      answers.work = ad.trade;
      answers.fromAd = true;
    }
    return proceed(answers, ctx, answers.work ? BOT_WORDS.introJobKnown(answers.work) : BOT_WORDS.introJob);
  }
  if (kind === 'staff') {
    answers.kind = 'staff';
    if (said.saysStaff) answers.staffNeeded = cleanAnswer(text);
    return proceed(answers, ctx, BOT_WORDS.introStaff);
  }
  if (said.trade) answers.tradeHint = said.trade;
  return { step: 'kind', answers, replies: [questionFor('kind')] };
}

/** A v1 chat (16 Dec) carries on in v2: its waiting step and answers in v2 terms. Null for a step that is not a question. */
export function upgradeV1(step: string, previous: BotAnswers): { step: BotStep; answers: BotAnswers } | null {
  if (previous.v === 2 || previous.v === 3) return isBotStep(step) ? { step, answers: { ...previous } } : null;
  const mapped = V1_STEPS[step];
  if (!mapped) return null;
  const answers: BotAnswers = { ...previous, v: 2 };
  if (answers.kindTries) answers.tries = answers.kindTries;
  delete answers.kindTries;
  // v1 asked a job seeker "Which area of Bengaluru do you live in?" into `area`.
  if (answers.kind === 'job' && answers.area !== undefined) {
    answers.stayArea = answers.area;
    delete answers.area;
  }
  return { step: mapped, answers };
}

const BOT_BUTTON_IDS = new Set<string>([...BOT_BUTTONS.kind, ...BOT_BUTTONS.start].map((b) => b.id));

/** An unclear answer: the question once more (`again`), then the bot moves on (`giveUp` keeps what they wrote). */
function unclear(step: BotStep, answers: BotAnswers, ctx: BotContext, again: Words, giveUp: (a: BotAnswers) => void): BotTurn {
  if ((answers.tries ?? 0) < 1) {
    answers.tries = (answers.tries ?? 0) + 1;
    return { step, answers, replies: [reply(again, STEP_BUTTONS[step])] };
  }
  giveUp(answers);
  return proceed(answers, ctx);
}

/**
 * The person wrote while the bot waits on `step` (a v2 step; see upgradeV1). Null when nothing
 * changes and nothing is sent (a photo, a second voice note on the same question, an empty
 * message, a tap on an earlier question's button).
 */
export function botNext(step: BotStep, previous: BotAnswers, input: BotInput, ctx: BotContext): BotTurn | null {
  const answers: BotAnswers = { ...previous };
  if (input.kind !== 'text') {
    if (input.mediaType !== 'audio' || answers.voiceAckStep === step) return null;
    answers.voiceAckStep = step;
    return { step, answers, replies: [reply(BOT_WORDS.voiceNote)] };
  }
  const text = input.body;
  const value = cleanAnswer(text);
  if (!value) return null;
  if (asksForCall(text)) {
    // Whatever details came with it are kept for the agent.
    if (isDetailsStep(step)) takeDetails(step, answers, text, ctx);
    return callMe(answers, ctx);
  }
  const tapped = input.interactiveId && BOT_BUTTON_IDS.has(input.interactiveId) ? input.interactiveId : null;
  // A tap on a button of an earlier question (a double tap) is no answer to this one.
  if (tapped && !(STEP_BUTTONS[step] ?? []).some((b) => b.id === tapped)) return null;
  switch (step) {
    case 'job_details':
    case 'staff_details':
      return detailsNext(step, answers, text, ctx);
    case 'kind': {
      const kind = tapped === 'kind_job' ? 'job' : tapped === 'kind_staff' ? 'staff' : parseKindAnswer(text) ?? tradeOnlyIsJob(text, ctx.trades);
      if (!kind) return unclear(step, answers, ctx, BOT_WORDS.kindAgain, (a) => { a.kind = 'unsure'; delete a.tradeHint; });
      answers.kind = kind;
      const said = tapped ? null : readIntent(text, ctx.trades);
      if (kind === 'job') {
        const trade = said?.trade ?? answers.tradeHint;
        if (trade) answers.work = trade;
      } else if (said?.saysStaff) {
        answers.staffNeeded = value;
      }
      delete answers.tradeHint;
      return proceed(answers, ctx);
    }
    case 'trade':
      answers.work = matchTrade(text, ctx.trades)?.trade ?? value;
      return proceed(answers, ctx);
    case 'name':
    case 'owner_name':
      answers.name = value;
      return proceed(answers, ctx);
    case 'age': {
      const age = parseAge(text, ctx.now);
      if (age === null) return unclear(step, answers, ctx, BOT_WORDS.ageAgain, (a) => { a.ageText = value; });
      answers.age = age;
      if (age < ctx.minAge) {
        answers.ended = 'under_age';
        delete answers.tries;
        return { step: null, end: 'under_age', answers, replies: [reply(BOT_WORDS.underAge(ctx.minAge))] };
      }
      return proceed(answers, ctx);
    }
    case 'stay_area':
      answers.stayArea = value;
      return proceed(answers, ctx);
    case 'work_area':
      answers.workArea = value;
      return proceed(answers, ctx);
    case 'start': {
      const when = parseStart(text, tapped);
      if (!when) return unclear(step, answers, ctx, BOT_WORDS.startAgain, (a) => { a.startText = value; });
      answers.startWhen = when;
      return proceed(answers, ctx);
    }
    case 'business':
      answers.businessName = value;
      return proceed(answers, ctx);
    case 'staff_needed':
      answers.staffNeeded = value;
      return proceed(answers, ctx);
    case 'biz_area':
      answers.area = value;
      return proceed(answers, ctx);
  }
}

/**
 * The one nudge of a details step: only the items still missing, numbered afresh. The list and the collected text
 * start again, so their numbers mean the new list and nothing already filled is read over.
 */
export function detailsNudge(step: DetailsStep, previous: BotAnswers): { answers: BotAnswers; reply: BotReply } {
  const kind = step === 'job_details' ? 'job' : 'staff';
  const askedItems = (previous.askedItems ?? []).filter((i) => !hasItem(previous, i));
  const answers: BotAnswers = { ...previous, askedItems, detailsText: '', detailsNudged: true };
  const heading = stackWords(BOT_WORDS.nudge, BOT_WORDS.nudgeMissing);
  return { answers, reply: reply(numberedList(heading, itemWords(kind, askedItems))) };
}

/** The one nudge after 30 quiet minutes: a short line and the waiting question again (with its buttons). */
export function botNudge(step: Exclude<BotStep, DetailsStep>): BotReply {
  if (step === 'kind') return reply(joinWords(BOT_WORDS.nudge, BOT_WORDS.askKind), BOT_BUTTONS.kind);
  return questionFor(step, BOT_WORDS.nudge);
}

export function isBotStep(value: unknown): value is BotStep {
  return typeof value === 'string' && (BOT_STEPS as readonly string[]).includes(value);
}

/** The answers stored on a conversation (an object), or an empty one. */
export function answersOf(value: unknown): BotAnswers {
  return (value && typeof value === 'object' && !Array.isArray(value) ? value : {}) as BotAnswers;
}

// ------------------------------------------------------------------ what agents see

/** What an agent sees ("Details from the bot"): null when the bot never asked anything or got no answer. */
export interface BotDetails {
  lookingFor: 'job' | 'staff' | 'unsure' | null;
  name: string | null;
  /** The work (a job seeker) or the business name (staff wanted). */
  workOrBusiness: string | null;
  /** How many and which staff, when staff is wanted. */
  staffNeeded: string | null;
  /** The business's area. */
  area: string | null;
  finished: boolean;
  /** Details bot v2 (owner, 18 Dec 2026). The age, or what they typed when it was not a number. */
  age: string | null;
  /** Where a job seeker stays now (v1: "which area do you live in"). */
  stayArea: string | null;
  /** Where a job seeker wants to work. */
  workArea: string | null;
  /** When they can start: soon (today or tomorrow), this_week, later. */
  startWhen: StartWhen | null;
  /** Their own words when it was not one of the three. */
  startText: string | null;
  /** The job was taken from the ad the chat came from. */
  fromAd: boolean;
  /** Why the bot ended early: under the adult age, or they asked for a call. */
  ended: 'under_age' | 'call_me' | null;
}

export function botDetailsOf(botAnswers: unknown, botDoneAt: Date | null): BotDetails | null {
  const a = botAnswers && typeof botAnswers === 'object' && !Array.isArray(botAnswers) ? (botAnswers as BotAnswers) : null;
  if (!a) return null;
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, MAX_BOT_ANSWER) : null);
  const v1JobArea = a.v === undefined && a.kind === 'job' ? str(a.area) : null;
  const age = typeof a.age === 'number' && Number.isFinite(a.age) ? String(a.age) : str(a.ageText);
  const startWhen = a.startWhen === 'soon' || a.startWhen === 'this_week' || a.startWhen === 'later' ? a.startWhen : null;
  const ended = a.ended === 'under_age' || a.ended === 'call_me' ? a.ended : null;
  const details: BotDetails = {
    lookingFor: a.kind === 'job' || a.kind === 'staff' || a.kind === 'unsure' ? a.kind : null,
    name: str(a.name),
    workOrBusiness: str(a.kind === 'staff' ? a.businessName : a.work),
    staffNeeded: str(a.staffNeeded),
    area: v1JobArea ? null : str(a.area),
    finished: botDoneAt !== null,
    age,
    stayArea: str(a.stayArea) ?? v1JobArea,
    workArea: str(a.workArea),
    startWhen,
    startText: str(a.startText),
    fromAd: a.fromAd === true,
    ended,
  };
  const { lookingFor, name, workOrBusiness, staffNeeded, area, stayArea, workArea, startText } = details;
  return lookingFor || name || workOrBusiness || staffNeeded || area || age || stayArea || workArea || startWhen || startText || ended ? details : null;
}

/** "When can you start" in plain English, for the agents' screens. */
export const START_WHEN_LABEL: Record<StartWhen, string> = { soon: 'Today or tomorrow', this_week: 'This week', later: 'Later' };
