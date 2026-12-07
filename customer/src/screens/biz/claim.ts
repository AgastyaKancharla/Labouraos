import type { StaffClaim } from '@/api/v3b';
import type { MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import type { TrackStep } from '../bp/kit';

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

/** How far a claim got, read loosely from the server's word (the server agent adds `claim`; unknown words stay at "reported"). */
export function claimProgress(state: string): 'reported' | 'replacing' | 'replaced' | 'refused' | 'refunded' {
  const s = state.toLowerCase();
  if (/(reject|refus|declin|not_covered)/.test(s)) return 'refused';
  if (/refund/.test(s)) return 'refunded';
  if (/(replaced|joined|done|completed)/.test(s)) return 'replaced';
  if (/(accept|approv|replac|search|finding)/.test(s)) return 'replacing';
  return 'reported';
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
    const reached = p === null ? 0 : p === 'reported' || p === 'refused' ? 1 : p === 'replacing' ? 2 : 4;
    return n <= reached ? 'done' : n === reached + 1 && p !== null && p !== 'refused' && p !== 'refunded' ? 'current' : 'todo';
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
      label: t('bp.claim.replace'),
      sub: claim?.replacementDueAt && step(3) !== 'done' ? t('bp.claim.replaceBy', { day: at(claim.replacementDueAt)! }) : t('bp.claim.replaceSub'),
      state: step(3),
    },
    { key: 'joins', label: t('bp.claim.joins'), sub: t('bp.claim.joinsSub'), state: step(4) },
  ];
}
