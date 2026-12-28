import { RECEIVED_PAYMENT_STATUSES } from '../../growth/growth.constants';
import { SEEDED_PRICING_POLICY } from '../../../test-support/seeded-pricing';
import { homeFees } from './home-fees';
import { BusinessIn, coverPeople, firstHireOf, Fit, homeVacancies, PaymentIn, Rules, VacancyIn } from './vacancies.rules';

const NOW = new Date('2026-12-28T06:30:00.000Z'); // 12:00 noon IST, 28 Dec
const at = (day: string) => new Date(`${day}T10:00:00+05:30`);
const rules: Rules = { refundDays: 15, turnDownLimit: 2, firstHirePaise: 1000, receivedStatuses: RECEIVED_PAYMENT_STATUSES };
const fees = homeFees({ activationFeePaise: 1000, firstPaymentPaise: SEEDED_PRICING_POLICY.firstPaymentPaise, firstHireFeePaise: 1000, placementFeePercent: 15 });

const pay = (over: Partial<PaymentIn> = {}): PaymentIn => ({
  status: 'succeeded', amount: 1000, method: 'upi_direct', confirmedBy: 'finance_manual', createdAt: at('2026-12-22'), paidAt: at('2026-12-22'), confirmedAt: at('2026-12-22'), ...over,
});
const biz = (id: string, over: Partial<BusinessIn> = {}): BusinessIn => ({
  id, code: id, name: `Shop ${id}`, city: 'Bengaluru', locality: null, agentName: null, firstHirePlan: null, firstHirePaidAt: null,
  firstHirePaidOutside: false, firstHireFeePaise: null, signed: false, payments: [], refunded: false, creditedHires: 0, anySelection: false, turnDowns: 0, ...over,
});
const vac = (id: string, businessId: string, over: Partial<VacancyIn> = {}): VacancyIn => ({
  id, code: id, businessId, title: 'Waiter', status: 'open', headcount: 1, placed: 0, salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: 'monthly',
  createdAt: at('2026-12-23'), addedBy: null, pool: { sameWork: 0, paid: 0 }, counts: { interviews: 0, selected: 0, joined: 0 }, ...over,
});

