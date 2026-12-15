import { createHash } from 'crypto';

/**
 * Vacancy confirmation by a recorded call (NO_CODE_PROOF, owner decision 13 Dec 2026). Same idea as the interview result's
 * "mode B" (interview-staff-result.service.ts): the agent's OWN answered call to this business, plus his note. No code.
 */
export const RECORDED_CALL_NOTE_MIN_LENGTH = 5;
export const RECORDED_CALL_NOTE_MAX_LENGTH = 500;
/** A call with no end time yet (the phone system has not reported it) still counts only this long after it started. */
export const RECORDED_CALL_OPEN_CALL_MAX_MS = 3 * 60 * 60 * 1000;

/**
 * Did this answered call come after the vacancy's last edit? It does when it ended after the edit, or is still going on
 * (no end reported, started within RECORDED_CALL_OPEN_CALL_MAX_MS): the agent often edits while the owner is on the line.
 * A call that ended before the edit cannot have carried the new details.
 */
export function callCoversEdit(
  call: { startedAt: Date | null; createdAt: Date; endedAt: Date | null },
  lastEditAt: Date,
  now: Date,
): boolean {
  const started = call.startedAt ?? call.createdAt;
  if (call.endedAt) return call.endedAt.getTime() >= lastEditAt.getTime();
  return now.getTime() - started.getTime() <= RECORDED_CALL_OPEN_CALL_MAX_MS && now.getTime() >= lastEditAt.getTime();
}

/** A short fingerprint of the details the agent read out (so a later change shows against what the owner agreed to). */
export function vacancyDetailsHash(details: Record<string, string>): string {
  const keys = Object.keys(details).sort();
  return createHash('sha256').update(keys.map((key) => `${key}=${details[key]}`).join('|')).digest('hex').slice(0, 32);
}
