/**
 * How many vacancies a business has, for the screens that show the number (CEO, Manager and
 * Team Lead business lists and pages, the call agent's and field agent's business lists).
 *
 * 18 Dec 2026 (owner, live on app.laboura.in): "Open vacancies 0" was shown for businesses whose
 * agent had captured vacancies (Tumbledry BZ-00003, Art of brass, Ladies warehouse …). Those
 * vacancies were still waiting for the owner's yes (draft / awaiting_confirmation) or for the
 * vacancy check (pending_tl_check), and the count took only `open` ones.
 *
 * A displayed count now takes every live vacancy: open, plus the ones still waiting. Filled and
 * closed (cancelled) ones are not counted. This is for display only: matching, introductions and
 * interviews still take only `open` vacancies (UNCONFIRMED_VACANCY_STATUSES, vacancy-confirmation).
 */

/** Waiting for the owner's yes (the same list as UNCONFIRMED_VACANCY_STATUSES). */
export const WAITING_FOR_OWNER_VACANCY_STATUSES = ['draft', 'awaiting_confirmation'] as const;
/** Confirmed by the owner, waiting for the vacancy check (VACANCY_PENDING_TL_CHECK). */
export const WAITING_FOR_CHECK_VACANCY_STATUSES = ['pending_tl_check'] as const;
/** Every vacancy that still needs people: open plus the waiting ones (not filled, not closed). */
export const LIVE_VACANCY_STATUSES: string[] = ['open', ...WAITING_FOR_OWNER_VACANCY_STATUSES, ...WAITING_FOR_CHECK_VACANCY_STATUSES];

export interface LiveVacancyCount {
  /** Live vacancies: open + waiting. */
  count: number;
  /** Their openings (headcount), added up. */
  positions: number;
  /** Of them, open (matching). */
  open: number;
  /** Of them, waiting for the owner's yes (draft or awaiting_confirmation). */
  waitingForOwner: number;
  /** Of them, waiting for the vacancy check. */
  waitingForCheck: number;
}

export function liveVacancyCount(vacancies: ReadonlyArray<{ status: string; headcount: number }>): LiveVacancyCount {
  const live = vacancies.filter((v) => LIVE_VACANCY_STATUSES.includes(v.status));
  return {
    count: live.length,
    positions: live.reduce((sum, v) => sum + v.headcount, 0),
    open: live.filter((v) => v.status === 'open').length,
    waitingForOwner: live.filter((v) => (WAITING_FOR_OWNER_VACANCY_STATUSES as readonly string[]).includes(v.status)).length,
    waitingForCheck: live.filter((v) => (WAITING_FOR_CHECK_VACANCY_STATUSES as readonly string[]).includes(v.status)).length,
  };
}