describe('CEO Home section 4 rules', () => {
  const businesses = [
    biz('paid', { signed: true, firstHirePaidAt: at('2026-12-22'), payments: [pay()] }),
    biz('paidUnsigned', { firstHirePaidAt: at('2026-12-23'), payments: [pay()] }),
    biz('link', { firstHirePlan: 'guarantee', payments: [pay({ status: 'pending', paidAt: null, confirmedAt: null })] }),
    biz('signed', { signed: true }),
    biz('bare'),
    biz('empty', { city: 'Tumakuru' }),
  ];
  const vacancies = [
    vac('v1', 'paid', { headcount: 7, createdAt: at('2026-12-20'), pool: { sameWork: 4, paid: 0 } }),
    vac('v2', 'paid', { title: 'Cook', headcount: 3, pool: { sameWork: 2, paid: 1 } }),
    vac('v3', 'paidUnsigned'),
    vac('v4', 'link', { status: 'draft' }),
    vac('v5', 'signed', { status: 'draft' }),
    vac('v6', 'bare', { headcount: 2, placed: 2 }),
  ];
  const fits: Fit[] = [
    { seekerId: 'a', paid: true, vacancyId: 'v3' },
    { seekerId: 'b', paid: false, vacancyId: 'v1' },
    { seekerId: 'b', paid: false, vacancyId: 'v2' },
  ];
  const out = homeVacancies({ businesses, vacancies, fits, rules, fees }, NOW);
  const row = (id: string) => out.businesses.find((b) => b.id === id)!;

  it('orders paid, link sent, signed, then unsigned with and without a vacancy', () => {
    expect(out.businesses.map((b) => [b.id, b.group])).toEqual([
      ['paid', 'paid'], ['paidUnsigned', 'paid'], ['link', 'link'], ['signed', 'signed'], ['bare', 'unsigned_none'], ['empty', 'unsigned_none'],
    ]);
  });

  it('one payment pays for one person, on the oldest confirmed vacancy', () => {
    expect(row('paid').vacancies.map((v) => [v.id, v.paid, v.notPaid, v.keys.payment])).toEqual([['v1', 1, 6, 'partly'], ['v2', 0, 3, 'other_paid']]);
    expect(row('paid').firstHire.covers).toEqual([{ vacancyCode: 'v1', title: 'Waiter', paid: 1, of: 7 }]);
    expect(row('paid').next).toMatchObject({ kind: 'book_partly', title: 'Waiter', paid: 1, of: 7 });
    expect(coverPeople(3, [vac('x', 'b', { status: 'draft', createdAt: at('2026-12-01') }), vac('y', 'b', { headcount: 2 })])).toEqual(new Map([['y', 2], ['x', 1]]));
  });

  it('a vacancy is ready only when the agreement is signed and it is confirmed', () => {
    expect(row('paid').canSend).toBe('ready');
    expect(row('paidUnsigned')).toMatchObject({ canSend: 'stuck', stuckReason: 'agreement_not_signed' });
    expect(row('signed')).toMatchObject({ canSend: 'stuck', stuckReason: 'owner_not_confirmed' });
    expect(row('bare').canSend).toBe('no_vacancy'); // its only vacancy is full
  });

  it('the 15-day clock: IST days, gone for money recorded outside or after a selection, no refund after two turn-downs', () => {
    expect(row('paid').firstHire.clock).toEqual({ endsOn: '2027-01-06', days: 15, daysLeft: 9, goesBack: true });
    const outside = firstHireOf(biz('o', { firstHirePaidAt: at('2026-12-22'), firstHirePaidOutside: true }), rules, NOW);
    expect(outside).toMatchObject({ state: 'paid', enteredByHand: true, clock: null, coversPeople: 1 });
    expect(firstHireOf(biz('s', { firstHirePaidAt: at('2026-12-22'), anySelection: true }), rules, NOW).clock).toBeNull();
    expect(firstHireOf(biz('t', { firstHirePaidAt: at('2026-12-22'), turnDowns: 2 }), rules, NOW).clock).toMatchObject({ goesBack: false });
    expect(firstHireOf(biz('r', { firstHirePaidAt: at('2026-12-22'), refunded: true }), rules, NOW)).toMatchObject({ coversPeople: 0, clock: null });
    expect(row('link').firstHire.state).toBe('link_sent');
  });

  it('every check line adds up', () => {
    const { tiles, chips, footer, facets } = out;
    const people = 7 + 3 + 1 + 1 + 1;
    expect(tiles.vacancies).toMatchObject({ count: 5, people });
    expect(tiles.vacancies.byNeed.reduce((n, x) => n + x.count, 0)).toBe(5);
    expect(tiles.stuck.notSigned.count + tiles.stuck.notConfirmed.count).toBe(tiles.stuck.count);
    expect(tiles.ready.count + tiles.stuck.count).toBe(tiles.vacancies.count);
    expect(tiles.stuck.notSigned.paidNotSigned).toBe(1);
    expect(tiles.fit).toEqual({ people: 2, paid: 1, notPaid: 1, canBookNow: 0, paidOnStuck: 1 });
    expect(chips.paid + chips.linkSentNotPaid + chips.signedNotPaid + chips.notSignedHasVacancy + chips.notSignedNoVacancy).toBe(chips.businesses);
    expect(footer).toMatchObject({ businesses: 6, vacancies: 5, paidBusinesses: 2, paidPaise: 2000, paidPeople: 2, people, notPaidPeople: people - 2, refundFrom: '2027-01-06', refundTo: '2027-01-07' });
    expect(footer.ready + footer.stuck + footer.noVacancy).toBe(footer.businesses);
    const { all = 0, partly = 0, other_paid = 0, started = 0, none = 0 } = facets.payment as Record<string, number>;
    expect(all + partly + other_paid + started + none).toBe(5);
  });
});
