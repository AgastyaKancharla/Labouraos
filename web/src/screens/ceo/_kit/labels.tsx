import { StatusPill, type StatusTone } from '../../../components/Badge';

/** Status words and pills shared by the CEO screens. */
export const SEEKER_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  lead: { label: 'Registered, not paid', tone: 'muted' },
  consented: { label: 'Consent given', tone: 'muted' },
  pending_activation: { label: 'Paid — confirming', tone: 'warn' },
  // Rev 211 (25 Nov): paid, the ID check has not passed — not active, the 30 days have not started.
  paid_waiting_id: { label: 'Paid, waiting for ID', tone: 'warn' },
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
  lead: { label: 'Lead · visit needed', tone: 'muted' },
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

export const VACANCY_STATUS: Record<string, { label: string; tone: StatusTone }> = {
  open: { label: 'Matching', tone: 'info' },
  filled: { label: 'Filled', tone: 'good' },
  cancelled: { label: 'Closed', tone: 'muted' },
  draft: { label: 'Draft', tone: 'muted' },
  awaiting_confirmation: { label: 'Waiting for owner OTP', tone: 'warn' },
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
  activation: '₹499 registration',
  reactivation: '₹499 re-registration',
  placement_fee: 'Placement fee',
  first_hire_fee: '₹499 first hire (business)',
  guarantee_upgrade: 'Guarantee added (business)',
  bypass_charge: 'No-bypass charge',
  refund: 'Refund',
  duplicate_refund: 'Duplicate payment refund',
  referral_payout: 'Referral payout',
  joining_reward: 'Joining reward',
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
