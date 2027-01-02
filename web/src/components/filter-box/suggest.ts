/** One choice of a filter. `above`/`upto` (whole rupees) let a typed amount find its salary band. */
export interface FilterOption {
  value: string;
  label: string;
  count?: number;
  /** A small heading above this choice in the panel. */
  group?: string;
  above?: number;
  upto?: number;
}

/** The salary bands of the job seeker list (job-seeker-list.rules.ts SALARY_FILTERS), a month, in rupees. */
export const SALARY_BANDS: FilterOption[] = [
  { value: 'upto_15000', label: 'Up to 15,000', upto: 15000 },
  { value: '15000_25000', label: '15,000 – 25,000', above: 15000, upto: 25000 },
  { value: '25000_40000', label: '25,000 – 40,000', above: 25000, upto: 40000 },
  { value: 'above_40000', label: 'Above 40,000', above: 40000 },
];
export const DAILY_PAY = 'daily';
export const PAY_NOT_SAVED = 'none';

/** The bands a pay range touches. A daily rate is its own choice: it is not a month's pay. */
export function salaryBandsOf(minPaise: number | null, maxPaise: number | null, period: string | null): string[] {
  const low = minPaise ?? maxPaise;
  const high = maxPaise ?? minPaise;
  if (low === null || high === null) return [PAY_NOT_SAVED];
  if (period === 'daily') return [DAILY_PAY];
  return SALARY_BANDS.filter((b) => low / 100 <= (b.upto ?? Infinity) && high / 100 > (b.above ?? -1)).map((b) => b.value);
}

/** The bands, plus "paid by the day" and "not saved" only when someone is there. */
export function salaryChoices(bands: readonly string[][]): FilterOption[] {
  const count = (v: string) => bands.filter((b) => b.includes(v)).length;
  const extra = [{ value: DAILY_PAY, label: 'Paid by the day' }, { value: PAY_NOT_SAVED, label: 'Salary not saved' }].filter((o) => count(o.value) > 0);
  return [...SALARY_BANDS, ...extra].map((o) => ({ ...o, count: count(o.value) }));
}

export interface FilterGroup {
  key: string;
  label: string;
  /** Other words people type for this filter ("speaks" for Language). */
  words?: string;
  options: FilterOption[];
  value: string[];
  onChange: (next: string[]) => void;
  /** Only one choice at a time. */
  single?: boolean;
  /** One choice is always on, so it cannot be taken off and is not shown as a chip. */
  required?: boolean;
}

export interface Suggestion {
  group: FilterGroup;
  option: FilterOption;
}

const plain = (s: string) => s.toLowerCase().replace(/[₹,]/g, '').replace(/\s+/g, ' ').trim();

/** "20000", "₹20,000" and "20k" are 20000; anything else (a phone number too) is not an amount. */
export function amountIn(text: string): number | null {
  const m = /^(\d{1,3})\s?k$|^(\d{4,6})$/.exec(plain(text));
  if (!m) return null;
  return m[1] ? Number(m[1]) * 1000 : Number(m[2]);
}

/**
 * The filter choices that match what was typed. Every word must be found in the choice or in its filter's name:
 * "cook" finds the trade, "salary" lists the salary bands, "language hindi" finds Hindi. Best match first.
 */
export function suggest(groups: readonly FilterGroup[], text: string, limit = 12): Suggestion[] {
  const typed = plain(text);
  if (typed.length < 2) return [];
  const words = typed.split(' ');
  const amount = amountIn(text);
  const found: (Suggestion & { rank: number })[] = [];
  for (const group of groups) {
    const name = plain(`${group.label} ${group.words ?? ''}`);
    for (const option of group.options) {
      const label = plain(option.label);
      const banded = option.above !== undefined || option.upto !== undefined;
      const inBand = amount !== null && banded && amount > (option.above ?? -1) && amount <= (option.upto ?? Infinity);
      // An amount picks its one band, not every band whose words hold that number.
      if (!inBand && ((amount !== null && banded) || !words.every((w) => label.includes(w) || name.includes(w)))) continue;
      const rank = inBand || label === typed ? 0 : label.startsWith(typed) ? 1 : label.includes(typed) ? 2 : 3;
      found.push({ group, option, rank });
    }
  }
  return found
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map(({ group, option }) => ({ group, option }));
}

/** The filter's next value when a choice is tapped. */
export function toggled(group: FilterGroup, value: string): string[] {
  const on = group.value.includes(value);
  if (group.required) return [value];
  if (group.single) return on ? [] : [value];
  return on ? group.value.filter((v) => v !== value) : [...group.value, value];
}
