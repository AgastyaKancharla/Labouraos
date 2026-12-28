import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { PIN_PROOF, type BusinessShift, type FirstHireStatus, type VacancySummary } from '@/api/types';
import type { ShopCheck } from '@/api/shopCheck';
import { addDays, todayKeyIst } from '@/components/form';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, bizHome, bizProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { configWith } from '@/test/interestFixtures';
import { hiringAnswer } from '@/test/v3bFixtures';
import { clearDraft } from '@/lib/drafts';
import B8Setup from '../screens/B8Setup';
import { V2Provider } from '../store';
import LiveB8Setup from './LiveB8Setup';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const pinConfig = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const });
const morning: BusinessShift = { id: 'sh-1', name: 'Morning', startTime: '07:00', endTime: '15:00', label: 'Morning 07:00–15:00', category: 'day' };
const made = (over: Partial<VacancySummary> = {}): VacancySummary => ({ id: 'd-9', code: null, trade: 'Cook', openings: 2, status: 'draft', belowLegalMinimum: false, ...over });
const posted = (over: Partial<VacancySummary> = {}): VacancySummary => ({ id: 'd-9', code: 'VC-0100', trade: '', openings: null, status: 'open', belowLegalMinimum: false, ...over });
const tickNeeded = () => new ApiError({ status: 409, messages: ['tick'], body: { code: 'BELOW_MINIMUM_WAGE_TICK_REQUIRED', legalMinimumPaise: 2_570_000 } });
const wrongPin = () => new ApiError({ status: 400, messages: ['Wrong PIN'], body: { code: 'PIN_INVALID', attemptsLeft: 3 } });

const TICK = 'I know the legal minimum wage';

/** What every screen here reads: the home, the vacancies, the shifts and PIN sign-in. */
const base = { config: pinConfig, home: async () => bizHome(), hiring: async () => hiringAnswer(), shifts: async () => [morning] };

const show = (api: ReturnType<typeof fakeApi>) =>
  renderWithApp(<V2Provider><LiveB8Setup /></V2Provider>, { api, account: account({ pinSet: true, phoneVerified: false, profiles: [bizProfile] }) });
const pressText = (text: string) => fireEvent.press(screen.getByText(text));

/** The day a week from now, on the calendar. */
async function pickInAWeek() {
  const day = addDays(todayKeyIst(), 7);
  await pressText('Pick a date');
  if (day.slice(0, 7) !== todayKeyIst().slice(0, 7)) await fireEvent.press(screen.getByLabelText('Month after'));
  await fireEvent.press(screen.getByTestId(`b8-start-day-${day}`));
}

/** Two cooks, from ₹`from` a month, the morning shift, in 1 week, 2 years of experience. */
async function fillCook(from: string, to = '') {
  await fireEvent.press(await screen.findByTestId('b8-add'));
  await fireEvent.press(await screen.findByText('Cook'));
  await fireEvent.press(screen.getByLabelText('More people'));
  await fireEvent.changeText(screen.getByTestId('b8-pay-from'), from);
  if (to) await fireEvent.changeText(screen.getByTestId('b8-pay-to'), to);
  await fireEvent.press(await screen.findByText('Morning · 7:00 AM to 3:00 PM'));
  await pickInAWeek();
  await pressText('2 years');
}

async function typePin(pin: string) {
  await fireEvent.changeText(await screen.findByTestId('b8-confirm-pin'), pin);
  await fireEvent.press(screen.getByTestId('b8-confirm-go'));
}

beforeEach(async () => {
  jest.clearAllMocks();
  searchParams.current = {};
  await clearDraft('vacancy_v2');
});

/** An owner who signed the agreement and chose ₹499, and has not paid. */
const FEE: FirstHireStatus = {
  businessCode: 'BZ-0318', required: true, agreementSigned: true, agreementVersion: '1.3', plan: 'starter', planLocked: false, firstHireFeePaise: 49_900, laterHireFeePercent: 15, gstPercent: 18,
  paid: false, paidAt: null, paidOutside: false, payment: null, refund: { days: 30, turnDowns: 3, after: null }, guarantee: { windowDays: 60, freeReplacements: 2, searchDays: 15 }, firstPlacement: null,
};

