import { useId, type ReactNode } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import './bizForm.css';

/** One question answered by tapping a chip (a radio group, so it keeps a name for screen readers). */
export function ChipChoice({
  label,
  required,
  value,
  onChange,
  options,
  error,
}: {
  label: ReactNode;
  required?: boolean;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  error?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="fld" role="radiogroup" aria-labelledby={id} aria-invalid={error ? true : undefined} data-missing={error ? 'true' : undefined}>
      <span className="reg-label" id={id}>
        {label}
        {required && <span className="req"> *</span>}
      </span>
      <div className="chk">
        {options.map((o) => (
          <label key={o.value} className={value === o.value ? 'on' : ''}>
            <input type="radio" name={id} value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} /> {o.label}
          </label>
        ))}
      </div>
      {error && (
        <span className="vno" role="alert">
          {error}
        </span>
      )}
    </div>
  );
}

export interface FormStep {
  id: string;
  label: string;
  done: boolean;
  /** Save was pressed and something in this section is missing or wrong. */
  bad: boolean;
}

export const stepDomId = (id: string) => `biz-step-${id}`;

/** The list on the right: each section ticks as it is completed; tapping a step scrolls to it. */
export function StepsList({ steps }: { steps: FormStep[] }) {
  const t = useT();
  const bad = steps.filter((s) => s.bad);
  return (
    <nav className="bizform__rail" aria-label={t('bizForm.steps')} data-testid="biz-steps">
      <strong className="reg-label">{t('bizForm.steps')}</strong>
      <ol>
        {steps.map((s, i) => (
          <li key={s.id} className={s.bad ? 'bad' : s.done ? 'ok' : ''} data-testid={`step-${s.id}`}>
            <button type="button" onClick={() => document.getElementById(stepDomId(s.id))?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })}>
              <span className="d" aria-hidden="true">
                {s.done && !s.bad ? '✓' : i + 1}
              </span>
              {s.label}
              {(s.done || s.bad) && <span className="sr-only"> — {t(s.bad ? 'bizForm.stepNeeded' : 'bizForm.stepDone')}</span>}
            </button>
          </li>
        ))}
      </ol>
      {bad.length > 0 && <span className="vno">{t('bizForm.stillNeeded', { list: bad.map((s) => s.label).join(', ') })}</span>}
    </nav>
  );
}
