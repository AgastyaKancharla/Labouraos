/**
 * "Leads" (renamed from "People who contacted us", owner, 27 Dec 2026, builds B09 and the Leads tile). One person is one phone
 * number (last 10 digits), the same person the Home number "Leads" counts. Every number on Home, in Reports and in the list a number opens is
 * the length of `filterContacts(people, filter)`: ONE counting function, so a tile and the list behind it can never disagree
 * (the same style as the missed-call people count in telephony/missed-people.ts). Counts of people only: no rupees.
 *
 * The server reads the data and hands each person over as a `ContactPerson`; nothing here reads a database.
 */

/**
 * How the person reached us in the chosen days. A person who wrote AND rang (missed or picked up) is in "both" only (27 Dec 2026: a
 * person who wrote and whose call we picked up used to sit under "whatsapp"; that was wrong).
 */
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
  /**
   * Right now, their WhatsApp chat is open and waits for a person's reply: they wrote last and no team member has replied after it
   * (the Chats list's "Waiting"). All days, not only the chosen days. A bot or automatic message never clears it.
   */
  chatWaiting: boolean;
  /** Right now, a missed call of theirs is still not called back (the "Missed calls waiting" rule). All days. */
  missedOpen: boolean;
  /** A meeting with a business is saved for their record (a confirmed, completed or no-show interview). */
  meeting: boolean;
  /** A business said "selected" after a meeting. */
  selected: boolean;
  /** They came to work (a placement with a joining date that is not cancelled). */
  joined: boolean;
  firstReach: FirstReach;
  kind: 'job_seeker' | 'business' | null;
  /** The saved job seeker or business record behind the number, when there is one. */
  record: { type: 'job_seeker' | 'business'; id: string; code: string } | null;
  /** What the agent typed in "How did they hear about Laboura?" on the record (not measured): TOLD_NO_RECORD, TOLD_BLANK or the answer. */
  told: string;
  /** Received the first payment in the chosen days: a job seeker's first payment (the Home "Paid" rule) or a business payment. Counts only. */
  paid: boolean;
}

/** They wrote and their chat still waits for a person's reply. */
export const waitsForReply = (p: Pick<ContactPerson, 'chat' | 'chatWaiting'>): boolean => p.chat && p.chatWaiting;
/** They rang, nobody picked up, and a missed call is still not called back. */
export const waitsForCallBack = (p: Pick<ContactPerson, 'missed' | 'missedOpen'>): boolean => p.missed && p.missedOpen;
/**
 * ANSWERED (27 Dec 2026, strict): nobody of ours owes this person a reply or a call back. A person from us replied (or closed the
 * chat), picked up, or called back; a bot or an automatic message never counts. Everyone who is not answered is waiting for us.
 */
export const isAnswered = (p: Pick<ContactPerson, 'chat' | 'chatWaiting' | 'missed' | 'missedOpen'>): boolean => !waitsForReply(p) && !waitsForCallBack(p);

export type WaitingFor = 'reply' | 'call_back' | 'both';
/** What the person waits for (null = nothing: answered). */
export function waitingForOf(p: Pick<ContactPerson, 'chat' | 'chatWaiting' | 'missed' | 'missedOpen'>): WaitingFor | null {
  const reply = waitsForReply(p);
  const call = waitsForCallBack(p);
  return reply && call ? 'both' : reply ? 'reply' : call ? 'call_back' : null;
}

export function channelOf(p: Pick<ContactPerson, 'chat' | 'missed' | 'picked'>): ContactChannel {
  if (p.chat && (p.missed || p.picked)) return 'both';
  if (p.chat) return 'whatsapp';
  if (p.missed) return 'call';
  return 'picked_up_only';
}

/**
 * The lines of the Leads tile (27 Dec 2026). Each is a set of people, and each number on the tile is the length of the list:
 *  whatsapp         everyone who wrote (includes those who also rang)
 *  calls            everyone who rang, missed or picked up (includes those who also wrote)
 *  both             wrote and also rang
 *  wa_answered      wrote, and no reply is owed to them now
 *  wa_waiting       wrote, and their chat waits for a person's reply
 *  missed           rang and nobody picked up, at least once
 *  called_back      of those, no missed call is open now
 *  not_called_back  of those, a missed call is still open
 *  picked_up        a team member picked up their call, and they had no missed call (so missed + picked_up = calls)
 *  calls_answered   called_back and picked_up together (so calls_answered + not_called_back = calls)
 */
export const LEAD_LINES = ['whatsapp', 'calls', 'both', 'wa_answered', 'wa_waiting', 'missed', 'called_back', 'not_called_back', 'picked_up', 'calls_answered'] as const;
export type LeadLine = (typeof LEAD_LINES)[number];
/** The steps of the one-line funnel after Leads. */
export const LEAD_STEPS = ['registered', 'paid', 'meeting', 'selected', 'joined'] as const;
export type LeadStep = (typeof LEAD_STEPS)[number];

