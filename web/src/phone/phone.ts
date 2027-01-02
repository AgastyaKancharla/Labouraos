/** Pure rules of the browser phone, kept apart from the screen so they can be tested without a microphone. */

/** How long after the agent asked for a call (Call button) the browser answers the incoming leg by itself. */
export const AUTO_ANSWER_WINDOW_MS = 60_000;

export type PhoneState =
  | { kind: 'off' }
  | { kind: 'connecting' }
  | { kind: 'ready' }
  | { kind: 'ringing'; auto: boolean }
  | { kind: 'live'; muted: boolean; held: boolean; transfer: TransferState; /** The agent placed this call (not a caller dialling in): the recording notice is his to say. */ outgoing?: boolean }
  | { kind: 'problem'; reason: 'microphone' | 'login' | 'network' | 'unavailable' | 'othertab' };

/**
 * A call that rings the browser is answered at once only when this agent asked for it moments ago
 * (the Call button). Any other ring (a caller dialling in) waits for the agent to press Answer.
 */
export function shouldAutoAnswer(lastCallPlacedAt: number | null, now: number): boolean {
  return lastCallPlacedAt !== null && now - lastCallPlacedAt >= 0 && now - lastCallPlacedAt <= AUTO_ANSWER_WINDOW_MS;
}

/**
 * A number as office staff read it out (the same rule as the server's shownNumber): "98765 43210" for an Indian mobile,
 * else the digits as they came. Owner, 26 Dec 2026: the call bar says the NUMBER of a caller we have no record of.
 */
export function shownNumberText(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : digits;
  return /^[6-9]\d{9}$/.test(ten) ? `${ten.slice(0, 5)} ${ten.slice(5)}` : String(phone ?? '').replace(/[^\d+]/g, '');
}

/** m:ss for the running call. */
export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/**
 * A hand-over in progress (7 Dec): `calling` the other person (the caller is on hold), `talking` to them first (warm),
 * `merged` all three on one call.
 */
export type TransferStage = 'none' | 'calling' | 'talking' | 'merged';
export interface TransferState {
  stage: TransferStage;
  /** Who it is going to (a name or the number's last digits: shown on the call panel, never sent anywhere). */
  label: string | null;
  /** Hand over as soon as they answer (a cold transfer): the phone hangs up its own side when `talking` is reached. */
  handOverWhenConnected: boolean;
  /** Why the last step did not go through; shown until the next one. */
  failed?: string | null;
  /** A step is on its way to TeleCMI: the buttons wait for its answer. */
  busy?: boolean;
  /** A mobile number: TeleCMI never says it was answered, so the agent does. */
  mobile?: boolean;
}
export const NO_TRANSFER: TransferState = { stage: 'none', label: null, handOverWhenConnected: false };

/**
 * TeleCMI's `transfer` event (doc.telecmi.com/chub/docs/transfer-events). A colleague's phone sends every state; a MOBILE
 * NUMBER sends almost none (never "answered"), so the screen offers "Join all three" from the start and never waits for it.
 */
export function nextTransfer(prev: TransferState, word: string | undefined, reason?: string): TransferState {
  const w = String(word ?? '').toLowerCase().replace(/^transfer_/, '');
  if (w === 'initiated' || w === 'ringing') return prev; // The screen is on "calling" from the press itself.
  if (w === 'answered') return prev.stage === 'calling' ? { ...prev, stage: 'talking', failed: null } : prev;
  if (w === 'conference') return prev.stage === 'none' ? prev : { ...prev, stage: 'merged', handOverWhenConnected: false, failed: null };
  if (w === 'failed') return prev.stage === 'none' ? prev : { ...NO_TRANSFER, label: prev.label, failed: String(reason ?? '').replace(/_/g, ' ') || 'no answer' };
  if (w === 'cancelled' || w === 'completed') return prev.stage === 'none' ? prev : NO_TRANSFER;
  return prev;
}

