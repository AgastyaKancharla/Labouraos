/**
 * "People who contacted us", split (owner, 27 Dec 2026, build B09). One person is one phone number (last 10 digits), the same
 * person the Home number "People who contacted us" counts. Every number on Home, in Reports and in the list a number opens is
 * the length of `filterContacts(people, filter)`: ONE counting function, so a tile and the list behind it can never disagree
 * (the same style as the missed-call people count in telephony/missed-people.ts). Counts of people only: no rupees.
 *
 * The server reads the data and hands each person over as a `ContactPerson`; nothing here reads a database.
 */

/** How the person reached us in the chosen days. A person who did both is in "both" only. */
export const CONTACT_CHANNELS = ['whatsapp', 'call', 'both', 'picked_up_only'] as const;
export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

/**
 * How the person FIRST reached us, ever, measured from what the software saved (not what an agent typed):
 *  - meta_ad        the first WhatsApp chat arrived with a Meta click-to-WhatsApp ad click saved on it
 *  - whatsapp       the first WhatsApp chat had no ad click saved
 *  - missed_call    the first thing was a call nobody picked up
 *  - picked_up_call the first thing was a call we picked up
 *  - customer_app   they made an account in the customer app before anything else
 *  - field_visit    a field agent visited their shop before anything else
 *  - referral_link  they were saved with a referral partner named, before anything else
 */
export const FIRST_REACH = ['meta_ad', 'whatsapp', 'missed_call', 'picked_up_call', 'customer_app', 'field_visit', 'referral_link'] as const;
export type FirstReach = (typeof FIRST_REACH)[number];

/** What the list shows as "told the agent" for a person with no saved record, or whose record has no answer typed. */
export const TOLD_NO_RECORD = 'no_record';
export const TOLD_BLANK = 'unknown';

export interface ContactPerson {
  /** The last 10 digits, or `call:<id>` for a picked-up call whose number we cannot read. */
  id: string;
  /** +91 and 10 digits; null when the number cannot be read. */
  phone: string | null;
  /** The name on the saved record, else the name WhatsApp showed; null = none. */
  name: string | null;
  /** First time they reached us inside the chosen days. */
  firstAt: Date;
  /** They wrote on WhatsApp in the chosen days. */
  chat: boolean;
  /** They rang in the chosen days and nobody picked up. */
  missed: boolean;
  /** They rang in the chosen days and a staff member picked up. */
  picked: boolean;
  /** The number had no chat or missed call before the chosen days. */
  isNew: boolean;
  /** A staff member answered them after their first contact (the Home "We answered" rule). */
  answered: boolean;
  firstReach: FirstReach;
  kind: 'job_seeker' | 'business' | null;
  /** The saved job seeker or business record behind the number, when there is one. */
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
  /** What the agent typed in "How did they hear about Laboura?" on the record (not measured): TOLD_NO_RECORD, TOLD_BLANK or the answer. */
  told: string;
  /** Received the first payment in the chosen days (the Home "Paid" rule). */
  paid: boolean;
}

export function channelOf(p: Pick<ContactPerson, 'chat' | 'missed' | 'picked'>): ContactChannel {
  if (p.chat && p.missed) return 'both';
  if (p.chat) return 'whatsapp';
  if (p.missed) return 'call';
  return 'picked_up_only';
}

export interface ContactFilter {
  channel?: ContactChannel;
  novelty?: 'new' | 'came_before';
  state?: 'answered' | 'waiting';
  reach?: FirstReach;
  /** Only people who have a saved record, or only people who paid. */
  step?: 'registered' | 'paid';
}

/** THE count: every tile, table cell and list is this one function. */
export function filterContacts(people: readonly ContactPerson[], f: ContactFilter = {}): ContactPerson[] {
  return people.filter(
    (p) =>
      (f.channel === undefined || channelOf(p) === f.channel) &&
      (f.novelty === undefined || (f.novelty === 'new') === p.isNew) &&
      (f.state === undefined || (f.state === 'answered') === p.answered) &&
      (f.reach === undefined || p.firstReach === f.reach) &&
      (f.step === undefined || (f.step === 'registered' ? p.record !== null : p.paid)),
  );
}

export interface CarriedThrough {
  contacted: number;
  registered: number;
  paid: number;
}

