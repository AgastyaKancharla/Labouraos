import { BotSide, SalesDetails, missingForLink } from './sales-bot.rules';

/**
 * The CEO's Inyora tile (owner, 29 Dec 2026: "one tile should explain me everything about what bot is doing"). Pure rules: every
 * number on the tile is the length of a list made here, so a number and the list it opens can never differ.
 */

/** Where one person stands now. Everyone is in exactly one place, so the places add up to the people talked to. */
export type InyoraPlace = 'paid' | 'free_done' | 'link_open' | 'talking' | 'quiet' | 'with_team' | 'said_no';

/** What she was waiting for when a person went quiet, in the order she asks. 'first' = nothing after her first message; 'charges' = nothing missing any more. */
export const STOPPED_KEYS = ['first', 'side', 'name', 'work', 'experience', 'area', 'salary', 'date_of_birth', 'business_details', 'charges'] as const;
export type StoppedKey = (typeof STOPPED_KEYS)[number];

/** A call with them since the chat waits for us. answered = one of those calls was answered, not only the last one. */
export interface LastCall {
  at: Date;
  answered: boolean;
}

export interface InyoraPerson {
  conversationId: string;
  name: string | null;
  /** JS- or BZ- code once there is a record. */
  code: string | null;
  place: InyoraPlace;
  /** Their record was made by the bot in this chat. */
  registered: boolean;
  /** The last kind of link the bot sent: registration (free: consent only), payment (consent, then the first payment), agreement, hire_payment. */
  link: string | null;
  /** That link's own job is finished: consent given, paid, or signed. */
  linkDone: boolean;
  /** The permission page is finished (a business: the agreement is signed), paid or not. */
  pageDone?: boolean;
  paidPaise: number;
  /** Last message in the chat, ours or theirs. */
  lastAt: Date | null;
  /** When she began with them. */
  startedAt: Date;
  /** Only for people in place 'quiet'. */
  stoppedAt: StoppedKey | null;
  handoverReason: string | null;
  /** She handed the chat over and it still waits for us (waitsForTeam). */
  waitingForTeam: boolean;
  /** The last call with them since the chat waits, if any: so nobody calls the same person twice. */
  lastCall?: LastCall | null;
  /** Since when the chat waits for us: only to put the longest wait first, never in an answer. */
  waitingSince: Date | null;
}

export const INYORA_LINES = [
  'registered', 'consent', 'consent_done', 'consent_not_done', 'payment', 'payment_done', 'payment_not_done', 'agreement', 'agreement_done', 'agreement_not_done',
  'paid', 'free_done', 'link_open', 'talking', 'quiet', 'with_team', 'said_no',
] as const;
export type InyoraLine = (typeof INYORA_LINES)[number];
/** The lists that can be opened: the tile's own lines, and the chats our team still has to answer (a number of the report only). */
export const PEOPLE_LINES = [...INYORA_LINES, 'needs_team'] as const;
export type PeopleLine = (typeof PEOPLE_LINES)[number];

const sent = (kinds: string[]) => (p: InyoraPerson) => p.link !== null && kinds.includes(p.link);
const both = (a: (p: InyoraPerson) => boolean, b: (p: InyoraPerson) => boolean) => (p: InyoraPerson) => a(p) && b(p);
const done = (p: InyoraPerson) => p.linkDone;
const notDone = (p: InyoraPerson) => !p.linkDone;
const at = (place: InyoraPlace) => (p: InyoraPerson) => p.place === place;
const CONSENT = sent(['registration']);
const PAYMENT = sent(['payment', 'hire_payment']);
const AGREEMENT = sent(['agreement']);

const TESTS: Record<PeopleLine, (p: InyoraPerson) => boolean> = {
  registered: (p) => p.registered,
  consent: CONSENT,
  consent_done: both(CONSENT, done),
  consent_not_done: both(CONSENT, notDone),
  payment: PAYMENT,
  payment_done: both(PAYMENT, done),
  payment_not_done: both(PAYMENT, notDone),
  agreement: AGREEMENT,
  agreement_done: both(AGREEMENT, done),
  agreement_not_done: both(AGREEMENT, notDone),
  paid: at('paid'),
  free_done: at('free_done'),
  link_open: at('link_open'),
  talking: at('talking'),
  quiet: at('quiet'),
  with_team: at('with_team'),
  said_no: at('said_no'),
  needs_team: (p) => p.waitingForTeam,
};

