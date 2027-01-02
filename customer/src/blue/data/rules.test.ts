import { ApiError } from '@/api/errors';
import type { ApplicationsAnswer, ApplyStatus } from '@/api/blue';
import type { Match, MeetingState } from '@/api/meetings';
import type { AppConfig, JobSeekerHome } from '@/api/types';
import type { RegistrationStatus } from '@/verify/types';
import { alertScreen } from './alertScreen';
import { isOff, problemOf, toLoad } from './core';
import { toJob } from './interest';
import { buildApplications } from './useApplications';
import { flagsOf } from './useFlags';
import { filterJobs } from './useJobs';
import { beforePay, clash } from './useMeetings';
import { bankOf, moneyBack, moneyBackOf, upiOf } from './usePayments';
import { complaintMissing } from './useRequests';
import { beforeApply, idNumberOk, stageOf, stageOfApply } from './useSeekerPay';
import { easyPin, mobileOf } from './useSignIn';
import { ageOn, dayKey, toBlurredPin, toMeetingTime } from './when';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const NOW = Date.parse('2027-01-02T09:00:00Z');
const refused = (status: number, code: string | null, more: Record<string, unknown> = {}) => new ApiError({ status, messages: ['for staff only'], body: { code, ...more } });

describe('problems and switches', () => {
  it('never shows the server sentence, and says what the code means', () => {
    expect(problemOf(refused(409, 'SOMETHING_NEW')).text).not.toContain('staff');
    expect(problemOf(refused(400, 'PIN_INVALID', { attemptsLeft: 2 }))).toMatchObject({ text: 'Wrong PIN. {n} tries left.', vars: { n: 2 } });
    expect(problemOf(refused(409, 'PAY_FIRST'), { PAY_FIRST: 'Pay first.' }).text).toBe('Pay first.');
    expect(problemOf(new ApiError({ status: 0, messages: [''], isNetworkError: true })).offline).toBe(true);
  });
  it('a switched-off call is not an error, and a missing record is not "switched off"', () => {
    expect(isOff(refused(404, 'FEATURE_OFF'))).toBe(true);
    expect(isOff(refused(404, 'VACANCY_NOT_FOUND'))).toBe(false);
    const query = { data: undefined, error: refused(404, 'FEATURE_OFF'), isError: true, isFetching: false, refetch: async () => undefined };
    expect(toLoad(query, (x) => x)).toMatchObject({ available: false, error: null, loading: false });
  });
  it('what the config does not say is off', () => {
    expect(flagsOf({ googleSignIn: true } as AppConfig)).toMatchObject({ signIn: 'code', pay: false, payToApply: false, stagedPermissions: false });
    expect(flagsOf({ signInMode: 'pin' } as AppConfig).signIn).toBe('pin');
    expect(flagsOf({ signInMode: 'pin', pinNeedsCode: true } as AppConfig).signIn).toBe('code_then_pin');
    expect(flagsOf({ signInMode: 'pin', codeSignIn: true } as AppConfig).signIn).toBe('code');
    expect(flagsOf(null).signIn).toBeNull();
  });
});

describe('typed values', () => {
  it('reads a mobile number, a PIN, an ID and a payout', () => {
    expect(mobileOf('+91 98765 43210')).toBe('9876543210');
    expect(easyPin('1111')).toBe(true);
    expect(easyPin('4321')).toBe(true);
    expect(easyPin('4927')).toBe(false);
    expect(idNumberOk('pan', 'abcde1234f')).toBe(true);
    expect(idNumberOk('pan', 'abcde123')).toBe(false);
    expect(upiOf(' ravi@okbank ')).toEqual({ method: 'upi', upiId: 'ravi@okbank' });
    expect(bankOf('1234', 'HDFC0001234')).toBeNull();
  });
  it('keeps phone and ID numbers out of a complaint', () => {
    expect(complaintMissing('short')).not.toBeNull();
    expect(complaintMissing('He asked me to call 98765 43210 and pay')).toMatch(/Do not write/);
    expect(complaintMissing('He asked me for 500 rupees at the shop')).toBeNull();
  });
  it('days are days in India', () => {
    expect(dayKey(Date.parse('2027-01-01T19:00:00Z'))).toBe('2027-01-02');
    expect(toMeetingTime(Date.parse('2027-01-02T20:00:00Z'))).toEqual({ date: '2027-01-03', time: '01:30' });
    expect(ageOn('2009-01-03', '2027-01-02')).toBe(17);
    expect(ageOn('2009-01-02', '2027-01-02')).toBe(18);
    expect(toBlurredPin({ latitude: 12.927891, longitude: 77.583219 })).toEqual({ latitude: 12.928, longitude: 77.583 });
  });
});

const home = (more: Partial<JobSeekerHome> = {}): JobSeekerHome =>
  ({
    kind: 'job_seeker', code: 'JS-1', firstName: 'Ravi', steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'done', idCheck: 'not_started', payment: 'not_started' }, stuckReason: null,
    payment: { status: 'not_paid', amountPaise: 49900 }, guarantee: { status: 'not_started', day: null, totalDays: 30, endsOn: null, hits: 0, maxHits: 3 }, interview: null, refund: null, ...more,
  }) as JobSeekerHome;
