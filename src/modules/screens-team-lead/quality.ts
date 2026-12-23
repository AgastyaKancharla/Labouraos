/**
 * The call quality (audit) forms a Team Lead scores against.
 *
 * Form version 1 (before 9 Dec 2026) was six equal yes/no ticks, kept by position; old scores still read with it
 * (`formVersion` null on the row). Form version 2 is the weighted audit form of the Team Lead quality plan
 * (9 Dec 2026, section 5): 16 questions in 5 groups worth 100 points, answered Yes / Partly / No / Not needed,
 * and 9 critical (auto-fail) items. Answers are stored by question KEY, never by position, and keys never change
 * once used. The form is in code for now; the CEO's Settings editor comes later.
 */

// ------------------------------------------------------------------ form version 1 (old six ticks)

export const QUALITY_CHECKLIST = [
  'Said their name and Laboura at the start',
  'Asked for and recorded call-recording consent',
  'Explained the fee (Rs 99 now + Rs 400 later) and the 30-day guarantee correctly',
  'Picked the right trade and checked the salary against the market range',
  'Never promised a job or a salary',
  'Booked a follow-up or closed politely',
] as const;

/** Share of checks met, out of 100, rounded (form version 1). */
export function scoreOf(checks: readonly boolean[]): number {
  if (checks.length === 0) return 0;
  return Math.round((checks.filter(Boolean).length / checks.length) * 100);
}

// ------------------------------------------------------------------ form version 2

export const QUALITY_FORM_VERSION = 2;
/** Owner decision, 9 Dec 2026: the pass mark is 80. */
export const QUALITY_PASS_MARK = 80;
/**
 * Owner decision, 9 Dec 2026: three kinds of audit, each with its own target, counted per person audited and per
 * author (an audit is the author's own; the author is `scoredByStaffId`, the kind is his role, stored as `auditType`):
 *   Team Lead   2 per agent per week (Monday to Sunday, IST)
 *   Quality Auditor 3 per agent per week (his console comes later; the number is kept here for it)
 *   Manager     1 spot check per person per month (IST calendar month; a CEO audit counts)
 * The numbers are CEO settings (`PricingPolicy.quality*`, null = the default in QUALITY_SETTING_DEFAULTS); the board
 * reads them through `qualitySettingsFrom`. This constant is the default shape the screens already use.
 */
export const QUALITY_TARGETS = {
  team_lead: { perPerson: 2, period: 'week' },
  quality_auditor: { perPerson: 3, period: 'week' },
  manager: { perPerson: 1, period: 'month' },
} as const;
export type QualityAuditKind = keyof typeof QUALITY_TARGETS;

/** The kinds of audit, by the auditor's role when he saves it. */
export const AUDIT_TYPES = ['team_lead', 'quality_auditor', 'manager', 'ceo'] as const;
export type AuditType = (typeof AUDIT_TYPES)[number];

/** The audit type for a role that may audit, or null for any other role. */
export function auditTypeOf(role: string): AuditType | null {
  return (AUDIT_TYPES as readonly string[]).includes(role) ? (role as AuditType) : null;
}

/** Plain words for an audit type, as the agent sees it ("Team Lead audit", "Manager spot check"). */
export const AUDIT_TYPE_LABELS: Record<AuditType, string> = {
  team_lead: 'Team Lead audit',
  quality_auditor: 'Quality Auditor audit',
  manager: 'Manager spot check',
  ceo: 'CEO audit',
};

/**
 * Audit feedback to agents (9 Dec 2026, plan 4.1 G): the CEO's settings and their defaults. Each is a nullable
 * PricingPolicy column; null (or a value out of range) means the default here. Ranges match the database checks
 * and `QUALITY_SETTING_RANGES` in the pricing service.
 */
export const QUALITY_SETTING_DEFAULTS = {
  /** How long after `sharedAt` the agent may ask for a formal review. */
  qualityReviewFlagHours: 48,
  /** How long after `sharedAt` an audit's chat accepts messages (longer while a review is open). */
  qualityThreadOpenDays: 7,
  /** Team Lead target: audits per agent per Monday-Sunday week. */
  qualityTlAuditsPerAgentWeek: 2,
  /** Quality Auditor target: audits per agent per week. */
  qualityAuditorAuditsPerAgentWeek: 3,
  /** Manager spot-check target: audits per agent per calendar month (a CEO audit counts). */
  qualityManagerAuditsPerAgentMonth: 1,
} as const;
export type QualitySettingKey = keyof typeof QUALITY_SETTING_DEFAULTS;
export const QUALITY_SETTING_RANGES: Record<QualitySettingKey, [number, number]> = {
  qualityReviewFlagHours: [1, 720],
  qualityThreadOpenDays: [1, 90],
  qualityTlAuditsPerAgentWeek: [0, 50],
  qualityAuditorAuditsPerAgentWeek: [0, 50],
  qualityManagerAuditsPerAgentMonth: [0, 50],
};

