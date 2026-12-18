import { LIVE_VACANCY_STATUSES, WAITING_FOR_CHECK_VACANCY_STATUSES, WAITING_FOR_OWNER_VACANCY_STATUSES, liveVacancyCount } from './live-vacancy-count';
import { UNCONFIRMED_VACANCY_STATUSES } from './vacancy-confirmation.service';
import { VACANCY_PENDING_TL_CHECK } from './vacancy-tl-check';
import { CLOSABLE_VACANCY_STATUSES } from './vacancy.service';

/** 18 Dec 2026 (owner): a displayed vacancy count takes open and waiting vacancies, never filled or closed. */
describe('liveVacancyCount', () => {
  it('uses the same statuses as the vacancy rules', () => {
    expect([...WAITING_FOR_OWNER_VACANCY_STATUSES]).toEqual([...UNCONFIRMED_VACANCY_STATUSES]);
    expect([...WAITING_FOR_CHECK_VACANCY_STATUSES]).toEqual([VACANCY_PENDING_TL_CHECK]);
    // A live vacancy is one that can still be closed.
    expect([...LIVE_VACANCY_STATUSES].sort()).toEqual([...CLOSABLE_VACANCY_STATUSES].sort());
  });

  it('counts vacancies and positions, and how many wait', () => {
    const count = liveVacancyCount([
      { status: 'open', headcount: 3 },
      { status: 'draft', headcount: 2 },
      { status: 'awaiting_confirmation', headcount: 1 },
      { status: 'pending_tl_check', headcount: 6 },
      { status: 'filled', headcount: 4 },
      { status: 'cancelled', headcount: 1 },
    ]);
    expect(count).toEqual({ count: 4, positions: 12, open: 1, waitingForOwner: 2, waitingForCheck: 1 });
    expect(liveVacancyCount([])).toEqual({ count: 0, positions: 0, open: 0, waitingForOwner: 0, waitingForCheck: 0 });
  });
});
