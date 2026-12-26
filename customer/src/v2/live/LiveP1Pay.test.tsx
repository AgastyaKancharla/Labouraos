import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import type { FirstHireStatus, JobSeekerHome, PaymentsView, ProfileSummary } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import type { Match } from '@/api/meetings';
import { account, bizProfile, jsHome, jsProfile, refProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import type { StepsApi } from '@/verify/stepsApi';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import type { PaymentSummary } from '@/verify/types';
import P1Pay from '../screens/P1Pay';
import { V2Provider } from '../store';
import LiveP1Pay, { daysLine, feeRows, firstHireAmount, firstHireStanding, interviewWaits, planPoints } from './LiveP1Pay';
import { cleanUtr } from './payParts';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const QR = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const UPI = 'upi://pay?pa=laboura@bank&am=588.82';

const status = (over: Partial<FirstHireStatus> & { planChosen?: boolean } = {}): FirstHireStatus => ({
  businessCode: 'BZ-0318',
  required: true,
  agreementSigned: true,
  agreementVersion: '1.4',
  plan: 'starter',
  planLocked: false,
  firstHireFeePaise: 49_900,
  laterHireFeePercent: 15,
  gstPercent: 18,
  paid: false,
  paidAt: null,
  paidOutside: false,
  payment: null,
  refund: { days: 15, turnDowns: 2, after: null },
  guarantee: { windowDays: 60, freeReplacements: 2, searchDays: 15 },
  firstPlacement: null,
  ...over,
});
const pending = { code: 'PAY-1', status: 'pending', amountPaise: 58_882, upiUri: UPI, qrSvg: QR };

/** A request that is open, before its QR code has been made. */
const askedOnly = { code: 'PAY-1', status: 'pending', amountPaise: 58_882 };

/** A match of his, with or without the interview fee still to pay (made up). */
const match = (state: 'accepted' | 'waiting_seeker', payment: boolean): Match => ({
  key: 'k-1', vacancyId: 'v-1', job: { trade: 'Cook', roleTitle: null, area: 'BTM Layout', salaryMinPaise: null, salaryMaxPaise: null, salaryPeriod: null }, person: null, place: null,
  meeting: { id: 'm-1', state, timesOffered: [], timeChosen: '2026-12-29T05:30:00Z', payBy: null, startsAt: null, needs: { payment, idCheck: false, idWithTeam: false } },
});
/** No word about a fee, an amount or a way to pay. */
const noFee = () => expect(screen.queryByText(/\bfee\b|₹|UPI/i)).toBeNull();

/** GET /config with the server's switch for paying in the app. */
const configPay = (appPayments: boolean | undefined, appInterviews?: boolean) => async () => ({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: true, appPayments, appInterviews });
const switchedOn = { config: configPay(true) };

const PAGE = { amountPaise: 58_882, payeeName: 'LABOURA', upiReference: 'PAY-1-ab', upiUri: UPI, qrSvg: QR };
const summary = (over: Partial<PaymentSummary> = {}): PaymentSummary => ({ type: 'placement_fee', state: 'pending', amountPaise: 58_882, upiReference: 'PAY-1-ab', confirmedAt: null, pay: PAGE, ...over });
/** Only the two pay page calls: anything else a page asked would fail loudly. */
const payPage = (answer: () => PaymentSummary, utrHint = jest.fn(async () => ({ saved: true }))) => ({ paymentSummary: jest.fn(async () => answer()), utrHint });
const asSteps = (page: ReturnType<typeof payPage>) => page as unknown as StepsApi;
const dueRow = (over: Partial<PaymentsView['due'][number]> = {}): PaymentsView['due'][number] => ({ id: 'd-1', kind: 'first_hire', amountPaise: 58_882, label: 'PAY-1', payPageToken: 'tok-1', ...over });
const money = (due: PaymentsView['due'], paid: PaymentsView['paid'] = []) => async (): Promise<PaymentsView> => ({ due, paid, refunds: [], payoutDetails: null });

async function draw(profile: ProfileSummary, api: ReturnType<typeof fakeApi>, page?: ReturnType<typeof payPage>, params: Record<string, string> = {}) {
  searchParams.current = { ...(profile.kind === 'job_seeker' ? {} : { for: profile.kind }), ...params };
  const live = <V2Provider><LiveP1Pay /></V2Provider>;
  await renderWithApp(page ? <StepsApiProvider api={asSteps(page)}>{live}</StepsApiProvider> : live, { api, account: account({ profiles: [profile] }), activeProfileId: profile.id });
}
const jsApi = (home: JobSeekerHome, over: Parameters<typeof fakeApi>[0] = {}) => fakeApi({ home: async () => home, requestCallback: async () => ({ id: 'cb-1' }), ...over });

/** No QR code, no UPI button, no pay button, and none of the calls that make a payment request. */
function expectNoWayToPay(api: ReturnType<typeof fakeApi>, openURL: jest.SpyInstance) {
  for (const id of ['p1-qr', 'p1-upi', 'p1-pay', 'p1-go', 'p1-plan-starter', 'p1-plan-guarantee']) expect(screen.queryByTestId(id)).toBeNull();
  expect(screen.queryByText(/upi:|UPI|Scan to pay/)).toBeNull();
  for (const call of [api.payFirstHire, api.chooseFirstHirePlan, api.addFirstHireGuarantee, api.sheetLink]) expect(call).not.toHaveBeenCalled();
  expect(openURL).not.toHaveBeenCalled();
}

let openURL: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
  openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
});
afterEach(() => {
  delete process.env.EXPO_PUBLIC_V2;
  delete process.env.EXPO_PUBLIC_V2_PAY;
});

