import { mockInterviewToken, onMockInterview, onMockProfileLookup, onMockProgress } from '@/verify/mockSteps';
import type { MockPersist } from './mockPersist';
import { ApiError } from './errors';
import { announceTestMode } from './testMode';
import type { CustomerApi } from './customerApi';
import type { ChatPage,
  BusinessShift,
  BusinessHome,
  BusinessInterview,
  CustomerAccount,
  FormOptions,
  JobSeekerHome,
  OtpProof,
  OtpSent,
  ProfileHome,
  ProfileKind,
  ProfileSummary,
  ReferralHome,
  DetailsLockReason,
  DetailsValue,
  ProfileDetails,
  Journey, JourneyEntry, PaymentsView, CallbackRequestItem, CallbackTopic,
  VacancySummary, PlacedWorker, WorkerLeftReport, WorkersAnswer, ReferralLead, FirstHireStatus, ReusableDetails, TimeChangeRequestResult } from './types';
import { MOCK_SHEET_URL } from './mockLinks';
import { mockInterestApi } from './interest';
import { mockMeetingsApi } from './meetings';
import { mockShopCheckApi } from './shopCheck';
import { mockBusinessPartnerApi } from './v3b';

/**
 * Pretend data (EXPO_PUBLIC_API_MODE=mock): every screen works with no
 * server, for building and for showing the flow on a phone. Nothing leaves
 * the phone and everything is forgotten when the app closes.
 *
 * - Every OTP is 123456 (shown in the amber test-mode strip, like the test setup).
 * - A mobile number ending in 0000 pretends an agent already registered it
 *   ("We found your registration JS-1234").
 * - Opening the secure sheet pretends the person finished the next steps:
 *   job seeker consent, selfie and ID → payment "confirming" → paid, day 1 of 30;
 *   business agreement signed → visit booked; partner terms, selfie, ID and UPI.
 * Errors use the contract's codes, so screens show the same words as live.
 * All names and numbers are made up.
 */
export const MOCK_OTP = '123456';

export { MOCK_SHEET_URL };

interface State {
  account: CustomerAccount | null;
  pendingPhone: string | null;
  homes: Record<string, ProfileHome>;
  /** Profile id → the business's shifts (17 Nov). */
  shifts: Record<string, BusinessShift[]>;
  /** Profile id → "a worker left" reports (contract 8.2). */
  workerReports: Record<string, WorkerLeftReport[]>;
  /** Partner profile id → leads sent (contract 7.3b). */
  leads: Record<string, (ReferralLead & { phone: string })[]>;
  /** Mobile → the account signed in with it, so signing out and in again (or reinstalling) finds its profiles, as on the real server (2 Dec). */
  accountsByPhone?: Record<string, CustomerAccount>;
  /** Business profile id → its ₹499 first hire (1–2 Dec). */
  firstHire?: Record<string, { plan: 'starter' | 'guarantee'; paymentAt: number | null; paidAt: number | null }>;
  /** Business profile id → the contact's name from sign-up (the pretend agreement fills it in). */
  ownerNames?: Record<string, string>;
  /** Profile id → my details as saved (6 Dec 2026), wire names. */
  details?: Record<string, Record<string, DetailsValue>>;
  /** A fresh step-up checked on this pretend session (change_phone). */
  stepUp?: string | null;
  /** PIN sign-in (pretend): the PIN of each number. */
  pinsByPhone?: Record<string, string>;
  /** "I don't have my old number": a request is open for an agent. */
  lostOldOpen?: boolean;
  /** App v3: job seeker profile id → his pretend journey (made when his 30 days start). */
  journeys?: Record<string, Journey>;
  /** App v3: my call-back requests (Help → My requests). */
  callbacks?: CallbackRequestItem[];
  /** App v3: payout details saved through the payout link (Payments shows them masked). */
  payoutSaved?: Record<string, boolean>;
  /** Draft id → owner told about the legal minimum. */
  seq: number;
}

const options: FormOptions = {
  referral: { rewardPaise: 15_000 },
  areas: [
    { name: 'BTM Layout', pincode: '560076', latitude: 12.9166, longitude: 77.6101 },
    { name: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 },
    { name: 'Koramangala', pincode: '560034', latitude: 12.9352, longitude: 77.6245 },
    { name: 'Madiwala', pincode: '560068', latitude: 12.9226, longitude: 77.6174 },
    { name: 'Jayanagar', pincode: '560041', latitude: 12.925, longitude: 77.5938 },
  ],
  trades: [
    { id: 't-cook', name: 'Cook', salaryMinPaise: 1_600_000, salaryMaxPaise: 2_600_000, legalMinimumPaise: 2_570_000 },
    { id: 't-helper', name: 'Kitchen helper', salaryMinPaise: 1_200_000, salaryMaxPaise: 1_700_000, legalMinimumPaise: 2_340_000 },
    { id: 't-driver', name: 'Driver', salaryMinPaise: 1_800_000, salaryMaxPaise: 2_800_000, legalMinimumPaise: 2_830_000 },
    { id: 't-security', name: 'Security guard', salaryMinPaise: 1_400_000, salaryMaxPaise: 2_000_000, legalMinimumPaise: 2_340_000 },
    { id: 't-sales', name: 'Sales staff', salaryMinPaise: 1_300_000, salaryMaxPaise: 2_000_000, legalMinimumPaise: 2_570_000 },
  ],
};

function otpSent(prefix: string, seq: number): OtpSent {
  const answer: OtpSent = {
    requestId: `${prefix}-${seq}`,
    resendAvailableAt: new Date(Date.now() + 30_000).toISOString(),
    resendsLeft: 3,
    testModeBanner: `Test mode code: ${MOCK_OTP}`,
  };
  announceTestMode(answer);
  return answer;
}

const notYet = (): never => {
  throw fail(404, 'FEATURE_OFF', 'This is not available yet');
};
const fail = (status: number, code: string, message: string, extra: object = {}) =>
  new ApiError({ status, messages: [message], body: { statusCode: status, code, message, ...extra } });

function checkOtp(otp: OtpProof | { code: string }) {
  if (otp.code !== MOCK_OTP) throw fail(400, 'OTP_INVALID', 'Wrong code', { attemptsLeft: 4 });
}

