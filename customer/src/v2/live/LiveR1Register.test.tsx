import { Linking } from 'react-native';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { PIN_PROOF } from '@/api/types';
import { router, searchParams } from '@/test/expo-router-mock';
import { account, formOptions, refHome, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { V2Provider } from '../store';
import { ALREADY_WITH_TEAM } from './accountParts';
import LiveR1Register, { R1_TICKS } from './LiveR1Register';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** GET /me/form-options with the server's reward, its partner roles and its kinds of business. */
const options = {
  ...formOptions,
  business: {
    businessTypeGroups: [
      { key: 'food', label: 'Food & hospitality', types: [{ value: 'restaurant', label: 'Restaurant' }] },
      { key: 'residential', label: 'Residential', types: [{ value: 'household', label: 'Household (home)' }] },
    ],
  },
  referral: { types: ['individual', 'business'], individualRoles: ['auto_driver', 'shop_staff', 'shop_owner', 'security_guard', 'existing_worker', 'other'], rewardPaise: 17_500 },
};

/** GET /config with PIN sign-in on and Laboura's own number (made up). */
const pinConfig = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const, support: { phone: '+91 80000 00000', email: null } });

const registered = { profile: { ...refProfile, id: 'p-new', code: 'RF-0777', displayName: 'Kiran Rao' }, existing: false };

const pressText = (text: string) => fireEvent.press(screen.getByText(text));
const cta = () => fireEvent.press(screen.getByTestId('r1-cta'));

const show = (api: ReturnType<typeof fakeApi>, phone: string | null = '9876504321') =>
  renderWithApp(<V2Provider><LiveR1Register /></V2Provider>, { api, account: account({ pinSet: true, phoneVerified: false, phone }) });

/** "How you earn" read, the name typed and "Auto or cab driver" picked. */
async function fillYou() {
  await screen.findByText('1 of 4');
  await cta();
  await fireEvent.changeText(screen.getByTestId('r1-name'), 'Kiran Rao');
  await pressText('Auto or cab driver');
  await cta();
}

async function fillArea() {
  await pressText('BTM Layout · 560076');
  await cta();
}

