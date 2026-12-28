import { Children, isValidElement, useEffect, useRef, useState, type ReactNode, type SelectHTMLAttributes } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { FILTER_SEARCHABLE_FROM, SearchPopup, type SelectOption } from './TextField';

const words = (node: ReactNode): string =>
  Children.toArray(node)
    .map((c) => (typeof c === 'string' || typeof c === 'number' ? String(c) : isValidElement<{ children?: ReactNode }>(c) ? words(c.props.children) : ''))
    .join('');

/** The `<option>`s written inside the dropdown, through fragments and groups. */
function optionsIn(node: ReactNode): SelectOption[] {
  return Children.toArray(node).flatMap((c) => {
    if (!isValidElement<{ children?: ReactNode; value?: string | number; disabled?: boolean }>(c)) return [];
    if (c.type !== 'option') return optionsIn(c.props.children);
    const label = words(c.props.children);
    return [{ value: String(c.props.value ?? label), label, disabled: c.props.disabled }];
  });
}

/**
 * Owner, 28 Dec 2026: "in all filters … I want scrolling and search option". Use it exactly like `<select>`: with more
 * than FILTER_SEARCHABLE_FROM options it shows one box you can type in, over a list that scrolls. The real `<select>` stays
 * (out of sight) and still gets the change, so `value` and `onChange` work as before. Short lists stay as they are.
 */
export function SearchSelect({ children, className, style, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  const t = useT();
  const select = useRef<HTMLSelectElement>(null);
  const options = optionsIn(children);
  const searchable = options.length > FILTER_SEARCHABLE_FROM;
  const [own, setOwn] = useState(String(rest.defaultValue ?? ''));
  const value = rest.value === undefined ? own : String(rest.value);
  const chosen = options.find((o) => o.value === value) ?? options[0];
  // The box's name: the dropdown's own, else the words of the label round it.
  const [labelled, setLabelled] = useState('');
  useEffect(() => {
    const label = select.current?.labels?.[0];
    if (!label) return;
    const copy = label.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('select, input, button, ul, .lb-combo').forEach((el) => el.remove());
    setLabelled(copy.textContent?.trim() ?? '');
  }, [searchable]);
  const name = rest['aria-label'] ?? labelled;
  const pick = (next: string) => {
    const el = select.current;
    if (!el || next === el.value) return;
    // Set it the browser's way and announce it, so the caller's onChange runs as for a picked <option>.
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(el, next);
    el.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const native = (
    <select
      {...rest}
      ref={select}
      // Inside a label the box's words would join the label's; name the dropdown by the label's own words.
      aria-label={name || undefined}
      className={searchable ? 'lb-native-hidden' : className}
      style={searchable ? undefined : style}
      tabIndex={searchable ? -1 : rest.tabIndex}
      onChange={(e) => {
        setOwn(e.target.value);
        rest.onChange?.(e);
      }}
    >
      {children}
    </select>
  );
  if (!searchable) return native;
  return (
    <>
      {native}
      <SearchPopup
          inline
          style={style}
          options={options}
          value={value}
          onPick={pick}
          selectedLabel={chosen?.label ?? ''}
          disabled={rest.disabled}
          inputClassName={className}
          size={Math.min(28, Math.max(10, ...options.map((o) => o.label.length)))}
          ariaLabel={name ? t('form.select.searchIn', { name }) : undefined}
        />
    </>
  );
}
