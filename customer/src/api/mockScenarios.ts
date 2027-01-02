import { onMockPayment } from '@/verify/mockSteps';
import type { PaymentSummary } from '@/verify/types';
import type { ApplicationRow, ApplyStatus, ComplaintView, MoneyBackView, OpenJob, PermissionName, StagedPermission } from './blue';
import type { CustomerApi } from './customerApi';
import { ApiError } from './errors';
import { mockCustomerApi } from './mock';
import { fileMockPersist } from './mockPersist';
import type { Interest, PeopleCount, SuitableJob, SuitablePerson } from './interest';
import type { Match, MeetingState, PlanOffer, PositionPlan } from './meetings';
import type { ShopCheck } from './shopCheck';
import type { BusinessHome, BusinessInterview, JobSeekerHome, Journey, JourneyEntry, PaymentsView, VacancySummary } from './types';
import type { HiringVacancy, StaffMember, VacancyView } from './v3b';

/**
 * Pretend days in the life of a person or a business, for the web preview only (EXPO_PUBLIC_API_MODE=mock in development:
 * src/api/index.ts loads this file only there, so a release build has none of it). Chosen with `?scenario=NAME` in the address or
 * EXPO_PUBLIC_MOCK_SCENARIO. Every new switch of the server is on. The people, shops and numbers are made up; amounts stand here
 * because this file plays the server. What is not answered here goes to the plain pretend server (mock.ts).
 */
export const SCENARIOS = {
  /** Signed up, nothing applied for, no permission to show the profile yet. */
  new: 'both',
  /** Applied once; it waits for the fee. */
  applied: 'job_seeker',
  /** Seeker: fee and ID done, two applications and one interview to pick a time for. Business: one position paid, interview to be fixed. */
  paid: 'both',
  /** An interview is fixed for tomorrow. */
  interview: 'both',
  job: 'job_seeker',
  moneyback: 'job_seeker',
  vacancies: 'business',
  applicants: 'business',
  staff: 'business',
} as const;
export type ScenarioName = keyof typeof SCENARIOS;

export function scenarioOf(search: string | undefined, env: string | undefined): ScenarioName | null {
  const name = /[?&]scenario=([a-z]+)/.exec(search ?? '')?.[1] ?? env;
  return name && Object.prototype.hasOwnProperty.call(SCENARIOS, name) ? (name as ScenarioName) : null;
}

const DAY = 86_400_000;
const IST = 330 * 60_000;
const fail = (status: number, code: string, body: Record<string, unknown> = {}) => new ApiError({ status, messages: ['Pretend server'], body: { code, ...body } });