describe('connected "Pay the fee" with paying switched off (as every build is today)', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_V2 = '1';
  });

  it('job seeker with nothing asked: calm, no word about a fee, and no way to pay (switches off, or an old server)', async () => {
    const api = jsApi(jsHome({ payment: { status: 'not_paid', amountPaise: 59_900 } }), { payments: money([]) });
    await draw(jsProfile, api);
    expect(await screen.findByTestId('p1-none')).toHaveTextContent(/Nothing to pay now.*is free\. You pay only when an interview is waiting for you\./);
    noFee();
    for (const id of ['p1-fee', 'p1-how', 'p1-pay-off', 'p1-call', 'p1-go']) expect(screen.queryByTestId(id)).toBeNull();
    expect(api.matches).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('p1-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    await fireEvent.press(screen.getByTestId('p1-list'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/Q1Payment?for=job_seeker');
    for (const sample of [/3 jobs/, /3 more/, /PhonePe/, /LABOURA PRIVATE LIMITED/]) expect(screen.queryByText(sample)).toBeNull();
    expectNoWayToPay(api, openURL);
  });

  it('job seeker: a request that is really open shows with the server\'s amount and state, and no way to pay while it is off', async () => {
    const api = jsApi(jsHome({ payment: { status: 'not_paid', amountPaise: 59_900 } }), { payments: money([dueRow({ kind: 'job_seeker_fee', amountPaise: 59_900, payPageToken: null })]) });
    await draw(jsProfile, api);
    expect(await screen.findByTestId('p1-fee')).toHaveTextContent(/Interview fee.*Not paid yet.*Paid once · GST included.*₹599/);
    expect(screen.getByText('Confirm your interview')).toBeTruthy();
    expect(screen.getByTestId('p1-promise')).toHaveTextContent(/no business selects you in 30 days, your ₹599 comes back/);
    expect(screen.getByTestId('p1-pay-off')).toHaveTextContent('Nothing is paid in the app right now, and nothing is charged.');
    for (const sample of [/3 jobs/, /unlock/i, /₹499/]) expect(screen.queryByText(sample)).toBeNull();
    expectNoWayToPay(api, openURL);
  });

  it('job seeker: a payment at the bank, and one that is paid, as the server says', async () => {
    const first = await renderWithApp(<V2Provider><LiveP1Pay /></V2Provider>, {
      api: jsApi(jsHome({ payment: { status: 'confirming', amountPaise: 49_900 } })), account: account({ profiles: [jsProfile] }),
    });
    expect(await screen.findByTestId('p1-fee')).toHaveTextContent(/Being checked/);
    expect(screen.getByText(/Do not pay again/)).toBeTruthy();
    expect(screen.queryByText('Paid')).toBeNull();
    await first.unmount();
    await draw(jsProfile, jsApi(runningJsHome()));
    expect(await screen.findByTestId('p1-days')).toHaveTextContent(/Your 30 days end on .*2 Dec 2026/);
    expect(screen.getByTestId('p1-fee')).toHaveTextContent(/Paid/);
    expect(screen.queryByTestId('p1-pay-off')).toBeNull();
    expect(screen.getByTestId('p1-done')).toHaveTextContent(/Paid ₹499/);
  });

  it('business: plan, amount and refund window from the server; an open request shows no UPI link or QR code', async () => {
    const api = fakeApi({ firstHire: async () => status({ payment: pending }) });
    await draw(bizProfile, api);
    expect(await screen.findByTestId('p1-fee')).toHaveTextContent(/First hire fee.*Not paid yet.*₹499 \+ 18% GST.*First hire, one fixed fee.*Amount asked.*₹588\.82/);
    expect(api.firstHire).toHaveBeenCalledWith('p-biz');
    expect(screen.getByTestId('p1-plan-now')).toHaveTextContent(/within 15 days \(not if you turned down 2 suitable people\)/);
    expect(screen.getByTestId('p1-pay-off')).toBeTruthy();
    expect(screen.getByTestId('p1-help')).toBeTruthy();
    for (const sample of [/3,000/, /3,540/, /3 people/, /Sri Sai/]) expect(screen.queryByText(sample)).toBeNull();
    expectNoWayToPay(api, openURL);
  });

  it.each([
    ['its agreement names a fee, but nothing was asked', status()],
    ['no agreement asks for one', status({ required: false })],
    ['it pays at selection', status({ plan: 'full_at_selection' })],
  ])('business, %s: nothing to pay, and no word about a fee', async (_why, answer) => {
    const api = fakeApi({ firstHire: async () => answer, payments: money([]) });
    await draw(bizProfile, api);
    expect(await screen.findByTestId('p1-none')).toHaveTextContent(/Nothing to pay now.*You pay only after you and a person both say yes\./);
    noFee();
    expect(screen.queryByTestId('p1-fee')).toBeNull();
    expectNoWayToPay(api, openURL);
  });

  it('business: before the agreement is signed, the way to it, and nothing to pay', async () => {
    const api = fakeApi({ firstHire: async () => status({ agreementSigned: false, required: false }) });
    await draw(bizProfile, api);
    await fireEvent.press(await screen.findByTestId('p1-sign'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify?for=business');
    expect(screen.queryByTestId('p1-pay-off')).toBeNull();
    noFee();
  });

  it('business: paid shows the day and until when the refund rule runs', async () => {
    await draw(bizProfile, fakeApi({ firstHire: async () => status({ paid: true, paidAt: '2026-12-02T06:00:00Z', payment: { code: 'PAY-1', status: 'succeeded', amountPaise: 58_882 }, refund: { days: 15, turnDowns: 2, after: '2026-12-17T06:00:00Z' } }) }));
    expect(await screen.findByTestId('p1-paid')).toHaveTextContent(/Paid on Wed 2 Dec\. If no one is selected by Thu 17 Dec, you get the full fee back/);
    expect(screen.getByTestId('p1-fee')).toHaveTextContent(/₹588\.82/);
  });

  it('a partner has nothing to pay, and nothing is asked from the server', async () => {
    const api = fakeApi();
    await draw(refProfile, api);
    expect(await screen.findByTestId('p1-partner')).toBeTruthy();
    expect(api.firstHire).not.toHaveBeenCalled();
    expect(api.home).not.toHaveBeenCalled();
  });

  it('a fee that cannot be loaded says so, and can be tried again', async () => {
    const firstHire = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(status({ payment: askedOnly }));
    await draw(bizProfile, fakeApi({ firstHire }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(screen.queryByText('boom')).toBeNull();
    expect(await screen.findByTestId('p1-fee')).toBeTruthy();
  });
});

describe('connected "Pay the fee" with paying switched on by the server', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_V2 = '1';
  });

  it('job seeker with no interview waiting: never invited to pay, also with paying switched on', async () => {
    const api = jsApi(jsHome(), { config: configPay(true, true), payments: money([]), matches: async () => [match('waiting_seeker', true)] });
    await draw(jsProfile, api);
    expect(await screen.findByTestId('p1-none')).toBeTruthy();
    // When and how much, in words only: the server's own amount, after a match.
    expect(screen.getByTestId('p1-how')).toHaveTextContent(/Look at jobs and tap Interested.*A business says yes too.*Confirm your interview.*Only now you pay the interview fee of ₹499, once, for up to 3 interviews/);
    expect(screen.queryByTestId('p1-go')).toBeNull();
    expect(screen.queryByTestId('p1-fee')).toBeNull();
    await fireEvent.press(screen.getByTestId('p1-look'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J3Jobs');
    expectNoWayToPay(api, openURL);
  });

  it('job seeker with an interview that waits for the fee: goes to the server\'s own payment step', async () => {
    await draw(jsProfile, jsApi(jsHome(), { config: configPay(true, true), payments: money([]), matches: async () => [match('accepted', true)] }));
    await fireEvent.press(await screen.findByTestId('p1-go'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify?pay=1');
    expect(screen.getByTestId('p1-go')).toHaveTextContent('Confirm your interview');
    expect(screen.queryByTestId('p1-pay-off')).toBeNull();
    expect(openURL).not.toHaveBeenCalled();
  });

  it('job seeker: when it cannot be read whether an interview waits, the page never says that nothing is due', async () => {
    const matches = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue([match('accepted', true)]);
    await draw(jsProfile, jsApi(jsHome(), { config: configPay(true, true), payments: money([]), matches }));
    const again = await screen.findByTestId('live-retry');
    expect(screen.queryByTestId('p1-none')).toBeNull();
    await fireEvent.press(again);
    expect(await screen.findByTestId('p1-go')).toBeTruthy();
  });

  it('job seeker: when his payments cannot be read, the page never says that nothing is due', async () => {
    const payments = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockImplementation(money([]));
    await draw(jsProfile, jsApi(jsHome(), { payments }));
    const again = await screen.findByTestId('live-retry');
    expect(screen.queryByTestId('p1-none')).toBeNull();
    await fireEvent.press(again);
    expect(await screen.findByTestId('p1-none')).toBeTruthy();
  });

  it('business owner: chooses the plan, asks to pay once, and it waits for the bank after the UPI app', async () => {
    const api = fakeApi({
      ...switchedOn,
      firstHire: async () => status({ planChosen: false, payment: askedOnly }),
      payments: money([]),
      chooseFirstHirePlan: async () => status({ plan: 'guarantee', planChosen: true, payment: askedOnly }),
      payFirstHire: async () => status({ plan: 'guarantee', planChosen: true, payment: pending }),
    });
    await draw(bizProfile, api);
    // No plan is chosen for them, and nothing can be paid before one is.
    expect(await screen.findByTestId('p1-choose-first')).toBeTruthy();
    expect(screen.getByTestId('p1-fee')).toHaveTextContent(/Not chosen yet/);
    expect(screen.queryByTestId('p1-pay')).toBeNull();
    await fireEvent.press(screen.getByTestId('p1-plan-guarantee'));
    await waitFor(() => expect(api.chooseFirstHirePlan).toHaveBeenCalledWith('p-biz', 'guarantee'));
    await fireEvent.press(await screen.findByTestId('p1-pay'));
    await waitFor(() => expect(api.payFirstHire).toHaveBeenCalledWith('p-biz'));
    expect(await screen.findByTestId('p1-qr')).toHaveTextContent(/Scan to pay ₹588\.82/);
    expect(openURL).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('p1-upi'));
    expect(openURL).toHaveBeenCalledWith(UPI);
    expect(screen.getByTestId('p1-waiting')).toHaveTextContent(/checks Laboura's bank account by hand.*do not pay again/);
    expect(screen.queryByTestId('p1-paid')).toBeNull();
    expect(screen.queryByText('Paid')).toBeNull();
    expect(api.payFirstHire).toHaveBeenCalledTimes(1);
  });

  it('a refusal is said in plain words, never the server\'s own', async () => {
    const api = fakeApi({
      ...switchedOn,
      firstHire: async () => status({ payment: askedOnly }),
      payments: money([]),
      payFirstHire: async () => {
        throw new ApiError({ status: 409, messages: ['The ₹499 first-hire payment is already paid'], body: { code: 'NOT_ALLOWED' } });
      },
    });
    await draw(bizProfile, api);
    await fireEvent.press(await screen.findByTestId('p1-pay'));
    expect(await screen.findByTestId('p1-error')).toHaveTextContent(/This cannot be done right now/);
    expect(screen.queryByText(/already paid/)).toBeNull();
  });

  it('a manager can look but not choose or pay', async () => {
    const api = fakeApi({ ...switchedOn, firstHire: async () => status({ payment: pending }) });
    await draw({ ...bizProfile, businessRole: 'manager' }, api);
    expect(await screen.findByTestId('p1-owner-only')).toBeTruthy();
    expectNoWayToPay(api, openURL);
  });

  it('nothing is asked on the plan that is paid at selection', async () => {
    const api = fakeApi({ ...switchedOn, firstHire: async () => status({ plan: 'full_at_selection' }) });
    await draw(bizProfile, api);
    expect(await screen.findByTestId('p1-none')).toBeTruthy();
    expectNoWayToPay(api, openURL);
  });
});

describe('one payment request in every state (the server\'s pay page)', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_V2 = '1';
  });

  it('owner: pays, gives the UTR, and it is being checked: no QR code, no second payment, a call for a wrong amount', async () => {
    let now = summary();
    const page = payPage(() => now, jest.fn(async () => { now = summary({ state: 'confirming' }); return { saved: true }; }));
    const api = fakeApi({ ...switchedOn, firstHire: async () => status({ payment: pending }), payments: money([dueRow()]), requestCallback: async () => ({ id: 'cb-1' }) });
    await draw(bizProfile, api, page);
    expect(await screen.findByTestId('p1-qr')).toHaveTextContent(/Scan to pay ₹588\.82.*The money goes to LABOURA.*Pay ₹588\.82 exactly, and only once/);
    expect(page.paymentSummary).toHaveBeenCalledWith('tok-1');
    expect(screen.getByTestId('pay-for')).toHaveTextContent(/For Test Tiffins/);
    expect(screen.getByTestId('pay-utr-send')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('pay-utr-input'), '4312 1200 8877');
    await fireEvent.press(screen.getByTestId('pay-utr-send'));
    await waitFor(() => expect(page.utrHint).toHaveBeenCalledWith('tok-1', '431212008877'));
    expect(await screen.findByTestId('pay-checking')).toHaveTextContent(/Our team is checking your payment.*Do not pay again/);
    expect(screen.getByTestId('pay-checking-help')).toHaveTextContent(/paid a different amount, ask us to call you/);
    for (const id of ['p1-qr', 'p1-upi', 'p1-pay', 'pay-utr']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByText('Paid')).toBeNull();
    await fireEvent.press(screen.getByTestId('pay-call'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'p-biz', topic: 'payment' })));
    // The number can be corrected; the way to pay comes back only when the person says our team asked for it.
    await fireEvent.press(screen.getByTestId('pay-correct'));
    expect(screen.getByTestId('pay-utr')).toHaveTextContent(/Correct the reference number/);
    expect(screen.queryByTestId('p1-qr')).toBeNull();
    await fireEvent.press(screen.getByTestId('pay-again'));
    expect(screen.getByTestId('p1-qr')).toBeTruthy();
    expect(api.payFirstHire).not.toHaveBeenCalled();
  });

  it('switched off with a request already open: where it stands and the UTR of a payment made, never a way to pay', async () => {
    const page = payPage(() => summary());
    const api = fakeApi({ firstHire: async () => status({ payment: { code: 'PAY-1', status: 'pending', amountPaise: 58_882 } }), payments: money([dueRow()]) });
    await draw(bizProfile, api, page);
    expect(await screen.findByTestId('pay-utr')).toHaveTextContent(/Already paid\?.*Do not pay again/);
    expect(screen.getByTestId('p1-pay-off')).toBeTruthy();
    for (const id of ['p1-qr', 'p1-upi', 'p1-pay', 'p1-plan-starter', 'pay-again']) expect(screen.queryByTestId(id)).toBeNull();
    expect(screen.queryByText(/upi:|Scan to pay|LABOURA/)).toBeNull();
    expect(api.payFirstHire).not.toHaveBeenCalled();
    expect(openURL).not.toHaveBeenCalled();
  });

  it('job seeker who paid on a link our team sent: gives the UTR here; paying goes through the terms', async () => {
    const page = payPage(() => summary({ type: 'activation', amountPaise: 49_900 }));
    await draw(jsProfile, jsApi(jsHome(), { ...switchedOn, payments: money([dueRow({ kind: 'job_seeker_fee', amountPaise: 49_900 })]) }), page);
    expect(await screen.findByTestId('pay-utr')).toBeTruthy();
    expect(screen.queryByTestId('p1-qr')).toBeNull();
    await fireEvent.press(screen.getByTestId('p1-go'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify?pay=1');
  });

  it.each([
    [summary({ state: 'received', pay: null }), 'pay-received', /Paid\. The money is in Laboura's bank/],
    [summary({ state: 'closed', pay: null }), 'pay-closed', /closed\. Do not pay on it/],
    [summary({ state: 'closed', stopped: true, pay: null }), 'pay-closed', /Do not pay on it/],
    [summary({ underReview: true, pay: null }), 'pay-review', /Nothing needs to be paid now/],
  ])('%#: said plainly, with nothing to pay', async (answer, id, words) => {
    await draw(bizProfile, fakeApi({ ...switchedOn, firstHire: async () => status({ payment: pending }), payments: money([dueRow()]) }), payPage(() => answer));
    expect(await screen.findByTestId(id)).toHaveTextContent(words);
    for (const other of ['p1-qr', 'p1-upi', 'pay-utr']) expect(screen.queryByTestId(other)).toBeNull();
  });

  it('a hiring fee from My payments: what it is made of, and its own QR code; nothing new is asked from the server', async () => {
    const fee = summary({ amountPaise: 295_118, pay: { ...PAGE, amountPaise: 295_118 }, placement: { candidateFirstName: 'Asha', agreedSalaryPaise: 2_000_000, feePercent: 15, placementFeePaise: 300_000, gstPercent: 18, gstPaise: 54_000, firstHireCreditPaise: 58_882, paymentDueAt: '2026-12-27T06:00:00Z' } });
    const api = fakeApi({ ...switchedOn, payments: money([dueRow({ id: 'd-9', kind: 'placement_fee', amountPaise: 295_118, payPageToken: 'tok-9' })]) });
    const page = payPage(() => fee);
    await draw(bizProfile, api, page, { pay: 'd-9' });
    expect(await screen.findByTestId('p1-fee-rows')).toHaveTextContent(/Person.*Asha.*Fee, 15% of ₹20,000.*₹3,000.*GST, 18%.*₹540.*First hire fee already paid.*₹588\.82.*Pay by.*27 Dec/);
    expect(screen.getByTestId('p1-qr')).toHaveTextContent(/Scan to pay ₹2,951\.18/);
    expect(page.paymentSummary).toHaveBeenCalledWith('tok-9');
    expect(api.firstHire).not.toHaveBeenCalled();
    expect(feeRows(summary())).toEqual([]);
  });

  it('a payment that is not waiting any more is never asked for', async () => {
    await draw(bizProfile, fakeApi({ ...switchedOn, payments: money([]) }), payPage(() => summary()), { pay: 'd-old' });
    expect(await screen.findByTestId('p1-gone')).toHaveTextContent(/Do not pay for it/);
    expect(screen.queryByTestId('p1-qr')).toBeNull();
  });

  it('switched off while the page was open: the server refuses, the page says so and hides the way to pay', async () => {
    const config = jest.fn().mockImplementationOnce(configPay(true)).mockImplementation(configPay(false));
    const api = fakeApi({
      config,
      firstHire: async () => status({ payment: askedOnly }),
      payments: money([]),
      payFirstHire: async () => {
        throw new ApiError({ status: 409, messages: ['Paying in the Laboura app is not open yet. Nothing was charged.'], body: { code: 'PAYMENTS_OFF' } });
      },
    });
    await draw(bizProfile, api);
    await fireEvent.press(await screen.findByTestId('p1-pay'));
    expect(await screen.findByTestId('p1-error')).toHaveTextContent(/not open right now\. Nothing was asked and nothing was charged/);
    expect(await screen.findByTestId('p1-pay-off')).toBeTruthy();
    expect(screen.queryByTestId('p1-pay')).toBeNull();
  });

  it('the UPI reference number is 12 digits, however it is typed', () => {
    expect(cleanUtr('4312 1200 8877')).toBe('431212008877');
    expect(cleanUtr('UTR: 4312-1200-887799')).toBe('431212008877');
  });
});

describe('when an interview waits for the fee', () => {
  it('only after he took a time, and only while the server still needs the payment', () => {
    expect(interviewWaits([])).toBe(false);
    expect(interviewWaits([match('waiting_seeker', true)])).toBe(false);
    expect(interviewWaits([match('accepted', false)])).toBe(false);
    expect(interviewWaits([match('waiting_seeker', true), match('accepted', true)])).toBe(true);
  });
});

describe('the fee in words', () => {
  it('uses only the server\'s numbers', () => {
    expect(firstHireAmount(status({ gstPercent: 0 }))).toBe('₹499');
    expect(firstHireAmount(status())).toBe('₹499 + 18% GST');
    expect(planPoints(status({ laterHireFeePercent: 12, gstPercent: 0 }), 'guarantee')[0]).toBe("12% of the first month's salary");
    expect(firstHireStanding(status({ required: false }))).toBe('not_asked');
    expect(firstHireStanding(status({ payment: pending }))).toBe('waiting');
    expect(daysLine(jsHome({ guarantee: { status: 'waiting_id', day: null, totalDays: 30, endsOn: null, hits: 0, maxHits: 3 } }).guarantee)).toBe('Your 30 days start when your ID check is done.');
    expect(daysLine(jsHome().guarantee)).toBeNull();
  });
});

describe('the switch in P1Pay', () => {
  it('every other build still draws the sample, with no providers', async () => {
    await render(<V2Provider><P1Pay /></V2Provider>);
    expect(screen.getByTestId('p1-pay-btn')).toBeTruthy();
  });

  it('the connected build draws the real fee', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><P1Pay /></V2Provider>, { api: jsApi(jsHome(), { payments: money([]) }), account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('p1-none')).toBeTruthy();
    expect(screen.queryByTestId('p1-pay-btn')).toBeNull();
  });
});
