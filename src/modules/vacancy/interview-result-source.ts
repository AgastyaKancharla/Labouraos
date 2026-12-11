/**
 * How an interview result was recorded (matchmaker console, owner decision 12 Dec 2026).
 * One place for the names; `Interview.resultSource` holds one of them.
 */
export const RESULT_SOURCE_OWNER_LINK = 'owner_link';
export const RESULT_SOURCE_OWNER_APP = 'owner_app';
export const RESULT_SOURCE_FIELD_OTP = 'field_otp';
export const RESULT_SOURCE_AGENT_OTP = 'agent_otp';
export const RESULT_SOURCE_AGENT_CALL = 'agent_call';
export const RESULT_SOURCES = [
  RESULT_SOURCE_OWNER_LINK,
  RESULT_SOURCE_OWNER_APP,
  RESULT_SOURCE_FIELD_OTP,
  RESULT_SOURCE_AGENT_OTP,
  RESULT_SOURCE_AGENT_CALL,
] as const;
export type ResultSource = (typeof RESULT_SOURCES)[number];

/** Roles that may record a result from the office (call agent, and the lines above him). */
export const STAFF_RESULT_ROLES = ['call_agent', 'team_lead', 'manager', 'ceo'] as const;

/** The agent's note with a result, kept at most this long. */
export const RESULT_NOTE_MAX_LENGTH = 500;
/** Mode B (no code) needs a note of at least this many characters. */
export const RESULT_NOTE_MIN_LENGTH = 5;

/** Audit action for every recorded result (the existing one, now with the source). */
export const RESULT_RECORDED_ACTION = 'interview.result_recorded';

/** What an older row (no source stored) was: the field agent's phone, or the owner's own link. */
export function effectiveResultSource(row: { resultSource: string | null; resultRecordedByStaffId: string | null; resultRecordedAt: Date | null }): ResultSource | null {
  if (!row.resultRecordedAt) return null;
  if (row.resultSource && (RESULT_SOURCES as readonly string[]).includes(row.resultSource)) return row.resultSource as ResultSource;
  return row.resultRecordedByStaffId ? RESULT_SOURCE_FIELD_OTP : RESULT_SOURCE_OWNER_LINK;
}
