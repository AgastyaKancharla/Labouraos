import { formatTimeIST } from '../../../lib/format/date';
import '../../call-agent/_registration/registration.css';

/** One button's progress, as GET …/pay-links answers it (absent on an older server). */
export interface LinkProgress {
  sentAt: string | null;
  openedAt: string | null;
  lastSeenAt?: string | null;
  done: boolean;
  here: boolean;
}

export type DotState = 'done' | 'half' | 'empty';

/** Sent · Opened · last step. A later step proves the earlier ones; half = the page was open in the last 2 minutes and the step is not done. */
export function dotStates(p: LinkProgress): [DotState, DotState, DotState] {
  const opened = p.done || Boolean(p.openedAt);
  return [opened || p.sentAt ? 'done' : 'empty', opened ? 'done' : 'empty', p.done ? 'done' : p.here ? 'half' : 'empty'];
}

const WORDS: Record<DotState, string> = { done: 'done', half: 'on this step now', empty: 'not yet' };

/** Owner, 28 Dec 2026: the three dots under every link button in the call agent console. */
export function LinkDots({ progress, last, title, testId }: { progress: LinkProgress; last: 'Consent' | 'Signed' | 'Paid'; title?: string; testId: string }) {
  const states = dotStates(progress);
  const times = [progress.sentAt, progress.openedAt, null];
  return (
    <ul className="reg-linkdots" data-testid={testId} aria-label={title}>
      {title && <li className="sub">{title}</li>}
      {['Sent', 'Opened', last].map((label, i) => (
        <li key={label} data-state={states[i]}>
          <span className={`reg-linkdot ${states[i]}`} aria-hidden="true">
            {states[i] === 'done' ? '✓' : ''}
          </span>
          {label}
          {states[i] === 'done' && times[i] ? ` ${formatTimeIST(times[i]!)}` : ''}
          <span className="sr-only"> — {WORDS[states[i]!]}</span>
        </li>
      ))}
    </ul>
  );
}
