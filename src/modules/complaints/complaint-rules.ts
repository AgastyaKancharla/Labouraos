/**
 * The complaints process (docs/plans/audit-company-gaps-2026-12-09.md, "Complaints process proposal"), as plain
 * functions so the rules can be tested without a database.
 *
 * - Who handles it: by who complained and what about.
 * - How long: acknowledge in 24 hours; resolve in 7 days; a money question is decided in 48 hours;
 *   fraud, harassment and money taken in Laboura's name the same day.
 * - Escalation (read off the clock, nothing to sweep): 48 hours open → the Manager; 5 days open, or reopened twice → the CEO.
 */
export const COMPLAINANT_KINDS = ['job_seeker', 'business', 'partner', 'staff', 'other'] as const;
export type ComplainantKind = (typeof COMPLAINANT_KINDS)[number];

export const CHANNELS = ['call', 'whatsapp', 'app', 'field', 'letter', 'other'] as const;
export type Channel = (typeof CHANNELS)[number];

export const CATEGORY_LABEL: Record<string, string> = {
  refund: 'Refund',
  offer: 'Job offer',
  agent_behaviour: 'Agent behaviour',
  payment_not_showing: 'Payment not showing',
  candidate_quality: 'Candidate quality',
  replacement: 'Replacement',
  invoice: 'Invoice or fee',
  payout: 'Payout late or wrong',
  money_taken: "Money taken in Laboura's name",
  fraud: 'Fraud',
  harassment: 'Harassment or safety',
  privacy: 'Data or privacy',
  staff_grievance: 'Staff grievance',
  other: 'Something else',
};
export const CATEGORIES = Object.keys(CATEGORY_LABEL);

export type RoutedTo = 'team_lead' | 'finance' | 'ceo' | 'hr';
export const OPEN_STATUSES = ['new', 'in_progress', 'waiting_for_customer', 'reopened'] as const;
export const STATUS_LABEL: Record<string, string> = {
  new: 'New',
  in_progress: 'In progress',
  waiting_for_customer: 'Waiting for the customer',
  resolved: 'Resolved',
  reopened: 'Reopened',
  closed: 'Closed',
};

export const HOUR_MS = 3_600_000;
export const ACK_HOURS = 24;
export const RESOLVE_HOURS = 7 * 24;
export const MONEY_HOURS = 48;
export const SAME_DAY_HOURS = 12;
export const ESCALATE_MANAGER_HOURS = 48;
export const ESCALATE_CEO_HOURS = 5 * 24;
/** "Not solved" from the customer reopens a resolved or closed complaint for this long. */
export const REOPEN_DAYS = 7;
export const REOPENS_TO_CEO = 2;

const MONEY = new Set(['refund', 'payment_not_showing', 'invoice', 'payout']);
const SAME_DAY = new Set(['money_taken', 'fraud', 'harassment']);
const TO_CEO = new Set(['money_taken', 'fraud', 'harassment', 'privacy']);

/** Who handles it first. The staff member (owner) is picked by the service from the reporting line. */
export function routeComplaint(kind: ComplainantKind, category: string): RoutedTo {
  if (TO_CEO.has(category)) return 'ceo';
  if (kind === 'staff' || category === 'staff_grievance') return 'hr';
  if (kind === 'partner') return 'finance';
  if (kind === 'business' && MONEY.has(category)) return 'finance';
  return 'team_lead';
}

export function resolveWithinHours(category: string): number {
  if (SAME_DAY.has(category)) return SAME_DAY_HOURS;
  if (MONEY.has(category)) return MONEY_HOURS;
  return RESOLVE_HOURS;
}

export function ackWithinHours(category: string): number {
  return SAME_DAY.has(category) ? 4 : ACK_HOURS;
}

export function deadlines(category: string, now: Date): { ackDueAt: Date; dueAt: Date } {
  return {
    ackDueAt: new Date(now.getTime() + ackWithinHours(category) * HOUR_MS),
    dueAt: new Date(now.getTime() + resolveWithinHours(category) * HOUR_MS),
  };
}

export function isOpen(status: string): boolean {
  return (OPEN_STATUSES as readonly string[]).includes(status);
}

/** 0 = with the first handler, 1 = the Manager hears (48 h), 2 = the CEO hears (5 days, or reopened twice). Never for a closed one. */
export function escalationLevel(row: { status: string; createdAt: Date; reopenCount: number; lastReopenedAt?: Date | null }, now: Date): 0 | 1 | 2 {
  if (!isOpen(row.status)) return 0;
  if (row.reopenCount >= REOPENS_TO_CEO) return 2;
  const since = row.reopenCount > 0 && row.lastReopenedAt ? row.lastReopenedAt : row.createdAt;
  const hours = (now.getTime() - since.getTime()) / HOUR_MS;
  if (hours >= ESCALATE_CEO_HOURS) return 2;
  if (hours >= ESCALATE_MANAGER_HOURS) return 1;
  return 0;
}

export function isOverdue(row: { status: string; dueAt: Date }, now: Date): boolean {
  return isOpen(row.status) && now.getTime() > row.dueAt.getTime();
}

export function ackOverdue(row: { status: string; acknowledgedAt: Date | null; ackDueAt: Date }, now: Date): boolean {
  return isOpen(row.status) && !row.acknowledgedAt && now.getTime() > row.ackDueAt.getTime();
}

/** A resolved or closed complaint can be reopened for REOPEN_DAYS after it was resolved. */
export function canReopenNow(row: { status: string; resolvedAt: Date | null }, now: Date): boolean {
  if (row.status !== 'resolved' && row.status !== 'closed') return false;
  if (!row.resolvedAt) return false;
  return now.getTime() - row.resolvedAt.getTime() <= REOPEN_DAYS * 24 * HOUR_MS;
}
