/**
 * Owner, 31 Dec 2026: the call was to one number and the form has another. What the agent answered before saving, for the
 * step that joins the call to the new record (PhoneProvider). In memory, used once.
 */
export type NumberAnswer = 'same_person' | 'another_person';
let kept: { callId: string; answer: NumberAnswer } | null = null;

export function keepNumberAnswer(callId: string, answer: NumberAnswer): void {
  kept = { callId, answer };
}

export function takeNumberAnswer(callId: string): NumberAnswer | null {
  const found = kept?.callId === callId ? kept.answer : null;
  kept = null;
  return found;
}