/** After a critical fail the auditor is reminded to audit one more of the agent's calls on the follow-up date; no date = this many days after the audit. */
export const QUALITY_RECHECK_DEFAULT_DAYS = 7;
/** A re-check reminder is only raised for critical fails this recent (older ones are left alone). */
export const QUALITY_RECHECK_LOOKBACK_DAYS = 30;
/** The coaching step after a critical fail is due within this many working days (the Team Lead's To-do says so). */
export const QUALITY_COACHING_WORKING_DAYS = 2;

export interface QualitySettings {
  reviewFlagHours: number;
  threadOpenDays: number;
  /** The target per person audited for each kind of audit, with the period it is counted in. */
  targets: {
    team_lead: { perPerson: number; period: 'week' | 'month' };
    quality_auditor: { perPerson: number; period: 'week' | 'month' };
    manager: { perPerson: number; period: 'week' | 'month' };
  };
}

function settingValue(source: object | null | undefined, key: QualitySettingKey): number {
  const value = source ? (source as Record<string, unknown>)[key] : undefined;
  const [min, max] = QUALITY_SETTING_RANGES[key];
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : QUALITY_SETTING_DEFAULTS[key];
}

/** The quality settings in force, from the current PricingPolicy row (null or missing columns use the defaults). */
export function qualitySettingsFrom(policy: object | null | undefined): QualitySettings {
  return {
    reviewFlagHours: settingValue(policy, 'qualityReviewFlagHours'),
    threadOpenDays: settingValue(policy, 'qualityThreadOpenDays'),
    targets: {
      team_lead: { perPerson: settingValue(policy, 'qualityTlAuditsPerAgentWeek'), period: 'week' },
      quality_auditor: { perPerson: settingValue(policy, 'qualityAuditorAuditsPerAgentWeek'), period: 'week' },
      manager: { perPerson: settingValue(policy, 'qualityManagerAuditsPerAgentMonth'), period: 'month' },
    },
  };
}

/**
 * Call length by talk time (TeleCMI `answeredsec`, owner decision 9 Dec 2026). "Dead" is an answered call under 10 s
 * (or with no length): a drop or an instant hang-up. TeleCMI gives no silence detection, so this is the only dead-call test.
 */
export const QUALITY_DEAD_CALL_SEC = 10;
export const QUALITY_SHORT_CALL_SEC = 60;
export const QUALITY_MEDIUM_CALL_SEC = 300;

export type Answer = 'yes' | 'partly' | 'no' | 'na';
export const ANSWERS: readonly Answer[] = ['yes', 'partly', 'no', 'na'];

export interface QualityGroup {
  key: string;
  label: string;
  points: number;
}
export interface QualityQuestion {
  key: string;
  group: string;
  label: string;
  /** What the auditor listens for. */
  help: string;
  points: number;
  partlyAllowed: boolean;
}
export interface CriticalItem {
  key: string;
  label: string;
  help: string;
}

export const QUALITY_GROUPS: readonly QualityGroup[] = [
  { key: 'A', label: 'Opening', points: 10 },
  { key: 'B', label: 'Understanding the person', points: 20 },
  { key: 'C', label: 'Correct information', points: 25 },
  { key: 'D', label: 'Manner', points: 20 },
  { key: 'E', label: 'Close and record', points: 25 },
];