describe('connected business set-up (LiveB8Setup)', () => {
  it('shows where the check stands and the server\'s vacancies, says what cannot be done here, and no sample value', async () => {
    await show(fakeApi(base));
    expect(await screen.findByTestId('b8-check')).toHaveTextContent(/Not checked yet/);
    expect(screen.getByTestId('b8-step-agreement')).toHaveTextContent(/Not signed/);
    expect(screen.getByTestId('b8-step-visit')).toHaveTextContent(/Asked for/);
    expect(screen.getByTestId('b8-sign-note')).toHaveTextContent(/Nothing is paid in these steps/);
    await fireEvent.press(screen.getByTestId('b8-sign'));
    expect(router.push).toHaveBeenCalledWith('/v2/J9Verify?for=business');
    expect(screen.getByTestId('b8-draft-v-1')).toHaveTextContent(/Cook.*Not live yet.*₹18,000 to ₹22,000 a month.*Needs 2 people.*No one can see it/);
    // Not approved yet, so a confirmed vacancy is not called open.
    expect(await screen.findByTestId('b8-vac-v-1')).toHaveTextContent(/Housekeeping.*Confirmed.*₹17,000 to ₹19,000 a month.*Needs 2 people/);
    expect(screen.queryByText(/steps done/)).toBeNull();
    expect(screen.queryByText(/approval|Team Lead/i)).toBeNull();
    expect(screen.queryByText('Sri Sai Tiffins')).toBeNull();
    expect(screen.queryByText(/BZ-00412/)).toBeNull();
    expect(screen.queryByText(/Your business is verified/)).toBeNull();
    expect(screen.queryByText(/Location checked/)).toBeNull();
    await fireEvent.press(screen.getByTestId('b8-vac-v-1'));
    expect(router.push).toHaveBeenCalledWith('/v2/Q6Vacancy?vacancyId=v-1');
  });

  it('what is typed for a vacancy is kept on the phone when the page is left, and gone once it is saved', async () => {
    const api = fakeApi({ ...base, createVacancy: async () => made() });
    const first = await show(api);
    await fillCook('26000', '28000');
    await first.unmount();

    const second = await show(api);
    await fireEvent.press(await screen.findByTestId('b8-add'));
    expect((await screen.findByTestId('b8-pay-from')).props.value).toBe('26000');
    expect(screen.getByText('Cook')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b8-save'));
    expect(await screen.findByTestId('b8-draft-saved')).toBeTruthy();
    await second.unmount();

    await show(api);
    await fireEvent.press(await screen.findByTestId('b8-add'));
    expect((await screen.findByTestId('b8-pay-from')).props.value).toBe('');
  });

  it('someone who is not the owner is told who has to sign, with a real call', async () => {
    const api = fakeApi({ ...base, requestCallback: async () => ({ id: 'cb-1' }) });
    await renderWithApp(<V2Provider><LiveB8Setup /></V2Provider>, { api, account: account({ pinSet: true, phoneVerified: false, profiles: [{ ...bizProfile, businessRole: 'manager' }] }) });
    expect(await screen.findByTestId('b8-owner')).toHaveTextContent(/The owner has to sign/);
    expect(screen.queryByTestId('b8-sign')).toBeNull();
    await fireEvent.press(screen.getByTestId('b8-owner-call'));
    await waitFor(() => expect(api.requestCallback).toHaveBeenCalledWith(expect.objectContaining({ profileId: 'p-biz', topic: 'registration' })));
  });

  it('saves a vacancy and confirms it with the PIN, with exactly what the server takes', async () => {
    const api = fakeApi({ ...base, createVacancy: async () => made(), confirmVacancy: async () => posted() });
    await show(api);
    await fillCook('26000', '28000');
    await fireEvent.changeText(screen.getByTestId('b8-about'), ' Food given ');
    await fireEvent.press(screen.getByTestId('b8-save'));
    await waitFor(() => expect(api.createVacancy).toHaveBeenCalledTimes(1));
    expect(api.createVacancy).toHaveBeenCalledWith('p-biz', {
      trade: 'Cook',
      roleTitle: null,
      openings: 2,
      salaryMinPaise: 2_600_000,
      salaryMaxPaise: 2_800_000,
      salaryPeriod: 'monthly',
      businessShiftId: 'sh-1',
      startDate: addDays(todayKeyIst(), 7),
      experienceYears: 2,
      description: 'Food given',
      legalMinimumAcknowledged: false,
    });
    expect(await screen.findByTestId('b8-draft-saved')).toHaveTextContent(/is saved. It is not live yet/);
    expect(api.confirmVacancy).not.toHaveBeenCalled();

    await typePin('4821');
    await waitFor(() => expect(api.confirmVacancy).toHaveBeenCalledWith('p-biz', 'd-9', { otp: { requestId: PIN_PROOF, code: '4821' }, ownerToldMinimumWage: false }));
    expect(await screen.findByTestId('b8-confirmed')).toHaveTextContent(/Next: sign the business agreement/);
    expect(api.sendStepUp).not.toHaveBeenCalled();
    expect(api.payFirstHire).not.toHaveBeenCalled();
  });

  it('a wrong PIN says so, clears the box and can be typed again', async () => {
    const confirmVacancy = jest.fn().mockRejectedValueOnce(wrongPin()).mockResolvedValue(posted());
    await show(fakeApi({ ...base, confirmVacancy }));
    await fireEvent.press(await screen.findByTestId('b8-draft-confirm-v-1'));
    // This draft is below the legal minimum: the tick comes first.
    await typePin('1111');
    expect(confirmVacancy).not.toHaveBeenCalled();
    expect(screen.getByText('Please tick this to continue')).toBeTruthy();
    await pressText(TICK);
    await typePin('1111');
    expect(await screen.findByTestId('b8-confirm-error')).toHaveTextContent('Wrong PIN. 3 tries left.');
    expect(screen.getByTestId('b8-confirm-pin').props.value).toBe('');
    expect(screen.queryByTestId('b8-confirmed')).toBeNull();
    await typePin('4821');
    await waitFor(() => expect(confirmVacancy).toHaveBeenLastCalledWith('p-biz', 'v-1', { otp: { requestId: PIN_PROOF, code: '4821' }, ownerToldMinimumWage: true }));
    expect(await screen.findByTestId('b8-confirmed')).toBeTruthy();
  });

  it('pay below the legal minimum needs the tick before it is saved, and the tick goes with it', async () => {
    const api = fakeApi({ ...base, createVacancy: async () => made({ belowLegalMinimum: true }), confirmVacancy: async () => posted() });
    await show(api);
    await fillCook('20000');
    expect(screen.getByTestId('b8-below')).toHaveTextContent(/about ₹25,700 a month/);
    await fireEvent.press(screen.getByTestId('b8-save'));
    expect(screen.getByText('Please tick this to continue')).toBeTruthy();
    expect(api.createVacancy).not.toHaveBeenCalled();
    await pressText(TICK);
    await fireEvent.press(screen.getByTestId('b8-save'));
    await waitFor(() => expect(api.createVacancy).toHaveBeenCalledWith('p-biz', expect.objectContaining({ salaryMinPaise: 2_000_000, salaryMaxPaise: null, legalMinimumAcknowledged: true })));
    await typePin('4821');
    await waitFor(() => expect(api.confirmVacancy).toHaveBeenCalledWith('p-biz', 'd-9', { otp: { requestId: PIN_PROOF, code: '4821' }, ownerToldMinimumWage: true }));
  });

  it('when the server asks for the tick on confirm, it is shown and sent again without a new PIN', async () => {
    const confirmVacancy = jest.fn().mockRejectedValueOnce(tickNeeded()).mockResolvedValue(posted());
    await show(fakeApi({ ...base, createVacancy: async () => made(), confirmVacancy }));
    await fillCook('26000');
    await fireEvent.press(screen.getByTestId('b8-save'));
    await typePin('4821');
    expect(await screen.findByTestId('b8-tick-note')).toHaveTextContent(/about ₹25,700 a month/);
    await fireEvent.press(screen.getByTestId('b8-confirm-ticked'));
    expect(confirmVacancy).toHaveBeenCalledTimes(1);
    await pressText(TICK);
    await fireEvent.press(screen.getByTestId('b8-confirm-ticked'));
    await waitFor(() => expect(confirmVacancy).toHaveBeenLastCalledWith('p-biz', 'd-9', { otp: null, ownerToldMinimumWage: true }));
    expect(await screen.findByTestId('b8-confirmed')).toBeTruthy();
  });

  it('starts empty, and a missing answer sends nothing', async () => {
    searchParams.current = { add: '1' };
    const api = fakeApi(base);
    await show(api);
    await fireEvent.press(await screen.findByTestId('b8-save'));
    for (const red of ['b8-pay-from-red', 'b8-shift-red', 'b8-start-red', 'b8-experience-red']) expect(screen.getByTestId(red)).toBeTruthy();
    expect(screen.getByTestId('b8-pay-from').props.value).toBe('');
    expect(api.createVacancy).not.toHaveBeenCalled();
  });

  it('a business with no shifts adds one with real times, and the vacancy takes it', async () => {
    searchParams.current = { add: '1' };
    const api = fakeApi({ ...base, shifts: async () => [], addShift: async () => ({ id: 'sh-7', name: 'Night', startTime: '22:00', endTime: '06:00', label: 'Night', category: 'night' }) });
    await show(api);
    await fireEvent.changeText(await screen.findByTestId('b8-shift-name'), 'Night');
    await fireEvent.press(screen.getByTestId('b8-shift-save'));
    expect(screen.getByTestId('b8-shift-start-red')).toBeTruthy();
    expect(api.addShift).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByTestId('b8-shift-start'), '10 pm');
    await fireEvent.changeText(screen.getByTestId('b8-shift-end'), '6 am');
    await fireEvent.press(screen.getByTestId('b8-shift-save'));
    await waitFor(() => expect(api.addShift).toHaveBeenCalledWith('p-biz', { name: 'Night', startTime: '22:00', endTime: '06:00' }));
    expect(await screen.findByText('Night · 10:00 PM to 6:00 AM')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b8-save'));
    expect(screen.getByTestId('b8-start-red')).toBeTruthy();
    expect(screen.queryByTestId('b8-shift-red')).toBeNull();
  });

  it('a refused save never shows the server\'s own words', async () => {
    const createVacancy = jest.fn().mockRejectedValue(new ApiError({ status: 400, messages: ['tradeSkill must be a string'], body: { code: 'VALIDATION_FAILED', message: 'tradeSkill must be a string' } }));
    await show(fakeApi({ ...base, createVacancy }));
    await fillCook('26000');
    await fireEvent.press(screen.getByTestId('b8-save'));
    expect(await screen.findByTestId('b8-problem')).toHaveTextContent('Some details were not accepted. Check them and try again, or ask Laboura for a call.');
    expect(screen.queryByText(/tradeSkill/)).toBeNull();
  });

  it('with codes on instead of PINs it says the step cannot be done here', async () => {
    const api = fakeApi({ ...base, config: async () => ({ ...(await pinConfig()), signInMode: 'otp' as const }) });
    await show(api);
    await fireEvent.press(await screen.findByTestId('b8-draft-confirm-v-1'));
    expect(await screen.findByTestId('b8-confirm-no-code')).toHaveTextContent(/^This step cannot be done in the app right now\. Ask Laboura for a call and we will do it with you\.$/);
    expect(screen.queryByTestId('b8-confirm-pin')).toBeNull();
    expect(api.sendStepUp).not.toHaveBeenCalled();
  });

  it('with paying switched off a first hire fee is not spoken of; one that was paid is still said', async () => {
    const api = fakeApi({ ...base, firstHire: async () => FEE });
    const off = await show(api);
    expect(await screen.findByTestId('b8-check')).toBeTruthy();
    await waitFor(() => expect(api.firstHire).toHaveBeenCalled());
    expect(screen.queryByTestId('b8-first-hire')).toBeNull();
    expect(screen.queryByText(/\bfee\b|499|how to pay/i)).toBeNull();
    expect(api.payFirstHire).not.toHaveBeenCalled();
    await off.unmount();
    await show(fakeApi({ ...base, firstHire: async () => ({ ...FEE, paid: true }) }));
    expect(await screen.findByTestId('b8-first-hire')).toHaveTextContent('First hire fee ₹499: paid.');
  });

  it('a first hire fee with paying switched on by the server: the note opens the fee page, and nothing is asked here', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    try {
      const config = async () => ({ googleSignIn: true, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: true, appPayments: true });
      const api = fakeApi({ ...base, config, firstHire: async () => FEE });
      await show(api);
      await waitFor(() => expect(screen.getByTestId('b8-first-hire-soon')).toHaveTextContent(/The owner can pay this by UPI in this app/));
      await fireEvent.press(screen.getByTestId('b8-first-hire-soon'));
      expect(router.push).toHaveBeenLastCalledWith('/v2/P1Pay?for=business');
      expect(api.payFirstHire).not.toHaveBeenCalled();
    } finally {
      delete process.env.EXPO_PUBLIC_V2;
    }
  });

  it('empty: no vacancies yet; on hold: no new vacancy', async () => {
    const home = bizHome({ vacancies: [], suspension: { until: null, permanent: false, reason: null } });
    await show(fakeApi({ ...base, home: async () => home, hiring: async () => hiringAnswer({ vacancies: [] }) }));
    expect(await screen.findByTestId('b8-none')).toHaveTextContent(/Tell us who you need/);
    expect(screen.getByTestId('b8-on-hold')).toBeTruthy();
    expect(screen.queryByTestId('b8-add')).toBeNull();
  });

  it('a failed load can be tried again', async () => {
    const home = jest.fn().mockRejectedValueOnce(new ApiError({ status: 500, messages: ['boom'] })).mockResolvedValue(bizHome());
    await show(fakeApi({ ...base, home }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('b8-check')).toBeTruthy();
    expect(screen.queryByText('boom')).toBeNull();
  });

  it('with no business profile it goes back to the start', async () => {
    const api = fakeApi();
    await renderWithApp(<V2Provider><LiveB8Setup /></V2Provider>, { api, account: account({ profiles: [refProfile] }) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/'));
    expect(api.home).not.toHaveBeenCalled();
  });
});

describe('the switch', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('the connected build draws the connected screen', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><B8Setup /></V2Provider>, { api: fakeApi(base), account: account({ profiles: [bizProfile] }) });
    expect(await screen.findByTestId('b8-check')).toBeTruthy();
    expect(screen.queryByTestId('b8-next')).toBeNull();
  });
});