export function withScenario(base: CustomerApi, name: ScenarioName, now: number = Date.now()): CustomerApi {
  /** A day from today, at this time in India. */
  const at = (days: number, hour: number, minute = 0): string => new Date(Math.floor((now + IST) / DAY) * DAY + days * DAY + (hour * 60 + minute) * 60_000 - IST).toISOString();
  const date = (days: number): string => new Date(now + IST + days * DAY).toISOString().slice(0, 10);
  const iso = (days: number) => at(days, 11);
  const answer = async <T>(make: () => T): Promise<T> => {
    await new Promise((done) => setTimeout(done, 150));
    return make();
  };
  const order: ScenarioName[] = ['new', 'applied', 'paid', 'interview', 'job', 'moneyback'];
  const bizOrder: ScenarioName[] = ['new', 'vacancies', 'applicants', 'paid', 'interview', 'staff'];
  const reached = (step: ScenarioName) => order.includes(name) && order.indexOf(name) >= order.indexOf(step);
  const biz = (step: ScenarioName) => bizOrder.includes(name) && bizOrder.indexOf(name) >= bizOrder.indexOf(step);

  // ---------------------------------------------------------------- permissions, photo, requests: both sides

  const WORDS: Record<PermissionName, { title: string; uses: string; why: string; moment: StagedPermission['moment']; free: boolean }> = {
    account: { title: 'Use my details to run my account', uses: 'Your name, mobile number, work and area.', why: 'Without this we cannot open your account.', moment: 'start', free: false },
    profile: { title: 'Show my profile', uses: 'Your first name, age, work and area. Never your phone number.', why: 'So that the other side can choose you.', moment: 'profile_ready', free: false },
    id_check: { title: 'Check my ID', uses: 'Your selfie and your ID card.', why: 'Businesses want to know that you are really you.', moment: 'before_payment', free: false },
    calls: { title: 'Record calls', uses: 'Calls that the app makes for you.', why: 'It helps when something goes wrong.', moment: 'first_call', free: true },
    offers: { title: 'Send me offers', uses: 'Your mobile number, on WhatsApp.', why: 'Only if you want to.', moment: 'settings', free: true },
  };
  const given = new Set<PermissionName>(name === 'new' ? ['account'] : reached('paid') ? ['account', 'profile', 'id_check'] : ['account', 'profile']);
  const answered = new Set<PermissionName>(given);
  const permissions = (kind: string | undefined) => ({
    canChange: true,
    permissions: (Object.keys(WORDS) as PermissionName[]).filter((p) => kind !== 'business' || p !== 'id_check').map((p): StagedPermission => {
      const { free, moment, ...text } = WORDS[p];
      return { permission: p, moment, freeChoice: free, ...text, language: 'en', textHash: `pretend-${p}`, given: given.has(p), givenAt: given.has(p) ? iso(-3) : null, answered: answered.has(p) };
    }),
  });
  let photo: string | null = null;
  let complaints: ComplaintView[] = name === 'new' ? [] : [{ id: 'c1', number: 'CMP-PRETEND-1', topic: 'interview', text: 'The shop was closed when I came.', state: 'answered', sentAt: iso(-4), checkingSince: iso(-3), answeredAt: iso(-2), answerBy: null, canAdd: true, canSaySolved: true, canSayNotSolved: true }];

  // ---------------------------------------------------------------- the job seeker

  let fee: 'due' | 'pending' | 'confirming' | 'paid' = reached('paid') ? 'paid' : 'due';
  let selfie = reached('paid');
  let idDone = reached('paid');
  let moneyBackState: MoneyBackView['state'] = name === 'moneyback' ? 'can_ask' : 'not_due';
  const card = (id: string, trade: string, area: string, km: number, pay: [number, number], more: Partial<OpenJob> = {}): OpenJob => ({
    id, trade, roleTitle: null, businessKind: 'Shop', area, distanceKm: km, salaryMinPaise: pay[0] * 100_000, salaryMaxPaise: pay[1] * 100_000, shift: 'day', workingHours: '9 AM to 6 PM', weeklyOff: 'Sunday', extras: [], interest: 'none',
    fits: true, notes: [], matchPercent: 90, experienceYears: 0, openings: 2, startDate: date(5), postedAt: iso(-2), category: null, mine: true, held: false, about: null, ...more,
  });
  const jobs: OpenJob[] = [
    card('j1', 'Delivery', 'Jayanagar', 1.2, [15, 18], { businessKind: 'Grocery', extras: ['bike'], matchPercent: 96 }),
    card('j2', 'Delivery', 'BTM Layout', 2.6, [16, 20], { businessKind: 'Pharmacy', extras: ['food'], matchPercent: 92 }),
    card('j3', 'Delivery', 'JP Nagar', 3.4, [14, 17], { businessKind: 'Restaurant', shift: 'night', workingHours: '6 PM to 2 AM', matchPercent: 74, fits: false, notes: [{ code: 'shift', shift: 'night' }] }),
    card('j4', 'Delivery', 'Koramangala', 4.1, [18, 22], { businessKind: 'Restaurant', extras: ['food', 'accommodation'], matchPercent: 88 }),
    card('j5', 'Cook', 'Jayanagar', 1.9, [18, 25], { businessKind: 'Hotel', extras: ['food'], mine: false, matchPercent: 60 }),
    card('j6', 'Cleaner', 'Basavanagudi', 2.2, [12, 14], { businessKind: 'Office', mine: false, matchPercent: 55, weeklyOff: null }),
  ];
  const interest = (id: string, next: Interest) => jobs.forEach((j) => j.id === id && (j.interest = next));
  if (reached('applied')) interest('j4', 'other_side');
  if (name === 'applied') jobs[0]!.held = true;
  if (reached('paid')) ['j1', 'j2'].forEach((id) => interest(id, 'you'));
  const findJob = (id: string): OpenJob => {
    const job = jobs.find((j) => j.id === id);
    if (!job) throw fail(404, 'VACANCY_NOT_FOUND');
    return job;
  };
  const SHOP = { name: 'Green Leaf Stores', address: '24, 9th Main, Jayanagar, Bengaluru', area: 'Jayanagar', contactPerson: 'Meena', latitude: 12.9279, longitude: 77.5832 };
  const seekerMatches: Match[] = [];
  const match = (id: string, meetingId: string, state: MeetingState, when: string | null, times: string[] = []) => {
    const j = findJob(id);
    j.interest = 'both';
    const fixed = ['booked', 'answer_due', 'waiting_other_answer', 'check', 'selected', 'not_selected', 'no_show'].includes(state);
    seekerMatches.push({
      key: `${id}:me`, vacancyId: id, job: { trade: j.trade, roleTitle: null, area: j.area, salaryMinPaise: j.salaryMinPaise, salaryMaxPaise: j.salaryMaxPaise, salaryPeriod: 'monthly' }, person: null, place: fixed ? { ...SHOP, photoUrl: null } : null, invited: false,
      meeting: { id: meetingId, state, timesOffered: times, timeChosen: null, payBy: state === 'waiting_seeker' ? at(1, 20) : null, startsAt: when, needs: { payment: false, idCheck: false, idWithTeam: false }, canSendFreeTimes: state === 'waiting_seeker' },
    });
  };
  if (name === 'paid') match('j2', 'm2', 'waiting_seeker', null, [at(1, 11), at(1, 16), at(2, 10)]);
  if (name === 'interview') match('j2', 'm2', 'booked', at(1, 11));
  if (name === 'job') match('j2', 'm2', 'selected', at(-4, 11));
  if (name === 'moneyback') match('j2', 'm2', 'not_selected', at(-12, 11));

  const FEE = 49_900;
  const daysStart = name === 'moneyback' ? -31 : -6;
  const seekerHome = (home: JobSeekerHome): JobSeekerHome => {
    const booked = seekerMatches.find((m) => m.meeting?.state === 'booked');
    return {
      ...home,
      steps: { phone: 'done', profile: 'done', consent: given.has('profile') ? 'done' : 'not_started', selfie: selfie ? 'done' : 'not_started', idCheck: idDone ? 'done' : 'not_started', payment: fee === 'paid' ? 'done' : 'not_started' },
      payment: { status: fee === 'paid' ? 'paid' : fee === 'confirming' ? 'confirming' : 'not_paid', amountPaise: FEE },
      money: { state: fee === 'paid' ? 'full' : 'unpaid', feePaise: FEE, paidPaise: fee === 'paid' ? FEE : 0, leftPaise: fee === 'paid' ? 0 : FEE, paidAt: fee === 'paid' ? iso(daysStart) : null, balanceRequest: null },
      guarantee: { status: name === 'job' ? 'placed' : name === 'moneyback' ? 'ended' : fee === 'paid' ? (idDone ? 'running' : 'waiting_id') : 'not_started', day: fee === 'paid' && name !== 'moneyback' ? 7 : null, totalDays: 30, endsOn: fee === 'paid' ? iso(daysStart + 30) : null, hits: 0, maxHits: 3 },
      interview: booked?.meeting?.startsAt ? { status: 'booked', id: 'iv2', startsAt: booked.meeting.startsAt, trade: booked.job.trade, businessName: SHOP.name, address: SHOP.address, latitude: SHOP.latitude, longitude: SHOP.longitude, replyDueAt: null, interviewType: 'on_site' as never } : null,
      offer: null, interviewAccepted: null, idCheckResult: idDone ? 'verified' : 'none',
      refund: name !== 'moneyback' ? null : { status: moneyBackState === 'sent' ? 'paid' : moneyBackState === 'can_ask' ? 'due' : 'with_finance', dueOn: iso(-1), amountPaise: FEE, upiRef: null },
      status: name === 'job' ? 'placed' : fee === 'paid' ? 'active' : 'consented', stopped: null,
    };
  };
  const entry = (id: string, kind: JourneyEntry['kind'], day: string, more: Partial<JourneyEntry> = {}): JourneyEntry => ({
    id, kind, at: day, trade: 'Delivery', area: 'BTM Layout', salaryMinPaise: 1_600_000, salaryMaxPaise: 2_000_000, salaryPeriod: 'monthly', startsAt: null, replyDueAt: null, businessName: SHOP.name, address: null, latitude: null, longitude: null, result: null, resultReason: null,
    selectedSalaryPaise: null, joiningDate: null, hit: false, interviewId: null, canReply: false, canAskTimeChange: false, timeChangeRequested: false, cancelReason: null, newStartsAt: null, ...more,
  });
  const journey = (): Journey => ({
    guarantee: fee === 'paid' ? { day: name === 'moneyback' ? 30 : 7, of: 30, startsAt: iso(daysStart), endsAt: iso(daysStart + 30) } : null,
    counts: { shared: 0, offers: 0, interviews: seekerMatches.length, hits: 0, hitsMax: 3 },
    entries: name === 'job' ? [entry('e1', 'interview_done', at(-4, 12), { startsAt: at(-4, 11), result: 'selected', selectedSalaryPaise: 1_800_000, joiningDate: date(2), interviewId: 'iv2' })] : [],
    hits: [],
  });
  const applyStatus = (): ApplyStatus => {
    const missing: ApplyStatus['missing'] = [...(given.has('id_check') && given.has('profile') ? [] : ['permissions' as const]), ...(selfie ? [] : ['selfie' as const]), ...(fee === 'paid' ? [] : ['payment' as const]), ...(idDone ? [] : ['id_check' as const])];
    const ready = fee === 'paid' && idDone;
    return {
      ready, missing: ready ? [] : missing, missingPermissions: (['account', 'profile', 'id_check'] as const).filter((p) => !given.has(p)),
      fee: { state: fee, amountPaise: FEE, again: false, payPageToken: fee === 'pending' || fee === 'confirming' ? 'scenario-js' : null, paymentsOn: true },
      id: { selfie, passed: idDone, lastResult: idDone ? 'verified' : 'none', withTeam: false, anotherIdRequested: false },
      stopped: null, waitingForWork: false, heldApplications: jobs.filter((j) => j.held).length,
    };
  };
  const applications = (): ApplicationRow[] =>
    jobs.filter((j) => j.held || j.interest === 'you' || j.interest === 'both').map((j): ApplicationRow => {
      const m = seekerMatches.find((x) => x.vacancyId === j.id)?.meeting ?? null;
      const over = m && ['selected', 'not_selected', 'no_show'].includes(m.state);
      return {
        jobId: j.id, job: j, stage: j.held ? 'held' : over ? 'result' : m?.state === 'booked' ? 'booked' : j.interest === 'both' ? 'accepted' : 'sent', result: over ? m.state : null, invited: false,
        appliedAt: iso(-2), acceptedAt: j.interest === 'both' ? iso(-1) : null, startsAt: m?.startsAt ?? null, meetingId: m?.id ?? null, canTakeBack: j.held || j.interest === 'you',
      };
    });
  const seekerMeeting = (id: string) => {
    const m = seekerMatches.find((x) => x.meeting?.id === id)?.meeting ?? people.find((x) => x.meeting?.id === id)?.meeting;
    if (!m) throw fail(404, 'MEETING_NOT_FOUND');
    return m;
  };

  // ---------------------------------------------------------------- the business

  const live: VacancySummary['status'] = 'open';
  const VACANCY: VacancySummary[] = biz('vacancies')
    ? [
        { id: 'v1', code: 'VAC-PRETEND-1', trade: 'Delivery', roleTitle: null, openings: 2, salaryMinPaise: 1_500_000, salaryMaxPaise: 1_800_000, salaryPeriod: 'monthly', status: live, belowLegalMinimum: false, legalMinimumPaise: 1_400_000 },
        { id: 'v2', code: 'VAC-PRETEND-2', trade: 'Shop Helper', roleTitle: 'Helper for the store room', openings: 1, salaryMinPaise: 1_400_000, salaryMaxPaise: 1_500_000, salaryPeriod: 'monthly', status: live, belowLegalMinimum: false, legalMinimumPaise: 1_400_000 },
      ]
    : [];
  const person = (ref: string, firstName: string, age: number, km: number, years: number, next: Interest, more: Partial<SuitablePerson> = {}): SuitablePerson => ({
    ref, firstName, age, trade: 'Delivery', yearsExperience: years, languages: ['Kannada', 'Hindi'], distanceKm: km, shift: 'day', interest: next, fits: true, notes: [], availableFrom: date(3), wants: [], matchPercent: 90, wantedPayPaise: 1_600_000,
    verified: true, appliedAt: next === 'other_side' || next === 'both' ? iso(-1) : null, photoBlurredUrl: null, picked: false, ...more,
  });
  const crowd: SuitablePerson[] = biz('applicants')
    ? [
        person('p1', 'Ramesh', 24, 1.4, 2, 'other_side', { matchPercent: 96 }),
        person('p2', 'Lakshmi', 29, 2.1, 4, 'other_side', { matchPercent: 93, wants: ['food'] }),
        person('p3', 'Imran', 22, 3.8, 1, 'other_side', { matchPercent: 81, fits: false, notes: [{ code: 'pay', payUpToPaise: 1_800_000, wantedPaise: 2_000_000 }], wantedPayPaise: 2_000_000 }),
        person('p4', 'Suresh', 31, 4.6, 6, 'none', { matchPercent: 78 }),
        person('p5', 'Anita', 26, 2.9, 3, 'you', { matchPercent: 85 }),
      ]
    : [];
  const findPerson = (ref: string): SuitablePerson => {
    const p = crowd.find((x) => x.ref === ref);
    if (!p) throw fail(404, 'NO_LONGER_SUITABLE');
    return p;
  };
  const people: Match[] = [];
  const HIRE = { single: { fee: 49_900, people: 1 }, full: { fee: 270_000, people: 2 } } as const;
  const paidPeople = new Set<string>();
  const meet = (ref: string, id: string, state: MeetingState, when: string | null, plan: PositionPlan = 'full', times: string[] = []) => {
    const p = findPerson(ref);
    p.interest = 'both';
    p.picked = true;
    const paid = state !== 'waiting_payment';
    if (paid) paidPeople.add(ref);
    const fixed = Boolean(when);
    people.push({
      key: `v1:${ref}`, vacancyId: 'v1', job: { trade: 'Delivery', roleTitle: null, area: 'Jayanagar', salaryMinPaise: 1_500_000, salaryMaxPaise: 1_800_000, salaryPeriod: 'monthly' }, place: null, invited: false,
      person: { ref, name: p.firstName, fullName: fixed ? `${p.firstName} Gowda` : null, photoUrl: null },
      meeting: { id, state, timesOffered: times, timeChosen: null, payBy: null, startsAt: when, needs: { payment: false, idCheck: false, idWithTeam: false }, position: { plan, totalPaise: HIRE[plan].fee, paid }, canSendFreeTimes: false },
    });
  };
  if (name === 'paid') meet('p1', 'bm1', 'waiting_seeker', null, 'full', [at(1, 11), at(1, 16)]);
  if (name === 'interview') {
    meet('p1', 'bm1', 'booked', at(1, 11));
    meet('p2', 'bm2', 'answer_due', at(0, 0, 30));
  }
  if (name === 'staff') meet('p1', 'bm1', 'selected', at(-9, 11));
  const signed = { on: biz('paid') };
  const check: ShopCheck = { state: biz('paid') ? 'done' : 'photo', asked: biz('vacancies'), canDo: true, reason: null, placeName: biz('paid') ? 'Fresh Basket Store' : null, placeSearch: true, calls: { from: '09:00', to: '21:00' }, holds: true, hasPhoto: biz('paid'), photoUrl: null, proof: biz('paid') ? { kind: 'fssai', last4: '4821' } : null, proofKinds: ['gst', 'fssai', 'shop_licence', 'udyam'], photoKm: null, home: false };
  const upcoming = (): BusinessInterview[] =>
    people.filter((m) => m.meeting?.startsAt && ['booked', 'answer_due'].includes(m.meeting.state)).map((m) => ({
      id: `iv-${m.meeting!.id}`, vacancyCode: 'VAC-PRETEND-1', trade: 'Delivery', startsAt: m.meeting!.startsAt!, endsAt: new Date(Date.parse(m.meeting!.startsAt!) + DAY / 48).toISOString(), resultOpensAt: m.meeting!.startsAt!, state: m.meeting!.state === 'booked' ? 'upcoming' : 'result_due', result: null, resultReason: null,
      candidate: { firstName: m.person!.name, age: 24, trade: 'Delivery', yearsExperience: 2, languages: ['Kannada', 'Hindi'], photoUrl: null },
    }));
  const businessHome = (home: BusinessHome): BusinessHome => ({
    ...home,
    tracker: { ...home.tracker, phoneVerified: true, agreement: signed.on ? 'signed' : 'not_signed', approval: biz('paid') ? 'approved' : 'waiting' },
    vacancies: VACANCY, interviews: upcoming(), counts: { interviewsUpcoming: upcoming().length, placements: name === 'staff' ? 2 : 0, workersPlaced: name === 'staff' ? 2 : 0 }, suspension: null,
  });
  const staffRows: StaffMember[] = name !== 'staff' ? [] : [
    { placementId: 'pl1', placementCode: 'PL-PRETEND-1', firstName: 'Ramesh', trade: 'Delivery', vacancyCode: 'VAC-PRETEND-1', joinedOn: null, joiningOn: date(1), salaryPaise: 1_800_000, state: 'joining_soon', guarantee: { plan: 'guarantee', day: null, of: 60, endsOn: null, replacementsLeft: 2 }, guaranteeEnded: false, canReportLeft: false, claim: null },
    { placementId: 'pl2', placementCode: 'PL-PRETEND-2', firstName: 'Kavya', trade: 'Shop Helper', vacancyCode: 'VAC-PRETEND-2', joinedOn: date(-21), joiningOn: null, salaryPaise: 1_450_000, state: 'working', guarantee: { plan: 'guarantee', day: 22, of: 60, endsOn: date(39), replacementsLeft: 2 }, guaranteeEnded: false, canReportLeft: true, claim: null },
    { placementId: 'pl3', placementCode: 'PL-PRETEND-3', firstName: 'Naveen', trade: 'Delivery', vacancyCode: 'VAC-PRETEND-1', joinedOn: date(-40), joiningOn: null, salaryPaise: 1_600_000, state: 'left', guarantee: { plan: 'guarantee', day: 41, of: 60, endsOn: date(20), replacementsLeft: 1 }, guaranteeEnded: false, canReportLeft: false, claim: { state: 'being_checked', reportedAt: iso(-1), decisionDueAt: iso(2), replacementDueAt: null } },
  ];
  const vacancyOf = (id: string): VacancySummary => {
    const v = VACANCY.find((x) => x.id === id);
    if (!v) throw fail(404, 'VACANCY_NOT_FOUND');
    return v;
  };
  const vacancyView = (v: VacancySummary): VacancyView => ({
    id: v.id, code: v.code, trade: v.trade, role: v.roleTitle ?? null, openings: v.openings ?? 1, filled: name === 'staff' ? 1 : 0, experienceYears: 0, salaryMinPaise: v.salaryMinPaise ?? null, salaryMaxPaise: v.salaryMaxPaise ?? null, salaryPeriod: 'monthly', shiftId: null, shiftName: 'Day', shiftStart: '09:00', shiftEnd: '18:00',
    startDate: date(5), description: null, extras: ['bike'], status: v.status, legalMinimumPaise: v.legalMinimumPaise ?? null, canEdit: true, canClose: true, canConfirm: true, pipeline: [], upcoming: v.id === 'v1' ? upcoming() : [], past: [],
  });
  const hiring = (v: VacancySummary): HiringVacancy => ({ id: v.id, code: v.code, trade: v.trade, role: v.roleTitle ?? null, openings: v.openings ?? 1, filled: name === 'staff' ? 1 : 0, salaryMinPaise: v.salaryMinPaise ?? null, salaryMaxPaise: v.salaryMaxPaise ?? null, salaryPeriod: 'monthly', status: v.status, startDate: date(5), counts: { shown: 0, interviews: v.id === 'v1' ? upcoming().length : 0, selected: 0, joined: 0 } });
  const offer = (plan: PositionPlan): PlanOffer => ({ plan, feePaise: HIRE[plan].fee, gstPaise: 0, totalPaise: HIRE[plan].fee, gstPercent: 0, feePercent: plan === 'full' ? 15 : null, salaryBasisPaise: plan === 'full' ? 1_800_000 : null, people: HIRE[plan].people, freeRebookings: plan === 'full' ? 2 : 1, replacement: plan === 'full' ? { days: 60, times: 2 } : null });

  // ---------------------------------------------------------------- the pay pages of both

  const payTokens: Record<string, { amountPaise: number; state: PaymentSummary['state'] }> = {};
  onMockPayment((token) => {
    const js = token === 'scenario-js';
    const p = js ? { amountPaise: FEE, state: fee === 'paid' ? ('received' as const) : fee === 'confirming' ? ('confirming' as const) : ('pending' as const) } : payTokens[token];
    return p
      ? {
          amountPaise: p.amountPaise, state: p.state,
          told: () => {
            if (js) fee = 'confirming';
            else p.state = 'confirming';
          },
        }
      : null;
  });
  const payments = (side: string | undefined): PaymentsView => {
    const paid = (id: string, kind: string, amountPaise: number, day: string) => ({ id, kind, amountPaise, paidAt: day, method: 'upi', referenceLast4: '4417', receiptUrl: null, invoiceUrl: null });
    if (side === 'business') return { due: [], paid: biz('paid') ? [paid('pay1', 'position_fee', HIRE.full.fee, iso(-1))] : [], refunds: [], payoutDetails: null };
    return { due: [], paid: fee === 'paid' ? [paid('pay1', 'job_seeker_fee', FEE, iso(daysStart))] : [], refunds: [], payoutDetails: reached('paid') ? { type: 'upi', masked: 'san•••@upi', activeFrom: null } : null };
  };
  const kindOf = async (profileId: string) => (await base.me()).profiles.find((p) => p.id === profileId)?.kind;
  const moneyBack = (): MoneyBackView => ({ state: moneyBackState, canAsk: moneyBackState === 'can_ask', why: null, amountPaise: FEE, guaranteeEndsAt: fee === 'paid' ? iso(daysStart + 30) : null, askedAt: moneyBackState === 'asked' ? new Date(now).toISOString() : null, sentAt: null, reference: null, sentTo: { type: 'upi', masked: 'san•••@upi', activeFrom: null } });
  const complaint = (id: string) => {
    const c = complaints.find((x) => x.id === id);
    if (!c) throw fail(404, 'NOT_ALLOWED');
    return c;
  };

  return {
    ...base,
    config: async () => ({ ...(await base.config()), codeSignIn: true, appInterviews: true, appPayments: true, payToApply: true, blurredPhotos: true, stagedPermissions: true, appTerms: false, appCalls: true, appRequests: true, shopSearch: true }),
    home: async (profileId) => {
      const home = await base.home(profileId);
      return home.kind === 'job_seeker' ? seekerHome(home) : home.kind === 'business' ? businessHome(home) : home;
    },
    payments: async (profileId) => {
      const kind = await kindOf(profileId);
      return kind === 'referral_partner' ? base.payments(profileId) : payments(kind);
    },
    matches: async (profileId) => ((await kindOf(profileId)) === 'business' ? people : seekerMatches).map((m) => ({ ...m, meeting: m.meeting && { ...m.meeting } })),

    // permissions, photo, requests
    accountPermission: () => answer(() => ({ given: given.has('account'), givenAt: null, jobSeeker: { ...WORDS.account, language: 'en', textHash: 'pretend-account' }, business: { ...WORDS.account, language: 'en', textHash: 'pretend-account' } })),
    setAccountPermission: async (yes) => answer(() => (yes ? given.add('account') : given.delete('account'), { given: yes, givenAt: null, jobSeeker: { ...WORDS.account, language: 'en', textHash: 'pretend-account' }, business: { ...WORDS.account, language: 'en', textHash: 'pretend-account' } })),
    stagedPermissions: async (profileId) => permissions(await kindOf(profileId)),
    setStagedPermission: async (profileId, p, yes) => {
      answered.add(p);
      if (yes) given.add(p);
      else given.delete(p);
      return permissions(await kindOf(profileId));
    },
    myPhoto: () => answer(() => ({ hasPhoto: photo !== null, photoUrl: photo, photoBlurredUrl: photo })),
    setMyPhoto: (_p, file) => answer(() => ((photo = file?.uri ?? null), { hasPhoto: photo !== null, photoUrl: photo, photoBlurredUrl: photo })),
    complaints: () => answer(() => ({ topics: [{ topic: 'money_asked', label: 'Someone asked me for money', urgent: true }, { topic: 'job', label: 'Job', urgent: false }, { topic: 'payment', label: 'Payment', urgent: false }, { topic: 'interview', label: 'Interview', urgent: false }, { topic: 'app', label: 'The app', urgent: false }], complaints })),
    complain: (_p, topic, text) =>
      answer(() => {
        const made: ComplaintView = { id: `c${complaints.length + 1}`, number: `CMP-PRETEND-${complaints.length + 1}`, topic, text, state: 'sent', sentAt: new Date().toISOString(), checkingSince: null, answeredAt: null, answerBy: null, canAdd: true, canSaySolved: true, canSayNotSolved: false };
        complaints = [made, ...complaints];
        return made;
      }),
    sayOnComplaint: (_p, id, says) =>
      answer(() => {
        const next: ComplaintView = { ...complaint(id), state: says === 'solved' ? 'solved' : 'checking', canSayNotSolved: false, canSaySolved: says !== 'solved', canAdd: says !== 'solved' };
        complaints = complaints.map((c) => (c.id === id ? next : c));
        return next;
      }),
    notMe: () => answer(() => ({ alreadyAsked: false })),
    moneyBack: () => answer(moneyBack),
    askMoneyBack: () => answer(() => ((moneyBackState = 'asked'), moneyBack())),
    callState: (_p, id) => answer(() => ({ canCall: seekerMeeting(id).state === 'booked', way: 'team_calls_both' as const })),
    callOther: () => answer(() => ({ way: 'team_calls_both' as const, placed: false, recorded: false })),

    // the job seeker
    journey: async () => answer(journey),
    applyStatus: () => answer(applyStatus),
    applyTerms: () => answer(() => ({ amountPaise: FEE, offer: { works: ['Delivery'], withinKm: 5, shift: 'day', payFromPaise: 1_500_000, days: 30 }, document: { key: 'job_seeker_terms', version: 'pretend', textHash: 'pretend' } })),
    askFee: () => answer(() => ((fee = 'pending'), { amountPaise: FEE, payPageToken: 'scenario-js', state: 'pending' as const })),
    applySelfie: () => answer(() => ((selfie = true), applyStatus())),
    applyAadhaarQr: () => answer(() => ((idDone = true), { verificationId: 'pretend', method: 'aadhaar_qr' as const, status: 'verified' as const, result: 'verified' as const, verifiedByUidai: true, nameMatches: true, isAdult: true, phoneLinked: null, offerOtherId: false, maskedReference: 'XXXX 1234' }) as unknown as Awaited<ReturnType<CustomerApi['applyAadhaarQr']>>),
    applyOtherId: () => answer(() => void (idDone = true)),
    applications: () => answer(() => ({ applications: applications(), compare: applications().filter((a) => a.stage === 'accepted').map((a) => a.jobId), invites: jobs.filter((j) => j.interest === 'other_side').map((j) => ({ jobId: j.id, job: j, invitedAt: iso(-1) })), notSent: [] })),
    takeBackApplication: (_p, id) =>
      answer(() => {
        findJob(id).held = false;
        interest(id, 'none');
      }),
    suitableJobs: () => answer(() => ({ page: 1, pageSize: 20, total: given.has('profile') ? 4 : 0, waiting: given.has('profile') ? null : ('consent' as const), canSayInterested: fee === 'paid' && idDone, jobs: given.has('profile') ? jobs.filter((j) => j.mine).map((j): SuitableJob => ({ ...j })) : [], almost: [], otherOpenings: jobs.filter((j) => !j.mine).map((j): SuitableJob => ({ ...j })) })),
    sayInterestedInJob: (_p, id) =>
      answer(() => {
        const job = findJob(id);
        if (!job.mine) throw fail(409, 'WORK_NOT_ADDED');
        if (fee !== 'paid' || !idDone) {
          job.held = true;
          throw fail(409, fee === 'paid' ? 'ID_FIRST' : 'PAY_FIRST', { held: true });
        }
        interest(id, job.interest === 'other_side' || job.interest === 'both' ? 'both' : 'you');
        return job.interest;
      }),
    takeBackInterestInJob: (_p, id) => answer(() => (interest(id, 'none'), 'none' as const)),
    sayNoToJob: (_p, id, no) => answer(() => (interest(id, no ? 'none' : 'other_side'), no)),
    openJobs: (_p, q) =>
      answer(() => {
        const words = q.q?.toLowerCase();
        const rows = jobs.filter((j) => (!words || `${j.trade} ${j.area}`.toLowerCase().includes(words)) && (!q.work?.length || q.work.includes(j.trade)) && (!q.area || j.area === q.area) && (!q.maxKm || (j.distanceKm ?? 0) <= q.maxKm) && (!q.minPayPaise || (j.salaryMaxPaise ?? 0) >= q.minPayPaise) && (!q.shift || j.shift === q.shift) && (q.extras ?? []).every((x) => j.extras.includes(x)));
        const by = { match: (j: OpenJob) => -(j.matchPercent ?? 0), nearest: (j: OpenJob) => j.distanceKm ?? 99, pay: (j: OpenJob) => -(j.salaryMaxPaise ?? 0), newest: () => 0 }[q.sort ?? 'match'];
        const count = (key: 'trade' | 'area') => [...new Set(jobs.map((j) => j[key] ?? ''))].map((value) => ({ value, jobs: jobs.filter((j) => j[key] === value).length }));
        return { page: 1, pageSize: 20, total: rows.length, open: jobs.length, waiting: null, jobs: [...rows].sort((a, b) => by(a) - by(b)).map((j) => ({ ...j })), works: count('trade').map((x) => ({ trade: x.value, category: null, jobs: x.jobs })), areas: count('area').map((x) => ({ area: x.value, jobs: x.jobs })) };
      }),
    openJob: (_p, id) => answer(() => ({ ...findJob(id), about: 'Deliver orders to homes near the shop.' })),
    jobBusiness: (_p, id) => answer(() => ({ kind: findJob(id).businessKind, area: findJob(id).area, distanceKm: findJob(id).distanceKm, checked: id !== 'j3', checks: id !== 'j3' ? { realPlace: true, ownerNumber: true } : null, staffBand: '1-5', jobsHere: [{ ...findJob(id) }] })),
    jobsSummary: (pin) =>
      answer(() => {
        const within = (rows: OpenJob[]) => (pin ? Object.fromEntries([2, 5, 10, 20].map((km) => [String(km), rows.filter((j) => (j.distanceKm ?? 99) <= km).length])) : null);
        return { jobs: jobs.length, withinKm: within(jobs), works: [...new Set(jobs.map((j) => j.trade))].map((trade) => { const rows = jobs.filter((j) => j.trade === trade); return { trade, category: null, jobs: rows.length, withinKm: within(rows), pays: rows.map((j) => ({ paise: j.salaryMaxPaise ?? 0, jobs: 1 })) }; }) };
      }),

    // the business
    hiring: () => answer(() => ({ vacancies: VACANCY.map(hiring), interviewsToday: name === 'interview' ? 1 : 0, staffUnderGuarantee: staffRows.filter((s) => s.state === 'working').length })),
    vacancyView: (_p, id) => answer(() => vacancyView(vacancyOf(id))),
    suitablePeople: (_p, id) => answer(() => { const rows = id === 'v1' ? crowd : []; return { page: 1, pageSize: 20, total: rows.length, waiting: null, people: rows.map((p) => ({ ...p })) }; }),
    appliedPeople: (_p, id) => answer(() => { const rows = id === 'v1' ? crowd.filter((p) => p.appliedAt) : []; return { waiting: null, counts: { applied: rows.length, suit: rows.filter((p) => p.fits).length }, people: rows.map((p) => ({ ...p })) }; }),
    peopleCounts: () => answer(() => VACANCY.map((v): PeopleCount => { const rows = v.id === 'v1' ? crowd : []; const n = (i: Interest) => rows.filter((p) => p.interest === i).length; return { vacancyId: v.id, suit: rows.length - n('both'), theyInterested: n('other_side'), youInterested: n('you'), both: n('both') }; })),
    sayInterestedInPerson: (_p, _v, ref) => answer(() => { const p = findPerson(ref); p.interest = p.interest === 'other_side' || p.interest === 'both' ? 'both' : 'you'; return p.interest; }),
    takeBackInterestInPerson: (_p, _v, ref) => answer(() => (findPerson(ref).interest = 'none')),
    sayNoToPerson: (_p, _v, _ref, no) => answer(() => no),
    meetingPlans: () => answer(() => ({ covered: name === 'paid' || name === 'interview' ? { peopleLeft: 1, plan: 'full' as const } : null, plans: [offer('full'), offer('single')], check: check.state, agreementSigned: signed.on, paymentsOn: true, seekerHours: 24, times: { max: 3, notBefore: at(1, 9), from: '09:00', to: '19:00' } })),
    startMeeting: (_p, _v, ref, { plan, times }) =>
      answer(() => {
        const old = people.find((m) => m.person?.ref === ref)?.meeting;
        const id = old?.id ?? `bm${people.length + 1}`;
        const chosen = (times ?? []).map((t) => new Date(`${t.date}T${t.time}:00+05:30`).toISOString());
        if (!old) meet(ref, id, 'waiting_payment', null, plan ?? 'full', chosen);
        const amountPaise = HIRE[plan ?? 'full'].fee;
        payTokens[`scenario-${id}`] ??= { amountPaise, state: 'pending' };
        return { meetingId: id, state: 'waiting_payment' as const, amountPaise, payPageToken: `scenario-${id}` };
      }),
    offerMeetingTimes: (_p, id, times) => answer(() => void Object.assign(seekerMeeting(id), { state: 'waiting_seeker', timesOffered: times.map((t) => new Date(`${t.date}T${t.time}:00+05:30`).toISOString()) })),
    acceptMeeting: (_p, id, time) => answer(() => { Object.assign(seekerMeeting(id), { state: 'booked', startsAt: time, timeChosen: time, payBy: null }); const m = seekerMatches.find((x) => x.meeting?.id === id); if (m) m.place = { ...SHOP, photoUrl: null }; return true; }),
    declineMeeting: (_p, id) => answer(() => void (seekerMeeting(id).state = 'declined')),
    cancelMeeting: (_p, id) => answer(() => void (seekerMeeting(id).state = 'cancelled')),
    sendFreeTimes: (_p, id) => answer(() => ((seekerMeeting(id).state = 'needs_times'), { teamCalls: false })),
    answerMeeting: (_p, id, said) => answer(() => void (seekerMeeting(id).state = said.answer === 'selected' ? 'selected' : said.answer === 'not_selected' ? 'not_selected' : said.answer === 'no_show' ? 'no_show' : 'check')),
    shopCheck: () => answer(() => ({ ...check })),
    staff: () => answer(() => staffRows.map((s) => ({ ...s }))),
    sayJoined: (_p, id, day) => answer(() => { const row = staffRows.find((s) => s.placementId === id); if (!row) throw fail(404, 'NOT_ALLOWED'); return { saidJoinedOn: day, confirmed: false }; }),
  };
}

/** The pretend server of this start of the app. */
export function pretendServer(): CustomerApi {
  const plain = mockCustomerApi({ persist: fileMockPersist('laboura-mock-server.json') });
  const name = scenarioOf((globalThis as { location?: { search?: string } }).location?.search, process.env.EXPO_PUBLIC_MOCK_SCENARIO);
  return name ? withScenario(plain, name) : plain;
}