export const QUALITY_QUESTIONS: readonly QualityQuestion[] = [
  { key: 'A1', group: 'A', points: 4, partlyAllowed: true, label: 'Greeting, own name and "Laboura"', help: 'Said hello, his own name and Laboura at the start.' },
  { key: 'A2', group: 'A', points: 3, partlyAllowed: false, label: 'Confirmed the right person (name, Laboura ID) before giving any details', help: 'Checked who is on the line before saying anything about the record.' },
  { key: 'A3', group: 'A', points: 3, partlyAllowed: true, label: 'Said why he is calling, in one line', help: 'The reason for the call, in one short line.' },
  { key: 'B1', group: 'B', points: 5, partlyAllowed: true, label: 'Listened: let the person finish, no talking over them', help: 'No interrupting.' },
  { key: 'B2', group: 'B', points: 8, partlyAllowed: true, label: 'Asked the right questions', help: 'Job seeker: trade, salary, area, shift, start date. Business: role, how many, salary, timings.' },
  { key: 'B3', group: 'B', points: 7, partlyAllowed: true, label: 'Repeated key details back to check (time, place, amount, name)', help: 'Read back what matters so nothing is misheard.' },
  { key: 'C1', group: 'C', points: 10, partlyAllowed: false, label: 'Fees, guarantee and refund said correctly for this call type', help: 'Check against the fact card.' },
  { key: 'C2', group: 'C', points: 8, partlyAllowed: true, label: 'Process steps correct', help: 'Link, consent, selfie, payment by Laboura\'s link only, ID check, interview time and place, what happens next.' },
  { key: 'C3', group: 'C', points: 7, partlyAllowed: true, label: 'Answered questions correctly, or said "I will check and call you back" (and did not guess)', help: 'No guessing.' },
  { key: 'D1', group: 'D', points: 7, partlyAllowed: true, label: 'Handled doubts calmly using the facts', help: '"Is this a scam?", "why pay?", "salary too low", "send someone faster".' },
  { key: 'D2', group: 'D', points: 8, partlyAllowed: true, label: 'Polite, patient, respectful tone all through', help: 'Tone from start to finish.' },
  { key: 'D3', group: 'D', points: 5, partlyAllowed: true, label: 'Clear speech in a language the person understands, no jargon', help: 'Plain words.' },
  { key: 'E1', group: 'E', points: 8, partlyAllowed: true, label: 'Clear next step agreed (what, when, who)', help: 'For example "I\'ll send the link now, pay by 6 PM".' },
  { key: 'E2', group: 'E', points: 4, partlyAllowed: true, label: 'Polite close: asked "anything else?", thanked them', help: 'A polite ending.' },
  { key: 'E3', group: 'E', points: 6, partlyAllowed: false, label: 'Outcome picked in the software matches what really happened', help: 'A wrong "rejected offer" can end someone\'s refund.' },
  { key: 'E4', group: 'E', points: 7, partlyAllowed: true, label: 'Note is clear and true, with no extra personal data', help: 'Read the agent\'s note.' },
];

export const CRITICAL_ITEMS: readonly CriticalItem[] = [
  { key: 'X1', label: 'No recording notice on an outgoing call', help: 'The agent never said "This call is recorded" (owner decision, 9 Dec 2026: an auto-fail).' },
  { key: 'X2', label: 'Promise beyond the terms', help: '"You will surely get a job", "salary will be ₹20,000", "refund any time", "replacement for 6 months".' },
  { key: 'X3', label: 'Wrong money statement, or money asked outside Laboura\'s link', help: 'Wrong fee, "pay me on my UPI", cash, "screenshot is enough".' },
  { key: 'X4', label: 'Asked or noted religion, caste, marital status or health', help: '"Are you married?", "Which caste?".' },
  { key: 'X5', label: 'Pressure, abuse or discrimination', help: 'Shouting, threats, "pay today or lose it", insults, refusing someone for gender or community.' },
  { key: 'X6', label: 'Do-not-call ignored', help: 'Kept talking or called again after "don\'t call me" or a do-not-call mark.' },
  { key: 'X7', label: 'Private data misused', help: 'Asked for the Aadhaar number or a card photo on the call or WhatsApp; told one person another\'s phone or details.' },
  { key: 'X8', label: 'False outcome or note', help: 'Marked "rejected offer" when he said yes, or "not interested" to skip work.' },
  { key: 'X9', label: 'Helped bypass Laboura', help: '"Contact the owner directly, no need to go through us".' },
];

export const COACHING_ACTIONS = ['none', 'one_to_one', 'listen_together', 'training', 'verbal_reminder'] as const;
export type CoachingAction = (typeof COACHING_ACTIONS)[number];

/** The only critical item that depends on the call: the recording notice is for outgoing calls. */
export const NOTICE_ITEM = 'X1';

/** The form as the screen needs it. */
export function qualityForm() {
  return {
    version: QUALITY_FORM_VERSION,
    passMark: QUALITY_PASS_MARK,
    targets: QUALITY_TARGETS,
    callLengths: { deadUnderSec: QUALITY_DEAD_CALL_SEC, shortUnderSec: QUALITY_SHORT_CALL_SEC, mediumUnderSec: QUALITY_MEDIUM_CALL_SEC },
    groups: QUALITY_GROUPS,
    questions: QUALITY_QUESTIONS,
    criticalItems: CRITICAL_ITEMS,
    coachingActions: COACHING_ACTIONS,
  };
}

export type Band = 'excellent' | 'good' | 'needs_coaching' | 'below_standard' | 'fail';