describe('before the first interview (paid interviews switched on)', () => {
  const shop = (over: Partial<ShopCheck> = {}): ShopCheck => ({ state: 'photo', asked: true, canDo: true, reason: null, placeName: null, placeSearch: true, calls: { from: '09:00', to: '19:00' }, ...over });
  const on = async () => ({ ...(await pinConfig()), appInterviews: true });

  it('the two steps show what the server says is done, and the shop opens in two numbered steps', async () => {
    await show(fakeApi({ ...base, config: on, shopCheck: async () => shop() }));
    expect(await screen.findByTestId('b8-agreement')).toHaveTextContent(/Read it and sign it/);
    expect(screen.queryByTestId('b8-check')).toBeNull();
    await fireEvent.press(screen.getByTestId('b8-shop'));
    expect(await screen.findByText('Find your shop on Google Maps')).toBeTruthy();
    expect(screen.getByTestId('shop-search')).toBeTruthy();
    // The camera comes only after the shop is picked.
    expect(screen.queryByText('Take a photo of the front of your shop')).toBeNull();
  });

  it('a shop picked at the sign-up is not asked for again: only its photo', async () => {
    await show(fakeApi({ ...base, config: on, shopCheck: async () => shop({ placeName: 'Test Tiffins' }) }));
    await fireEvent.press(await screen.findByTestId('b8-shop'));
    expect(await screen.findByTestId('shop-place')).toHaveTextContent(/Test Tiffins.*Tap to change/);
    expect(screen.getByText('Take a photo of the front of your shop')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('shop-place'));
    expect(await screen.findByTestId('shop-search')).toBeTruthy();
  });

  it('a photo too far away says how far, offers another shop, and while the call waits it can be taken again', async () => {
    await show(fakeApi({ ...base, config: on, shopCheck: async () => shop({ state: 'call', reason: 'too_far', photoKm: 297, placeName: 'Test Tiffins', proofKinds: ['gst'], proof: null }) }));
    await fireEvent.press(await screen.findByTestId('b8-shop'));
    expect(await screen.findByTestId('shop-call-why')).toHaveTextContent(/297 km away from the shop you picked/);
    await fireEvent.press(screen.getByTestId('shop-again'));
    await fireEvent.press(await screen.findByTestId('shop-other'));
    expect(await screen.findByTestId('shop-search')).toBeTruthy();
    // Not on Google Maps: the photo is still taken, for the ID card and the team.
    await fireEvent.press(screen.getByTestId('shop-no-place'));
    expect(await screen.findByText('Take a photo of the front of your shop')).toBeTruthy();
  });

  it('one proof of the business: its number is sent, a wrong one is said plainly, and none at all is a call', async () => {
    searchParams.current = { proof: '1' };
    const asked = shop({ state: 'proof', proofKinds: ['gst', 'fssai', 'shop_licence', 'trade_licence', 'udyam'], proof: null });
    const sendShopProof = jest.fn().mockRejectedValueOnce(new ApiError({ status: 400, body: { code: 'VALIDATION_FAILED' }, messages: ['x'] })).mockResolvedValue({ ...asked, state: 'done', proof: { kind: 'gst', last4: '1Z5' } });
    const askShopCall = jest.fn().mockResolvedValue({ ...asked, state: 'call' });
    await show(fakeApi({ ...base, config: on, shopCheck: async () => asked, sendShopProof, askShopCall } as never));
    expect(await screen.findByTestId('proof-none')).toBeTruthy();
    expect(screen.queryByText('Udyam (MSME)')).toBeNull();
    await fireEvent.press(screen.getByTestId('proof-more'));
    expect(screen.getByText('Udyam (MSME)')).toBeTruthy();
    await fireEvent.press(screen.getByText('GST number'));
    await fireEvent.changeText(screen.getByTestId('proof-number'), '29abcde1234f1z5');
    await fireEvent.press(screen.getByTestId('proof-save'));
    expect(await screen.findByTestId('proof-problem')).toHaveTextContent(/This number is not right/);
    expect(sendShopProof).toHaveBeenCalledWith('p-biz', 'gst', { number: '29ABCDE1234F1Z5' });
    await fireEvent.press(screen.getByTestId('proof-save'));
    expect(await screen.findByTestId('proof-done')).toHaveTextContent(/GST number: we have it/);
  });

  it('a live vacancy says how many people it has and leads to them', async () => {
    const home = async () => bizHome({ tracker: { ...bizHome().tracker, approval: 'approved' }, vacancies: [] });
    const config = async () => ({ ...(await configWith(true)()), ...(await on()) });
    await show(fakeApi({ ...base, home, config, shopCheck: async () => shop(), peopleCounts: async () => [{ vacancyId: 'v-1', suit: 3, theyInterested: 1, youInterested: 0, both: 0 }] }));
    await waitFor(() => expect(screen.getByTestId('b8-vac-v-1')).toHaveTextContent(/Housekeeping.*Live.*3 people suit it · 1 wants this job.*See people/));
    await fireEvent.press(screen.getByTestId('b8-vac-people-v-1'));
    expect(router.push).toHaveBeenLastCalledWith('/v2/B3People?vacancyId=v-1');
  });

  it('a shop that is confirmed has no button to do it again', async () => {
    await show(fakeApi({ ...base, config: on, shopCheck: async () => shop({ state: 'done' }) }));
    await waitFor(() => expect(screen.getByTestId('b8-shop')).toHaveTextContent(/Done/));
    await fireEvent.press(screen.getByTestId('b8-shop'));
    expect(screen.queryByTestId('shop-done')).toBeNull();
  });
});

describe('straight to the only draft (Open my vacancy)', () => {
  const on = async () => ({ ...(await pinConfig()), appInterviews: true });
  const one = async () => bizHome({ vacancies: bizHome().vacancies.slice(0, 1) });

  it('one draft: its confirmation is open at once, and Back leads to the list', async () => {
    searchParams.current = { open: '1' };
    await show(fakeApi({ ...base, config: on, home: one }));
    expect(await screen.findByText('Make your vacancy live')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b8-later'));
    expect(await screen.findByTestId('b8-draft-v-1')).toBeTruthy();
  });

  it('two drafts: the list, to choose from', async () => {
    searchParams.current = { open: '1' };
    const draft = bizHome().vacancies[0]!;
    await show(fakeApi({ ...base, config: on, home: async () => bizHome({ vacancies: [draft, { ...draft, id: 'v-9', trade: 'Waiter' }] }) }));
    expect(await screen.findByTestId('b8-draft-v-1')).toBeTruthy();
    expect(screen.getByTestId('b8-draft-v-9')).toBeTruthy();
  });
});
