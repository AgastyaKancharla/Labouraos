import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import type { ReferralTrack } from '@/api/v3b';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, refHome, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { earningsAnswer, referralTracks } from '@/test/v3bFixtures';
import R4Payouts from '../screens/R4Payouts';
import { V2Provider } from '../store';
import { mockStepsApi } from '@/verify/mockSteps';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import LiveR4Payouts, { personLine, personStage } from './LiveR4Payouts';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const refAccount = () => account({ pinSet: true, phoneVerified: false, profiles: [refProfile] });
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveR4Payouts /></V2Provider>, { api, account: refAccount() });

/** The kind of every element the screen draws (to prove that no field to type in exists). */
function elementTypes(): string[] {
  const types: string[] = [];
  const walk = (node: unknown) => {
    if (Array.isArray(node)) node.forEach(walk);
    else if (node && typeof node === 'object') {
      const element = node as { type?: unknown; children?: unknown };
      if (typeof element.type === 'string') types.push(element.type);
      walk(element.children);
    }
  };
  walk(screen.toJSON());
  return types;
}

const track = (over: Partial<ReferralTrack> = {}): ReferralTrack => ({ id: 'r-9', firstName: 'Suma', kind: 'job_seeker', referredAt: null, stage: 'registered', next: null, earning: null, ...over });

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected payouts (LiveR4Payouts)', () => {
  it('shows the server\'s money in rupees, each reward\'s state and each referred person\'s state', async () => {
    const api = fakeApi({ earnings: async () => earningsAnswer(), referrals: async () => referralTracks(), home: async () => refHome() });
    await show(api);
    expect(await screen.findByTestId('r4-paid')).toHaveTextContent(/PAID THIS YEAR.*₹300$/);
    expect(api.earnings).toHaveBeenCalledWith('p-ref');
    expect(api.referrals).toHaveBeenCalledWith('p-ref');
    expect(screen.getByTestId('r4-coming')).toHaveTextContent(/COMING TO YOU.*₹150$/);
    expect(screen.getByTestId('r4-split')).toHaveTextContent('₹150 waiting for Laboura to approve · ₹0 approved, not paid yet');
    // The stages of the newest reward on its way: confirmed, waiting for approval, then the server's masked UPI ID.
    expect(screen.getByTestId('r4-stages')).toHaveTextContent(/Ravi's ₹150.*Ravi joined a job.*Fri 4 Dec 2026.*Laboura confirmed the joining.*Waiting for Laboura to approve.*Then paid to UPI te••@okaxis/);
    expect(screen.getByTestId('r4-tax')).toHaveTextContent(/Laboura deducts TDS and asks for your PAN/);

    // One line per reward: who, the joining day, where it stands and the amount, all from the server.
    expect(screen.getByTestId('r4-line-0')).toHaveTextContent(/Suma joined a job.*Joined Fri 20 Nov 2026 · Paid Wed 2 Dec · ref …4821.*₹150/);
    expect(screen.getByTestId('r4-line-1')).toHaveTextContent(/Ravi joined a job.*Joined Fri 4 Dec 2026 · Waiting for Laboura to approve.*₹150/);

    // Each referred person, first name only, in plain words.
    expect(await screen.findByTestId('r4-person-r-1')).toHaveTextContent(/Suma.*Reward ₹150 · Paid Wed 2 Dec · ref …4821 · Since Sun 1 Nov.*Joined a job/);
    expect(screen.getByTestId('r4-person-r-2')).toHaveTextContent(/Mohan.*Looking for a job · Since Tue 10 Nov.*Registered/);
    expect(screen.getByTestId('r4-person-r-3')).toHaveTextContent(/Kiran.*Laboura's team will call them · Since Sat 5 Dec.*Number sent/);
    expect(screen.getByTestId('r4-person-r-4')).toHaveTextContent(/Ajay.*Since Thu 1 Oct.*Did not join/);

    // The reward rule carries the server's own figure (₹200 in this home answer).
    expect(await screen.findByTestId('r4-rule')).toHaveTextContent('You earn ₹200 when a person you referred joins a job.');

    // Nothing of the sample screen: its money, its people, its UPI, its payment references, its buttons.
    expect(screen.queryByText('₹450')).toBeNull();
    expect(screen.queryByText(/Kiran's ₹150/)).toBeNull();
    expect(screen.queryByText(/Kiran joined|Manju|Ramesh/)).toBeNull();
    expect(screen.queryByText(/ram•••@ybl|RAMESH REDDY|434512|431190|428007/)).toBeNull();
    expect(screen.queryByTestId('r4-change')).toBeNull();
    expect(screen.queryByTestId('r4-pan')).toBeNull();
  });

  it('adds up what is coming from the server\'s due and approved amounts, paise to rupees', async () => {
    const earnings = earningsAnswer({
      duePaise: 35_000,
      approvedPaise: 17_500,
      paidThisYearPaise: 1_234_500,
      lines: [{ firstName: '', joinedOn: null, amountPaise: 17_500, status: 'approved', paidAt: null, referenceLast4: null }],
    });
    await show(fakeApi({ earnings: async () => earnings, referrals: async () => [], home: async () => refHome() }));
    expect(await screen.findByTestId('r4-paid')).toHaveTextContent(/₹12,345$/);
    expect(screen.getByTestId('r4-coming')).toHaveTextContent(/₹525$/);
    expect(screen.getByTestId('r4-split')).toHaveTextContent('₹350 waiting for Laboura to approve · ₹175 approved, not paid yet');
    expect(screen.getByTestId('r4-stages')).toHaveTextContent(/₹175 for you.*A person you referred joined a job.*Approved by Laboura.*Then paid to UPI te••@okaxis/);
    expect(screen.getByTestId('r4-line-0')).toHaveTextContent(/A person you referred joined a job.*Approved, payment on its way.*₹175/);
  });

  it('shows payout details read-only as the server masks them, and has no field for a UPI ID or bank number', async () => {
    await show(fakeApi({ earnings: async () => earningsAnswer(), referrals: async () => referralTracks(), home: async () => refHome() }));
    expect(await screen.findByTestId('r4-payout')).toHaveTextContent(/UPI · te••@okaxis.*From Laboura's records/);
    expect(screen.getByTestId('r4-payout-help')).toHaveTextContent("To add or change your payout details, ask Laboura's team for a call. Tap here to open Help.");
    expect(elementTypes()).not.toContain('TextInput');
    expect(screen.queryByLabelText(/UPI|bank|account|IFSC/i)).toBeNull();
    await fireEvent.press(screen.getByTestId('r4-payout-help'));
    expect(router.push).toHaveBeenCalledWith('/v2/X2Help');
    expect(router.push).not.toHaveBeenCalledWith('/payout');
  });

  it('a bank account with a change waiting says from which day; no details yet says so, still with no field', async () => {
    const first = await show(
      fakeApi({ earnings: async () => earningsAnswer({ payoutDetails: { type: 'bank', masked: '••••1234' }, changePendingUntil: '2026-12-08T05:00:00Z' }), referrals: async () => [], home: async () => refHome() }),
    );
    expect(await screen.findByTestId('r4-payout')).toHaveTextContent(/Bank account · ••••1234.*A change is waiting\. Your new details are used from Tue 8 Dec\./);
    await first.unmount();

    await show(fakeApi({ earnings: async () => earningsAnswer({ payoutDetails: null }), referrals: async () => [], home: async () => refHome() }));
    expect(await screen.findByTestId('r4-payout-none')).toHaveTextContent(/No payout details yet/);
    expect(screen.queryByTestId('r4-payout')).toBeNull();
    expect(screen.queryByTestId('payout-open')).toBeNull();
    // With no place to pay to, the last stage says what is needed.
    expect(screen.getByTestId('r4-stages')).toHaveTextContent(/Then paid to you.*Laboura needs a UPI ID or bank account/);
    expect(elementTypes()).not.toContain('TextInput');
  });

  it('while the server sends codes, the person saves a UPI ID with a WhatsApp code; only the masked value shows after', async () => {
    const steps = mockStepsApi(0);
    const send = jest.spyOn(steps, 'sendPayoutOtp');
    const submit = jest.spyOn(steps, 'submitPayout');
    const config = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const, pinNeedsCode: true });
    const api = fakeApi({ config, earnings: async () => earningsAnswer(), referrals: async () => [], home: async () => refHome(), payoutLink: jest.fn(async () => ({ url: 'https://app.test/p/payout/payouttoken0000001' })) });
    await renderWithApp(<StepsApiProvider api={steps}><V2Provider><LiveR4Payouts /></V2Provider></StepsApiProvider>, { api, account: refAccount() });
    await fireEvent.press(await screen.findByTestId('payout-open'));
    expect(screen.queryByTestId('r4-payout-help')).toBeNull();
    expect(screen.getByTestId('r4-change-note')).toHaveTextContent(/used 48 hours after you change them/);
    await fireEvent.press(screen.getByTestId('payout-send'));
    expect(screen.getByTestId('payout-error')).toHaveTextContent('Type your UPI ID, like name@okaxis.');
    // Typing in the box again takes the old message away.
    await fireEvent.changeText(screen.getByTestId('payout-upi'), 'name@okaxis');
    expect(screen.queryByTestId('payout-error')).toBeNull();
    expect(send).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('payout-upi'), ' ravi@okaxis ');
    await fireEvent.press(screen.getByTestId('payout-send'));
    await fireEvent.changeText(await screen.findByTestId('payout-code'), '123456');
    expect(api.payoutLink).toHaveBeenCalledWith('p-ref');
    await fireEvent.press(screen.getByTestId('payout-save'));
    await waitFor(() => expect(submit).toHaveBeenCalledWith('payouttoken0000001', expect.any(String), '123456', { method: 'upi', upiId: 'ravi@okaxis' }));
    expect(await screen.findByTestId('payout-saved')).toHaveTextContent(/^Saved: ra•••@okaxis\. For your safety/);
    expect(screen.queryByText(/ravi@okaxis/)).toBeNull();
  });

  it('with nothing earned and no one referred it says so and shows zero, not a made-up amount', async () => {
    await show(fakeApi({ earnings: async () => earningsAnswer({ duePaise: 0, approvedPaise: 0, paidThisYearPaise: 0, lines: [], payoutDetails: null }), referrals: async () => [], home: async () => refHome() }));
    expect(await screen.findByTestId('r4-lines-none')).toHaveTextContent('No rewards yet. A reward shows here when a person you referred has joined a job.');
    expect(await screen.findByTestId('r4-people-none')).toHaveTextContent('No one yet. People who register with your code or link show here.');
    expect(screen.getByTestId('r4-paid')).toHaveTextContent(/₹0$/);
    expect(screen.getByTestId('r4-coming')).toHaveTextContent(/₹0$/);
    expect(screen.queryByText(/₹150|₹450/)).toBeNull();
    expect(screen.queryByTestId('r4-stages')).toBeNull();
    expect(screen.queryByTestId('r4-split')).toBeNull();
  });

  it('leaves the reward rule out when the server\'s home cannot be read; the money still shows', async () => {
    const home = jest.fn().mockRejectedValue(new ApiError({ status: 500, messages: ['boom'] }));
    await show(fakeApi({ earnings: async () => earningsAnswer(), referrals: async () => referralTracks(), home }));
    expect(await screen.findByTestId('r4-paid')).toHaveTextContent(/₹300$/);
    await waitFor(() => expect(home).toHaveBeenCalled());
    expect(screen.queryByTestId('r4-rule')).toBeNull();
    expect(screen.queryByText(/₹200/)).toBeNull();
  });

  it('money that cannot be loaded can be tried again; the people still show', async () => {
    const earnings = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(earningsAnswer());
    await show(fakeApi({ earnings, referrals: async () => referralTracks(), home: async () => refHome() }));
    expect(await screen.findByTestId('r4-person-r-1')).toBeTruthy();
    expect(screen.queryByTestId('r4-paid')).toBeNull();
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('r4-paid')).toHaveTextContent(/₹300$/);
    expect(screen.queryByText('boom')).toBeNull();
  });

  it('people who cannot be loaded can be tried again; the money still shows', async () => {
    const referrals = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(referralTracks());
    await show(fakeApi({ earnings: async () => earningsAnswer(), referrals, home: async () => refHome() }));
    expect(await screen.findByTestId('r4-paid')).toBeTruthy();
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('r4-person-r-2')).toBeTruthy();
  });

  it('opens refer someone', async () => {
    await show(fakeApi({ earnings: async () => earningsAnswer(), referrals: async () => [], home: async () => refHome() }));
    await fireEvent.press(await screen.findByTestId('r4-refer'));
    expect(router.push).toHaveBeenCalledWith('/v2/R3Refer');
  });

  it('with no partner profile it goes back to the start and asks the server for no money', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveR4Payouts /></V2Provider>, { api, account: account({ profiles: [] }) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.earnings).not.toHaveBeenCalled();
    expect(api.referrals).not.toHaveBeenCalled();
  });

  it('says where a referred person stands in plain words, from the server\'s stage and hint', () => {
    expect(personStage('lead_sent').words).toBe('Number sent');
    expect(personStage('registered').words).toBe('Registered');
    expect(personStage('paid').words).toBe('Fee paid');
    expect(personStage('interview').words).toBe('Interview');
    expect(personStage('joined').words).toBe('Joined a job');
    expect(personStage('not_joined').words).toBe('Did not join');
    expect(personLine(track({ stage: 'paid', next: 'finding_interview' }))).toBe('Laboura is finding an interview');
    expect(personLine(track({ stage: 'interview', next: 'waiting_for_job' }))).toBe('Waiting to hear about the job');
    // A hint the app has no words for is left out, never shown raw.
    expect(personLine(track({ next: 'waiting_for_id' }))).toBe('');
    expect(personLine(track({ stage: 'joined', earning: { amountPaise: 20_000, status: 'due', paidAt: null, referenceLast4: null } }))).toBe('Reward ₹200 · Waiting for Laboura to approve');
    expect(personLine(track({ stage: 'joined', earning: { amountPaise: 20_000, status: 'approved', paidAt: null, referenceLast4: null } }))).toBe('Reward ₹200 · Approved, payment on its way');
    expect(personLine(track({ stage: 'joined', earning: { amountPaise: 20_000, status: 'paid', paidAt: null, referenceLast4: null } }))).toBe('Reward ₹200 · Paid');
  });
});

describe('R4Payouts: the switch between the sample and the connected screen', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample, with no providers', async () => {
    await render(<V2Provider><R4Payouts /></V2Provider>);
    expect(screen.getByTestId('r4-change')).toBeTruthy();
    expect(screen.getByText('₹450')).toBeTruthy();
  });

  it('the connected build draws the real screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><R4Payouts /></V2Provider>, { api: fakeApi({ earnings: async () => earningsAnswer(), referrals: async () => [], home: async () => refHome() }), account: refAccount() });
    expect(await screen.findByTestId('r4-paid')).toHaveTextContent(/₹300$/);
    expect(screen.queryByText('₹450')).toBeNull();
    expect(screen.queryByTestId('r4-change')).toBeNull();
  });
});
