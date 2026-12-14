import { useEffect, useState, type ReactNode } from 'react';
import { useT } from '../../i18n/I18nProvider';
import { groupIndian, paiseToRupeesInput, parseRupeesToPaise } from '../../lib/format/money';
import { FieldShell } from './Field';

/**
 * Money box: ₹ fixed in front, numbers only, Indian commas added while
 * typing (4,12,600), up to two paise digits. The value is integer paise —
 * the component never hands a float to the screen (AGENTS.md §2 rule 1).
 * Pass `period` + `onPeriodChange` for the separate per month / per day
 * choice the guide asks for on salaries.
 */
export type PayPeriod = 'month' | 'day';

export interface MoneyFieldProps {
  label: ReactNode;
  /** Integer paise, or null when empty. */
  value: number | null;
  onChange: (paise: number | null) => void;
  period?: PayPeriod;
  onPeriodChange?: (period: PayPeriod) => void;
  /** Smallest/largest allowed amount in paise (checked on blur). */
  minPaise?: number;
  maxPaise?: number;
  hint?: ReactNode;
  error?: ReactNode;
  required?: boolean;
  disabled?: boolean;
  /**
   * This amount can never be ₹0 or negative (e.g. a real money record such as
   * a bank credit or a bill — BUG-FIN-01). A typed "-" is never silently
   * turned into a positive number: it is refused with an inline message, and
   * ₹0 gets its own explanation instead of just a greyed-out button. Leave
   * unset for a field where 0 is a meaningful value (e.g. "no GST").
   */
  mustBePositive?: boolean;
}

/**
 * Re-formats what was typed: keeps digits and one dot, groups the rupees.
 * A leading "-" is dropped (the field never hands out a negative amount) —
 * unless `keepMinus` is set (BUG-FIN-01), when it is kept in the display so a
 * negative attempt stays visibly negative while the person keeps typing,
 * rather than quietly turning into a smaller positive amount key by key.
 */
export function formatMoneyTyping(raw: string, options: { keepMinus?: boolean } = {}): string {
  const negative = !!options.keepMinus && /^\s*-/.test(raw);
  const cleaned = raw.replace(/[^\d.]/g, '');
  const [whole, ...rest] = cleaned.split('.');
  const rupees = whole.replace(/^0+(?=\d)/, '');
  const grouped = rupees ? groupIndian(rupees) : rest.length ? '0' : '';
  const body = rest.length === 0 ? grouped : `${grouped}.${rest.join('').slice(0, 2)}`;
  return negative ? `-${body}` : body;
}

export function MoneyField({
  label,
  value,
  onChange,
  period,
  onPeriodChange,
  minPaise,
  maxPaise,
  hint,
  error,
  required,
  disabled,
  mustBePositive,
}: MoneyFieldProps) {
  const t = useT();
  const [text, setText] = useState(() => (value === null ? '' : paiseToRupeesInput(value)));
  const [touched, setTouched] = useState(false);

  // Follow outside changes (e.g. a draft loaded later) without fighting typing.
  useEffect(() => {
    const current = parseRupeesToPaise(text);
    if (value !== current) setText(value === null ? '' : paiseToRupeesInput(value));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the value prop
  }, [value]);

  const parsed = text === '' ? null : parseRupeesToPaise(text);
  const outOfRange =
    parsed !== null && ((minPaise !== undefined && parsed < minPaise) || (maxPaise !== undefined && parsed > maxPaise));
  const showInvalid = touched && ((text !== '' && parsed === null) || outOfRange);
  // BUG-FIN-01: a "-" the person typed stays visible in the box (kept there
  // by formatMoneyTyping) instead of quietly vanishing into a positive
  // amount, so this is shown the moment it is typed, not only on blur — a
  // silently-disabled button with no explanation is exactly what was reported.
  const showNegative = !!mustBePositive && text.startsWith('-');
  const showZero = !!mustBePositive && !showNegative && parsed === 0;
  const fieldError = showNegative
    ? t('form.money.negative')
    : showZero
      ? t('form.money.zero')
      : showInvalid
        ? t('form.money.invalid')
        : undefined;

  return (
    <FieldShell label={label} hint={hint} error={error ?? fieldError} required={required}>
      {({ inputId, describedBy, invalid }) => (
        <div className="inrow">
          <div className="lb-prefixed">
            <span className="lb-prefixed__prefix" aria-hidden="true">
              ₹
            </span>
            <input
              id={inputId}
              type="text"
              inputMode="decimal"
              autoComplete="off"
              value={text}
              onChange={(e) => {
                const next = formatMoneyTyping(e.target.value, { keepMinus: mustBePositive });
                setText(next);
                // A leading "-" is never parsed into a (positive) amount and handed to the caller.
                onChange(next === '' || next.startsWith('-') ? null : parseRupeesToPaise(next));
              }}
              onBlur={() => setTouched(true)}
              aria-describedby={describedBy}
              aria-invalid={invalid || undefined}
              required={required}
              disabled={disabled}
            />
          </div>
          {period && onPeriodChange && (
            <select
              className="lb-money-period"
              value={period}
              onChange={(e) => onPeriodChange(e.target.value as PayPeriod)}
              aria-label={t('form.money.period')}
              disabled={disabled}
            >
              <option value="month">{t('form.money.perMonth')}</option>
              <option value="day">{t('form.money.perDay')}</option>
            </select>
          )}
        </div>
      )}
    </FieldShell>
  );
}