/** 90+ Excellent, 80–89 Good, 70–79 Needs coaching, under 70 Below standard; any critical fail is FAIL. */
export function bandOf(score: number, criticalFail: boolean): Band {
  if (criticalFail) return 'fail';
  if (score >= 90) return 'excellent';
  if (score >= QUALITY_PASS_MARK) return 'good';
  if (score >= 70) return 'needs_coaching';
  return 'below_standard';
}

export class QualityFormError extends Error {}

/** Checks one answer set against the form: every question answered, only known keys, Partly only where allowed. */
export function parseAnswers(raw: unknown): Record<string, Answer> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new QualityFormError('answers is an object with one answer for each question');
  const given = raw as Record<string, unknown>;
  for (const key of Object.keys(given)) {
    if (!QUALITY_QUESTIONS.some((q) => q.key === key)) throw new QualityFormError(`Unknown question ${key}`);
  }
  const out: Record<string, Answer> = {};
  for (const q of QUALITY_QUESTIONS) {
    const value = given[q.key];
    if (typeof value !== 'string' || !ANSWERS.includes(value as Answer)) throw new QualityFormError(`Answer question ${q.key}: Yes, Partly, No or Not needed`);
    if (value === 'partly' && !q.partlyAllowed) throw new QualityFormError(`Question ${q.key} is Yes or No only`);
    out[q.key] = value as Answer;
  }
  return out;
}

/** Checks the critical items ticked: known keys, each once, each with a comment. */
export function parseCritical(rawFails: unknown, rawNotes: unknown): { fails: string[]; notes: Record<string, string> } {
  if (rawFails === undefined || rawFails === null) return { fails: [], notes: {} };
  if (!Array.isArray(rawFails)) throw new QualityFormError('criticalFails is a list of item keys');
  const notesIn = rawNotes && typeof rawNotes === 'object' && !Array.isArray(rawNotes) ? (rawNotes as Record<string, unknown>) : {};
  const fails: string[] = [];
  const notes: Record<string, string> = {};
  for (const key of rawFails) {
    if (typeof key !== 'string' || !CRITICAL_ITEMS.some((item) => item.key === key)) throw new QualityFormError(`Unknown critical item ${String(key)}`);
    if (fails.includes(key)) continue;
    const note = typeof notesIn[key] === 'string' ? (notesIn[key] as string).trim().slice(0, 500) : '';
    if (!note) throw new QualityFormError(`Say in a few words what happened for ${key}`);
    fails.push(key);
    notes[key] = note;
  }
  return { fails, notes };
}

export interface AuditScore {
  /** Out of 100, rounded; 0 when a critical item failed. */
  score: number;
  /** The score before a critical fail was applied. */
  scoreWithoutFail: number;
  /** Points earned and points that apply (Not needed leaves a question out), in whole points. */
  earned: number;
  possible: number;
  criticalFail: boolean;
  band: Band;
}

/**
 * Score = points earned ÷ points that apply × 100, rounded. Yes = full points, Partly = half, No = 0,
 * Not needed = left out. A critical fail makes the call FAIL and counts as 0 in every average. Throws when
 * every question is Not needed (nothing to score).
 */
export function scoreAudit(answers: Record<string, Answer>, criticalFails: readonly string[] = []): AuditScore {
  let halves = 0;
  let possibleHalves = 0;
  for (const q of QUALITY_QUESTIONS) {
    const answer = answers[q.key];
    if (answer === 'na') continue;
    possibleHalves += q.points * 2;
    if (answer === 'yes') halves += q.points * 2;
    else if (answer === 'partly') halves += q.points;
  }
  if (possibleHalves === 0) throw new QualityFormError('Every question is "Not needed": there is nothing to score');
  const scoreWithoutFail = Math.round((halves / possibleHalves) * 100);
  const criticalFail = criticalFails.length > 0;
  return {
    score: criticalFail ? 0 : scoreWithoutFail,
    scoreWithoutFail,
    earned: halves / 2,
    possible: possibleHalves / 2,
    criticalFail,
    band: bandOf(scoreWithoutFail, criticalFail),
  };
}

/** True when a comment holds a phone-number-like run of 10 or more digits (spaces, dots and dashes allowed between them). */
export function containsPhoneNumber(text: string): boolean {
  return /\+?\d(?:[\s.-]?\d){9,}/.test(text);
}

/**
 * Hides any phone-number-like run of 10 or more digits in free text, keeping the last 4 ("call ******3210"), for
 * text an agent or a Team Lead reads that a person typed (the agent's own call note). Shorter numbers are left alone.
 */
export function maskPhonesInText(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null;
  return text.replace(/\+?\d(?:[\s.-]?\d){9,}/g, (run) => `******${run.replace(/\D/g, '').slice(-4)}`);
}
