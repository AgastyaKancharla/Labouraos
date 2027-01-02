import { StatusPill, type StatusTone } from '../../../components/Badge';

/** Status words and pills shared by the CEO screens. */
export const SEEKER_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  lead: { label: 'Registered, not paid', tone: 'muted' },
  consented: { label: 'Agreed to terms', tone: 'muted' },
  pending_activation: { label: 'Paid — confirming', tone: 'warn' },
  // Rev 211 (25 Nov): paid, the ID check has not passed — not active, the 30 days have not started.
  paid_waiting_id: { label: 'Paid, ID not checked', tone: 'warn' },
  active: { label: 'Active', tone: 'info' },
  paused: { label: 'Paused', tone: 'warn' },
  deactivated: { label: 'Deactivated', tone: 'danger' },
  placed: { label: 'Placed', tone: 'good' },
  closed: { label: 'Closed', tone: 'muted' },
  refunded: { label: 'Refunded · can pay again', tone: 'muted' },
};
/** CEO check 5 Dec 2026: "Refunded" only once Finance has paid it; until then "Refund approved · being paid". */
export function seekerStatusOf(status: string, refundBeingPaid?: boolean): { label: string; tone: StatusTone } {
  if (status === 'refunded' && refundBeingPaid) return { label: 'Refund approved · being paid', tone: 'warn' };
  return SEEKER_STATUS[status] ?? { label: status, tone: 'muted' };
}

export function guaranteePill(daysLeft: number | null) {
  if (daysLeft === null) return <span className="ceo-sub">—</span>;
  if (daysLeft < 0) return <StatusPill tone="danger">Ran out {Math.abs(daysLeft)} d ago</StatusPill>;
  const tone: StatusTone = daysLeft <= 5 ? 'crit' : daysLeft <= 15 ? 'warn' : 'good';
  return <StatusPill tone={tone}>{daysLeft === 1 ? '1 day left' : `${daysLeft} days left`}</StatusPill>;
}


export const BUSINESS_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  lead: { label: 'Saved by phone · agreement not signed', tone: 'muted' },
  pending_visit: { label: 'Visit needed', tone: 'warn' },
  pending_tl_check: { label: 'Team Lead check', tone: 'warn' },
  verified: { label: 'Verified', tone: 'good' },
  rejected: { label: 'Rejected', tone: 'danger' },
  paused: { label: 'Paused', tone: 'danger' },
};

/**
 * Owner decision 5 Dec 2026: "Team Lead check" says whose check it waits for when the server
 * sends it ("Waiting for the CEO's check" for a business onboarded by a CEO or owner account).
 */
export function businessStatusLabel(status: string, checkWaitingFor?: string | null): string {
  if (status === 'pending_tl_check' && checkWaitingFor) return checkWaitingFor;
  return BUSINESS_STATUS[status]?.label ?? status.replace(/_/g, ' ');
}

/**
 * 18 Dec 2026 (owner): the server's stage of a business (src/modules/business/business-stage.ts),
 * e.g. "Visited · waiting for owner to sign" in place of "Lead · visit needed" once a field agent
 * has been there. Its tone here; an answer without a stage (older server) falls back to the status.
 */
export interface BusinessStage {
  code: string;
  label: string;
}
const BUSINESS_STAGE_TONE: Record<string, StatusTone> = {
  paused: 'danger',
  rejected: 'danger',
  verified: 'good',
  check: 'warn',
  visited_waiting_sign: 'info',
  visit_assigned: 'info',
  visit_needed: 'warn',
  lead_visit_needed: 'muted',
  signed_not_verified: 'info',
};
export function businessStageView(status: string, stage?: BusinessStage | null, checkWaitingFor?: string | null): { label: string; tone: StatusTone } {
  if (stage) return { label: stage.label, tone: BUSINESS_STAGE_TONE[stage.code] ?? 'muted' };
  return { label: status in BUSINESS_STATUS ? businessStatusLabel(status, checkWaitingFor) : status.replace(/_/g, ' '), tone: BUSINESS_STATUS[status]?.tone ?? 'muted' };
}

