import { BUSINESS_LINES, filterBusinesses, filterSeekers, section1, SECTION1_BOXES, SEEKER_LINES, type BusinessRow, type SeekerRow } from './section1';

/** Section 1 of the CEO Home (owner, locked 27 Dec 2026): every number is the length of its list, and each tile's lines add up. */
const at = new Date('2031-01-01T00:00:00Z');
const seeker = (state: SeekerRow['state'], i: number, over: Partial<SeekerRow> = {}): SeekerRow => ({ id: `s${i}`, code: `JS-${i}`, name: null, phone: null, at, state, paidFirst: false, paidRest: false, paidFull: false, ...over });
const business = (vacancy: BusinessRow['vacancy'], i: number, over: Partial<BusinessRow> = {}): BusinessRow => ({ id: `b${i}`, code: `BZ-${i}`, name: null, phone: null, at, paid: false, vacancy, signed: false, joined: false, ...over });

describe('section 1 counting', () => {
  const seekers = [
    ...[...Array(12).keys()].map((i) => seeker('paid', i, i < 10 ? { paidFirst: true, paidRest: i < 3 } : { paidFull: true })),
    ...[...Array(172).fill('consent'), ...Array(60).fill('payment'), ...Array(6).fill('banned')].map((s, i) => seeker(s as SeekerRow['state'], 100 + i)),
  ];
  const businesses = [
    business('confirmed', 1, { paid: true, signed: true, joined: true }),
    business('none', 2, { paid: true, signed: true }),
    business('confirmed', 3, { signed: true, joined: true }),
    business('confirmed', 4),
    business('not_confirmed', 5),
    business('none', 6),
  ];
  const s = section1(seekers, businesses, [{ headcount: 2 }, { headcount: 5 }]);

  it('job seekers: paid + consent + payment + banned = registered, and the fee parts are inside paid', () => {
    expect(s.jobSeekers).toEqual({ registered: 250, paid: 12, paid99: 10, paid400: 3, paid499: 2, consentNotDone: 172, paymentNotPaid: 60, banned: 6 });
    expect((['paid', 'consent', 'payment', 'banned'] as const).reduce((n, line) => n + filterSeekers(seekers, line).length, 0)).toBe(250);
    expect(SEEKER_LINES.map((line) => filterSeekers(seekers, line).length)).toEqual([12, 10, 3, 2, 172, 60, 6]);
  });

  it('businesses: the fee split and the vacancy split each add up to registered', () => {
    const b = s.businesses;
    expect(b).toEqual({ registered: 6, paid: 2, notPaid: 4, confirmed: 3, notConfirmed: 1, noVacancy: 2, workerJoined: 2, agreementSigned: 3, openVacancies: 2, peopleNeeded: 7 });
    expect(b.paid + b.notPaid).toBe(b.registered);
    expect(b.confirmed + b.notConfirmed + b.noVacancy).toBe(b.registered);
    expect(BUSINESS_LINES.map((line) => filterBusinesses(businesses, line).length)).toEqual([b.paid, b.notPaid, b.confirmed, b.notConfirmed, b.noVacancy, b.workerJoined, b.agreementSigned]);
  });

  it('names the lists', () => {
    expect(Object.keys(SECTION1_BOXES)).toEqual(['job_seekers', 'businesses', 'open_vacancies', 'calls_made', 'rings']);
  });
});