const steps = (more: Partial<JobSeekerHome['steps']>) => ({ ...home().steps, ...more });

describe('before an application goes', () => {
  it('sends the person to the one page that comes next, and never to pay twice', () => {
    expect(beforeApply(home())).toBe('J20-Pay499');
    expect(beforeApply(home({ payment: { status: 'confirming', amountPaise: 49900 } }))).toBe('J26-IdCard');
    expect(beforeApply(home({ payment: { status: 'confirming', amountPaise: 49900 }, steps: steps({ idCheck: 'done' }) }))).toBe('J22-PayChecking');
    expect(beforeApply(home({ payment: { status: 'paid', amountPaise: 49900 }, idWaitingForTeamLead: true }))).toBe('J28-IdChecking');
    expect(beforeApply(home({ payment: { status: 'paid', amountPaise: 49900 }, steps: steps({ idCheck: 'done' }) }))).toBeNull();
    expect(beforeApply(home({ guarantee: { ...home().guarantee, status: 'deactivated' } }))).toBe('X05-OnHold');
  });
  const link = (more: Partial<Omit<RegistrationStatus, 'steps' | 'payment'>> & { steps?: object; payment?: object } = {}) =>
    ({ otpRequired: false, stopped: null, waitingForTrade: false, idCheck: { waitingForTeamLead: false, lastResult: 'none' }, ...more, steps: { consent: true, selfie: true, payment: false, idCheck: false, ...more.steps }, payment: { state: 'not_requested', ...more.payment } }) as unknown as RegistrationStatus;
  it('reads the stage from the link', () => {
    expect(stageOf(link(), false)).toBe('code');
    expect(stageOf(link({ steps: { consent: false } }), true)).toBe('permission');
    expect(stageOf(link(), true)).toBe('pay');
    expect(stageOf(link({ waitingForTrade: true }), true)).toBe('waiting_for_work');
    expect(stageOf(link({ payment: { state: 'confirming' } }), true)).toBe('id_check');
    expect(stageOf(link({ payment: { state: 'confirming' }, steps: { idCheck: true } }), true)).toBe('checking');
    expect(stageOf(link({ payment: { state: 'confirmed' }, steps: { idCheck: true } }), true)).toBe('done');
  });
  const app = (missing: ApplyStatus['missing'], fee: ApplyStatus['fee']['state'] = 'due', more: Partial<ApplyStatus> = {}) =>
    ({ ready: missing.length === 0, missing, missingPermissions: [], fee: { state: fee, amountPaise: 49900, again: false, payPageToken: null, paymentsOn: true }, id: { selfie: true, passed: false, lastResult: 'none', withTeam: false, anotherIdRequested: false }, stopped: null, waitingForWork: false, heldApplications: 1, ...more }) as ApplyStatus;
  it('reads the same stages from the new server', () => {
    expect(stageOfApply(app(['permissions', 'selfie', 'payment', 'id_check']))).toBe('permission');
    expect(stageOfApply(app(['payment', 'id_check']))).toBe('pay');
    expect(stageOfApply(app(['payment', 'id_check'], 'due', { waitingForWork: true }))).toBe('waiting_for_work');
    expect(stageOfApply(app(['payment', 'id_check'], 'confirming'))).toBe('id_check');
    expect(stageOfApply(app(['payment'], 'confirming'))).toBe('checking');
    expect(stageOfApply(app([], 'paid'))).toBe('done');
  });
});

const job = (id: string, more: object = {}) => toJob({ id, trade: 'Cook', roleTitle: null, businessKind: null, area: 'Jayanagar', salaryMinPaise: 1_500_000, salaryMaxPaise: 1_800_000, shift: 'day', workingHours: null, weeklyOff: null, extras: [], distanceKm: 2, interest: 'none', ...more });
const match = (vacancyId: string, state: MeetingState, more: object = {}): Match => ({
  key: vacancyId, vacancyId, job: { trade: 'Cook', roleTitle: null, area: 'Jayanagar', salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: 'monthly' }, person: null, place: null,
  meeting: { id: `m-${vacancyId}`, state, timesOffered: [], timeChosen: null, payBy: null, startsAt: null, needs: { payment: false, idCheck: false, idWithTeam: false }, ...more },
});
const build = (more: Partial<Parameters<typeof buildApplications>[0]>) => buildApplications({ held: null, jobs: [], matches: [], journey: null, home: home(), now: NOW, ...more });

