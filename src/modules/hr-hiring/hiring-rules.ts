/**
 * The fixed lists of the hiring pipeline (HR plan 1.1, 5.4). In code on purpose: they are rules, not settings.
 * Nothing here asks for religion, caste, marital status or health (plan 3.5).
 */
export const HIRING_ROLES = ['call_agent', 'field_agent', 'team_lead', 'manager', 'finance', 'hr'] as const;
export type HiringRole = (typeof HIRING_ROLES)[number];

export const CANDIDATE_SOURCES = ['walk_in', 'job_site', 'referral', 'agency', 'other'] as const;
export const OPENING_STATUSES = ['requested', 'approved', 'filled', 'closed'] as const;

/** Where a candidate stands. `rejected` and `withdrawn` end it; `joined` needs the staff record. */
export const CANDIDATE_STAGES = ['applied', 'screening', 'interview', 'selected', 'offer_sent', 'offer_accepted', 'joined', 'rejected', 'withdrawn'] as const;
export type CandidateStage = (typeof CANDIDATE_STAGES)[number];

/** The moves allowed from each stage (a person may be rejected or withdraw at any open stage). */
export const STAGE_MOVES: Record<CandidateStage, readonly CandidateStage[]> = {
  applied: ['screening', 'interview', 'rejected', 'withdrawn'],
  screening: ['interview', 'rejected', 'withdrawn'],
  interview: ['selected', 'rejected', 'withdrawn'],
  selected: ['offer_sent', 'rejected', 'withdrawn'],
  offer_sent: ['offer_accepted', 'rejected', 'withdrawn'],
  offer_accepted: ['joined', 'withdrawn'],
  joined: [],
  rejected: [],
  withdrawn: [],
};

/** A fixed list of reasons for turning someone down or for their leaving the process (no free text about a person). */
export const REASON_CATEGORIES = ['not_suitable_skills', 'not_suitable_communication', 'not_suitable_attitude', 'salary_expectation', 'distance_or_shift', 'no_show', 'took_another_job', 'documents_problem', 'role_filled', 'other'] as const;

export const INTERVIEW_KINDS = ['screen', 'voice', 'mock_call', 'field_roleplay', 'manager', 'ceo'] as const;
export const INTERVIEW_RESULTS = ['go', 'no_go', 'hold'] as const;

/**
 * Who may be chosen as the interviewer of a round. The kit says "Manager or CEO" for its last round, so the CEO is on the list
 * even though the CEO is not in the HR people list. The scheduling check and the interviewer picker both read this one list.
 */
export const INTERVIEWER_ROLES = ['ceo', 'manager', 'team_lead', 'hr', 'call_agent', 'field_agent'] as const;

/** The scorecard: each question is scored 1 to 5, keyed by question (same idea as the call quality form). */
export const SCORE_QUESTIONS = ['communication', 'role_understanding', 'attitude', 'reliability', 'problem_solving'] as const;

/** A rejected candidate's papers are removed this many months later (plan 5.6; the lawyer confirms the period). */
export const REJECTED_KEEP_MONTHS = 6;

/** The consent version shown to a candidate when HR records it (until a lawyer sets the text). */
export const CANDIDATE_CONSENT_VERSION = '1.0';