const longestWaitFirst = (a: InyoraPerson, b: InyoraPerson) => (a.waitingSince?.getTime() ?? 0) - (b.waitingSince?.getTime() ?? 0);

export function filterInyora(people: InyoraPerson[], line?: PeopleLine): InyoraPerson[] {
  if (!line) return people;
  const rows = people.filter(TESTS[line]);
  return line === 'needs_team' ? rows.sort(longestWaitFirst) : rows;
}

export function countInyora(people: InyoraPerson[]) {
  const lines = Object.fromEntries(INYORA_LINES.map((line) => [line, filterInyora(people, line).length])) as Record<InyoraLine, number>;
  return { talkedTo: people.length, lines, receivedPaise: people.reduce((sum, p) => sum + p.paidPaise, 0) };
}

/**
 * Does a chat she handed over still wait for our team (owner, 30 Dec 2026: "I have called some people but still no option to mention that
 * we contacted them")? An answered call since they began to wait counts as contacted. Not for "the payment is done": a call does not
 * check the money, so that one goes when the bank confirmed the payment after their last message. An answer in the chat, a saved
 * outcome and the button "We contacted them" stop the wait itself (waitingSince).
 */
export function waitsForTeam(c: { status: string; waitingSince: Date | null; handoverReason: string | null; lastInboundAt: Date | null; paidAt: Date | null; call: LastCall | null }): boolean {
  if (c.status !== 'handed_over' || c.waitingSince === null) return false;
  if (c.handoverReason === 'says_paid') return !(c.paidAt && (c.lastInboundAt === null || c.lastInboundAt <= c.paidAt));
  return !c.call?.answered;
}

/** No answer to the bot for this long: they went quiet. */
export const QUIET_AFTER_MS = 3 * 60 * 60_000;

export function placeOf(c: { status: string; paid: boolean; link: string | null; linkDone: boolean; lastInboundAt: Date | null; lastBotAt: Date | null }, now: Date): InyoraPlace {
  if (c.paid) return 'paid';
  if (c.status === 'handed_over') return 'with_team';
  if (c.status === 'stopped' || c.status === 'under_age') return 'said_no';
  if (c.link) return c.linkDone ? 'free_done' : 'link_open';
  const botSpokeLast = c.lastBotAt !== null && (c.lastInboundAt === null || c.lastBotAt >= c.lastInboundAt);
  return botSpokeLast && now.getTime() - c.lastBotAt!.getTime() >= QUIET_AFTER_MS ? 'quiet' : 'talking';
}

/** What a job seeker is asked, in missingForLink's order (a unit test fails when the two no longer agree). */
const SEEKER_ASKS: readonly (readonly [keyof SalesDetails, StoppedKey])[] = [
  ['name', 'name'],
  ['work', 'work'],
  ['area', 'area'],
  ['yearsExperience', 'experience'],
  ['salaryRupees', 'salary'],
  ['dateOfBirth', 'date_of_birth'],
];

/** What she was waiting for from a person who went quiet: the first thing she would have asked next. */
export function stoppedAtOf(c: { side: string; details: SalesDetails; hasRecord: boolean; lastInboundAt: Date | null; firstBotAt: Date }): StoppedKey {
  if (c.lastInboundAt === null || c.lastInboundAt <= c.firstBotAt) return 'first';
  // Somebody with a record is asked for nothing more (the bot itself works this way): only the charges and the link are left.
  if (c.hasRecord) return 'charges';
  if (c.side === 'job_seeker') return SEEKER_ASKS.find(([field]) => c.details[field] === undefined)?.[1] ?? 'charges';
  if (c.side === 'business') return missingForLink(c.side as BotSide, c.details).length ? 'business_details' : 'charges';
  return 'side';
}