describe('my applications', () => {
  it('shows a pair once, and what needs an answer first', () => {
    const rows = build({ jobs: [job('a', { interest: 'you' }), job('b', { interest: 'both' }), job('c', { interest: 'other_side' }), job('d')], matches: [match('b', 'waiting_seeker', { payBy: '2027-01-03T09:00:00Z' })] });
    expect(rows.map((r) => [r.jobId, r.state, r.to?.name])).toEqual([['b', 'pick_time', 'J33-ApplicationStatus'], ['c', 'invited', 'J44-BusinessWantsYou'], ['a', 'sent', 'J33b-Waiting']]);
  });
  it('a kept application waits for the page that is missing', () => {
    const [row] = build({ held: { jobId: 'a', at: NOW }, jobs: [job('a')] });
    expect(row).toMatchObject({ state: 'held', group: 'now', to: { name: 'J20-Pay499', params: { job: 'a' } } });
  });
  it('with the new server its own list keeps them, and closed ones show once', () => {
    const server = { applications: [{ jobId: 'a', job: job('a'), stage: 'held', result: null }, { jobId: 'z', job: null, stage: 'result', result: 'job_closed' }, { jobId: 'b', job: job('b'), stage: 'accepted', result: null }], compare: ['b'], invites: [], notSent: [] } as unknown as ApplicationsAnswer;
    const rows = build({ held: { jobId: 'old', at: NOW }, jobs: [job('a')], matches: [match('b', 'accepted', { needs: { payment: false, idCheck: true, idWithTeam: false } })], server });
    expect(rows.map((r) => [r.jobId, r.state])).toEqual([['a', 'held'], ['b', 'id_left'], ['z', 'closed']]);
  });
  it('an interview that is a match and a step of the journey shows once', () => {
    const startsAt = '2027-01-03T05:30:00Z';
    const entry = { id: 'e', kind: 'interview_booked', at: startsAt, startsAt, trade: 'Cook', businessName: 'Green Leaf' };
    expect(build({ matches: [match('b', 'booked', { startsAt })], journey: { entries: [entry] } as never })).toHaveLength(1);
  });
  it('a business is named only from a fixed interview on', () => {
    const rows = build({ journey: { entries: [{ id: 'o', kind: 'offer', at: '', startsAt: '2027-01-05T05:30:00Z', trade: 'Cook', businessName: 'Green Leaf', canReply: true, replyDueAt: '2027-01-03T05:30:00Z' }] } as never });
    expect(rows[0]).toMatchObject({ state: 'offer', business: null });
  });
});

describe('money, meetings, alerts', () => {
  it('says where the money back stands only with what the server said', () => {
    expect(moneyBack(home(), null)).toBeNull();
    expect(moneyBack(home({ refund: { status: 'due', dueOn: '2027-01-30', amountPaise: 49900, upiRef: null } }), null)).toEqual({ state: 'due', amountPaise: 49900, dueOn: '2027-01-30' });
    const view = { state: 'sent', canAsk: false, why: null, amountPaise: 49900, guaranteeEndsAt: null, askedAt: null, sentAt: '2027-01-31T05:00:00Z', reference: '123456784417', sentTo: null } as const;
    expect(moneyBackOf(view)).toEqual({ state: 'paid', amountPaise: 49900, on: view.sentAt, last4: '4417' });
    expect(moneyBackOf({ ...view, state: 'not_due' })).toBeNull();
  });
  it('asks nothing of a business that it already did', () => {
    const plans = { covered: null, plans: [], check: 'done', agreementSigned: true, paymentsOn: true, seekerHours: 24, times: {} } as never as Parameters<typeof beforePay>[0];
    expect(beforePay(plans)).toBeNull();
    expect(beforePay({ ...plans, check: 'photo' })).toBe('shop_photo');
    expect(beforePay({ ...plans, check: 'proof' })).toBe('shop_proof');
    expect(beforePay({ ...plans, agreementSigned: false })).toBe('agreement');
    expect(beforePay({ ...plans, paymentsOn: false })).toBe('payments_off');
  });
  it('finds another interview at the same time', () => {
    const other = match('b', 'booked', { startsAt: '2027-01-03T05:30:00Z' });
    expect(clash('2027-01-03T05:30:00Z', [other], 'm-a')).toBe(other);
    expect(clash('2027-01-05T05:30:00Z', [other], 'm-a')).toBeNull();
  });
  it('opens the right page for an alert, with ids only', () => {
    expect(alertScreen('meeting_waiting', 'job_seeker', { vacancyId: 'v1', meetingId: 'm1', firstName: 'Ravi' })).toEqual({ name: 'J34-PickTime', params: { job: 'v1', meeting: 'm1' } });
    // Without the id of the job its page cannot open: the list does.
    expect(alertScreen('meeting_waiting', 'job_seeker').name).toBe('J31-Applications');
    expect(alertScreen('a_kind_from_tomorrow', 'job_seeker').name).toBeTruthy();
  });
  it('filters jobs on the phone without hiding one for a detail that is missing', () => {
    const jobs = [job('near'), job('far', { distanceKm: 9 }), job('unknown', { distanceKm: null }), job('night', { shift: 'night' })];
    expect(filterJobs(jobs, { maxKm: 5, shift: 'day' }).map((j) => j.id)).toEqual(['near', 'unknown']);
    expect(filterJobs(jobs, { minPay: 20_000 })).toEqual([]);
  });
});
