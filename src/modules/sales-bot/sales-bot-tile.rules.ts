/**
 * The CEO's Inyora tile (owner, 29 Dec 2026: "one tile should explain me everything about what bot is doing"). Pure rules: every
 * number on the tile is the length of a list made here, so a number and the list it opens can never differ.
 */

/** Where one person stands now. Everyone is in exactly one place, so the places add up to the people talked to. */
export type InyoraPlace = 'paid' | 'free_done' | 'link_open' | 'talking' | 'quiet' | 'with_team' | 'said_no';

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
  paidPaise: number;
  /** Last message in the chat, ours or theirs. */
  lastAt: Date | null;
}

export const INYORA_LINES = [
  'registered', 'consent', 'consent_done', 'consent_not_done', 'payment', 'payment_done', 'payment_not_done', 'agreement', 'agreement_done', 'agreement_not_done',
  'paid', 'free_done', 'link_open', 'talking', 'quiet', 'with_team', 'said_no',
] as const;
export type InyoraLine = (typeof INYORA_LINES)[number];

const sent = (kinds: string[]) => (p: InyoraPerson) => p.link !== null && kinds.includes(p.link);
const both = (a: (p: InyoraPerson) => boolean, b: (p: InyoraPerson) => boolean) => (p: InyoraPerson) => a(p) && b(p);
const done = (p: InyoraPerson) => p.linkDone;
const notDone = (p: InyoraPerson) => !p.linkDone;
const at = (place: InyoraPlace) => (p: InyoraPerson) => p.place === place;
const CONSENT = sent(['registration']);
const PAYMENT = sent(['payment', 'hire_payment']);
const AGREEMENT = sent(['agreement']);

const TESTS: Record<InyoraLine, (p: InyoraPerson) => boolean> = {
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
};

export const filterInyora = (people: InyoraPerson[], line?: InyoraLine) => (line ? people.filter(TESTS[line]) : people);

export function countInyora(people: InyoraPerson[]) {
  const lines = Object.fromEntries(INYORA_LINES.map((line) => [line, filterInyora(people, line).length])) as Record<InyoraLine, number>;
  return { talkedTo: people.length, lines, receivedPaise: people.reduce((sum, p) => sum + p.paidPaise, 0) };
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
