import { formatDateTimeIST, formatDayMonthIST, formatDateIST } from '../../../../lib/format/date';
import { formatINR } from '../../../../lib/format/money';

/** "it_field" → "It field". */
export const humanize = (code: string | null | undefined): string => {
  if (!code) return '';
  const s = code.replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
};

/** A person's own salary (asked, last): the figure without a rupee sign for a Manager, who sees no ₹ anywhere. */
export function pay(paise: number, manager: boolean): string {
  const text = formatINR(paise);
  return manager ? text.replace(/₹\s?/, '') : text;
}

/** Company prices inside the server's words ("₹99 link") read without any rupee for a Manager. */
export function forViewer(text: string, manager: boolean): string {
  if (!manager) return text;
  return text
    .replace(/₹\s?99\b( payment)?/g, 'first payment')
    .replace(/₹\s?499\b( payment)?/g, 'full payment')
    .replace(/₹\s?400\b( balance)?/g, 'balance')
    .replace(/₹\s?[\d,]+(\.\d+)?/g, 'amount');
}

/** A link's or a payment's name, with the price only when the server sent one. */
export const priced = (amountPaise: number | undefined, manager: boolean, words: string): string | null =>
  !manager && typeof amountPaise === 'number' ? `${formatINR(amountPaise)} ${words}` : null;

export const when = (iso: string | null | undefined): string => (iso ? formatDateTimeIST(iso) : '—');
export const dayMonth = (iso: string | null | undefined): string => (iso ? formatDayMonthIST(iso) : '—');
export const fullDate = (day: string | null | undefined): string => (day ? formatDateIST(day) : '—');
