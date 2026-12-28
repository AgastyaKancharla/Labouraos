import type { FieldChange } from './person-timeline.changes';

/** Who asks: the signed-in staff member. */
export interface TimelineActor {
  id: string;
  role: string;
}

/** talk, money, jobs, changes, milestones are the profile's chips; calls, chats, links, payments stay for the older screens. */
export type TimelineFilter = 'all' | 'talk' | 'money' | 'jobs' | 'changes' | 'milestones' | 'calls' | 'chats' | 'links' | 'payments';
export const TIMELINE_FILTERS: readonly TimelineFilter[] = ['all', 'talk', 'money', 'jobs', 'changes', 'milestones', 'calls', 'chats', 'links', 'payments'];

/** What one line of the timeline is, so the screen can filter and draw it. */
export type TimelineKind =
  | 'message' | 'sent' | 'call' | 'missed' | 'call_request' | 'outcome' | 'link' | 'payment' | 'status' | 'interview' | 'match' | 'registered' | 'change';

/** How the person's link is doing, in words the screen shows as they are. */
export type LinkState = 'finished' | 'opened' | 'sent' | 'expired' | 'cancelled';

export type TimelineEvent =
  | {
      kind: 'message'; id: string; at: string; direction: 'in' | 'out';
      /** customer = the person; staff = a named staff member; bot = the details bot; automatic = a template or auto reply. */
      by: 'customer' | 'staff' | 'bot' | 'automatic';
      staffName: string | null; text: string; templateName: string | null; media: string | null; status: string; failed: boolean;
    }
  | { kind: 'sent'; id: string; at: string; channel: string; template: string; status: string; times: number }
  | {
      kind: 'call'; id: string; at: string; direction: 'in' | 'out'; answered: boolean; durationSec: number | null;
      staffName: string | null; recording: boolean; outcome: string | null; ownPhone: boolean;
    }
  | { kind: 'missed'; id: string; at: string; rings: number; firstAt: string; status: string; staffName: string | null; calledBackAt: string | null }
  | { kind: 'call_request'; id: string; at: string; status: string; note: string; staffName: string | null; reachedAt: string | null }
  | { kind: 'outcome'; id: string; at: string; label: string; staffName: string | null; note: string | null; followUpAt: string | null }
  | {
      kind: 'link'; id: string; at: string; purpose: string; label: string; staffName: string | null; copied: boolean;
      state: LinkState; opened: boolean; openedAt: string | null; finished: boolean; finishedAt: string | null;
    }
  | {
      kind: 'payment'; id: string; at: string; type: string; label: string; state: 'received' | 'waiting' | 'failed';
      /** Paise, only for roles that see money (the CEO). Never present for anyone else. */
      amountPaise?: number;
    }
  | { kind: 'status'; id: string; at: string; from: string | null; to: string; reason: string | null; staffName: string | null }
  | { kind: 'interview'; id: string; at: string; with: string; status: string; slotAt: string; staffName: string | null }
  | { kind: 'match'; id: string; at: string; with: string; staffName: string | null }
  | { kind: 'registered'; id: string; at: string; staffName: string | null; code: string | null }
  | { kind: 'change'; id: string; at: string; staffName: string | null; changes: FieldChange[] };

export interface TimelineHeader {
  kind: 'job_seeker' | 'business' | 'phone';
  id: string | null;
  code: string | null;
  name: string | null;
  phone: string | null;
  trade: string | null;
  area: string | null;
  status: string | null;
  /** Stage in words: the screen draws these as chips. */
  stage: { label: string; consented: boolean | null; paid99: boolean | null; paid499: boolean | null; agreementSigned: boolean | null } | null;
  owner: { id: string; name: string } | null;
  lastContactAt: string | null;
  lastContactVia: 'call' | 'chat' | 'missed' | null;
  chat: { id: string | null; with: string | null; readable: boolean } | null;
  /** Another saved person this number belongs to (a phone page for a number that is registered now). */
  registeredAs: { kind: 'job_seeker' | 'business'; id: string; code: string; name: string } | null;
  /** The short read-only "Details" list (editing stays on the profile). No ID, no health, no religion, no caste, no amount. */
  details: Array<{ label: string; value: string }>;
  /** The money-seeing roles only; everyone else gets no figure at all. */
  seesMoney: boolean;
}

export interface TimelinePage {
  header: TimelineHeader;
  filter: TimelineFilter;
  events: TimelineEvent[];
  hasMore: boolean;
  /** Pass back as ?cursor= for the next page. */
  nextCursor: string | null;
}
