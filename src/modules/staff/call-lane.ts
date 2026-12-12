/**
 * Call agent lanes (owner decision, 12 Dec 2026).
 *
 * A call agent may be put in one of two lanes by the CEO:
 *   - `supply`: works the job seekers (onboarding, registration chase, hits, offers);
 *   - `matchmaker`: works the businesses after a booked interview (the owner's
 *     result, the selected-but-unpaid fee chase).
 * A call agent with NO lane (null, the default) sees every call list exactly as
 * before, so nothing changes for anybody until the CEO sets a lane.
 *
 * Only call agents have a lane. Only the CEO sets it. This file is the one
 * place that knows the lane names.
 */
export const CALL_LANE_SUPPLY = 'supply';
export const CALL_LANE_MATCHMAKER = 'matchmaker';
export const CALL_LANES = [CALL_LANE_SUPPLY, CALL_LANE_MATCHMAKER] as const;
export type CallLane = (typeof CALL_LANES)[number];

/** The only role that can have a lane. */
export const CALL_LANE_ROLE = 'call_agent';

export function isCallLane(value: unknown): value is CallLane {
  return typeof value === 'string' && (CALL_LANES as readonly string[]).includes(value);
}
