export interface HistoryActor {
  id: string;
  role: string;
}

export type SubjectType = 'job_seeker' | 'business' | 'referral';
export type PersonKind = SubjectType | 'new';

/** One person as this page knows him: every number of his, and his record when he has one. */
export interface Person {
  /** What the address bar carries: `js-<id>`, `bz-<id>`, `rf-<id>`, `wa-<chat id>`, `mc-<missed call id>` or `ca-<call id>`. Never a number. */
  ref: string;
  kind: PersonKind;
  id: string | null;
  code: string | null;
  name: string | null;
  status: string | null;
  /** Canonical numbers (+91…), the main one first. Empty when a call kept no number. */
  phones: string[];
  /** Who registered, holds or created the record. */
  owners: string[];
  registeredAt: Date | null;
  registeredBy: string | null;
  /** A call whose number was not kept: the one call this person is known by. */
  onlyCallId: string | null;
}

export type HistoryEvent =
  | {
      kind: 'message';
      id: string;
      at: string;
      direction: 'in' | 'out';
      by: 'customer' | 'person' | 'bot' | 'auto';
      staffName: string | null;
      text: string;
      media: string | null;
      failed: boolean;
    }
  | { kind: 'missed'; id: string; at: string; rings: number; firstAt: string; status: string; staffName: string | null; calledBackAt: string | null }
  | {
      kind: 'call';
      id: string;
      at: string;
      direction: 'in' | 'out';
      answered: boolean;
      durationSec: number | null;
      staffName: string | null;
      canPlay: boolean;
      noRecording: string | null;
      ownPhone: boolean;
    }
  | { kind: 'outcome'; id: string; at: string; label: string; staffName: string | null; note: string | null }
  | { kind: 'sent'; id: string; at: string; channel: string; template: string; status: string; times: number }
  | { kind: 'link'; id: string; at: string; purpose: string; staffName: string | null; opened: boolean; done: boolean }
  | { kind: 'payment'; id: string; at: string; type: string; state: 'received' | 'waiting' | 'failed' }
  | { kind: 'interview'; id: string; at: string; with: string; status: string; slotAt: string; staffName: string | null }
  | { kind: 'registered'; id: string; at: string; staffName: string | null; code: string | null };

export interface CallRow {
  id: string;
  kind: 'in' | 'out' | 'missed';
  at: string;
  answered: boolean;
  durationSec: number | null;
  staff: { id: string; name: string } | null;
  /** Null name = nobody we know; the number is shown instead. */
  name: string | null;
  code: string | null;
  personKind: PersonKind;
  phone: string | null;
  ref: string;
  outcome: string | null;
  canPlay: boolean;
  rings: number;
}

export interface PersonRow {
  ref: string;
  kind: PersonKind;
  name: string | null;
  code: string | null;
  phone: string | null;
  calls: number;
  missed: number;
  hasChat: boolean;
  lastAt: string | null;
  handlers: string[];
}
