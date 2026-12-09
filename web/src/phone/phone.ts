/** Pure rules of the browser phone, kept apart from the screen so they can be tested without a microphone. */

/** How long after the agent asked for a call (Call button) the browser answers the incoming leg by itself. */
export const AUTO_ANSWER_WINDOW_MS = 60_000;

export type PhoneState =
  | { kind: 'off' }
  | { kind: 'connecting' }
  | { kind: 'ready' }
  | { kind: 'ringing'; auto: boolean }
  | { kind: 'live'; muted: boolean; held: boolean; transfer: TransferState; /** The agent placed this call (not a caller dialling in): the recording notice is his to say. */ outgoing?: boolean }
  | { kind: 'problem'; reason: 'microphone' | 'login' | 'network' | 'unavailable' };

/**
 * A call that rings the browser is answered at once only when this agent asked for it moments ago
 * (the Call button). Any other ring (a caller dialling in) waits for the agent to press Answer.
 */
export function shouldAutoAnswer(lastCallPlacedAt: number | null, now: number): boolean {
  return lastCallPlacedAt !== null && now - lastCallPlacedAt >= 0 && now - lastCallPlacedAt <= AUTO_ANSWER_WINDOW_MS;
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
}
export const NO_TRANSFER: TransferState = { stage: 'none', label: null, handOverWhenConnected: false };

/**
 * TeleCMI's `transfer` event carries a state word: init, started, bridged, ended (doc.telecmi.com/chub/docs/browser-sdk).
 * init/started = still calling the other person; bridged = they answered; ended = the hand-over is over.
 */
export function nextTransfer(prev: TransferState, word: string | undefined): TransferState {
  const w = String(word ?? '').toLowerCase();
  if (w === 'init' || w === 'started') return prev.stage === 'merged' ? prev : { ...prev, stage: 'calling' };
  if (w === 'bridged') return prev.stage === 'merged' ? prev : { ...prev, stage: 'talking' };
  if (w === 'ended') return prev.stage === 'merged' ? prev : NO_TRANSFER;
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
