import { Linking } from 'react-native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import type { FirstHireStatus, JobSeekerHome, ProfileSummary } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizProfile, jsHome, jsProfile, refProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import P1Pay from '../screens/P1Pay';
import { V2Provider } from '../store';
import LiveP1Pay, { daysLine, firstHireAmount, firstHireStanding, planPoints } from './LiveP1Pay';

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

async function draw(profile: ProfileSummary, api: ReturnType<typeof fakeApi>) {
  searchParams.current = profile.kind === 'job_seeker' ? {} : { for: profile.kind };
  await renderWithApp(<V2Provider><LiveP1Pay /></V2Provider>, { api, account: account({ profiles: [profile] }), activeProfileId: profile.id });
}
const jsApi = (home: JobSeekerHome) => fakeApi({ home: async () => home, requestCallback: async () => ({ id: 'cb-1' }) });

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

  it('job seeker: the server\'s amount and state, "not switched on", a real call back, Help, and no way to pay', async () => {
    const api = jsApi(jsHome({ payment: { status: 'not_paid', amountPaise: 59_900 } }));
    await draw(jsProfile, api);
    expect(await screen.findByTestId('p1-fee')).toHaveTextContent(/Registration fee.*Not paid yet.*₹599/);
    expect(screen.getByTestId('p1-pay-off')).toHaveTextContent('Paying in this app is not switched on yet. Nothing is charged.');
    await fireEvent.press(screen.getByTestId('p1-call'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith({ profileId: 'p-js', topic: 'payment', when: 'now', from: null, to: null, note: null }));
    await fireEvent.press(screen.getByTestId('p1-help'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/X2Help');
    for (const sample of [/3 jobs/, /3 more/, /PhonePe/, /LABOURA PRIVATE LIMITED/, /₹499/]) expect(screen.queryByText(sample)).toBeNull();
    expectNoWayToPay(api, openURL);
  });

  it('job seeker: a payment at the bank, and one that is paid, as the server says', async () => {
    const first = await renderWithApp(<V2Provider><LiveP1Pay /></V2Provider>, {
      api: jsApi(jsHome({ payment: { status: 'confirming', amountPaise: 49_900 } })), account: account({ profiles: [jsProfile] }),
    });
    expect(await screen.findByTestId('p1-fee')).toHaveTextContent(/Waiting for the bank/);
    expect(screen.queryByText('Paid')).toBeNull();
    await first.unmount();
    await draw(jsProfile, jsApi(runningJsHome()));
    expect(await screen.findByTestId('p1-days')).toHaveTextContent(/Your 30 days end on .*2 Dec 2026/);
    expect(screen.getByTestId('p1-fee')).toHaveTextContent(/Paid/);
    expect(screen.queryByTestId('p1-pay-off')).toBeNull();
  });

  it('business: plan, amount and refund window from the server; an open request shows no UPI link or QR code', async () => {
    const api = fakeApi({ firstHire: async () => status({ payment: pending }) });
    await draw(bizProfile, api);
    expect(await screen.findByTestId('p1-fee')).toHaveTextContent(/First hire fee.*Not paid yet.*₹499 \+ 18% GST.*First hire, one fixed fee.*Amount asked.*₹588\.82/);
    expect(api.firstHire).toHaveBeenCalledWith('p-biz');
    expect(screen.getByTestId('p1-plan-now')).toHaveTextContent(/within 15 days \(not if you turned down 2 suitable people\)/);
    expect(screen.getByTestId('p1-pay-off')).toBeTruthy();
    expect(screen.getByTestId('p1-call')).toBeTruthy();
    for (const sample of [/3,000/, /3,540/, /3 people/, /Sri Sai/]) expect(screen.queryByText(sample)).toBeNull();
    expectNoWayToPay(api, openURL);
  });

  it('business: before the agreement is signed, the agreement comes first', async () => {
    const api = fakeApi({ firstHire: async () => status({ agreementSigned: false, required: false }) });
    await draw(bizProfile, api);
    await fireEvent.press(await screen.findByTestId('p1-sign'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify?for=business');
    expect(screen.queryByTestId('p1-pay-off')).toBeNull();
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
    const firstHire = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(status());
    await draw(bizProfile, fakeApi({ firstHire }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(screen.queryByText('boom')).toBeNull();
    expect(await screen.findByTestId('p1-fee')).toBeTruthy();
  });
});

describe('connected "Pay the fee" with paying switched on', () => {
  beforeEach(() => {
    process.env.EXPO_PUBLIC_V2 = '1';
    process.env.EXPO_PUBLIC_V2_PAY = '1';
  });

  it('job seeker: goes to the server\'s own payment step', async () => {
    await draw(jsProfile, jsApi(jsHome()));
    await fireEvent.press(await screen.findByTestId('p1-go'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/J9Verify');
    expect(screen.queryByTestId('p1-pay-off')).toBeNull();
    expect(openURL).not.toHaveBeenCalled();
  });

  it('business owner: chooses the plan, asks to pay once, and it waits for the bank after the UPI app', async () => {
    const api = fakeApi({
      firstHire: async () => status({ planChosen: false }),
      chooseFirstHirePlan: async () => status({ plan: 'guarantee', planChosen: true }),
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
    expect(screen.getByTestId('p1-waiting')).toHaveTextContent(/Waiting for the bank/);
    expect(screen.queryByTestId('p1-paid')).toBeNull();
    expect(screen.queryByText('Paid')).toBeNull();
    expect(api.payFirstHire).toHaveBeenCalledTimes(1);
  });

  it('a refusal is said in plain words, never the server\'s own', async () => {
    const api = fakeApi({
      firstHire: async () => status(),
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
    const api = fakeApi({ firstHire: async () => status({ payment: pending }) });
    await draw({ ...bizProfile, businessRole: 'manager' }, api);
    expect(await screen.findByTestId('p1-owner-only')).toBeTruthy();
    expectNoWayToPay(api, openURL);
  });

  it('nothing is asked on the plan that is paid at selection', async () => {
    const api = fakeApi({ firstHire: async () => status({ plan: 'full_at_selection' }) });
    await draw(bizProfile, api);
    expect(await screen.findByTestId('p1-fee')).toHaveTextContent(/Nothing due now/);
    expectNoWayToPay(api, openURL);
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
    await renderWithApp(<V2Provider><P1Pay /></V2Provider>, { api: jsApi(jsHome()), account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('p1-pay-off')).toBeTruthy();
    expect(screen.queryByTestId('p1-pay-btn')).toBeNull();
  });
});