/** What a typed number becomes for the phone: an Indian mobile with 91 in front, or null when it is not one. (A colleague is picked from the list: its extension goes to the phone as it is.) */
export function transferTarget(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  const ten = digits.length >= 10 ? digits.slice(-10) : '';
  return /^[6-9]\d{9}$/.test(ten) ? `91${ten}` : null;
}

/** Only the keys of a phone pad may be sent as tones. */
export function isDtmfKey(key: string): boolean {
  return /^[0-9*#]$/.test(key);
}

/** The kinds of record a call can be with (the same words the calls API uses). */
export type CallSubjectType = 'job_seeker' | 'business' | 'referral';

/** Who the call is with, as far as it is known. Only the record code, the display name and the LAST 4 digits: never the number. */
export interface CallSubject {
  /** Null for a caller we have no record of. */
  type: CallSubjectType | null;
  /** JS-00001, BZ-00001 or RF-00001. */
  code: string | null;
  name: string | null;
  last4: string | null;
  /** The whole number (owner, 17 Dec 2026: staff see whole numbers), when the server gave it. */
  number?: string | null;
}

/**
 * 9 Dec 2026: what every screen may know about the call that is ringing or live. Kept in memory only (the shared phone
 * state): never stored, never put in a URL, never a full number.
 */
export interface CallContext {
  direction: 'outbound' | 'inbound';
  /** The call record (outgoing calls from this tab; an incoming call has none until it is over). */
  callRecordId: string | null;
  /** The incoming call's callback task (the CA17 card's key). */
  callbackTaskId: string | null;
  /** When the call went live (ms), or null while it rings. */
  startedAt: number | null;
  subject: CallSubject | null;
}

/** A call that just ended and still waits for its outcome ("Call ended · Save outcome"). */
export interface EndedCall extends Omit<CallContext, 'startedAt'> {
  seconds: number;
  endedAt: number;
}

/** After-call work after a call (owner, 18 Dec 2026: 30 seconds; was 1 minute, before that 2). Mirrors AFTER_CALL_NOTES_MS on the server. */
export const AFTER_CALL_SECONDS = 30;

/** Whole seconds of After-call work left for a call that ended at `endedAt` (0 once it is over). */
export function afterCallSecondsLeft(endedAt: number, nowMs: number): number {
  return Math.max(0, Math.ceil((endedAt + AFTER_CALL_SECONDS * 1000 - nowMs) / 1000));
}

/** How long "Call ended · Save outcome" waits for the outcome before it goes away by itself. */
export const ENDED_CALL_KEEP_MS = 10 * 60_000;

/** The kind of record a code belongs to (JS- job seeker, BZ- business, RF- referral partner), or null. */
export function subjectTypeOfCode(code: string | null | undefined): CallSubjectType | null {
  const prefix = /^([A-Z]{2})-/.exec(code ?? '')?.[1];
  return prefix === 'JS' ? 'job_seeker' : prefix === 'BZ' ? 'business' : prefix === 'RF' ? 'referral' : null;
}

/** The last 4 digits of a masked number such as "XXXXXX1234", or null. Nothing else of it is kept. */
export function last4Of(masked: string | null | undefined): string | null {
  const digits = (masked ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

export type QuickActionKey = 'jobSeeker' | 'business' | 'vacancy' | 'partner' | 'find' | 'note' | 'book' | 'back';

export interface QuickAction {
  key: QuickActionKey;
  /** The screen it opens (a design id of the signed-in person's portal). */
  screen: string;
  /** The in-app link: record codes, the call id and the callback task id only. */
  href: string;
}

/**
 * The buttons of the in-call strip. `screenPath(id, params)` is the portal's own link builder (it throws for a screen the
 * role does not have, so a button is built only where `can(id)` says the portal has that screen). A link carries record codes
 * and ids only: never a phone number, never digits of one, never a `prefill` reference.
 */
export function quickActions(input: {
  ctx: Pick<CallContext, 'direction' | 'callRecordId' | 'callbackTaskId' | 'subject'>;
  can: (screenId: string) => boolean;
  screenPath: (screenId: string, params?: Record<string, string>) => string;
  /** The page the person is on now: "Back to call" is not shown on the Call tab itself. */
  pathname: string;
}): QuickAction[] {
  const { ctx, can, screenPath, pathname } = input;
  const out: QuickAction[] = [];
  const add = (key: QuickActionKey, screen: string, build: () => string | null) => {
    if (!can(screen)) return;
    const href = build();
    if (href) out.push({ key, screen, href });
  };
  const code = ctx.subject?.code ?? null;
  const type = ctx.subject?.type ?? subjectTypeOfCode(code);
  const q = (params: Record<string, string | null>) => {
    const parts = Object.entries(params)
      .filter((e): e is [string, string] => Boolean(e[1]))
      .map(([k, v]) => `${k}=${encodeURIComponent(v)}`);
    return parts.length ? `?${parts.join('&')}` : '';
  };
  add('jobSeeker', 'CA08-Register', () => screenPath('CA08-Register'));
  add('business', 'CA13-BusinessLead', () => screenPath('CA13-BusinessLead'));
  add('vacancy', 'CA09-AddVacancy', () => `${screenPath('CA09-AddVacancy')}${q({ business: type === 'business' ? code : null })}`);
  add('partner', 'CA15-RegisterReferral', () => screenPath('CA15-RegisterReferral'));
  add('find', 'CA16-Search', () => screenPath('CA16-Search'));
  if (ctx.callRecordId) add('note', 'CA05-OnCall', () => screenPath('CA05-OnCall', { id: ctx.callRecordId as string }));
  else if (ctx.direction === 'inbound' && ctx.callbackTaskId && code) {
    add('note', 'CA17-IncomingCall', () => `${screenPath('CA17-IncomingCall')}${q({ task: ctx.callbackTaskId })}`);
  }
  if (type === 'job_seeker' && code) {
    add('book', 'CA06-BookInterview', () => `${screenPath('CA06-BookInterview')}${q({ person: code, call: ctx.callRecordId })}`);
  }
  add('back', 'CA19-Call', () => {
    const href = screenPath('CA19-Call');
    return pathname === href ? null : href;
  });
  return out;
}

/** Where "Save outcome" goes after the call, or null when this person's portal has no outcome screen. */
export function savedOutcomeLink(input: {
  ended: Pick<EndedCall, 'direction' | 'callRecordId' | 'callbackTaskId' | 'subject'>;
  can: (screenId: string) => boolean;
  screenPath: (screenId: string, params?: Record<string, string>) => string;
}): { kind: 'outcome' | 'incoming' | 'addDetails'; href: string } | null {
  const { ended, can, screenPath } = input;
  const known = Boolean(ended.subject?.code);
  if (ended.direction === 'outbound' && ended.callRecordId && known && can('CA05-OnCall')) {
    return { kind: 'outcome', href: screenPath('CA05-OnCall', { id: ended.callRecordId }) };
  }
  if (ended.direction === 'inbound' && ended.callbackTaskId && can('CA17-IncomingCall')) {
    const screen = known ? 'CA17-IncomingCall' : 'CA17b-UnknownCaller';
    if (can(screen)) return { kind: 'incoming', href: `${screenPath(screen)}?task=${encodeURIComponent(ended.callbackTaskId)}` };
  }
  // A number we have no record for: add the details first (the outcome follows on that record).
  if (!known && can('CA08-Register')) return { kind: 'addDetails', href: screenPath('CA08-Register') };
  if (ended.callRecordId && can('CA05-OnCall')) return { kind: 'outcome', href: screenPath('CA05-OnCall', { id: ended.callRecordId }) };
  return null;
}
