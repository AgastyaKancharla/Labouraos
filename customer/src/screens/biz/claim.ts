import type { StaffClaim } from '@/api/v3b';
import type { MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import type { TrackStep } from '../bp/kit';

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/**
 * How far a claim got, from the server's `claim.state` (docs §22): reported, checking, accepted,
 * replacing, replaced, rejected, ended, refund_due, refunded. An unknown word stays at "reported".
 */
export type ClaimProgress = 'reported' | 'replacing' | 'replaced' | 'refused' | 'ended' | 'refund_due' | 'refunded';
export function claimProgress(state: string): ClaimProgress {
  switch (state) {
    case 'accepted':
    case 'replacing':
      return 'replacing';
    case 'replaced':
      return 'replaced';
    case 'rejected':
      return 'refused';
    case 'ended':
      return 'ended';
    case 'refund_due':
      return 'refund_due';
    case 'refunded':
      return 'refunded';
    default:
      return 'reported';
  }
}

/**
 * The "after you report" tracker: reported → we check with the worker (decision by) → we find a
 * replacement (by) → the new person joins. Dates are the claim's own; without a claim, a plain
 * explanation of the steps.
 */
export function claimSteps(t: T, claim: StaffClaim | null, name: string): TrackStep[] {
  const p = claim ? claimProgress(claim.state) : null;
  const at = (iso: string | null) => (iso ? formatDayIst(iso) : null);
  const step = (n: number): TrackStep['state'] => {
    const reached = p === null ? 0 : p === 'reported' ? 1 : p === 'refused' || p === 'ended' ? 2 : p === 'replacing' ? 2 : p === 'refund_due' ? 2 : p === 'refunded' ? 3 : 4;
    return n <= reached ? 'done' : n === reached + 1 && p !== null && p !== 'refused' && p !== 'ended' && p !== 'refunded' ? 'current' : 'todo';
  };
  return [
    { key: 'reported', label: t('bp.claim.reported'), sub: claim?.reportedAt ? at(claim.reportedAt) : t('bp.claim.reportedSub'), state: step(1) },
    {
      key: 'check',
      label: t('bp.claim.check', { name }),
      sub: claim?.decisionDueAt && step(2) !== 'done' ? t('bp.claim.decisionBy', { day: at(claim.decisionDueAt)! }) : t('bp.claim.checkSub'),
      state: step(2),
    },
    {
      key: 'replace',
      label:
        p === 'refused' ? t('bp.claim.rejected') : p === 'ended' ? t('bp.claim.ended') : p === 'refund_due' ? t('bp.claim.refundDue') : p === 'refunded' ? t('bp.claim.refunded') : t('bp.claim.replace'),
      sub: claim?.replacementDueAt && step(3) !== 'done' ? t('bp.claim.replaceBy', { day: at(claim.replacementDueAt)! }) : t('bp.claim.replaceSub'),
      state: step(3),
    },
    { key: 'joins', label: t('bp.claim.joins'), sub: t('bp.claim.joinsSub'), state: step(4) },
  ];
}
