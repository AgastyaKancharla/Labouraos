import {
  blockerOf, BusinessShape, businessStuck, cardButton, moneyCounts, nowLine, promise499, stepTile, tabOf, vacancyTile, VacancyFact,
  workTable,
} from './business.rules';

const vacancy = (status: string, headcount = 1, total = 0, paid = 0, trade = 'Cook'): VacancyFact => ({
  id: `${trade}-${status}-${headcount}`, code: 'VC', trade, roleTitle: null, headcount, status, salaryMinPaise: null, salaryMaxPaise: null,
  salaryPeriod: null, createdAt: new Date('2026-12-01T00:00:00Z'), confirmedAt: null, confirmationMethod: null, pool: { total, paid }, accessBlocker: null,
});
const shop = (o: Partial<BusinessShape> = {}): BusinessShape => ({
  signed: true, plan: 'starter', link499: 'not_asked', paid499: false, suspended: false, paused: false, vacancies: [], interviewsBooked: 0,
  selected: 0, joined: 0, percentFeeReceived: false, ...o,
});

describe('Businesses list rules', () => {
  const rows = [
    shop({ signed: false }),
    shop({ signed: false, vacancies: [vacancy('draft', 2)] }),
    shop(),
    shop({ link499: 'link_sent', vacancies: [vacancy('open', 3)] }),
    shop({ link499: 'paid', paid499: true, vacancies: [vacancy('open', 1, 4, 1), vacancy('awaiting_confirmation', 2)] }),
    shop({ plan: 'full_at_selection', link499: 'at_selection', vacancies: [vacancy('open', 2), vacancy('pending_tl_check'), vacancy('filled')] }),
    shop({ suspended: true, vacancies: [vacancy('open')] }),
  ];
  const sum = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);

  it('every tile\'s parts add up to its total', () => {
    const steps = stepTile(rows);
    expect(sum(steps.stuck)).toBe(steps.total);
    const money = moneyCounts(rows);
    const { total: a, ...first } = money.firstHire499;
    const { total: b, ...percent } = money.firstHirePercent;
    expect(sum(first)).toBe(a);
    expect(sum(percent)).toBe(b);
    expect(a + b).toBe(rows.length);
    const tile = vacancyTile(rows);
    expect(sum(tile.byState)).toBe(tile.total);
    expect(sum(tile.peopleByState)).toBe(tile.people);
    expect(tile).toMatchObject({ total: 7, people: 12, byState: { ready: 3, agreement_not_signed: 1, owner_not_confirmed: 1, waiting_check: 1, on_hold: 1 } });
  });

  it('counts each business once at the point it is stuck', () => {
    expect(rows.map(businessStuck)).toEqual([
      'unsigned_no_vacancy', 'unsigned_has_vacancy', 'signed_link_not_sent', 'signed_link_not_paid', 'paid', 'signed_pays_at_selection', 'signed_link_not_sent',
    ]);
    expect(rows.map(tabOf)).toEqual(['needs', 'needs', 'waiting', 'waiting', 'waiting', 'on_track', 'needs']);
  });

  it('says what is happening and offers one button', () => {
    expect(nowLine(rows[3]).code).toBe('link499_not_paid');
    expect(cardButton(rows[3])).toBe('resend_499');
    expect(nowLine(rows[4]).code).toBe('book_interviews');
    expect(nowLine(rows[0]).code).toBe('agreement_not_signed');
    expect(blockerOf(rows[4])).toBe('nothing');
    expect(blockerOf(rows[3])).toBe('no_job_seekers');
  });

  it('counts the 15 days by IST calendar day', () => {
    const input = { paidAt: new Date('2026-12-01T20:00:00Z'), days: 15, turnDowns: 0, turnDownLimit: 3, anySelection: false, recordedByHand: false, refund: 'none' as const };
    // Paid 01:30 IST on 2 Dec, so the money goes back on 17 Dec.
    const early = promise499({ ...input, now: new Date('2026-12-08T06:00:00Z') });
    expect(early).toMatchObject({ state: 'running', day: 6, daysLeft: 9, deadline: '2026-12-17' });
    expect(promise499({ ...input, now: new Date('2026-12-20T06:00:00Z') }).state).toBe('refund_due');
    expect(promise499({ ...input, now: new Date('2026-12-08T06:00:00Z'), anySelection: true }).state).toBe('selected');
    expect(promise499({ ...input, now: new Date('2026-12-08T06:00:00Z'), turnDowns: 3 }).state).toBe('kept_turned_down');
  });

  it('adds up the work wanted, most people first', () => {
    const table = workTable([shop({ vacancies: [vacancy('open', 1, 0, 0, 'Helper'), vacancy('open', 2, 5, 0, 'Cook')] }), shop({ vacancies: [vacancy('draft', 2, 5, 0, 'Cook')] })], (t) => t);
    expect(table.map((r) => [r.trade, r.vacancies, r.people, r.hint])).toEqual([['Cook', 2, 4, 'ask_to_pay'], ['Helper', 1, 1, 'find_job_seekers']]);
    // Two spellings on one line: the line carries both, so tapping it finds every business it counted.
    const mixed = workTable([shop({ vacancies: [vacancy('open', 1, 0, 0, 'Cook')] }), shop({ vacancies: [vacancy('open', 1, 0, 0, 'cook')] })], (t) => t.toLowerCase());
    expect(mixed.map((r) => [r.trade, r.names])).toEqual([['Cook', ['Cook', 'cook']]]);
  });
});