export interface ContactSplit {
  /** Everyone who contacted us in the chosen days; equals the Home "People who contacted us" number. */
  contacted: number;
  /** whatsapp + call + both + pickedUpOnly = contacted. */
  byChannel: { whatsapp: number; call: number; both: number; pickedUpOnly: number };
  /** new + cameBefore = contacted. */
  novelty: { new: number; cameBefore: number };
  /** answered + waiting = contacted. */
  state: { answered: number; waiting: number };
  /** Always the seven ways, in order; contacted adds up to `contacted`. Measured. */
  firstReached: ({ reach: FirstReach } & CarriedThrough)[];
}

const carried = (people: readonly ContactPerson[], f: ContactFilter): CarriedThrough => ({
  contacted: filterContacts(people, f).length,
  registered: filterContacts(people, { ...f, step: 'registered' }).length,
  paid: filterContacts(people, { ...f, step: 'paid' }).length,
});

export function contactSplit(people: readonly ContactPerson[]): ContactSplit {
  const count = (f: ContactFilter) => filterContacts(people, f).length;
  return {
    contacted: people.length,
    byChannel: { whatsapp: count({ channel: 'whatsapp' }), call: count({ channel: 'call' }), both: count({ channel: 'both' }), pickedUpOnly: count({ channel: 'picked_up_only' }) },
    novelty: { new: count({ novelty: 'new' }), cameBefore: count({ novelty: 'came_before' }) },
    state: { answered: count({ state: 'answered' }), waiting: count({ state: 'waiting' }) },
    firstReached: FIRST_REACH.map((reach) => ({ reach, ...carried(people, { reach }) })),
  };
}

/** The ad click only counts for "how they first reached us" when it arrived with the first message (a few minutes of slack). */
export const AD_FIRST_MESSAGE_SLACK_MS = 5 * 60_000;

/** Of the moments we know about, the earliest one says how they first reached us; the order of FIRST_REACH settles a tie. */
export function earliestReach(events: readonly { at: Date; reach: FirstReach }[]): FirstReach | null {
  let best: { at: number; rank: number; reach: FirstReach } | null = null;
  for (const e of events) {
    const cand = { at: e.at.getTime(), rank: FIRST_REACH.indexOf(e.reach), reach: e.reach };
    if (!best || cand.at < best.at || (cand.at === best.at && cand.rank < best.rank)) best = cand;
  }
  return best ? best.reach : null;
}

/** A chat's first message was a Meta ad click: the ad click was saved, and it arrived with (not after) the first message. */
export function chatCameFromAd(conv: { adSourceId: string | null; adAt: Date | null }, firstMessageAt: Date): boolean {
  return !!conv.adSourceId && !!conv.adAt && conv.adAt.getTime() <= firstMessageAt.getTime() + AD_FIRST_MESSAGE_SLACK_MS;
}

/** The list a number opens (GET /ceo/scoreboard/contacts): one row per person, no rupees. */
export interface ContactRow {
  id: string;
  phone: string | null;
  name: string | null;
  firstAt: string;
  channel: ContactChannel;
  isNew: boolean;
  answered: boolean;
  firstReach: FirstReach;
  kind: 'job_seeker' | 'business' | null;
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
  told: string;
  paid: boolean;
}

export const toContactRow = (p: ContactPerson): ContactRow => ({
  id: p.id,
  phone: p.phone,
  name: p.name,
  firstAt: p.firstAt.toISOString(),
  channel: channelOf(p),
  isNew: p.isNew,
  answered: p.answered,
  firstReach: p.firstReach,
  kind: p.kind,
  record: p.record,
  told: p.told,
  paid: p.paid,
});

/** Reads the list's filter from the address; `undefined` for a part not asked for, `null` when a value is not one we know. */
export function parseContactFilter(q: Record<string, string | undefined>): ContactFilter | null {
  const f: ContactFilter = {};
  const oneOf = <T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined | null => (value === undefined || value === '' ? undefined : (allowed as readonly string[]).includes(value) ? (value as T) : null);
  const channel = oneOf(q.channel, CONTACT_CHANNELS);
  const novelty = oneOf(q.novelty, ['new', 'came_before'] as const);
  const state = oneOf(q.state, ['answered', 'waiting'] as const);
  const reach = oneOf(q.reach, FIRST_REACH);
  const step = oneOf(q.step, ['registered', 'paid'] as const);
  if (channel === null || novelty === null || state === null || reach === null || step === null) return null;
  if (channel) f.channel = channel;
  if (novelty) f.novelty = novelty;
  if (state) f.state = state;
  if (reach) f.reach = reach;
  if (step) f.step = step;
  return f;
}
