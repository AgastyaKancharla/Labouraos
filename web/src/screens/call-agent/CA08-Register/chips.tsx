import { useId, type ReactNode } from 'react';

type Option = { value: string; label: string };

/** Tap-chips that pick one (owner, 28 Dec 2026: in place of drop-downs). */
export function OneOf({ label, value, options, onChange, required, error, hint }: {
  label: string;
  value: string;
  options: readonly Option[];
  onChange: (value: string) => void;
  required?: boolean;
  error?: ReactNode;
  hint?: ReactNode;
}) {
  const name = useId();
  return (
    <div className="fld" role="radiogroup" aria-label={label}>
      <span className="reg-label">
        {label}
        {required && <span className="req"> *</span>}
      </span>
      <div className="chk reg-tap">
        {options.map((o) => (
          <label key={o.value} className={value === o.value ? 'on' : ''}>
            <input type="radio" name={name} checked={value === o.value} onChange={() => onChange(o.value)} /> {o.label}
          </label>
        ))}
      </div>
      {hint && <span className="sub">{hint}</span>}
      {error && <span className="vno" role="alert">{error}</span>}
    </div>
  );
}

export function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className={on ? 'on' : ''}>
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} /> {label}
    </label>
  );
}
