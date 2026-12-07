/** Pure rules of the browser phone, kept apart from the screen so they can be tested without a microphone. */

/** How long after the agent asked for a call (Call button) the browser answers the incoming leg by itself. */
export const AUTO_ANSWER_WINDOW_MS = 60_000;

export type PhoneState =
  | { kind: 'off' }
  | { kind: 'connecting' }
  | { kind: 'ready' }
  | { kind: 'ringing'; auto: boolean }
  | { kind: 'live'; muted: boolean }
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
