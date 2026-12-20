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
  /** Other words that find this option when typed (owner, 20 Dec 2026: "cleaner" finds Housekeeping). Not shown. */
  keywords?: string;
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
  /**
   * What was typed for "Other" (owner, 18 Dec 2026: a new trade like "Wall painter" was kept, but the box went empty
   * and looked as if nothing was taken). Shown in the box while the value is `otherValue`.
   */
  otherText?: string;
  /** The words on that choice, e.g. `+ Add trade “Welder”` (default `Use “Welder” (new)`). */
  otherLabel?: (text: string) => string;
}

/**
 * Lists longer than this can be typed into (owner, 18 Dec 2026: "whenever it is more than 5 … only then I want it to be
 * search bar"). Shorter lists stay a plain dropdown.
 */
export const SEARCHABLE_FROM = 5;

/** Options whose label contains every typed word (any order, any case); the chosen one always stays. */
export function filterOptions<V extends string>(options: readonly SelectOption<V>[], query: string, keep: string): SelectOption<V>[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...options];
  const text = (o: SelectOption<V>) => `${o.label} ${o.keywords ?? ''}`.toLowerCase();
  const found = options.filter((o) => o.value === keep || words.every((w) => text(o).includes(w)));
  // Owner, 17 Dec 2026: "type JA → Jayanagar first": names that start with the typed letters (or have a word that does)
  // come first, the rest after, each in list order.
  const rank = (o: SelectOption<V>) => {
    const l = o.label.toLowerCase();
    if (l.startsWith(words[0]!)) return 0;
    if (l.split(/[\s,()/-]+/).some((part) => part.startsWith(words[0]!))) return 1;
    // Found only by one of its other names: after the names that match.
    if (o.keywords && o.keywords.toLowerCase().split(/[\s,()/-]+/).some((part) => part.startsWith(words[0]!))) return 2;
    return 3;
  };
  return found.map((o, i) => ({ o, i, r: rank(o) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.o);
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
  otherText,
  otherLabel,
  ...rest
}: SelectFieldProps<V>) {
  const t = useT();
  const withSearch = searchable ?? (options.length > SEARCHABLE_FROM || Boolean(onOtherText));
  const selected = options.find((o) => o.value === value);
  return (
    <FieldShell label={label} hint={hint} error={error} required={required}>
      {({ inputId, describedBy, invalid }) => (
        <>
          {/*
            Owner, 18 Dec 2026: "drop down is there, I clicked on it … there only I should be able to type". A long list
            is ONE box: click it, the list drops down, type to narrow it. The native select stays (hidden from sight) for
            keyboards, screen readers and the form itself.
          */}
          {withSearch && (
            <SearchPopup
              options={options}
              onPick={(v) => onChange(v)}
              onOther={(otherValue !== undefined || otherLabel) && onOtherText ? onOtherText : undefined}
              otherLabel={otherLabel}
              selectedLabel={
                otherValue !== undefined && value === otherValue ? otherText?.trim() || (selected?.label ?? '') : selected ? selected.label : ''
              }
              placeholder={placeholder ?? t('form.select.placeholder')}
              invalid={invalid}
            />
          )}
          <select
            id={inputId}
            value={value}
            onChange={(e) => onChange(e.target.value as V | '')}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            required={required}
            className={withSearch ? 'lb-native-hidden' : undefined}
            tabIndex={withSearch ? -1 : undefined}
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

/** Most options shown in the drop-down list at once (it scrolls). */
const POPUP_MAX = 200;

/**
 * Owner, 17–18 Dec 2026: one box. Click it and the whole list drops down under it; type and the list narrows as you type
 * ("type JA → Jayanagar first"); a click (or Enter on the highlighted one, ↑ ↓ to move) picks it. When nothing matches it
 * says so, and with `onOther` it offers to add what was typed ("+ Add area “JP Nagar 8th Phase”").
 */
export function SearchPopup<V extends string>({
  options,
  onPick,
  onOther,
  otherLabel,
  selectedLabel = '',
  placeholder,
  invalid,
  ariaLabel,
}: {
  options: readonly SelectOption<V>[];
  onPick: (value: V) => void;
  /** The field's own name for screen readers (Area, Trade…); else "Type to search…". */
  ariaLabel?: string;
  onOther?: (text: string) => void;
  otherLabel?: (text: string) => string;
  /** What the box shows when it is not being typed in (the chosen option). */
  selectedLabel?: string;
  placeholder?: string;
  invalid?: boolean;
}) {
  const t = useT();
  const listId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const text = query.trim();
  const usable = options.filter((o) => !o.disabled);
  const matches = (text ? filterOptions(usable, text, '\u0000') : usable).slice(0, POPUP_MAX);
  const typed = text.toLowerCase();
  // An option's other names, comma-separated ("cleaner, office cleaner, sweeper").
  const otherNames = (m: SelectOption<V>) => (m.keywords ?? '').toLowerCase().split(',').map((k) => k.trim()).filter(Boolean);
  // One of an option's other names typed in full counts as exact (owner, 20 Dec 2026: typing "cleaner" must not offer
  // "+ Add trade cleaner" when Housekeeping is the same work).
  const exact = matches.some((m) => m.label.toLowerCase() === typed || otherNames(m).includes(typed));
  // Found only by another name: say which, "Housekeeping (cleaner)".
  const firstWord = typed.split(/\s+/)[0] ?? '';
  const shown = (m: SelectOption<V>) => {
    if (!typed || !m.keywords || m.label.toLowerCase().includes(firstWord)) return m.label;
    const names = otherNames(m);
    const hit = names.find((k) => k.includes(typed)) ?? names.find((k) => k.split(/\s+/).some((w) => w.startsWith(firstWord)));
    return hit ? `${m.label} (${hit})` : m.label;
  };
  const items: { key: string; label: string; pick: () => void; add?: boolean }[] = [
    ...matches.map((m) => ({ key: m.value, label: shown(m), pick: () => onPick(m.value) })),
    ...(onOther && text && !exact ? [{ key: '__other__', label: otherLabel ? otherLabel(text) : t('form.select.useTyped', { text }), pick: () => onOther(text), add: true }] : []),
  ];
  const close = () => {
    setOpen(false);
    setQuery('');
    setActive(0);
  };
  const choose = (i: number) => {
    const item = items[i];
    if (!item) return;
    item.pick();
    close();
  };
  const nothing = open && text.length > 0 && matches.length === 0;
  return (
    <div className="lb-combo">
      <input
        type="text"
        role="combobox"
        className="lb-select-search"
        // Not typing: the box shows the chosen one. Typing: what was typed.
        value={open ? query : selectedLabel}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onBlur={close}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            setActive((a) => Math.min(a + 1, Math.max(items.length - 1, 0)));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter') {
            if (open && items.length > 0) {
              e.preventDefault();
              choose(active);
            }
          } else if (e.key === 'Escape') {
            close();
          }
        }}
        placeholder={open && selectedLabel ? selectedLabel : placeholder ?? t('form.select.search')}
        aria-label={ariaLabel ?? t('form.select.search')}
        aria-autocomplete="list"
        aria-expanded={open && items.length > 0}
        aria-controls={listId}
        aria-activedescendant={open && items[active] ? `${listId}-${active}` : undefined}
        aria-invalid={invalid || undefined}
        autoComplete="off"
      />
      <span className="lb-combo__chevron" aria-hidden="true">▾</span>
      {open && (items.length > 0 || nothing) && (
        <ul id={listId} role="listbox" aria-label={t('form.select.matches')} className="lb-combo__list">
          {nothing && (
            <li className="lb-combo__none" role="presentation" data-testid="combo-no-match">
              {t('form.select.noMatchFor', { text })}
            </li>
          )}
          {items.map((item, i) => (
            <li
              key={item.key}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              className={`${i === active ? 'lb-combo__opt on' : 'lb-combo__opt'}${item.add ? ' lb-combo__add' : ''}`}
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
    </div>
  );
}
