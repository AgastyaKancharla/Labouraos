import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { ApiError } from '@/api/errors';
import { PIN_PROOF } from '@/api/types';
import { todayKeyIst } from '@/components/form';
import { emptyStaffRow } from '@/screens/RegisterBusiness/form';
import { router, searchParams } from '@/test/expo-router-mock';
import { readToEnd } from '@/test/readToEnd';
import { account, bizProfile, formOptions } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { StepsApiProvider } from '@/verify/StepsApiProvider';
import { mockStepsApi } from '@/verify/mockSteps';
import { V2Provider } from '../store';
import { ALREADY_WITH_TEAM } from './accountParts';
import LiveB1Register, { B1_CONTACT_TICK, staffRowMissing } from './LiveB1Register';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** GET /me/form-options with the parts the client's type leaves out: the server's own kinds of business. */
const options = {
  ...formOptions,
  business: {
    businessTypeGroups: [
      {
        key: 'food',
        label: 'Food & hospitality',
        types: [
          { value: 'restaurant', label: 'Restaurant' },
          { value: 'bakery', label: 'Bakery' },
        ],
      },
      { key: 'residential', label: 'Residential', types: [{ value: 'household', label: 'Household (home)' }] },
      { key: 'other', label: 'Other', types: [{ value: 'other', label: 'Other (type it)' }] },
    ],
    businessTypeOtherMax: 80,
  },
};

/** GET /config with PIN sign-in on and Laboura's own number (made up). */
const pinConfig = async () => ({ googleSignIn: false, googleWebClientId: null, googleIosClientId: null, appleSignIn: false, otpTestMode: false, signInMode: 'pin' as const, support: { phone: '+91 80000 00000', email: null } });

const registered = { profile: { ...bizProfile, id: 'p-new', code: 'BZ-0777', displayName: 'Asha Stores' }, existing: false };

const pressText = (text: string) => fireEvent.press(screen.getByText(text));
const next = () => fireEvent.press(screen.getByTestId('b1-next'));

async function fillYou() {
  await fireEvent.changeText(await screen.findByTestId('b1-name'), 'Asha Rao');
  await pressText('Owner');
  await next();
}

async function fillBusiness() {
  await fireEvent.changeText(screen.getByTestId('b1-biz-name'), 'Asha Stores');
  await pressText('Restaurant');
  await pressText('1-5 people');
}

async function fillWhere() {
  await fireEvent.press(screen.getByTestId('b1-area-JP Nagar'));
  await fireEvent.changeText(screen.getByTestId('b1-door'), '12');
  await fireEvent.changeText(screen.getByTestId('b1-street'), '4th Cross');
  await fireEvent.changeText(screen.getByTestId('b1-landmark'), 'Near the bus stand');
  await fireEvent.press(screen.getByTestId('b1-pin-yes'));
  await next();
}

/** Two cooks, ₹18,000 to ₹22,000 a month, day shift, starting now, 2 years of experience. */
async function fillCook() {
  await pressText('Cook');
  await fireEvent.press(screen.getByLabelText('More: Cook'));
  await fireEvent.changeText(screen.getByTestId('b1-staff-min-0'), '18000');
  await fireEvent.changeText(screen.getByTestId('b1-staff-max-0'), '22000');
  await pressText('Now');
  await pressText('2 years');
  await next();
}

const AGREEMENT = ['I agree to the Business Hiring Agreement', 'I am the owner', 'Record my calls'];
const PERMISSIONS = ['Use my details', 'Show my business'];
/** The agreement (the owner's alone) and the permissions, each ticked by hand. */
const tickNeeded = async (owner = true) => {
  await screen.findByText(PERMISSIONS[0]!);
  // The owner's ticks wait for the end of the agreement.
  if (screen.queryByTestId('b1-legal-full')) await readToEnd('b1-legal-full');
  for (const title of [...(owner ? AGREEMENT : []), ...PERMISSIONS]) await pressText(title);
};
const CONTACT = `${B1_CONTACT_TICK} (if you want)`;

const send = () => fireEvent.press(screen.getByTestId('b1-send'));