export function mockCustomerApi({ latencyMs = 250, persist }: { latencyMs?: number; persist?: MockPersist } = {}): CustomerApi {
  let chatPage: ChatPage = { assistant: { on: true, agreed: false, company: 'Anthropic' }, team: { open: true, nextOpensAt: null }, unread: 0, chat: null };
  const state: State = { account: null, pendingPhone: null, homes: {}, shifts: {}, workerReports: {}, leads: {}, seq: 0 };
  // Pretend builds keep the pretend server on the phone (mockPersist.ts).
  const ready: Promise<void> = persist
    ? persist
        .load()
        .then((json) => {
          if (json) Object.assign(state, JSON.parse(json) as State);
        })
        .catch(() => undefined)
    : Promise.resolve();
  const save = () => persist?.save(JSON.stringify(state));
  const wait = <T,>(value: T | (() => T)): Promise<T> =>
    new Promise((resolve, reject) => {
      const run = () => {
        try {
          resolve(typeof value === 'function' ? (value as () => T)() : value);
          save();
        } catch (err) {
          reject(err);
        }
      };
      void ready.then(() => {
        if (latencyMs > 0) setTimeout(run, latencyMs);
        else run();
      });
    });
  const next = () => (state.seq += 1);
  const account = (): CustomerAccount => {
    if (!state.account) throw fail(401, 'CUSTOMER_SESSION_ENDED', 'Signed out');
    return state.account;
  };
  // The ₹499 first hire (1–2 Dec): the pretend payment counts as paid by the bank 20 seconds after "Pay".
  const firstHireRow = (profileId: string) => {
    const home = state.homes[profileId];
    if (!home || home.kind !== 'business') throw fail(400, 'PROFILE_KIND_MISMATCH', 'Not a business');
    state.firstHire ??= {};
    return (state.firstHire[profileId] ??= { plan: 'starter', paymentAt: null, paidAt: null });
  };
  const firstHireView = (profileId: string): FirstHireStatus => {
    const row = firstHireRow(profileId);
    const home = state.homes[profileId] as BusinessHome;
    if (row.paymentAt && !row.paidAt && Date.now() - row.paymentAt > 20_000) row.paidAt = row.paymentAt + 20_000;
    const signed = home.tracker.agreement === 'signed';
    return {
      businessCode: home.code ?? 'BZ-00000',
      required: signed,
      agreementSigned: signed,
      agreementVersion: signed ? '1.4' : null,
      plan: row.plan,
      planLocked: false,
      firstHireFeePaise: 49_900,
      laterHireFeePercent: 15,
      gstPercent: 0,
      paid: Boolean(row.paidAt),
      paidAt: row.paidAt ? new Date(row.paidAt).toISOString() : null,
      paidOutside: false,
      payment: row.paymentAt
        ? {
            code: 'PAY-FH-1',
            status: row.paidAt ? 'succeeded' : 'pending',
            amountPaise: 49_900,
            ...(row.paidAt
              ? {}
              : {
                  upiUri: 'upi://pay?pa=laboura@bank&pn=Laboura&am=499.00&tr=FH49900',
                  qrSvg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><rect width="10" height="10" fill="#eee"/></svg>',
                }),
          }
        : null,
      refund: { days: 15, turnDowns: 2, after: row.paidAt ? new Date(row.paidAt + 15 * 86_400_000).toISOString() : null },
      guarantee: { windowDays: 60, freeReplacements: 2, searchDays: 15 },
      firstPlacement: null,
    };
  };
  const snapshot = (): CustomerAccount => JSON.parse(JSON.stringify(account())) as CustomerAccount;
  const addProfile = (kind: ProfileKind, displayName: string, home: ProfileHome, code: string | null): ProfileSummary => {
    const profile: ProfileSummary = { id: `p-${next()}`, kind, code, displayName, stage: 'verifying' };
    if (kind === 'business') profile.businessRole = 'owner';
    account().profiles.push(profile);
    account().lastProfileId = profile.id;
    state.homes[profile.id] = home;
    return profile;
  };
  const jobSeekerHome = (firstName: string, code: string): JobSeekerHome => ({
    kind: 'job_seeker',
    code,
    firstName,
    steps: { phone: 'done', profile: 'done', consent: 'not_started', selfie: 'not_started', idCheck: 'not_started', payment: 'not_started' },
    stuckReason: null,
    payment: { status: 'not_paid', amountPaise: 49_900 },
    guarantee: { status: 'not_started', day: null, totalDays: 30, endsOn: null, hits: 0, maxHits: 3 },
    interview: null,
    refund: null,
  });
  const setStage = (profileId: string, stage: ProfileSummary['stage']) => {
    const p = account().profiles.find((x) => x.id === profileId);
    if (p) p.stage = stage;
  };

  // The pretend steps ask whose link it is: the business name and the person who registered it.
  // 26 Nov: the business Home's pretend interviews, and their result from the app.
  onMockInterview(
    (interviewId) => {
      for (const [, home] of Object.entries(state.homes)) {
        if (home.kind !== 'business') continue;
        const iv = home.interviews.find((i) => i.id === interviewId);
        if (iv) return { id: iv.id, candidateFirstName: iv.candidate.firstName, businessName: home.name, job: iv.trade, startsAt: iv.startsAt, endsAt: iv.endsAt, salaryMinPaise: 1_500_000 };
      }
      return null;
    },
    (interviewId, result, reason) => {
      void ready.then(() => {
        for (const [, home] of Object.entries(state.homes)) {
          if (home.kind !== 'business') continue;
          home.interviews = home.interviews.map((i) =>
            i.id === interviewId ? { ...i, state: 'result_sent', result: result as BusinessInterview['result'], resultReason: reason } : i,
          );
        }
        save();
      });
    },
  );

  onMockProfileLookup((profileId) => {
    const home = state.homes[profileId];
    if (!home) return null;
    const name = home.kind === 'business' ? home.name : (state.account?.profiles.find((p) => p.id === profileId)?.displayName ?? '');
    return { name, ownerName: state.ownerNames?.[profileId] ?? null };
  });

  // A step finished on the pretend link endpoints: show it on Home, as the real server does.
  onMockProgress((profileId, event) => {
    void ready.then(() => {
      const home = state.homes[profileId];
      if (!home) return;
      if (home.kind === 'job_seeker') {
        if (event === 'consent') home.steps.consent = 'done';
        if (event === 'selfie') home.steps.selfie = 'done';
        if (event === 'id_check') {
          home.steps.idCheck = 'done';
          // Rev 211: paid and ID passed → the 30 days start now.
          if (home.payment.status === 'paid' && home.guarantee.status === 'waiting_id') {
            home.guarantee = { ...home.guarantee, status: 'running', day: 1, hits: 0, endsOn: new Date(Date.now() + 29 * 86_400_000).toISOString().slice(0, 10) };
            setStage(profileId, 'active');
          }
        }
        if (event === 'terms_accepted') {
          home.steps.payment = 'in_progress';
          home.payment.status = 'confirming';
          setStage(profileId, 'payment');
        }
        if (event === 'paid') {
          home.steps.payment = 'done';
          home.payment.status = 'paid';
          if (home.steps.idCheck === 'done') {
            home.guarantee = { ...home.guarantee, status: 'running', day: 1, hits: 0, endsOn: new Date(Date.now() + 29 * 86_400_000).toISOString().slice(0, 10) };
            setStage(profileId, 'active');
          } else {
            // Rev 211: "Paid, waiting for ID" — the 30 days start once the ID check passes.
            home.guarantee = { ...home.guarantee, status: 'waiting_id', day: null, endsOn: null };
            home.steps.idCheck = 'in_progress';
          }
        }
      } else if (home.kind === 'referral_partner') {
        if (event === 'terms') home.steps.terms = 'done';
        if (event === 'selfie') home.steps.selfie = 'done';
        if (event === 'id_check') home.steps.idCheck = 'done';
        if (event === 'payout') {
          home.steps.upi = 'done';
          home.shareLink = `https://app.laboura.com/r/${home.code ?? 'RF'}`;
          home.documents = [];
          setStage(profileId, 'active');
        }
      } else if (event === 'agreement_signed') {
        // Rev 211: checked automatically after signing (no visit for a shop). The test app then
        // pretends our team booked two interviews from the WhatsApp shortlist (26 Nov).
        home.tracker = { ...home.tracker, agreement: 'signed', approval: 'approved' };
        home.vacancies = home.vacancies.map((v) => (v.status === 'waiting_for_visit' ? { ...v, status: 'open' } : v));
        const trade = home.vacancies[0]?.trade || 'Cook';
        const hour = 3_600_000;
        const ago = Date.now() - 2 * hour;
        const tomorrow = new Date(Date.now() + 24 * hour);
        tomorrow.setMinutes(0, 0, 0);
        home.interviews = [
          {
            id: `iv-${profileId}-1`, vacancyCode: home.vacancies[0]?.code ?? null, trade, startsAt: new Date(ago).toISOString(), endsAt: new Date(ago + hour).toISOString(),
            resultOpensAt: new Date(ago + hour).toISOString(), state: 'result_due', result: null, resultReason: null,
            candidate: { firstName: 'Ravi', age: 27, trade, yearsExperience: 4, languages: ['Kannada', 'Hindi'], photoUrl: null },
          },
          {
            id: `iv-${profileId}-2`, vacancyCode: home.vacancies[0]?.code ?? null, trade, startsAt: tomorrow.toISOString(), endsAt: new Date(tomorrow.getTime() + hour).toISOString(),
            resultOpensAt: new Date(tomorrow.getTime() + hour).toISOString(), state: 'upcoming', result: null, resultReason: null,
            candidate: { firstName: 'Manjunath', age: 31, trade, yearsExperience: 6, languages: ['Kannada', 'Tamil'], photoUrl: null },
          },
        ];
      }
      save();
    });
  });
  const signedIn = (acc: CustomerAccount) => {
    state.account = acc;
    return { accessToken: `mock-token-${next()}`, refreshToken: `mock-refresh-${state.seq}`, account: snapshot() };
  };
  const newAccount = (over: Partial<CustomerAccount>): CustomerAccount => ({
    id: `acc-${next()}`,
    name: null,
    email: null,
    phoneVerified: false,
    phoneLast4: null,
    language: null,
    signInMethods: [],
    profiles: [],
    lastProfileId: null,
    contactMe: false,
    status: 'active',
    ...over,
  });
  const linkAgentRecord = (phone: string) => {
    if (!phone.endsWith('0000') || account().profiles.some((p) => p.kind === 'job_seeker')) return [];
    addProfile('job_seeker', 'Ravi', jobSeekerHome('Ravi', 'JS-1234'), 'JS-1234');
    return [{ kind: 'job_seeker' as const, code: 'JS-1234' }];
  };
  const existing = (kind: ProfileKind) => account().profiles.find((p) => p.kind === kind);


  // ---- App v3 (6 Dec 2026): the job seeker's journey, payments and my requests.
  const hour = 3_600_000;
  const pretendEntry = (over: Partial<JourneyEntry> & Pick<JourneyEntry, 'id' | 'kind' | 'at'>): JourneyEntry => ({
    trade: 'Cook', area: 'JP Nagar', salaryMinPaise: 1_800_000, salaryMaxPaise: 2_200_000, salaryPeriod: 'monthly', startsAt: null, replyDueAt: null,
    businessName: null, address: null, latitude: null, longitude: null, result: null, resultReason: null, selectedSalaryPaise: null, joiningDate: null,
    hit: false, interviewId: null, canReply: false, canAskTimeChange: false, timeChangeRequested: false, cancelReason: null, newStartsAt: null,
    ...over,
  });
  const journeyOf = (profileId: string): Journey => {
    const home = state.homes[profileId];
    if (!home || home.kind !== 'job_seeker') throw fail(400, 'PROFILE_KIND_MISMATCH', 'Not a job seeker');
    state.journeys ??= {};
    const g = home.guarantee;
    const empty: Journey = { guarantee: null, counts: { shared: 0, offers: 0, interviews: 0, hits: g.hits, hitsMax: g.maxHits }, entries: [], hits: [] };
    if (g.status !== 'running' && g.status !== 'placed') return state.journeys[profileId] ?? empty;
    if (!state.journeys[profileId]) {
      // The pretend team shares his profile and makes him an offer as soon as his 30 days start.
      const now = Date.now();
      const tomorrow = new Date(now + 24 * hour);
      tomorrow.setHours(11, 0, 0, 0);
      state.journeys[profileId] = {
        guarantee: null,
        counts: { shared: 0, offers: 0, interviews: 0, hits: 0, hitsMax: g.maxHits },
        entries: [
          pretendEntry({ id: `je-${next()}`, kind: 'offer', at: new Date(now - 2 * hour).toISOString(), startsAt: tomorrow.toISOString(), replyDueAt: new Date(now + 46 * hour).toISOString(), interviewId: `jiv-${profileId}`, canReply: true }),
          pretendEntry({ id: `je-${next()}`, kind: 'shared', at: new Date(now - 26 * hour).toISOString() }),
          pretendEntry({ id: `je-${next()}`, kind: 'shared', at: new Date(now - 50 * hour).toISOString(), area: 'BTM Layout' }),
        ],
        hits: [],
      };
    }
    const j = state.journeys[profileId];
    const day = g.day ?? 1;
    const startsAt = new Date(Date.now() - (day - 1) * 86_400_000);
    j.guarantee = g.status === 'running' ? { day, of: g.totalDays, startsAt: startsAt.toISOString(), endsAt: new Date(startsAt.getTime() + g.totalDays * 86_400_000).toISOString() } : null;
    j.counts = {
      shared: j.entries.filter((e) => e.kind === 'shared').length,
      offers: j.entries.filter((e) => e.kind !== 'shared' && e.kind !== 'joined').length,
      interviews: j.entries.filter((e) => e.kind.startsWith('interview_')).length,
      hits: g.hits,
      hitsMax: g.maxHits,
    };
    return JSON.parse(JSON.stringify(j)) as Journey;
  };
  const answerOffer = (profileId: string, interviewId: string, answer: 'yes' | 'no', confirmHit: boolean): Journey => {
    const home = state.homes[profileId];
    journeyOf(profileId);
    const j = state.journeys?.[profileId];
    const entry = j?.entries.find((e) => e.interviewId === interviewId && e.kind === 'offer');
    if (!home || home.kind !== 'job_seeker' || !j || !entry || !entry.canReply) throw fail(409, 'NOT_ALLOWED', 'This offer can no longer be answered');
    if (answer === 'no' && !confirmHit) throw fail(409, 'CONFIRM_HIT', 'Saying no counts as a hit', { hitsNow: home.guarantee.hits, hitsMax: home.guarantee.maxHits });
    if (answer === 'yes') {
      Object.assign(entry, { kind: 'interview_booked', canReply: false, canAskTimeChange: true, businessName: 'Sri Sai Tea Stall', address: '24, 15th Cross, JP Nagar 6th Phase', latitude: 12.9063, longitude: 77.5857, at: new Date().toISOString() });
      home.interview = { status: 'booked', id: interviewId, canAskTimeChange: true, timeChangeRequested: false, startsAt: entry.startsAt as string, trade: entry.trade, businessName: 'Sri Sai Tea Stall', address: '24, 15th Cross, JP Nagar 6th Phase', latitude: 12.9063, longitude: 77.5857, replyDueAt: null };
    } else {
      Object.assign(entry, { kind: 'offer_declined', canReply: false, hit: true, at: new Date().toISOString() });
      home.guarantee.hits += 1;
      j.hits.unshift({ id: `hit-${next()}`, reason: 'offer_declined', at: new Date().toISOString(), interviewId, reversed: false });
    }
    home.offer = null;
    return journeyOf(profileId);
  };
  const paymentsOf = (profileId: string): PaymentsView => {
    const home = state.homes[profileId];
    if (!home) throw fail(404, 'PROFILE_NOT_FOUND', 'Not found');
    const view: PaymentsView = { due: [], paid: [], refunds: [], payoutDetails: null };
    if (home.kind === 'job_seeker') {
      if (home.payment.status === 'paid') {
        view.paid.push({ id: `pay-${profileId}`, kind: 'job_seeker_fee', amountPaise: home.payment.amountPaise, paidAt: new Date(Date.now() - 86_400_000).toISOString(), method: 'upi', referenceLast4: '4821', receiptUrl: MOCK_SHEET_URL, invoiceUrl: null });
      }
      if (home.refund) {
        view.refunds.push({ id: `ref-${profileId}`, amountPaise: home.refund.amountPaise, status: home.refund.status, dueBy: home.refund.dueOn, paidAt: null, referenceLast4: home.refund.upiRef ? home.refund.upiRef.slice(-4) : null });
      }
    } else if (home.kind === 'business') {
      const fh = state.firstHire?.[profileId];
      if (fh?.paidAt) view.paid.push({ id: `fh-${profileId}`, kind: 'first_hire', amountPaise: 49_900, paidAt: new Date(fh.paidAt).toISOString(), method: 'upi', referenceLast4: '7310', receiptUrl: MOCK_SHEET_URL, invoiceUrl: MOCK_SHEET_URL });
    }
    if (state.payoutSaved?.[profileId]) view.payoutDetails = { type: 'upi', masked: 'ra••••@okaxis' };
    return view;
  };

  // ---- My details (6 Dec 2026): the same locks as the server decides them.
  const JS_IDENTITY = ['name', 'dateOfBirth', 'gender'];
  const JS_MATCHING = ['trades', 'minSalary', 'maxSalary', 'salaryPeriod', 'travelDistanceKm', 'shiftPreference', 'jobType', 'availableFrom', 'locality', 'pincode', 'latitude', 'longitude'];
  const BIZ_CHECKED = ['name', 'legalName', 'ownerName', 'businessType', 'shopNumber', 'street', 'landmark', 'locality', 'pincode', 'latitude', 'longitude', 'address', 'runsFromHome', 'mapsLink'];
  const detailsValues = (profileId: string): Record<string, DetailsValue> => {
    state.details ??= {};
    const saved = state.details[profileId];
    if (saved) return saved;
    const profile = account().profiles.find((p) => p.id === profileId);
    const home = state.homes[profileId];
    if (!profile || !home) throw fail(404, 'PROFILE_NOT_FOUND', 'Not found');
    const values: Record<string, DetailsValue> =
      profile.kind === 'job_seeker'
        ? { name: profile.displayName, dateOfBirth: '1996-05-10', gender: 'male', messageLanguage: 'en', locality: 'BTM Layout', pincode: '560076', latitude: null, longitude: null, travelDistanceKm: 10, trades: [{ trade: 'Cook', years: 3 }], availableFrom: new Date().toISOString().slice(0, 10), minSalary: 1_800_000, maxSalary: 2_200_000, salaryPeriod: 'monthly', shiftPreference: 'day', jobType: 'full_time', spokenLanguages: ['Kannada'] }
        : profile.kind === 'business'
          ? { name: profile.displayName, legalName: '', ownerName: state.ownerNames?.[profileId] ?? '', businessType: 'restaurant_hotel', shopNumber: '', street: '', landmark: '', locality: 'BTM Layout', pincode: '560076', latitude: null, longitude: null, openingTime: '08:00', closingTime: '22:00', employeeCountBand: '6-20', billingName: '', billingAddress: '', billingEmail: '' }
          : { name: profile.displayName, language: 'en', individualRole: 'shop_staff', partnerBusinessType: null, partnerBusinessName: null, locality: 'BTM Layout', pincode: '560076', latitude: null, longitude: null };
    state.details[profileId] = values;
    return values;
  };
  const detailsView = (profileId: string): ProfileDetails => {
    const values = detailsValues(profileId);
    const profile = account().profiles.find((p) => p.id === profileId)!;
    const home = state.homes[profileId];
    const locked: Partial<Record<string, DetailsLockReason>> = {};
    let canEdit = true;
    if (home?.kind === 'job_seeker') {
      const idReason: DetailsLockReason | null = home.steps.idCheck === 'done' ? 'id_verified' : home.idWaitingForTeamLead || home.idPartlyVerified ? 'id_checking' : null;
      if (idReason) for (const k of JS_IDENTITY) locked[k] = idReason;
      if (home.payment.status !== 'not_paid') for (const k of JS_MATCHING) locked[k] = 'paid';
    } else if (home?.kind === 'referral_partner') {
      if (home.steps.idCheck === 'done') locked.name = 'id_verified';
    } else if (home?.kind === 'business') {
      canEdit = (profile.businessRole ?? 'owner') === 'owner' && !profile.branchName;
      if (!canEdit) for (const k of Object.keys(values)) locked[k] = 'owner_only';
      else if (home.tracker.agreement === 'signed') for (const k of BIZ_CHECKED) locked[k] = 'agreement_signed';
    }
    for (const k of Object.keys(locked)) if (!(k in values)) delete locked[k];
    return { profileId, kind: profile.kind, code: profile.code, canEdit, values: JSON.parse(JSON.stringify(values)) as Record<string, DetailsValue>, locked };
  };
  /** The new number's checks (the same for a change and for "lost old number"). */
  const checkNewPhone = (acc: CustomerAccount, newPhone: string) => {
    if (!/^[6-9]\d{9}$/.test(newPhone)) throw fail(400, 'PHONE_INVALID', 'Invalid phone');
    if (acc.phone ? acc.phone === newPhone : acc.phoneLast4 === newPhone.slice(-4)) throw fail(400, 'VALIDATION_FAILED', 'This is already your number', { field: 'newPhone' });
    const other = state.accountsByPhone?.[newPhone];
    // Pretend: a number ending 9999 (or another pretend account's) is in use.
    if ((other && other.id !== acc.id) || newPhone.endsWith('9999')) throw fail(409, 'PHONE_IN_USE', "This number can't be used for your account. Call Laboura for help.");
  };
  const same = (a: DetailsValue | undefined, b: DetailsValue | undefined) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

  return {
    config: () => wait({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: true, otpTestMode: true, referralLeads: true, workerLeftReports: true, jobsAndPeople: true, chat: true, support: { phone: null, email: null }, company: { legalName: 'LABOURA PRIVATE LIMITED', cin: 'U78100KA2026PTC232414', registeredOffice: null, gstin: null, grievanceOfficer: { name: null, phone: null, email: null } } }),

    sendSignInOtp: (phone) =>
      wait(() => {
        if (!/^[6-9]\d{9}$/.test(phone)) throw fail(400, 'PHONE_INVALID', 'Invalid phone');
        state.pendingPhone = phone;
        return otpSent('signin', next());
      }),
    verifySignInOtp: ({ phone, code, contactConsent }) =>
      wait(() => {
        checkOtp({ code });
        state.accountsByPhone ??= {};
        const known = state.accountsByPhone[phone];
        const result = signedIn(known ?? newAccount({ phoneVerified: true, phoneLast4: phone.slice(-4), signInMethods: ['phone'], contactMe: contactConsent }));
        state.accountsByPhone[phone] = account();
        const linked = linkAgentRecord(phone);
        return { ...result, account: snapshot(), linkedExisting: linked };
      }),
    pinStart: (phone) =>
      wait(() => {
        if (!/^[6-9]\d{9}$/.test(phone)) throw fail(400, 'PHONE_INVALID', 'Invalid phone');
        return { state: state.pinsByPhone?.[phone] ? ('enter_pin' as const) : ('create_pin' as const), lockedUntil: null };
      }),
    sendPinCode: () =>
      wait(() => {
        throw fail(409, 'SIGN_IN_BY_PIN', 'Codes are off for now. Use your PIN.');
      }),
    checkPinCode: () =>
      wait(() => {
        throw fail(409, 'SIGN_IN_BY_PIN', 'Codes are off for now. Use your PIN.');
      }),
    pinSet: ({ phone, pin, pinAgain, contactConsent }) =>
      wait(() => {
        if (!/^\d{4}$/.test(pin)) throw fail(400, 'VALIDATION_FAILED', 'Enter 4 digits', { field: 'pin' });
        if (pin !== pinAgain) throw fail(400, 'VALIDATION_FAILED', 'The two PINs are not the same', { field: 'pinAgain' });
        if (state.pinsByPhone?.[phone]) throw fail(409, 'PIN_ALREADY_SET', 'This number already has a PIN. Enter it.');
        state.pinsByPhone = { ...(state.pinsByPhone ?? {}), [phone]: pin };
        state.accountsByPhone ??= {};
        const result = signedIn(newAccount({ phoneVerified: false, pinSet: true, phoneLast4: phone.slice(-4), signInMethods: ['phone'], contactMe: contactConsent }));
        state.accountsByPhone[phone] = account();
        return { ...result, account: snapshot(), linkedExisting: [] };
      }),
    pinSignIn: ({ phone, pin }) =>
      wait(() => {
        if (state.pinsByPhone?.[phone] !== pin) throw fail(400, 'PIN_INVALID', 'Wrong number or PIN');
        const known = state.accountsByPhone?.[phone];
        const result = signedIn(known ?? newAccount({ phoneLast4: phone.slice(-4), signInMethods: ['phone'] }));
        return { ...result, account: snapshot(), linkedExisting: [] };
      }),
    signInWithGoogle: () => wait(() => signedIn(newAccount({ name: 'Test Person', email: 'test.person@example.com', signInMethods: ['google'] }))),
    signInWithApple: ({ name }) => wait(() => signedIn(newAccount({ name, signInMethods: ['apple'] }))),
    signOut: () =>
      wait(() => {
        // Keep the latest copy for the next sign-in with the same mobile.
        const current = state.account;
        if (current && state.accountsByPhone) {
          for (const [phone, acc] of Object.entries(state.accountsByPhone)) if (acc.id === current.id) state.accountsByPhone[phone] = current;
        }
        state.account = null;
      }),

    me: () => wait(snapshot),
    updateMe: ({ language, contactMe }) =>
      wait(() => {
        if (language) account().language = language;
        if (contactMe !== undefined) account().contactMe = contactMe;
        return snapshot();
      }),
    setLastProfile: (profileId) =>
      wait(() => {
        account().lastProfileId = profileId;
      }),
    sendPhoneOtp: ({ phone, contactConsent }) =>
      wait(() => {
        account().contactMe = contactConsent || account().contactMe;
        state.pendingPhone = phone;
        return otpSent('phone', next());
      }),
    verifyPhoneOtp: ({ phone, code }) =>
      wait(() => {
        checkOtp({ code });
        const acc = account();
        acc.phoneVerified = true;
        acc.phoneLast4 = phone.slice(-4);
        acc.signInMethods = Array.from(new Set([...acc.signInMethods, 'phone' as const]));
        const linked = linkAgentRecord(phone);
        return { account: snapshot(), linkedExisting: linked, session: null };
      }),
    sendStepUp: (purpose) =>
      wait(() => {
        account();
        return otpSent(purpose, next());
      }),

    verifyStepUp: (purpose, otp) =>
      wait(() => {
        account();
        checkOtp(otp);
        state.stepUp = purpose;
      }),

    profileDetails: (profileId) => wait(() => detailsView(profileId)),
    updateProfileDetails: (profileId, changes) =>
      wait(() => {
        const before = detailsView(profileId);
        const values = detailsValues(profileId);
        for (const [key, value] of Object.entries(changes)) {
          if (!(key in before.values)) throw fail(400, 'VALIDATION_FAILED', `${key} cannot be changed here`, { field: key });
          const reason = before.locked[key];
          if (reason && !same(before.values[key], value)) throw fail(409, 'FIELD_LOCKED', `${key} is locked`, { field: key, reason });
        }
        if (typeof changes.dateOfBirth === 'string') {
          const [y, m, d] = changes.dateOfBirth.split('-').map(Number);
          const now = new Date();
          let age = now.getUTCFullYear() - y;
          if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
          if (age < 18) throw fail(422, 'UNDER_18', 'You must be 18 or older');
        }
        if (typeof changes.name === 'string' && changes.name.trim().length < 2) throw fail(400, 'VALIDATION_FAILED', 'name is too short', { field: 'name' });
        Object.assign(values, changes);
        // Names show at once on My profiles and Home.
        const profile = account().profiles.find((p) => p.id === profileId)!;
        const home = state.homes[profileId];
        if (typeof changes.name === 'string') {
          const name = changes.name.trim();
          if (profile.kind === 'job_seeker') {
            profile.displayName = name.split(/\s+/)[0] ?? name;
            if (home?.kind === 'job_seeker') home.firstName = profile.displayName;
          } else {
            profile.displayName = name;
            if (home && home.kind !== 'job_seeker') home.name = name;
          }
        }
        return detailsView(profileId);
      }),
    sendPhoneChangeOtp: (newPhone) =>
      wait(() => {
        const acc = account();
        if (state.stepUp !== 'change_phone') throw fail(403, 'STEP_UP_REQUIRED', 'Confirm with a fresh code sent to your mobile', { purpose: 'change_phone' });
        checkNewPhone(acc, newPhone);
        state.pendingPhone = newPhone;
        return otpSent('change-phone', next());
      }),
    verifyPhoneChange: ({ newPhone, code }) =>
      wait(() => {
        const acc = account();
        if (state.stepUp !== 'change_phone') throw fail(403, 'STEP_UP_REQUIRED', 'Confirm with a fresh code sent to your mobile', { purpose: 'change_phone' });
        checkOtp({ code });
        state.accountsByPhone ??= {};
        for (const [phone, known] of Object.entries(state.accountsByPhone)) if (known.id === acc.id) delete state.accountsByPhone[phone];
        acc.phone = newPhone;
        acc.phoneLast4 = newPhone.slice(-4);
        acc.phoneVerified = true;
        state.accountsByPhone[newPhone] = acc;
        state.stepUp = null;
        return snapshot();
      }),
    sendLostOldPhoneOtp: (newPhone) =>
      wait(() => {
        checkNewPhone(account(), newPhone);
        state.pendingPhone = newPhone;
        return otpSent('lost-old', next());
      }),
    requestLostOldPhoneChange: ({ code }) =>
      wait(() => {
        account();
        checkOtp({ code });
        const alreadyOpen = state.lostOldOpen === true;
        state.lostOldOpen = true;
        return { requested: true, alreadyOpen };
      }),

    startSignup: (kind) => wait(() => ({ existingProfileId: kind === 'business' ? null : (existing(kind)?.id ?? null) })),
    formOptions: () => wait(options),
    places: (query) => wait(options.areas.filter((a) => a.name.toLowerCase().includes(query.toLowerCase())).map((a) => ({ name: a.name, city: 'Bengaluru', latitude: a.latitude, longitude: a.longitude }))),
    chat: () => wait(() => chatPage),
    chatUnread: () => wait(0),
    sendChat: ({ text, toTeam, assistantAgreed }) =>
      wait(() => {
        const old = chatPage.chat && chatPage.chat.status !== 'closed' ? chatPage.chat : { id: `chat-${next()}`, status: 'assistant' as const, messages: [] };
        const line = (sender: 'customer' | 'assistant', words: string) => ({ id: `m-${next()}`, sender, text: words, at: new Date().toISOString(), reported: false, name: null });
        const team = toTeam === true || old.status !== 'assistant';
        chatPage = {
          ...chatPage,
          assistant: { ...chatPage.assistant, agreed: chatPage.assistant.agreed || assistantAgreed === true },
          chat: { ...old, status: team ? 'waiting' : 'assistant', messages: [...old.messages, line('customer', text), ...(team ? [] : [line('assistant', 'Your ID check is done by scanning the QR on your Aadhaar card. Open Me and tap Check my ID.')])] },
        };
        return chatPage;
      }),
    chatPerson: () => wait(() => (chatPage = { ...chatPage, chat: chatPage.chat ? { ...chatPage.chat, status: 'waiting' } : null })),
    chatRead: () => wait(undefined),
    chatClose: () => wait(() => (chatPage = { ...chatPage, chat: chatPage.chat ? { ...chatPage.chat, status: 'closed' } : null })),
    reportAnswer: (id) => wait(() => (chatPage = { ...chatPage, chat: chatPage.chat ? { ...chatPage.chat, messages: chatPage.chat.messages.map((m) => (m.id === id ? { ...m, reported: true } : m)) } : null })),
    findShops: (text) => wait(/tiffin/i.test(text) ? [{ placeId: 'mock-shop-1', name: 'Example Tiffins', area: '4th Cross, BTM Layout, Bengaluru' }, { placeId: 'mock-shop-2', name: 'Example Tiffins and Meals', area: 'Jayanagar, Bengaluru' }] : []),
    pickShop: () => wait({ latitude: 12.9166, longitude: 77.6101, address: '12, 4th Cross, BTM Layout, Bengaluru 560076', shopNumber: '12', street: '4th Cross', area: 'BTM Layout', pincode: '560076', mapsLink: 'https://www.google.com/maps/search/?api=1&query=12.9166,77.6101&query_place_id=mock-shop-1' }),
    placesAround: () => wait([{ name: 'BTM Layout', km: 1.2 }, { name: 'Jayanagar', km: 2.6 }, { name: 'JP Nagar 1st Phase', km: 3.4 }, { name: 'Koramangala', km: 4.1 }, { name: 'HSR Layout', km: 6.2 }]),
    ageCheck: (dateOfBirth) =>
      wait(() => {
        const [y, m, d] = dateOfBirth.split('-').map(Number);
        const now = new Date();
        let age = now.getUTCFullYear() - y;
        if (now.getUTCMonth() + 1 < m || (now.getUTCMonth() + 1 === m && now.getUTCDate() < d)) age -= 1;
        return { adult: age >= 18 };
      }),
    registerJobSeeker: (form, otp) =>
      wait(() => {
        checkOtp(otp);
        const found = existing('job_seeker');
        if (found) return { profile: found, existing: true };
        const firstName = form.fullName.trim().split(/\s+/)[0] ?? form.fullName;
        const code = `JS-${2000 + next()}`;
        const added = addProfile('job_seeker', firstName, jobSeekerHome(firstName, code), code);
        state.details = {
          ...state.details,
          [added.id]: {
            name: form.fullName, dateOfBirth: form.dateOfBirth, gender: form.gender, messageLanguage: form.messageLanguage, locality: form.area, pincode: form.pincode,
            latitude: form.pin?.latitude ?? null, longitude: form.pin?.longitude ?? null, travelDistanceKm: form.travelKm,
            trades: (form.trades ?? []).map((t) => ({ trade: t.trade === 'other' ? (t.otherName ?? '') : t.trade, years: t.years })), availableFrom: form.availableFrom,
            minSalary: form.salaryMinPaise, maxSalary: form.salaryMaxPaise, salaryPeriod: form.salaryPeriod, shiftPreference: form.shift, jobType: form.jobType, spokenLanguages: form.languagesSpoken ?? [],
          },
        };
        return { profile: added, existing: false };
      }),
    registerBusiness: (form, otp) =>
      wait(() => {
        checkOtp(otp);
        const code = `BZ-${3000 + next()}`;
        const contactName = form.contactName?.trim() || null;
        const home: BusinessHome = {
          kind: 'business',
          code,
          name: form.boardName,
          tracker: { phoneVerified: true, agreement: 'not_signed', visit: 'not_booked', visitAt: null, visitAgentFirstName: null, approval: 'waiting' }, // rev 211: an app sign-up gets no visit
          interviews: [],
          vacancies: form.staffNeeded.map((row) => ({
            id: `v-${next()}`,
            code: null,
            trade: row.trade,
            roleTitle: null,
            openings: row.count,
            salaryMinPaise: row.salaryMinPaise,
            salaryMaxPaise: row.salaryMaxPaise,
            salaryPeriod: 'monthly',
            status: 'draft',
            belowLegalMinimum: row.salaryMinPaise < (options.trades.find((t) => t.name === row.trade)?.legalMinimumPaise ?? 0),
          })),
          // One made-up worker, so "Report a worker left" can be tried with pretend data.
          counts: { interviewsUpcoming: 0, placements: 1, workersPlaced: 1 },
        };
        const added = addProfile('business', form.boardName, home, code);
        if (contactName) state.ownerNames = { ...state.ownerNames, [added.id]: contactName };
        state.details = {
          ...state.details,
          [added.id]: {
            name: form.boardName, legalName: form.legalName, ownerName: form.contactRole === 'owner' ? (contactName ?? '') : '', contactPersonName: contactName ?? '', businessType: form.businessType,
            shopNumber: form.shopNumber, street: form.street, landmark: form.landmark, locality: form.area, pincode: form.pincode,
            latitude: form.pin?.latitude ?? null, longitude: form.pin?.longitude ?? null, openingTime: form.openingTime, closingTime: form.closingTime,
            employeeCountBand: form.employeeBand, billingName: '', billingAddress: '', billingEmail: form.billingEmail,
          },
        };
        return { profile: added, existing: false };
      }),
    registerReferralPartner: (form, otp) =>
      wait(() => {
        checkOtp(otp);
        const found = existing('referral_partner');
        if (found) return { profile: found, existing: true };
        const code = `RF-${4000 + next()}`;
        const home: ReferralHome = {
          kind: 'referral_partner',
          code,
          name: form.name,
          paused: false,
          pausedReason: null,
          steps: { terms: 'not_started', selfie: 'not_started', idCheck: 'not_started', upi: 'not_started' },
          stuckReason: null,
          shareLink: null,
          referrals: [],
          money: { rewardPaise: 15_000, duePaise: 0, approvedPaise: 0, paidPaise: 0, yearTotalPaise: 0, payouts: [] },
          documents: [],
        };
        const added = addProfile('referral_partner', form.name, home, code);
        state.details = {
          ...state.details,
          [added.id]: {
            name: form.name, language: form.messageLanguage, individualRole: form.partnerType === 'individual' ? (form.individualKind ?? null) : null,
            partnerBusinessType: form.partnerType === 'business' ? (form.businessType ?? null) : null, partnerBusinessName: form.partnerType === 'business' ? (form.businessName ?? null) : null,
            locality: form.area, pincode: form.pincode, latitude: form.pin?.latitude ?? null, longitude: form.pin?.longitude ?? null,
          },
        };
        return { profile: added, existing: false };
      }),
    // The steps themselves run on the pretend link endpoints (src/verify/mockSteps.ts), which report
    // each finished step back here (onMockProgress below) — opening the steps changes nothing by itself.
    sheetLink: (profileId) =>
      wait(() => {
        if (!state.homes[profileId]) throw fail(404, 'PROFILE_NOT_FOUND', 'Not found');
        return { url: MOCK_SHEET_URL };
      }),
    myPermissions: () => wait(() => null),
    setPermission: () => wait(() => []),
    signedCopies: (profileId) =>
      wait(() => {
        if (!state.homes[profileId]) throw fail(404, 'PROFILE_NOT_FOUND', 'Not found');
        return [];
      }),
    payoutLink: (profileId) =>
      wait(() => {
        const home = state.homes[profileId];
        if (!home) throw fail(404, 'PROFILE_NOT_FOUND', 'Not found');
        // App v3 (6 Dec 2026): a partner changes his UPI here too (the server keeps the 48-hour wait).
        state.payoutSaved ??= {};
        state.payoutSaved[profileId] = true;
        return { url: `https://app.laboura.com/p/payout/mockpayout${profileId.replace(/[^A-Za-z0-9]/g, '').padEnd(12, '0')}` };
      }),
    interviewResultLink: (profileId, interviewId) =>
      wait(() => {
        const home = state.homes[profileId];
        const iv = home?.kind === 'business' ? home.interviews.find((i) => i.id === interviewId) : null;
        if (!iv) throw fail(404, 'NOT_ALLOWED', 'That interview is not one of yours');
        if (iv.state !== 'result_due') throw fail(409, 'NOT_ALLOWED', 'You can give the result after the interview');
        return { url: `https://app.laboura.com/p/interview-result/${mockInterviewToken(interviewId)}` };
      }),
    askInterviewTimeChange: (profileId, interviewId, text) =>
      wait((): TimeChangeRequestResult => {
        const home = state.homes[profileId];
        if (text && text.trim().length > 300) throw fail(400, 'VALIDATION_FAILED', 'Keep it under 300 characters');
        const mine = home?.kind === 'business'
          ? home.interviews.find((i) => i.id === interviewId)
          : home?.kind === 'job_seeker' && home.interview?.id === interviewId ? home.interview : null;
        if (!mine) throw fail(404, 'NOT_ALLOWED', 'That interview is not one of yours');
        if (!mine.canAskTimeChange) throw fail(409, 'NOT_ALLOWED', 'This interview can no longer be changed');
        const alreadyAsked = mine.timeChangeRequested === true;
        mine.timeChangeRequested = true;
        return { interviewId, requested: true, alreadyAsked };
      }),

    home: (profileId) =>
      wait(() => {
        account();
        const home = state.homes[profileId];
        if (!home) throw fail(404, 'PROFILE_NOT_FOUND', 'Not found');
        return JSON.parse(JSON.stringify(home)) as ProfileHome;
      }),

    reuseDetails: (profileId) =>
      wait((): ReusableDetails => {
        const profile = account().profiles.find((p) => p.id === profileId);
        if (!profile) throw fail(404, 'PROFILE_NOT_FOUND', 'Profile not found');
        const home = state.homes[profileId];
        const business = home?.kind === 'business';
        const name = business ? (state.ownerNames?.[profileId] ?? null) : profile.displayName;
        return { kind: profile.kind, name, area: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857, businessName: business ? home.name : null };
      }),
    firstHire: (profileId) => wait(() => firstHireView(profileId)),
    chooseFirstHirePlan: (profileId, plan) =>
      wait(() => {
        if (plan !== 'starter' && plan !== 'guarantee') throw fail(400, 'VALIDATION_FAILED', "plan must be 'starter' (₹499) or 'guarantee' (15%)");
        firstHireRow(profileId).plan = plan;
        return firstHireView(profileId);
      }),
    payFirstHire: (profileId) =>
      wait(() => {
        const view = firstHireView(profileId);
        if (!view.agreementSigned) throw fail(400, 'VALIDATION_FAILED', 'Sign the agreement first, then pay the ₹499');
        if (view.paid) throw fail(409, 'NOT_ALLOWED', 'The ₹499 first-hire payment is already paid');
        const row = firstHireRow(profileId);
        row.paymentAt ??= Date.now();
        return firstHireView(profileId);
      }),
    addFirstHireGuarantee: (profileId) =>
      wait(() => {
        firstHireView(profileId);
        throw fail(409, 'NOT_ALLOWED', 'No one has been selected yet: choose 15% before the first person is selected.');
      }),
    workers: (profileId) =>
      wait(() => {
        const home = state.homes[profileId];
        if (!home || home.kind !== 'business') throw fail(400, 'PROFILE_KIND_MISMATCH', 'Not a business');
        const today = new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);
        const joined = new Date(Date.now() + 330 * 60_000 - 10 * 86_400_000).toISOString().slice(0, 10);
        const last = new Date(Date.now() + 330 * 60_000 + 50 * 86_400_000).toISOString().slice(0, 10);
        const reports = state.workerReports[profileId] ?? [];
        const open = reports.some((r) => r.status === 'open');
        const worker: PlacedWorker = {
          placementId: 'pl-mock-1', placementCode: 'PL-00001', workerFirstName: 'Ravi', trade: 'Cook', joinedOn: joined, joiningOn: joined,
          neverJoined: false, guaranteeLastDay: last, leftOnEarliest: joined, leftOnLatest: today, state: open ? 'reported' : 'can_report',
        };
        const answer: WorkersAnswer = {
          open: true,
          reasons: {
            covered: ['resigned', 'absconded_3_days', 'serious_misconduct', 'repeated_absence', 'skill_gap_15_days', 'misrepresentation', 'medically_unfit_or_relocated'],
            notCovered: ['business_closed', 'role_changed', 'salary_unpaid', 'unsafe_workplace', 'fired_without_reason', 'hired_own_person'],
            neverJoined: ['never_joined'],
          },
          reportWithinDays: 7,
          windowDays: 60,
          workers: [worker],
          reports: [...reports],
        };
        return answer;
      }),
    reportWorkerLeft: (profileId, placementId, input) =>
      wait(() => {
        if (placementId !== 'pl-mock-1') throw fail(404, 'PROFILE_NOT_FOUND', 'Worker not found');
        const list = (state.workerReports[profileId] ??= []);
        const open = list.find((r) => r.status === 'open');
        if (open) return { reportId: open.id, status: open.status };
        const report: WorkerLeftReport = {
          id: `wl-${next()}`, placementCode: 'PL-00001', workerFirstName: 'Ravi', workerLeftOn: input.workerLeftOn,
          reason: input.reason, status: 'open', claimDecision: null, reportedAt: new Date().toISOString(),
        };
        list.unshift(report);
        return { reportId: report.id, status: report.status };
      }),

    referralLeads: (profileId) =>
      wait(() => ({ open: true, leads: (state.leads[profileId] ?? []).map(({ phone: _phone, ...lead }) => lead) })),
    sendReferralLead: (profileId, input) =>
      wait(() => {
        const list = (state.leads[profileId] ??= []);
        const same = list.find((l) => l.phone === input.phone);
        if (same) return { leadId: same.id, stage: same.stage };
        const lead = { id: `lead-${next()}`, firstName: input.name.trim().split(/\s+/)[0] ?? null, kind: input.kind ?? null, stage: 'with_team' as const, sentAt: new Date().toISOString(), phone: input.phone };
        list.unshift(lead);
        return { leadId: lead.id, stage: lead.stage };
      }),
    shifts: (profileId) => wait(() => [...(state.shifts[profileId] ?? [])]),
    addShift: (profileId, input) =>
      wait(() => {
        const list = (state.shifts[profileId] ??= []);
        if (list.some((s) => s.name.toLowerCase() === input.name.toLowerCase())) throw fail(409, 'VALIDATION_FAILED', 'This business already has a shift with this name');
        const [sh, eh] = [Number(input.startTime.slice(0, 2)), Number(input.endTime.slice(0, 2))];
        const shift: BusinessShift = {
          id: `sh-${next()}`, ...input, label: `${input.name} ${input.startTime}–${input.endTime}`,
          category: sh >= 20 || sh < 4 || (eh <= sh && eh >= 2) ? 'night' : 'day',
        };
        list.push(shift);
        return shift;
      }),
    removeShift: (profileId, shiftId) =>
      wait(() => {
        state.shifts[profileId] = (state.shifts[profileId] ?? []).filter((s) => s.id !== shiftId);
      }),
    createVacancy: (profileId, draft) =>
      wait(() => {
        const home = state.homes[profileId];
        if (!home || home.kind !== 'business') throw fail(400, 'PROFILE_KIND_MISMATCH', 'Not a business');
        const trade = options.trades.find((t) => t.name === draft.trade);
        const monthly = draft.salaryPeriod === 'daily' ? draft.salaryMinPaise * 26 : draft.salaryMinPaise;
        const below = !!trade && monthly < trade.legalMinimumPaise;
        const vacancy: VacancySummary = {
          id: `v-${next()}`,
          code: null,
          trade: draft.trade,
          roleTitle: draft.roleTitle,
          openings: draft.openings,
          salaryMinPaise: draft.salaryMinPaise,
          salaryMaxPaise: draft.salaryMaxPaise,
          salaryPeriod: draft.salaryPeriod,
          status: 'draft',
          belowLegalMinimum: below,
          legalMinimumPaise: below ? (trade?.legalMinimumPaise ?? null) : null,
        };
        home.vacancies.push(vacancy);
        return vacancy;
      }),
    confirmVacancy: (profileId, draftId, { otp, ownerToldMinimumWage }) =>
      wait(() => {
        if (otp) checkOtp(otp);
        const home = state.homes[profileId];
        const vacancy = home && home.kind === 'business' ? home.vacancies.find((v) => v.id === draftId) : undefined;
        if (!vacancy || home.kind !== 'business') throw fail(404, 'PROFILE_NOT_FOUND', 'Not found');
        if (vacancy.belowLegalMinimum && !ownerToldMinimumWage) {
          const legal = options.trades.find((t) => t.name === vacancy.trade)?.legalMinimumPaise ?? 0;
          throw fail(409, 'BELOW_MINIMUM_WAGE_TICK_REQUIRED', 'Tick required', { legalMinimumPaise: legal });
        }
        vacancy.status = home.tracker.visit === 'done' && home.tracker.approval === 'approved' ? 'open' : 'waiting_for_visit';
        vacancy.code = `VC-${5000 + next()}`;
        return { ...vacancy };
      }),

    journey: (profileId) => wait(() => journeyOf(profileId)),
    replyToOffer: (profileId, interviewId, reply) => wait(() => answerOffer(profileId, interviewId, reply.answer, reply.confirmHit === true)),
    payments: (profileId) => wait(() => paymentsOf(profileId)),
    callbackRequests: () => wait(() => [...(state.callbacks ?? [])]),
    requestCallback: (request) =>
      wait(() => {
        state.callbacks ??= [];
        const open = state.callbacks.find((c) => c.status === 'open' || c.status === 'assigned');
        if (open) return { id: open.id };
        const item: CallbackRequestItem = { id: `cb-${next()}`, topic: request.topic as CallbackTopic, status: 'open', preferredFrom: request.from ?? null, preferredTo: request.to ?? null, createdAt: new Date().toISOString(), doneAt: null };
        state.callbacks.unshift(item);
        return { id: item.id };
      }),
    deletionInfo: () =>
      wait(() => ({
        guaranteeRunning: Object.values(state.homes).some((h) => h.kind === 'job_seeker' && (h.guarantee.status === 'running' || h.payment.status === 'confirming')),
        kept: ['payments', 'invoices'],
        openRequest: false,
        canDeleteNow: true,
        blockers: [],
      })),
    legalDocument: () =>
      wait(() => ({
        version: '1.1',
        title: 'Job Seeker Terms, Consent and Privacy Notice',
        summary: ['You pay <strong>₹499</strong> once to register.'],
        bodyHtml: '<section><h3>1. What Laboura does</h3><p>Full terms.</p></section>',
        consents: [
          { purpose: 'job_matching', required: true, title: '1. Job matching', description: 'I consent to Laboura matching my profile.' },
          { purpose: 'promotions', required: false, title: '6. Promotions (optional)', description: 'Offers and news.' },
        ],
      })),
    acceptTerms: (profileId, { otp }) =>
      wait(() => {
        checkOtp(otp);
        const home = state.homes[profileId] as ProfileHome | undefined;
        if (home?.legal) home.legal = { ...home.legal, acceptedVersion: home.legal.currentVersion, needsReconsent: false };
        return { version: '1.1' };
      }),
    requestDeletion: ({ otp, acceptGuaranteeLoss }) =>
      wait(() => {
        checkOtp(otp);
        const running = Object.values(state.homes).some((h) => h.kind === 'job_seeker' && h.guarantee.status === 'running');
        if (running && !acceptGuaranteeLoss) throw fail(409, 'GUARANTEE_WARNING_REQUIRED', 'Warning required');
        state.account = null;
        return { status: 'requested' as const };
      }),
    deleteNow: ({ otp, acceptGuaranteeLoss }) =>
      wait(() => {
        checkOtp(otp);
        const running = Object.values(state.homes).some((h) => h.kind === 'job_seeker' && h.guarantee.status === 'running');
        if (running && !acceptGuaranteeLoss) throw fail(409, 'GUARANTEE_WARNING_REQUIRED', 'Warning required');
        state.account = null;
        return { status: 'done' as const, kept: ['payments' as const, 'invoices' as const] };
      }),
    cancelDeletion: () => wait(() => undefined),

    // v3 (6 Dec 2026): business and partner screens (src/api/v3b.ts).
    ...mockBusinessPartnerApi({
      wait,
      fail,
      checkOtp,
      home: (profileId) => state.homes[profileId],
      myProfileId: () => state.account?.lastProfileId ?? null,
      businessRole: (profileId) => state.account?.profiles.find((p) => p.id === profileId)?.businessRole ?? 'owner',
    }),
    // 25 Dec 2026: jobs for me, people for my vacancy, Interested (src/api/interest.ts).
    ...mockInterestApi({ wait, fail, home: (profileId) => state.homes[profileId] }),
    ...mockMeetingsApi(notYet),
    ...mockShopCheckApi(notYet),
  };
}
