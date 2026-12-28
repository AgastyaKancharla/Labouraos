import type { ReactNode } from 'react';

/** done = green, waiting = yellow dashed, failed = red, todo / not needed = grey. */
export type StepTone = 'ok' | 'wt' | 'bad' | 'no';

export interface Step {
  key: string;
  title: string;
  text: ReactNode;
  tone: StepTone;
}

export function StepCell({ tone, title, children, testId }: { tone: StepTone; title: ReactNode; children?: ReactNode; testId?: string }) {
  return (
    <div className={`st ${tone}`} data-testid={testId}>
      <b>{title}</b>
      {children}
    </div>
  );
}

/** Seven numbered steps in one row (an interview on the job seeker page, a vacancy on the business page). */
export function StepRow({ steps, label }: { steps: Step[]; label: string }) {
  return (
    <ol className="itk" aria-label={label} style={{ listStyle: 'none', margin: 0, padding: 0 }}>
      {steps.map((s, i) => (
        <li key={s.key} style={{ display: 'grid' }}>
          <StepCell tone={s.tone} title={`${i + 1} · ${s.title}`} testId={`step-${s.key}`}>
            {s.text}
          </StepCell>
        </li>
      ))}
    </ol>
  );
}
