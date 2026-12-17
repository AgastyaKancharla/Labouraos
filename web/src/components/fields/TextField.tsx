import { useId, useState, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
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
  /** The "Other" option's value: with `onOtherText`, typed text that matches nothing can be used as it is. */
  otherValue?: V;
  onOtherText?: (text: string) => void;
  /** The words on that choice, e.g. `+ Add trade “Welder”` (default `Use “Welder” (new)`). */
  otherLabel?: (text: string) => string;
}

/** Lists longer than this get a search box (owner, 18 Dec 2026: "wherever we are selecting something in the drop down, whole software, a search bar"). */
export const SEARCHABLE_FROM = 3;

/** Options whose label contains every typed word (any order, any case); the chosen one always stays. */
export function filterOptions<V extends string>(options: readonly SelectOption<V>[], query: string, keep: string): SelectOption<V>[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...options];
  const found = options.filter((o) => o.value === keep || words.every((w) => o.label.toLowerCase().includes(w)));
  // Owner, 17 Dec 2026: "type JA → Jayanagar first": names that start with the typed letters (or have a word that does)
  // come first, the rest after, each in list order.
  const rank = (label: string) => {
    const l = label.toLowerCase();
    if (l.startsWith(words[0]!)) return 0;
    if (l.split(/[\s,()/-]+/).some((part) => part.startsWith(words[0]!))) return 1;
    return 2;
  };
  return found.map((o, i) => ({ o, i, r: rank(o.label) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.o);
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
  otherValue,
  onOtherText,
  otherLabel,
  ...rest
}: SelectFieldProps<V>) {
  const t = useT();
  const withSearch = searchable ?? (options.length > SEARCHABLE_FROM || Boolean(onOtherText));
  return (
    <FieldShell label={label} hint={hint} error={error} required={required}>
      {({ inputId, describedBy, invalid }) => (
        <>
          {withSearch && (
            <SearchPopup
              options={options}
              onPick={(v) => onChange(v)}
              onOther={(otherValue !== undefined || otherLabel) && onOtherText ? onOtherText : undefined}
              otherLabel={otherLabel}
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
            {options.map((o) => (
              <option key={o.value} value={o.value} disabled={o.disabled}>
                {o.label}
              </option>
            ))}
          </select>
        </>
      )}
    </FieldShell>
  );
}

/** Most matches shown in the pop-up at once. */
const POPUP_MAX = 8;

/**
 * Owner, 17 Dec 2026: "once they type 1-2 letters, the areas will pop up" — a search box whose matches pop up right
 * under it; a click (or Enter on the highlighted one, ↑ ↓ to move) picks it. With `onOther`, text that matches nothing
 * can be used as it is ("Use … as a new one"), so a new trade never leaves the form stuck.
 */
export function SearchPopup<V extends string>({
  options,
  onPick,
  onOther,
  otherLabel,
}: {
  options: readonly SelectOption<V>[];
  onPick: (value: V) => void;
  onOther?: (text: string) => void;
  otherLabel?: (text: string) => string;
}) {
  const t = useT();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const text = query.trim();
  const matches = text ? filterOptions(options, text, '\u0000').filter((o) => !o.disabled).slice(0, POPUP_MAX) : [];
  const exact = matches.some((m) => m.label.toLowerCase() === text.toLowerCase());
  const items: { key: string; label: string; pick: () => void }[] = [
    ...matches.map((m) => ({ key: m.value, label: m.label, pick: () => onPick(m.value) })),
    ...(onOther && text && !exact ? [{ key: '__other__', label: otherLabel ? otherLabel(text) : t('form.select.useTyped', { text }), pick: () => onOther(text) }] : []),
  ];
  const choose = (i: number) => {
    const item = items[i];
    if (!item) return;
    item.pick();
    setQuery('');
    setOpen(false);
    setActive(0);
  };
  const shown = open && text.length > 0;
  return (
    <div className="lb-combo">
      <input
        type="search"
        role="combobox"
        className="lb-select-search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, Math.max(items.length - 1, 0)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            if (shown && items.length > 0) {
              e.preventDefault();
              choose(active);
            }
          } else if (e.key === 'Escape') {
            setOpen(false);
          }
        }}
        placeholder={t('form.select.search')}
        aria-label={t('form.select.search')}
        aria-autocomplete="list"
        aria-expanded={shown && items.length > 0}
        aria-controls={listId}
        aria-activedescendant={shown && items[active] ? `${listId}-${active}` : undefined}
        autoComplete="off"
      />
      {shown && items.length > 0 && (
        <ul id={listId} role="listbox" aria-label={t('form.select.matches')} className="lb-combo__list">
          {items.map((item, i) => (
            <li
              key={item.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'lb-combo__opt on' : 'lb-combo__opt'}
              // mousedown, not click: the box keeps focus, so the list is still there when the click lands.
              onMouseDown={(e) => {
                e.preventDefault();
                choose(i);
              }}
              onMouseEnter={() => setActive(i)}
            >
              {item.label}
            </li>
          ))}
        </ul>
      )}
      {shown && items.length === 0 && <span className="sub">{t('form.select.noMatch')}</span>}
    </div>
  );
}