const link = async () => ({ url: 'https://app.laboura.in/business/agreement/tok-1234567890abcdef' }) as never;
const spied = () => {
  const steps = mockStepsApi(0, undefined, { withoutCode: true });
  return { ...steps, signAgreementWithoutCode: jest.fn(async () => undefined as never) };
};
const show = (api: ReturnType<typeof fakeApi>, steps: ReturnType<typeof mockStepsApi> = spied()) => renderWithApp(<V2Provider><StepsApiProvider api={steps}><LiveB1Register /></StepsApiProvider></V2Provider>, { api, account: account({ pinSet: true, phoneVerified: false }) });

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected business sign-up (LiveB1Register)', () => {
  it('"Not sure yet" is gone once a job is picked: a tap can never throw away what was typed', async () => {
    await show(fakeApi({ formOptions: async () => options, config: pinConfig }));
    await fillYou();
    await fillBusiness();
    await fillWhere();
    expect(screen.getByTestId('b1-skip')).toBeTruthy();
    await pressText('Cook');
    expect(screen.getByTestId('b1-staff-0')).toBeTruthy();
    expect(screen.queryByTestId('b1-skip')).toBeNull();
    await fireEvent.press(screen.getByTestId('b1-staff-remove-0'));
    expect(screen.getByTestId('b1-skip')).toBeTruthy();
  });

  it('a manager cannot sign: he gives only the permissions and is told what the owner has to do', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerBusiness: async () => registered });
    await show(api);
    await fireEvent.changeText(await screen.findByTestId('b1-name'), 'Asha Rao');
    await pressText('Manager');
    await next();
    await fillBusiness();
    await fillWhere();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    expect(await screen.findByText(/^Only the owner can sign the business agreement/)).toBeTruthy();
    expect(screen.queryByTestId('b1-legal')).toBeNull();
    await tickNeeded(false);
    await send();
    expect(await screen.findByText(/^The owner has to do the photo, the check and the business agreement/)).toBeTruthy();
    expect(screen.queryByText(/^Owner: /)).toBeNull();
    expect(screen.getByTestId('b1-go-on')).toHaveTextContent('See what is still to do');
  });

  it('starts empty: no sample name, business or ID', async () => {
    await show(fakeApi({ formOptions: async () => options, config: pinConfig }));
    expect((await screen.findByTestId('b1-name')).props.value).toBe('');
    expect(screen.getByText('1 of 4')).toBeTruthy();
    expect(screen.queryByText('Suresh Gowda')).toBeNull();
    expect(screen.queryByText('Sri Sai Tiffins')).toBeNull();
    expect(screen.queryByText(/BZ-00412/)).toBeNull();
  });

  it('sends exactly what the server takes, then shows the real name and Business ID and goes to the business home', async () => {
    const api = fakeApi({
      formOptions: async () => options,
      config: pinConfig,
      registerBusiness: async () => registered,
      updateMe: async () => account({ pinSet: true, phoneVerified: false, contactMe: true }),
    });
    await show(api);
    await fillYou();
    await fillBusiness();
    await fillWhere();
    await fillCook();
    await tickNeeded();
    await pressText(CONTACT);
    await send();

    await waitFor(() => expect(api.registerBusiness).toHaveBeenCalledTimes(1));
    expect(api.registerBusiness).toHaveBeenCalledWith(
      {
        contactName: 'Asha Rao',
        contactRole: 'owner',
        boardName: 'Asha Stores',
        legalName: 'Asha Stores',
        businessType: 'restaurant',
        employeeBand: '1-5',
        yearsBand: null,
        openingTime: null,
        closingTime: null,
        shopNumber: '12',
        street: '4th Cross',
        landmark: 'Near the bus stand',
        area: 'JP Nagar',
        pincode: '560078',
        pin: { latitude: 12.9063, longitude: 77.5857 },
        documents: {},
        noDocuments: false,
        staffNeeded: [{ trade: 'Cook', count: 2, salaryMinPaise: 1_800_000, salaryMaxPaise: 2_200_000, shift: 'day', startDate: todayKeyIst(), experienceYears: 2 }],
        billingEmail: '',
        heardFrom: 'laboura_app',
        visitPreferredAt: null,
        permissions: ['business_matching', 'business_profile_sharing'],
      },
      { requestId: PIN_PROOF, code: '' },
    );
    // "Laboura may call me" is the account's own tick on the server.
    expect(api.updateMe).toHaveBeenCalledWith({ contactMe: true });

    // The card has only what was typed and the server's own code.
    expect(await screen.findByTestId('b1-done-card')).toHaveTextContent(/Not verified yet.*Asha Stores.*Restaurant.*JP Nagar.*Needs: Cook.*Owner: Asha Rao.*ID BZ-0777/);
    expect(screen.queryByText(/\bfee\b|₹|to pay\b/i)).toBeNull();
    expect(screen.getByText("Laboura's team will call you to help you finish the checks.")).toBeTruthy();
    expect(screen.queryByText(/BZ-00412/)).toBeNull();
    expect(screen.queryByText('Verified')).toBeNull();
    expect(api.setLastProfile).toHaveBeenCalledWith('p-new');
    expect(api.payFirstHire).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByTestId('b1-home'));
    expect(router.replace).toHaveBeenCalledWith('/v2/B2Home');
    await fireEvent.press(screen.getByTestId('b1-go-on'));
    expect(router.replace).toHaveBeenLastCalledWith('/v2/B8Setup');
  });

  it('with the new interviews: signed up, then straight to opening the vacancy, and nobody to wait for', async () => {
    const api = fakeApi({ formOptions: async () => options, config: async () => ({ ...(await pinConfig()), appInterviews: true }), registerBusiness: async () => registered });
    await show(api);
    await fireEvent.changeText(await screen.findByTestId('b1-name'), 'Asha Rao');
    await pressText('Owner');
    await next();
    await fillBusiness();
    await fillWhere();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    await tickNeeded();
    await send();
    expect(await screen.findByText(/^Next: add a vacancy\./)).toBeTruthy();
    expect(screen.queryByText(/not checked yet|Still to do|will call you/)).toBeNull();
    expect(screen.queryByTestId('b1-open-vacancy')).toBeNull();
    await fireEvent.press(screen.getByTestId('b1-home'));
    expect(router.replace).toHaveBeenCalledWith('/v2/B2Home');
  });

  it('with the new interviews and the vacancy open already: it says so and leads to the people', async () => {
    const api = fakeApi({ formOptions: async () => options, config: async () => ({ ...(await pinConfig()), appInterviews: true }), registerBusiness: async () => ({ ...registered, jobs: { opened: 1, waiting: 0 } }) });
    await show(api);
    await fillYou();
    await fillBusiness();
    await fillWhere();
    await fillCook();
    await tickNeeded();
    await send();
    expect(await screen.findByText(/^Your vacancy is live\. Now you can see/)).toBeTruthy();
    expect(screen.queryByTestId('b1-open-vacancy')).toBeNull();
    await fireEvent.press(screen.getByTestId('b1-people'));
    expect(router.replace).toHaveBeenCalledWith('/v2/B3People');
  });

  it('a missing answer sends nothing and turns the boxes red', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerBusiness: async () => registered });
    await show(api);
    await screen.findByTestId('b1-name');
    await next();
    // No list of words: the boxes that still need an answer are red.
    for (const red of ['b1-name-red', 'b1-role-red']) expect(screen.getByTestId(red)).toBeTruthy();
    expect(screen.queryByText(/Please add/)).toBeNull();
    expect(screen.getByText('1 of 4')).toBeTruthy();

    await fillYou();
    await next();
    for (const red of ['b1-biz-name-red', 'b1-band-red']) expect(screen.getByTestId(red)).toBeTruthy();
    await fillBusiness();
    await next();
    expect(screen.getByTestId('b1-street-red')).toBeTruthy();
    expect(screen.getByText('2 of 4')).toBeTruthy();
    expect(api.registerBusiness).not.toHaveBeenCalled();
  });

  it('a picked job with its details missing does not go on', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerBusiness: async () => registered });
    await show(api);
    await fillYou();
    await fillBusiness();
    await fillWhere();
    await pressText('Cook');
    await next();
    for (const red of ['b1-staff-min-0-red', 'b1-staff-max-0-red', 'b1-staff-start-red-0', 'b1-staff-experience-red-0']) expect(screen.getByTestId(red)).toBeTruthy();
    expect(screen.getByText('3 of 4')).toBeTruthy();
    expect(api.registerBusiness).not.toHaveBeenCalled();
  });

  it('checks a staff row the way the server does', () => {
    const today = '2026-12-25';
    const row = { ...emptyStaffRow(), trade: 'Cook', count: 1, salaryMinPaise: 2_000_000, salaryMaxPaise: 1_500_000, startDate: today, experience: '0' };
    expect(staffRowMissing(row, today)).toEqual(['pay up to (it is less than pay from)']);
    expect(staffRowMissing({ ...row, salaryMaxPaise: 2_000_000 }, today)).toEqual([]);
    expect(staffRowMissing({ ...row, salaryMaxPaise: 2_000_000, startDate: '2026-12-01' }, today)).toEqual(['when they should start']);
  });

  it('needs every tick before sending, none of them ticked for him; with no staff picked it sends none and promises no call', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerBusiness: async () => registered });
    await show(api);
    await fillYou();
    await fillBusiness();
    await fillWhere();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    expect(screen.getByText('4 of 4')).toBeTruthy();
    expect(await screen.findByTestId('b1-legal')).toBeTruthy();
    await readToEnd('b1-legal-full');

    await send();
    expect(screen.getAllByText('Please tick this to continue')).toHaveLength(5);
    expect(api.registerBusiness).not.toHaveBeenCalled();
    for (const title of AGREEMENT) await pressText(title);
    await send();
    expect(api.registerBusiness).not.toHaveBeenCalled();
    for (const title of PERMISSIONS) await pressText(title);
    await send();
    await waitFor(() => expect(api.registerBusiness).toHaveBeenCalledTimes(1));
    expect(api.registerBusiness).toHaveBeenCalledWith(expect.objectContaining({ boardName: 'Asha Stores', staffNeeded: [], permissions: ['business_matching', 'business_profile_sharing'] }), { requestId: PIN_PROOF, code: '' });
    expect(api.updateMe).not.toHaveBeenCalled();
    expect(await screen.findByText('Want help with the next steps? You can ask for a call from Help.')).toBeTruthy();
    expect(screen.queryByText(/will call you/)).toBeNull();
  });

  it('the owner signs the very text he read, on his own link; when that fails the sign-up still stands and nothing says "signed"', async () => {
    const steps = spied();
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerBusiness: async () => registered, sheetLink: link });
    const first = await show(api, steps);
    const toTheEnd = async () => {
      await fillYou();
      await fillBusiness();
      await fillWhere();
      await fireEvent.press(screen.getByTestId('b1-skip'));
      await tickNeeded();
      await send();
    };
    await toTheEnd();
    expect(await screen.findByTestId('b1-signed')).toHaveTextContent(/Your agreement is signed/);
    expect(api.sheetLink).toHaveBeenCalledWith('p-new', 'business_agreement');
    expect(steps.signAgreementWithoutCode).toHaveBeenCalledWith(expect.any(String), 'Asha Rao', 'mock-hash');
    await first.unmount();

    const failing = { ...spied(), signAgreementWithoutCode: jest.fn().mockRejectedValue(new ApiError({ status: 400, messages: ['x'] })) };
    await show(fakeApi({ formOptions: async () => options, config: pinConfig, registerBusiness: async () => registered, sheetLink: link }), failing);
    await toTheEnd();
    expect(await screen.findByTestId('b1-done-card', {}, { timeout: 4000 })).toBeTruthy();
    expect(screen.queryByTestId('b1-signed')).toBeNull();
  });

  it('the shop on Google: picked by its name, it fills the address and is sent with its link', async () => {
    const found = { name: 'Asha Stores', address: '12, 4th Cross, JP Nagar', street: '4th Cross', shopNumber: '12', area: 'JP Nagar', pincode: '560078', latitude: 12.9061, longitude: 77.5851, mapsLink: 'https://maps.google.com/?cid=1' };
    const api = fakeApi({
      formOptions: async () => options, config: async () => ({ ...(await pinConfig()), shopSearch: true }), registerBusiness: async () => registered,
      findShops: async () => [{ placeId: 'g-1', name: 'Asha Stores', area: 'JP Nagar, Bengaluru' }], pickShop: async () => found,
    } as never);
    await show(api);
    await fillYou();
    // The search is the name box itself; the rest of the page waits for the shop.
    await fireEvent.changeText(screen.getByTestId('b1-biz-name'), 'asha store');
    expect(screen.queryByTestId('b1-kind-search')).toBeNull();
    await fireEvent.press(await screen.findByTestId('b1-shop-0', {}, { timeout: 3000 }));
    expect(await screen.findByTestId('b1-shop-picked')).toHaveTextContent(/Asha Stores/);
    expect(screen.getByTestId('b1-biz-name').props.value).toBe('Asha Stores');
    // The address came whole: it is not asked, only shown on a tap.
    expect(screen.queryByTestId('b1-street')).toBeNull();
    await fireEvent.press(screen.getByTestId('b1-address-open'));
    expect(screen.getByTestId('b1-street').props.value).toBe('4th Cross');
    await pressText('Restaurant');
    await pressText('1-5 people');
    await next();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    await tickNeeded();
    await send();
    await waitFor(() => expect(api.registerBusiness).toHaveBeenCalledWith(expect.objectContaining({ mapsLink: 'https://maps.google.com/?cid=1', area: 'JP Nagar', pincode: '560078' }), expect.anything()));
  });

  it('a shop that is not on Google: Continue says what to do, and the owner adds the place with an exact pin', async () => {
    const api = fakeApi({ formOptions: async () => options, config: async () => ({ ...(await pinConfig()), shopSearch: true }), registerBusiness: async () => registered, findShops: async () => [] } as never);
    await show(api);
    await fillYou();
    await fireEvent.changeText(screen.getByTestId('b1-biz-name'), 'New Asha Restaurant');
    expect(await screen.findByTestId('b1-shop-none', {}, { timeout: 3000 })).toBeTruthy();
    await next();
    expect(screen.getByTestId('b1-shop-red')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b1-shop-by-hand'));
    // The name says the kind; it can be changed.
    expect(screen.getByTestId('b1-kind-change')).toBeTruthy();
    await pressText('1-5 people');
    await fireEvent.press(screen.getByTestId('b1-area-JP Nagar'));
    await fireEvent.changeText(screen.getByTestId('b1-street'), '4th Cross');
    await next();
    // The middle of an area is not the shop.
    expect(screen.getByText('2 of 4')).toBeTruthy();
    expect(screen.getByTestId('b1-pin-ask')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('b1-pin-yes'));
    expect(screen.getByTestId('b1-pin-sure')).toBeTruthy();
    await next();
    expect(screen.getByText('3 of 4')).toBeTruthy();
  });

  it('"Not my shop" leaves nothing of the other place behind; a search that fails asks for the place', async () => {
    const found = { name: 'Asha Stores', address: '12, 4th Cross', street: '4th Cross', shopNumber: '12', area: 'JP Nagar', pincode: '560078', latitude: 12.9061, longitude: 77.5851, mapsLink: 'https://maps.google.com/?cid=1' };
    const config = async () => ({ ...(await pinConfig()), shopSearch: true });
    const first = await show(fakeApi({ formOptions: async () => options, config, findShops: async () => [{ placeId: 'g-1', name: 'Asha Stores', area: 'JP Nagar' }], pickShop: async () => found } as never));
    await fillYou();
    await fireEvent.changeText(screen.getByTestId('b1-biz-name'), 'asha');
    await fireEvent.press(await screen.findByTestId('b1-shop-0', {}, { timeout: 3000 }));
    await fireEvent.press(await screen.findByTestId('b1-shop-change'));
    await fireEvent.press(screen.getByTestId('b1-shop-by-hand'));
    expect(screen.getByTestId('b1-street').props.value).toBe('');
    expect(screen.queryByTestId('b1-area')).toBeNull();
    await first.unmount();
    await show(fakeApi({ formOptions: async () => options, config, findShops: async () => null } as never));
    await fillYou();
    await fireEvent.changeText(screen.getByTestId('b1-biz-name'), 'Asha Stores');
    expect(await screen.findByTestId('b1-area-search', {}, { timeout: 3000 })).toBeTruthy();
  });

  it('never offers a household, and a typed kind goes as "other" with the typed words', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerBusiness: async () => registered });
    await show(api);
    await fillYou();
    expect(screen.getByText('Bakery')).toBeTruthy();
    expect(screen.queryByText('Household (home)')).toBeNull();

    await fireEvent.changeText(screen.getByTestId('b1-biz-name'), 'Asha Flowers');
    await fireEvent.changeText(screen.getByTestId('b1-kind-search'), 'Flower shop');
    await fireEvent.press(screen.getByTestId('b1-kind-typed'));
    expect(screen.getByTestId('b1-kind-other').props.value).toBe('Flower shop');
    await pressText('6-20 people');
    await next();
    await fillWhere();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    await tickNeeded();
    await send();
    await waitFor(() => expect(api.registerBusiness).toHaveBeenCalledTimes(1));
    expect(api.registerBusiness).toHaveBeenCalledWith(expect.objectContaining({ businessType: 'other', businessTypeOther: 'Flower shop', employeeBand: '6-20' }), { requestId: PIN_PROOF, code: '' });
  });

  it('"Use my location" adds the phone\'s place and fills the area, as the old form does', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerBusiness: async () => registered });
    await show(api);
    await fillYou();
    await fillBusiness();
    await fireEvent.press(screen.getByTestId('b1-locate'));
    expect(await screen.findByTestId('b1-area')).toHaveTextContent('BTM Layout');
    expect(screen.getByTestId('b1-map')).toBeTruthy();
    expect(screen.getByTestId('b1-pincode').props.value).toBe('560076');
    await fireEvent.changeText(screen.getByTestId('b1-street'), '4th Cross');
    await next();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    await tickNeeded();
    await send();
    await waitFor(() => expect(api.registerBusiness).toHaveBeenCalledTimes(1));
    expect(api.registerBusiness).toHaveBeenCalledWith(
      expect.objectContaining({ area: 'BTM Layout', pincode: '560076', pin: { latitude: 12.9166, longitude: 77.6101, accuracyM: 15 } }),
      { requestId: PIN_PROOF, code: '' },
    );
  });

  it('a number the team already registered on a call: the call-Laboura message, never the server\'s own words', async () => {
    const api = fakeApi({
      formOptions: async () => options,
      config: pinConfig,
      registerBusiness: async () => {
        throw new ApiError({ status: 409, messages: ['Already registered — open it. A business with this mobile number already exists'], body: { code: 'VALIDATION_FAILED' } });
      },
    });
    await show(api);
    await fillYou();
    await fillBusiness();
    await fillWhere();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    await tickNeeded();
    await send();
    expect(await screen.findByTestId('b1-error')).toHaveTextContent(ALREADY_WITH_TEAM);
    expect(await screen.findByText('Call Laboura · +91 80000 00000')).toBeTruthy();
    expect(screen.queryByText(/Already registered/)).toBeNull();
    expect(screen.queryByTestId('b1-done-card')).toBeNull();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('a refused detail is said in plain words, not in the server\'s', async () => {
    const api = fakeApi({
      formOptions: async () => options,
      config: pinConfig,
      registerBusiness: async () => {
        throw new ApiError({ status: 400, messages: ['Each staff-needed row requires trade, headcount, salary range, shift and valid start date'], body: { code: 'VALIDATION_FAILED' } });
      },
    });
    await show(api);
    await fillYou();
    await fillBusiness();
    await fillWhere();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    await tickNeeded();
    await send();
    expect(await screen.findByTestId('b1-error')).toHaveTextContent('Some of your details were not accepted. Go back and check them, or call Laboura and we will help.');
    expect(screen.queryByText(/staff-needed/)).toBeNull();
  });

  it('a number that already has a business in the app goes straight to its home', async () => {
    const api = fakeApi({ formOptions: async () => options, config: pinConfig, registerBusiness: async () => ({ profile: { ...bizProfile, code: null }, existing: true }) });
    await show(api);
    await fillYou();
    await fillBusiness();
    await fillWhere();
    await fireEvent.press(screen.getByTestId('b1-skip'));
    await tickNeeded();
    await send();
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/v2/B2Home'));
    expect(api.setLastProfile).toHaveBeenCalledWith('p-biz');
    expect(screen.queryByTestId('b1-done-card')).toBeNull();
  });

  it('the pictures are the server\'s own kinds and works; "All kinds" and "All work" open the whole lists', async () => {
    await show(fakeApi({ formOptions: async () => options, config: pinConfig }));
    await fillYou();
    expect(screen.queryByText('Hospital')).toBeNull();
    expect(screen.queryByText('Other (type it)')).toBeNull();
    await fireEvent.press(screen.getByTestId('b1-kind-all'));
    expect(screen.getByText('Food & hospitality')).toBeTruthy();
    await pressText('Other (type it)');
    await fireEvent.changeText(screen.getByTestId('b1-kind-other'), 'Flower shop');
    await fireEvent.changeText(screen.getByTestId('b1-biz-name'), 'Asha Flowers');
    await pressText('1-5 people');
    await next();
    await fillWhere();
    expect(screen.queryByText('Waiter')).toBeNull();
    await fireEvent.press(screen.getByTestId('b1-work-all'));
    await pressText('Kitchen helper');
    expect(screen.getByText('Kitchen helper · 1')).toBeTruthy();
    expect(screen.getByTestId('b1-staff-0')).toBeTruthy();
  });

  it('an older server with no list of kinds: the old form\'s own list is offered', async () => {
    await show(fakeApi({ config: pinConfig }));
    await fillYou();
    expect(screen.getByText('Restaurant or hotel')).toBeTruthy();
    expect(screen.queryByText(/[Hh]ousehold/)).toBeNull();
  });
});