const tickNeeded = async () => {
  await pressText(R1_TICKS[0]);
  await pressText(R1_TICKS[1]);
};

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected referral partner sign-up (LiveR1Register)', () => {
  it('shows the reward only from the server, and starts empty', async () => {
    await show(fakeApi({ formOptions: async () => options, config: pinConfig }));
    expect(await screen.findByTestId('r1-reward')).toHaveTextContent('₹175');
    expect(screen.getByText('₹175 for you')).toBeTruthy();
    expect(screen.queryByText(/₹150/)).toBeNull();
    await cta();
    expect(screen.getByTestId('r1-name').props.value).toBe('');
    expect(screen.queryByText('Ramesh Reddy')).toBeNull();
    expect(screen.queryByText(/RF-00482/)).toBeNull();
  });

  it('a server that sends no reward: no figure at all', async () => {
    await show(fakeApi({ config: pinConfig }));
    expect(await screen.findByText('You earn a reward')).toBeTruthy();
    expect(screen.queryByTestId('r1-reward')).toBeNull();
    expect(screen.queryByText(/₹\s?\d/)).toBeNull();
  });

  it('sends exactly what the server takes, then shows the real name and code and goes to the partner home', async () => {
    const api = fakeApi({
      formOptions: async () => options,
      config: pinConfig,
      registerReferralPartner: async () => registered,
      updateMe: async () => account({ pinSet: true, phoneVerified: false, contactMe: true }),
    });
    await show(api);
    await fillYou();
    await fillArea();
    await tickNeeded();
    await pressText(R1_TICKS[2]);
    await cta();

    await waitFor(() => expect(api.registerReferralPartner).toHaveBeenCalledTimes(1));
    expect(api.registerReferralPartner).toHaveBeenCalledWith(
      {
        name: 'Kiran Rao',
        partnerType: 'individual',
        individualKind: 'auto_driver',
        businessType: null,
        businessName: null,
        area: 'BTM Layout',
        pincode: '560076',
        pin: { latitude: 12.9166, longitude: 77.6101 },
        messageLanguage: 'en',
        whatsappPhone: '9876504321',
      },
      { requestId: PIN_PROOF, code: '' },
    );
    expect(api.updateMe).toHaveBeenCalledWith({ contactMe: true });

    expect(await screen.findByTestId('r1-done-name')).toHaveTextContent('Kiran Rao');
    expect(screen.getByTestId('r1-done-code')).toHaveTextContent('Your code RF-0777');
    expect(screen.getByText("Laboura's team will call you to help you finish these steps.")).toBeTruthy();
    expect(screen.queryByText(/RF-00482/)).toBeNull();
    expect(api.setLastProfile).toHaveBeenCalledWith('p-new');

    await fireEvent.press(screen.getByTestId('r1-home'));
    expect(router.replace).toHaveBeenCalledWith('/v2/R2Home');
    await fireEvent.press(screen.getByTestId('r1-go-on'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/J9Verify?for=referral_partner');
  });

  it('the last page has the Partner ID card, and the real link as a QR and on WhatsApp', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const home = refHome({ code: 'RF-0777', shareText: 'Join with RF-0777', steps: { terms: 'not_started', selfie: 'not_started', idCheck: 'not_started', upi: 'not_started' }, referrals: [], money: { ...refHome().money, duePaise: 0, paidPaise: 0 } });
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerReferralPartner: async () => registered, home: async () => home });
    await show(api);
    await fillYou();
    await fillArea();
    await tickNeeded();
    await cta();
    expect(await screen.findByTestId('r1-done-qr')).toBeTruthy();
    expect(api.home).toHaveBeenCalledWith('p-new');
    expect(screen.getByTestId('qr-code').props.accessibilityLabel).toBe('https://app.test/r/RF-0042');
    expect(screen.getByTestId('r1-done-name')).toHaveTextContent(/PARTNER ID.*Not verified yet.*Kiran Rao.*Auto or cab driver.*BTM Layout.*RF-0777.*₹200 per joining.*0 referred/);
    expect(screen.queryByText('VERIFIED')).toBeNull();
    await fireEvent.press(screen.getByTestId('r1-share'));
    expect(openURL).toHaveBeenCalledWith(`https://wa.me/?text=${encodeURIComponent('Join with RF-0777')}`);
    openURL.mockRestore();
  });

  it('"A business" asks its name and kind, and sends the server\'s own value', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerReferralPartner: async () => registered });
    await show(api);
    await screen.findByText('1 of 4');
    await cta();
    await fireEvent.changeText(screen.getByTestId('r1-name'), 'Kiran Rao');
    await pressText('A business');
    await cta();
    expect(screen.getByTestId('r1-missing')).toHaveTextContent('Please add: the kind of business, the business name.');
    expect(screen.queryByText('Household (home)')).toBeNull();
    await fireEvent.changeText(screen.getByTestId('r1-biz-name'), 'Kiran Stores');
    await pressText('Restaurant');
    await cta();
    await fillArea();
    await tickNeeded();
    await cta();
    await waitFor(() => expect(api.registerReferralPartner).toHaveBeenCalledTimes(1));
    expect(api.registerReferralPartner).toHaveBeenCalledWith(
      expect.objectContaining({ partnerType: 'business', individualKind: null, businessType: 'restaurant', businessName: 'Kiran Stores', whatsappPhone: '9876504321' }),
      { requestId: PIN_PROOF, code: '' },
    );
    expect(api.updateMe).not.toHaveBeenCalled();
    expect(await screen.findByText('Want help with the next steps? You can ask for a call from Help.')).toBeTruthy();
  });

  it('a missing answer sends nothing and says what to add', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerReferralPartner: async () => registered });
    await show(api);
    await screen.findByText('1 of 4');
    await cta();
    await cta();
    expect(screen.getByTestId('r1-missing')).toHaveTextContent('Please add: your name, what you do.');
    expect(screen.getByText('2 of 4')).toBeTruthy();
    await fireEvent.changeText(screen.getByTestId('r1-name'), 'Kiran Rao');
    await pressText('Auto or cab driver');
    await cta();
    await cta();
    expect(screen.getByTestId('r1-missing')).toHaveTextContent('Please add: your area, a 6-digit PIN code.');
    expect(screen.getByText('3 of 4')).toBeTruthy();
    expect(api.registerReferralPartner).not.toHaveBeenCalled();
  });

  it('needs the two ticks before sending', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerReferralPartner: async () => registered });
    await show(api);
    await fillYou();
    await fillArea();
    await cta();
    expect(screen.getAllByText('Please tick this to continue')).toHaveLength(2);
    expect(api.registerReferralPartner).not.toHaveBeenCalled();
    await pressText(R1_TICKS[0]);
    await cta();
    expect(api.registerReferralPartner).not.toHaveBeenCalled();
    await pressText(R1_TICKS[1]);
    await cta();
    await waitFor(() => expect(api.registerReferralPartner).toHaveBeenCalledTimes(1));
  });

  it('without the account\'s own number nothing is sent (the server needs it as the WhatsApp number)', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerReferralPartner: async () => registered });
    await show(api, null);
    await fillYou();
    await fillArea();
    await tickNeeded();
    await cta();
    expect(screen.getByTestId('r1-error')).toHaveTextContent('We could not read your mobile number. Log out, log in again and try once more.');
    expect(api.registerReferralPartner).not.toHaveBeenCalled();
  });

  it('a number the team already registered on a call: the call-Laboura message, never the server\'s own words', async () => {
    const api = fakeApi({
      formOptions: async () => options,
      config: pinConfig,
      registerReferralPartner: async () => {
        throw new ApiError({ status: 409, messages: ['Already registered — open it. A referral partner with this mobile number already exists'], body: { code: 'VALIDATION_FAILED' } });
      },
    });
    await show(api);
    await fillYou();
    await fillArea();
    await tickNeeded();
    await cta();
    expect(await screen.findByTestId('r1-error')).toHaveTextContent(ALREADY_WITH_TEAM);
    expect(await screen.findByText('Call Laboura · +91 80000 00000')).toBeTruthy();
    expect(screen.queryByText(/Already registered/)).toBeNull();
    expect(screen.queryByTestId('r1-done-name')).toBeNull();
  });

  it('a number that is already a partner in the app goes straight to its home', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerReferralPartner: async () => ({ profile: { ...refProfile, code: null }, existing: true }) });
    await show(api);
    await fillYou();
    await fillArea();
    await tickNeeded();
    await cta();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/R2Home'));
    expect(api.setLastProfile).toHaveBeenCalledWith('p-ref');
    expect(screen.queryByTestId('r1-done-name')).toBeNull();
  });
});
