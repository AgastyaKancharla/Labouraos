/** Test data for the desk and its outcome box, in the shapes of GET /matches/desk/*. */
import type { BusinessDesk, BusinessRow, CallQuestions, CloseToRefund, DeskPerson, DeskSummary, PersonFit, SideBySide, WorkPeople, WorkRow, WorkVacancyInfo } from './types';

export const NOW = new Date('2026-12-28T06:30:00Z'); // 12:00 PM IST

export const foodCart: WorkVacancyInfo = {
  id: 'v26', code: 'VC-00026', business: { id: 'b32', code: 'BZ-00032', name: 'The Food Cart' }, area: 'BTM Layout', openings: 2,
  salaryMinPaise: 1_200_000, salaryMaxPaise: 1_600_000, salaryPeriod: 'month', signed: false, paid499: false, planKey: null, confirmed: false, fit: 3, fullMatches: 1,
};
export const royal: WorkVacancyInfo = {
  id: 'v6', code: 'VC-00006', business: { id: 'b12', code: 'BZ-00012', name: 'Royal classic' }, area: 'Chikkaballapura', openings: 1,
  salaryMinPaise: 1_500_000, salaryMaxPaise: 1_800_000, salaryPeriod: 'month', signed: true, paid499: true, planKey: null, confirmed: true, fit: 1, fullMatches: 0,
};

const fit = (v: WorkVacancyInfo, over: Partial<PersonFit>): PersonFit => ({
  vacancyId: v.id, vacancyCode: v.code, tradeKey: 'cook', trade: 'Cook', business: v.business, area: v.area,
  salaryMinPaise: v.salaryMinPaise, salaryMaxPaise: v.salaryMaxPaise, salaryPeriod: 'month', confirmed: v.confirmed,
  label: 'full', related: false, distanceKm: 3, withinTravel: true, kmOverLimit: 0, payGapPaise: 0, ...over,
});
export const fits: PersonFit[] = [
  fit(foodCart, { distanceKm: 3.7, withinTravel: false, kmOverLimit: 0.7, payGapPaise: 200_000, label: 'close' }),
  fit(royal, { distanceKm: 68, withinTravel: false, kmOverLimit: 65, label: 'weak' }),
];

export const person = (over: Partial<DeskPerson> = {}): DeskPerson => ({
  id: 'js79', code: 'JS-00079', name: 'NASEEMA', area: 'Bommanahalli', travelKm: 3, minSalaryPaise: 1_700_000, maxSalaryPaise: 1_800_000, salaryPeriod: 'month',
  registeredBy: 'Sathya C', registeredAt: '2026-12-20T05:00:00Z', status: 'active', paid99: false, hits: null,
  call: { state: 'never_called', tries: 0, lastAt: null, by: null, calledToday: false, callBackAt: null },
  interview: null, best: 'close', bestKm: 3.7, fits, answers: [], ...over,
});

export const cooks: WorkPeople = { tradeKey: 'cook', trade: 'Cook', vacancies: [foodCart, royal], people: [person()] };
export const workRows: WorkRow[] = [{ tradeKey: 'cook', trade: 'Cook', businesses: 2, vacancies: 2, peopleNeeded: 3, filled: 0, peopleWhoFit: 1, paid99: 0, saidYes: 0, toCall: 1, withHit: 0 }];

export const businessRows: BusinessRow[] = [
  { id: 'b32', code: 'BZ-00032', name: 'The Food Cart', area: 'BTM Layout', vacancies: [{ id: 'v26', trade: 'Cook', tradeKey: 'cook', openings: 2 }], peopleNeeded: 2, waitingForOwner: 0, signed: false, paid499: false, planKey: null, notConfirmed: 1 },
];
export const foodCartDesk: BusinessDesk = {
  business: { id: 'b32', code: 'BZ-00032', name: 'The Food Cart', area: 'BTM Layout', ownerName: null, signed: false, paid499: false, planKey: null },
  vacancies: [{
    id: 'v26', code: 'VC-00026', trade: 'Cook', tradeKey: 'cook', roleTitle: null, openings: 2, salaryMinPaise: 1_200_000, salaryMaxPaise: 1_600_000, salaryPeriod: 'month', confirmed: false,
    counts: { fit: 3, toCall: 3, saidYes: 0, ownerYes: 0, booked: 0, went: 0, result: 0, paid: 0, joined: 0 }, waitingForOwner: [], bothSaidYes: [],
  }],
};

export const summary: DeskSummary = {
  seekers: { called: 4, pickedUp: 3, saidYes: 2, saidYesJobs: 3, saidNo: 1, callBack: 0, ownerSaidYes: 0, booked: 0, went: 0, didNotGo: 0, selected: 0, joined: 0 },
  owners: { toCall: 2, called: 0, pickedUp: 0, saidYes: 0, saidNo: 0, topNoReason: null, booked: 0, selected: 0, paid: 0 },
  closeToRefund: {
    businesses: { count: 1, withoutOpenVacancy: 0, soonest: [{ id: 'b9', code: 'BZ-00009', name: 'Jyothi bags', paidAt: '2026-12-18T05:00:00Z', daysLeft: 5, openVacancies: 1, work: [{ trade: 'Tailor', headcount: 2, confirmed: true }] }] },
    jobSeekers: { count: 0, fewestDaysLeft: null, withVacancy: 0, withoutVacancy: 0 },
  },
  openWork: { vacancies: 2, businesses: 2, peopleNeeded: 3, filled: 0, peopleWhoFit: 1, toCall: 1, vacanciesWithNobody: 0, businessesNotSigned: 1, businessesNotPaid499: 1, vacanciesNotConfirmed: 1, peopleNotPaid99: 1, peopleWithHit: 0 },
};
const refund: CloseToRefund = { businesses: summary.closeToRefund.businesses.soonest, jobSeekers: [] };

export const callQuestions: CallQuestions = { matchCall: true, subjectId: 'js79', fits, waiting: [] };

/** Every open job and everyone who fits one. */
export const sideBySide: SideBySide = {
  jobs: [{ ...royal, trade: 'Cook', tradeKey: 'cook' }, { ...foodCart, trade: 'Cook', tradeKey: 'cook' }],
  people: cooks.people,
};

export const deskRoutes = {
  'GET /matches/desk/side-by-side': sideBySide,
  'GET /matches/desk/summary': summary,
  'GET /matches/desk/by-work': { rows: workRows },
  'GET /matches/desk/by-work/cook/people': cooks,
  'GET /matches/desk/by-business': { rows: businessRows },
  'GET /matches/desk/by-business/b32': foodCartDesk,
  'GET /matches/desk/close-to-refund': refund,
  'GET /matches/desk/interviews': { tab: 'today', rows: [] },
};