export interface ContactFilter {
  channel?: ContactChannel;
  novelty?: 'new' | 'came_before';
  state?: 'answered' | 'waiting';
  reach?: FirstReach;
  /** Only people who have a saved record, who paid, or who got as far as a meeting, being selected or joining. */
  step?: LeadStep;
  /** One line of the Leads tile. */
  line?: LeadLine;
}

const rang = (p: Pick<ContactPerson, 'missed' | 'picked'>) => p.missed || p.picked;

function inLine(p: ContactPerson, line: LeadLine): boolean {
  switch (line) {
    case 'whatsapp':
      return p.chat;
    case 'calls':
      return rang(p);
    case 'both':
      return p.chat && rang(p);
    case 'wa_answered':
      return p.chat && !waitsForReply(p);
    case 'wa_waiting':
      return waitsForReply(p);
    case 'missed':
      return p.missed;
    case 'called_back':
      return p.missed && !waitsForCallBack(p);
    case 'not_called_back':
      return waitsForCallBack(p);
    case 'picked_up':
      return p.picked && !p.missed;
    case 'calls_answered':
      return rang(p) && !waitsForCallBack(p);
  }
}

const reachedStep = (p: ContactPerson, step: LeadStep): boolean => (step === 'registered' ? p.record !== null : p[step]);

/** THE count: every tile, table cell and list is this one function. */
export function filterContacts(people: readonly ContactPerson[], f: ContactFilter = {}): ContactPerson[] {
  return people.filter(
    (p) =>
      (f.channel === undefined || channelOf(p) === f.channel) &&
      (f.novelty === undefined || (f.novelty === 'new') === p.isNew) &&
      (f.state === undefined || (f.state === 'answered') === isAnswered(p)) &&
      (f.reach === undefined || p.firstReach === f.reach) &&
      (f.step === undefined || reachedStep(p, f.step)) &&
      (f.line === undefined || inLine(p, f.line)),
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
  /** answered + waiting = contacted (27 Dec 2026: strict, see `isAnswered`). */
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

/**
 * The Leads tile (27 Dec 2026): ONE answer for the whole box, every number a count of the same rows through `filterContacts`.
 *  WhatsApp + calls - both = leads, always (a person in both lines is taken out once).
 *  answered + notAnswered = leads; whatsapp.answered + whatsapp.notAnswered = whatsapp; calls.missed + calls.pickedUp = calls;
 *  calls.calledBack + calls.notCalledBack = calls.missed.
 * `contactedBefore` is people who contacted us before the chosen days (the tile shows it only when it is not 0).
 */
export interface LeadsBox {
  leads: number;
  answered: number;
  notAnswered: number;
  whatsapp: { total: number; answered: number; notAnswered: number };
  calls: { total: number; answered: number; missed: number; calledBack: number; notCalledBack: number; pickedUp: number };
  both: number;
  contactedBefore: number;
  /** Of these leads: how many have got as far as each step. */
  funnel: { leads: number; registered: number; paid: number; meeting: number; selected: number; joined: number };
}

export function leadsBox(people: readonly ContactPerson[]): LeadsBox {
  const count = (f: ContactFilter) => filterContacts(people, f).length;
  return {
    leads: people.length,
    answered: count({ state: 'answered' }),
    notAnswered: count({ state: 'waiting' }),
    whatsapp: { total: count({ line: 'whatsapp' }), answered: count({ line: 'wa_answered' }), notAnswered: count({ line: 'wa_waiting' }) },
    calls: { total: count({ line: 'calls' }), answered: count({ line: 'calls_answered' }), missed: count({ line: 'missed' }), calledBack: count({ line: 'called_back' }), notCalledBack: count({ line: 'not_called_back' }), pickedUp: count({ line: 'picked_up' }) },
    both: count({ line: 'both' }),
    contactedBefore: count({ novelty: 'came_before' }),
    funnel: { leads: people.length, registered: count({ step: 'registered' }), paid: count({ step: 'paid' }), meeting: count({ step: 'meeting' }), selected: count({ step: 'selected' }), joined: count({ step: 'joined' }) },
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
  /** Strict (see `isAnswered`). */
  answered: boolean;
  /** What they wait for right now: a reply, a call back, both, or nothing. */
  waitingFor: WaitingFor | null;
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
  answered: isAnswered(p),
  waitingFor: waitingForOf(p),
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
  const step = oneOf(q.step, LEAD_STEPS);
  const line = oneOf(q.line, LEAD_LINES);
  if (channel === null || novelty === null || state === null || reach === null || step === null || line === null) return null;
  if (channel) f.channel = channel;
  if (novelty) f.novelty = novelty;
  if (state) f.state = state;
  if (reach) f.reach = reach;
  if (step) f.step = step;
  if (line) f.line = line;
  return f;
}
