import { SEEDED_PRICING_POLICY } from '../../../test-support/seeded-pricing';
import { homeFees } from '../vacancies/home-fees';
import { homeInterviews, InterviewsInput, PaidSeekerIn } from './interviews.rules';

const NOW = new Date('2026-12-28T06:30:00.000Z');
const at = (day: string) => new Date(`${day}T10:00:00+05:30`);
const range = { from: new Date('2026-12-27T18:30:00.000Z'), lastDay: new Date('2026-12-27T18:30:00.000Z'), to: new Date('2026-12-28T18:30:00.000Z') };
const fees = homeFees({ activationFeePaise: 1000, firstPaymentPaise: SEEDED_PRICING_POLICY.firstPaymentPaise, firstHireFeePaise: 1000, placementFeePercent: 15 });
const seeker = (id: string, started: string, over: Partial<PaidSeekerIn> = {}): PaidSeekerIn => ({
  id, code: id, name: id, trade: 'Cook', area: 'Jayanagar', paidAt: at(started), clockStartedAt: at(started), paidPaise: 100, vacancies: [], interviews: 0,
  steps: { offered: false, saidYes: false, went: false, selected: false, joined: false }, ...over,
});
const input = (over: Partial<InterviewsInput> = {}): InterviewsInput => ({
  interviews: [], next7Days: 0, offeredWaiting: 0, selected: [], notSelected: 0, placements: [], paidSeekers: [], businessClocks: [],
  guaranteeDays: 30, businessDays: 15, replacementWindowDays: 60, openVacancies: 0, ...over,
});

describe('CEO Home section 5 rules', () => {
  it('the interviews box adds up and leaves offers out', () => {
    const rows = [
      ['completed', null], ['no_show', null], ['completed', 'candidate_no_show'], ['confirmed', null], ['rescheduled', null], ['cancelled', null], ['offered', null], ['declined', null],
    ].map(([status, result]) => ({ status: status!, result, slotStartsAt: at('2026-12-28') }));
    const { interviews } = homeInterviews(input({ interviews: rows }), range, fees, NOW);
    expect(interviews).toMatchObject({ count: 6, went: 1, noShow: 2, noResult: 1, movedOrCancelled: 2 });
  });

  it('selected and joined follow the chosen days', () => {
    const out = homeInterviews(input({
      selected: [{ feePaid: true, balanceDue: false }, { feePaid: false, balanceDue: true }],
      notSelected: 3,
      placements: [
        { status: 'active', joiningDate: null, joinedDate: at('2026-12-28'), dropoutReportedAt: null, inSearch: false },
        { status: 'confirmed', joiningDate: at('2026-12-20'), joinedDate: null, dropoutReportedAt: null, inSearch: false },
        { status: 'dropped_out', joiningDate: null, joinedDate: at('2026-12-01'), dropoutReportedAt: at('2026-12-28'), inSearch: true },
      ],
    }), { ...range, from: at('2026-12-01') }, fees, NOW);
    expect(out.selected).toEqual({ count: 2, feePaid: 1, feeNotPaid: 1, balanceDue: 1, notSelected: 3 });
    expect(out.joined).toEqual({ count: 2, notJoined: 1, leftEarly: 1, replacing: 1, workingInside60: 1 });
  });

  it('lists paid seekers soonest first and says where the steps stop', () => {
    const vacancy = { code: 'VC-1', title: 'Cook', businessName: 'Shop', city: 'Bengaluru', outside: false, state: 'not_confirmed' as const };
    const out = homeInterviews(input({
      paidSeekers: [seeker('b', '2026-12-26'), seeker('a', '2026-12-21', { vacancies: [vacancy] })],
      businessClocks: [{ name: 'Jyothi bags', endsOn: '2027-01-02' }],
    }), range, fees, NOW);
    expect(out.seekers.map((s) => [s.id, s.day, s.daysLeft, s.endsOn, s.next])).toEqual([
      ['a', 7, 23, '2027-01-20', 'confirm'], ['b', 2, 28, '2027-01-25', 'find_business'],
    ]);
    expect(out.waiting).toMatchObject({ count: 3, refundsDueToday: 0, businesses: { count: 1, firstName: 'Jyothi bags' } });
    expect(out.stop).toEqual({ kind: 'offered', noVacancyWork: 1, refundPaise: 100, refundFrom: '2027-01-25', refundTo: '2027-01-25' });
    expect(out.footer).toMatchObject({ count: 2, paidPaise: 200, withVacancy: 1, withNone: 1, endsFrom: '2027-01-20', endsTo: '2027-01-25' });
  });

  it('a selected seeker counts in the steps but is no longer waiting', () => {
    const done = { offered: true, saidYes: true, went: true, selected: true, joined: false };
    const out = homeInterviews(input({ paidSeekers: [seeker('a', '2026-12-21', { steps: done })] }), range, fees, NOW);
    expect(out.steps).toEqual({ paid: 1, offered: 1, saidYes: 1, went: 1, selected: 1, joined: 0 });
    expect(out.seekers).toEqual([]);
    expect(out.stop?.kind).toBe('joined');
  });
});
