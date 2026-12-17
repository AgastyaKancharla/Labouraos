import { useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { FieldShell } from './Field';

type NativeInput = Omit<InputHTMLAttributes<HTMLInputElement>, 'id' | 'onChange' | 'value'>;

export interface TextFieldProps extends NativeInput {
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  hint?: ReactNode;
  error?: ReactNode;
}

/** A plain text input (names, notes, UPI ids…). Never use it for dates, money or phone numbers. */
export function TextField({ label, value, onChange, hint, error, required, ...rest }: TextFieldProps) {
  return (
    <FieldShell label={label} hint={hint} error={error} required={required}>
      {({ inputId, describedBy, invalid }) => (
        <input
          id={inputId}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          required={required}
          {...rest}
        />
      )}
    </FieldShell>
  );
}

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

export interface SelectFieldProps<V extends string> extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'id' | 'onChange' | 'value'> {
  label: ReactNode;
  value: V | '';
  onChange: (value: V | '') => void;
  options: readonly SelectOption<V>[];
  /** Text of the empty first option; pass null to have no empty option. */
  placeholder?: string | null;
  hint?: ReactNode;
  error?: ReactNode;
  /** A "Type to search" box above the list. Default: on when the list is long (more than SEARCHABLE_FROM options). */
  searchable?: boolean;
}

/** Lists this long get a search box (owner, 17 Dec 2026: "wherever you select a location, let them type"). */
export const SEARCHABLE_FROM = 10;

/** Options whose label contains every typed word (any order, any case); the chosen one always stays. */
export function filterOptions<V extends string>(options: readonly SelectOption<V>[], query: string, keep: string): SelectOption<V>[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...options];
  return options.filter((o) => o.value === keep || words.every((w) => o.label.toLowerCase().includes(w)));
}

/** A dropdown. Use it for every fixed list (trades, areas, reasons) — no free text. */
export function SelectField<V extends string>({
  label,
  value,
  onChange,
  options,
  placeholder,
  hint,
  error,
  required,
  searchable,
  ...rest
}: SelectFieldProps<V>) {
  const t = useT();
  const [query, setQuery] = useState('');
  const withSearch = searchable ?? options.length > SEARCHABLE_FROM;
  const shown = withSearch ? filterOptions(options, query, value) : options;
  const typed = (text: string) => {
    setQuery(text);
    // One match left: pick it, so typing "kora" is enough for Koramangala.
    const matches = filterOptions(options, text, '').filter((o) => !o.disabled);
    if (text.trim() && matches.length === 1 && matches[0].value !== value) onChange(matches[0].value);
  };
  return (
    <FieldShell label={label} hint={hint} error={error} required={required}>
      {({ inputId, describedBy, invalid }) => (
        <>
          {withSearch && (
            <input
              type="search"
              className="lb-select-search"
              value={query}
              onChange={(e) => typed(e.target.value)}
              placeholder={t('form.select.search')}
              aria-label={t('form.select.search')}
              autoComplete="off"
              style={{ marginBottom: 6 }}
            />
          )}
          <select
            id={inputId}
            value={value}
            onChange={(e) => onChange(e.target.value as V | '')}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            required={required}
            {...rest}
          >
            {placeholder !== null && <option value="">{placeholder ?? t('form.select.placeholder')}</option>}
            {shown.map((o) => (
              <option key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </option>
            ))}
          </select>
          {withSearch && query.trim() && shown.length === 0 && <span className="sub">{t('form.select.noMatch')}</span>}
        </>
      )}
    </FieldShell>
  );
}
