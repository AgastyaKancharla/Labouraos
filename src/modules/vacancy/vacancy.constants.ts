export const VACANCY_EXTRAS = [
  'overtime',
  'incentives',
  'food',
  'accommodation',
  'transport',
  'uniform',
  'pf_esi',
  // Owner, 28 Dec 2026: "there are many things": asked on both sides of the Laboura app.
  'health_insurance',
  'yearly_bonus',
  'paid_leave',
  'salary_advance',
] as const;

export type VacancyExtra = (typeof VACANCY_EXTRAS)[number];

/** What a job seeker asks for besides the pay, from the same list. Null: not a list of ours. */
export function wantedExtrasFrom(value: unknown): VacancyExtra[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.some((x) => !(VACANCY_EXTRAS as readonly unknown[]).includes(x))) return null;
  return Array.from(new Set(value as VacancyExtra[]));
}
