/**
 * Which call lets an agent record a consent withdrawal (design CA12: "only
 * during or just after an answered, recorded call with him by this agent").
 *
 * 29 Nov (browser test): only ended calls counted, so during a live call the
 * screen always said "Not allowed right now". A live call counts too: answered,
 * not ended yet, and answered within LIVE_CALL_MAX_MINUTES — so a call whose
 * "ended" signal from the phone system was lost does not stay usable forever.
 * An ended call counts for the policy window (consentWithdrawalCallWindowMinutes).
 */
export const LIVE_CALL_MAX_MINUTES = 120;

export interface WithdrawalCallFacts {
  answered: boolean;
  answeredAt: Date | null;
  endedAt: Date | null;
}

export function withdrawalCallInWindow(call: WithdrawalCallFacts, now: Date, windowMinutes: number): boolean {
  if (call.answered !== true) return false;
  const nowMs = now.getTime();
  if (call.endedAt) {
    const ended = call.endedAt.getTime();
    return ended <= nowMs && nowMs - ended <= windowMinutes * 60_000;
  }
  if (!call.answeredAt) return false;
  const answered = call.answeredAt.getTime();
  return answered <= nowMs && nowMs - answered <= LIVE_CALL_MAX_MINUTES * 60_000;
}

/** The same rule as a Prisma `where` on CallRecord (answered is filtered by the caller). */
export function withdrawalCallWindowWhere(now: Date, windowMinutes: number) {
  return {
    OR: [
      { endedAt: { lte: now, gte: new Date(now.getTime() - windowMinutes * 60_000) } },
      { endedAt: null, answeredAt: { lte: now, gte: new Date(now.getTime() - LIVE_CALL_MAX_MINUTES * 60_000) } },
    ],
  };
}