/** 18 Dec 2026 (owner): a business's live vacancies (open + waiting), from the server (live-vacancy-count.ts). */
export interface LiveVacancies {
  count: number;
  positions: number;
  open: number;
  waitingForOwner: number;
  waitingForCheck: number;
}
/** "2" or "2 · 3 people needed". */
export function vacancyCountText(v: LiveVacancies): string {
  return v.positions > v.count ? `${v.count} · ${v.positions} people needed` : String(v.count);
}
/** "1 waiting for owner · 1 waiting for a check", or null when every one is open. */
export function vacancyWaitingText(v: LiveVacancies): string | null {
  const parts = [v.waitingForOwner ? `${v.waitingForOwner} waiting for owner` : null, v.waitingForCheck ? `${v.waitingForCheck} waiting for a check` : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export const VACANCY_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  open: { label: 'To fill now', tone: 'info' },
  filled: { label: 'Filled', tone: 'good' },
  cancelled: { label: 'Closed', tone: 'muted' },
  draft: { label: 'Draft', tone: 'muted' },
  awaiting_confirmation: { label: 'Waiting for the owner', tone: 'warn' },
  // 25 Nov (rev 211, B4): unusual salary or more than 5 openings — the Team Lead checks it first.
  pending_tl_check: { label: 'Team Lead check', tone: 'warn' },
};

export const PLACEMENT_STAGE: Record<string, { label: string; tone: StatusTone }> = {
  awaiting_payment: { label: 'Waiting for fee', tone: 'warn' },
  paid_not_joined: { label: 'Paid, not joined', tone: 'info' },
  working: { label: 'Working', tone: 'good' },
  replacement: { label: 'Replacement search', tone: 'crit' },
  cleared: { label: 'Cleared 60 days', tone: 'good' },
  refunded: { label: 'Refunded', tone: 'danger' },
  guarantee_ended: { label: 'Guarantee ended', tone: 'muted' },
  replaced: { label: 'Replaced', tone: 'muted' },
  cancelled: { label: 'Cancelled', tone: 'muted' },
};

export const PAYMENT_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  pending: { label: 'Owed · waiting for approval', tone: 'warn' },
  approved: { label: 'Approved · ready to pay', tone: 'info' },
  processing: { label: 'Processing', tone: 'info' },
  succeeded: { label: 'Paid', tone: 'good' },
  completed: { label: 'Paid', tone: 'good' },
  failed: { label: 'Failed', tone: 'danger' },
  rejected: { label: 'Rejected', tone: 'muted' },
  reversed: { label: 'Reversed', tone: 'muted' },
  refunded: { label: 'Refunded', tone: 'muted' },
};

export const PAYMENT_TYPE: Record<string, string> = {
  activation: 'Registration (Rs 99 now + Rs 400 later)',
  reactivation: 'Re-registration (Rs 99 now + Rs 400 later)',
  activation_balance: 'Registration balance (Rs 400)',
  placement_fee: 'Placement fee',
  first_hire_fee: '₹499 first hire (business)',
  guarantee_upgrade: 'Guarantee added (business)',
  bypass_charge: 'No-bypass charge',
  refund: 'Refund',
  duplicate_refund: 'Duplicate payment refund',
  referral_payout: 'Referral payout',
};

/** How money came in (Payment.method), as the books' "Paid by" says it: a ₹499 recorded outside the app keeps its own way. */
export function paidByLabel(method: string | null | undefined): string {
  switch (method) {
    case 'gateway_card':
      return 'Card';
    case 'cash':
      return 'Cash';
    case 'bank_transfer':
      return 'Bank transfer';
    case 'other':
      return 'Outside the app';
    default:
      return 'UPI';
  }
}
