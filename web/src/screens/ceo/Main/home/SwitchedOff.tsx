import { useNow } from '../../../../lib/useNow';
import { periodFor, type Period } from '../../../../lib/period';

/** The grey line under the table: who has no row because their login is switched off (owner, 28 Dec 2026). */
export function SwitchedOff({ names, period, testId }: { names?: string[]; period: Period; testId: string }) {
  const today = periodFor('today', useNow(60_000));
  if (!names?.length) return null;
  const when = period.from === today.from && period.to === today.to ? 'today' : 'in these days';
  return (
    <span className="h-sub" data-testid={testId}>
      Switched off: {names.join(', ')} — their work {when} is in Total
    </span>
  );
}
