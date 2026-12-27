import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { ApiError, networkError } from '@/api/errors';
import { placeOfArea, readPin } from '@/device/location';
import type { DetailsValue, ProfileDetails, ProfileSummary } from '@/api/types';
import { searchParams } from '@/test/expo-router-mock';
import { account, bizProfile, formOptions, jsProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import J2fSalaryNudge from '../screens/J2fSalaryNudge';
import { V2Provider } from '../store';
import LiveJ2fSalaryNudge, { problemsOf, startDraft } from './LiveJ2fSalaryNudge';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/device/location', () => ({ readPin: jest.fn(), placeOfArea: jest.fn() }));

/** Made-up saved details of a job seeker. */
const jsDetails = (over: Partial<ProfileDetails> = {}): ProfileDetails => ({
  profileId: 'p-js',
  kind: 'job_seeker',
  code: 'JS-1234',
  canEdit: true,
  values: {
    name: 'Meena Kumari', dateOfBirth: '1996-05-10', gender: 'female', messageLanguage: 'en', locality: 'BTM Layout', pincode: '560076', latitude: null, longitude: null,
    travelDistanceKm: 10, trades: [{ trade: 'Cook', years: 4 }], availableFrom: '2026-12-10', minSalary: 1_800_000, maxSalary: 2_200_000, salaryPeriod: 'monthly',
    shiftPreference: 'day', jobType: 'full_time', spokenLanguages: ['Kannada'],
  },
  locked: {},
  ...over,
});
const bizDetails = (over: Partial<ProfileDetails> = {}): ProfileDetails => ({
  profileId: 'p-biz',
  kind: 'business',
  code: 'BZ-0318',
  canEdit: true,
  values: { name: 'Test Tiffins', legalName: null, businessType: 'restaurant_hotel', locality: 'JP Nagar', pincode: '560078', openingTime: '08:00', workingDays: ['mon', 'tue'], billingEmail: null },
  locked: {},
  ...over,
});

/** A server that keeps what it is sent. */
const saves = (start: ProfileDetails) => ({
  profileDetails: async () => start,
  updateProfileDetails: async (_id: string, changes: Record<string, DetailsValue>) => ({ ...start, values: { ...start.values, ...changes } }),
});

async function draw(api: ReturnType<typeof fakeApi>, profile: ProfileSummary = jsProfile) {
  searchParams.current = profile.kind === 'job_seeker' ? {} : { for: profile.kind };
  await renderWithApp(<V2Provider><LiveJ2fSalaryNudge /></V2Provider>, { api, account: account({ profiles: [profile] }), activeProfileId: profile.id });
  return api;
}
const save = () => fireEvent.press(screen.getByTestId('j2f-save'));

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('connected "Edit my details" (LiveJ2fSalaryNudge)', () => {
  it('shows the saved details and no sample value; Save with nothing changed sends nothing', async () => {
    const api = await draw(fakeApi(saves(jsDetails())));
    expect((await screen.findByTestId('j2f-name')).props.value).toBe('Meena Kumari');
    expect(api.profileDetails).toHaveBeenCalledWith('p-js');
    expect(screen.getByTestId('j2f-minSalary').props.value).toBe('18000');
    expect(screen.getByTestId('j2f-availableFrom-now')).toHaveTextContent(/10 Dec 2026/);
    for (const sample of [/No business is paying/, /40,000/, /jobs at/, /Ravi Kumar/]) expect(screen.queryByText(sample)).toBeNull();
    await save();
    expect(await screen.findByTestId('j2f-message')).toHaveTextContent('Nothing has changed yet.');
    expect(api.updateProfileDetails).not.toHaveBeenCalled();
  });

  it('opened from "Change" beside the salary: the salary part comes first', async () => {
    const parts = () => screen.getAllByText(/^(About you|Where you stay|Your work|Salary you want)$/).map((x) => String(x.props.children));
    const plain = await renderWithApp(<V2Provider><LiveJ2fSalaryNudge /></V2Provider>, { api: fakeApi(saves(jsDetails())), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await screen.findByTestId('j2f-name');
    expect(parts()[0]).toBe('About you');
    await plain.unmount();
    searchParams.current = { first: 'minSalary' };
    await renderWithApp(<V2Provider><LiveJ2fSalaryNudge /></V2Provider>, { api: fakeApi(saves(jsDetails())), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await screen.findByTestId('j2f-name');
    expect(parts()).toEqual(['Salary you want', 'About you', 'Where you stay', 'Your work']);
  });

  it('a new expected salary: sends only the two amounts, in paise', async () => {
    const api = await draw(fakeApi(saves(jsDetails())));
    await fireEvent.changeText(await screen.findByTestId('j2f-minSalary'), '16000');
    await fireEvent.changeText(screen.getByTestId('j2f-maxSalary'), '20000');
    await save();
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-js', { minSalary: 1_600_000, maxSalary: 2_000_000 }));
    expect(await screen.findByTestId('j2f-message')).toHaveTextContent('Saved. Your details are up to date.');
    // The form now starts from what was saved: nothing is left to send.
    await save();
    await waitFor(() => expect(screen.getByTestId('j2f-message')).toHaveTextContent('Nothing has changed yet.'));
    expect(api.updateProfileDetails).toHaveBeenCalledTimes(1);
  });

  it('the salary card has the server\'s usual pay for his work, and says when he asks for more; no number of jobs', async () => {
    const api = await draw(fakeApi(saves(jsDetails())));
    expect(await screen.findByTestId('j2f-less-tip')).toBeTruthy();
    expect(screen.queryByText('What businesses pay')).toBeNull();
    expect(screen.queryByTestId('j2f-asks-more')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Lower: Lowest salary you will take'));
    expect(screen.getByTestId('j2f-minSalary').props.value).toBe('17000');
    await fireEvent.changeText(screen.getByTestId('j2f-minSalary'), '30000');
    expect(screen.getByTestId('j2f-asks-more')).toHaveTextContent(/Most businesses pay up to ₹26,000 a month for Cook\. You ask for more than that/);
    expect(screen.queryByText(/\d+ jobs/)).toBeNull();
    expect(api.updateProfileDetails).not.toHaveBeenCalled();
  });

  it('a highest salary below the lowest is not sent', async () => {
    const api = await draw(fakeApi(saves(jsDetails())));
    await fireEvent.changeText(await screen.findByTestId('j2f-minSalary'), '30000');
    await save();
    expect(await screen.findByTestId('j2f-maxSalary-problem')).toHaveTextContent('This cannot be less than your lowest salary.');
    expect(screen.getByTestId('j2f-message')).toHaveTextContent(/Nothing was saved/);
    expect(api.updateProfileDetails).not.toHaveBeenCalled();
  });

  it('another area takes its PIN code; a saved place on the map moves with it', async () => {
    const start = jsDetails();
    const pinned = jsDetails({ values: { ...start.values, latitude: 12.9, longitude: 77.6 } });
    const api = await draw(fakeApi(saves(pinned)));
    await fireEvent.press(await screen.findByTestId('j2f-area-change'));
    await fireEvent.press(screen.getByTestId('j2f-area-area-JP Nagar'));
    await save();
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-js', { locality: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 }));
  });

  it('"Use my location" fills the area and PIN code; only the place to about a kilometre is sent', async () => {
    (readPin as jest.Mock).mockResolvedValue({ status: 'ok', pin: { latitude: 13.340881, longitude: 74.742142, accuracyM: 9 }, postalCode: '576101', areaName: 'Udupi' });
    const start = jsDetails();
    const api = await draw(fakeApi(saves(jsDetails({ values: { ...start.values, latitude: 12.9166, longitude: 77.6101 } }))));
    await fireEvent.press(await screen.findByTestId('j2f-area-locate'));
    await waitFor(() => expect(screen.getByTestId('j2f-area-pincode').props.value).toBe('576101'));
    await fireEvent.press(screen.getByTestId('j2f-save'));
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-js', { locality: 'Udupi', pincode: '576101', latitude: 13.34, longitude: 74.74 }));
  });

  it('a no to the location says to pick from the list; the PIN code of one listed area picks it', async () => {
    (readPin as jest.Mock).mockResolvedValue({ status: 'denied' });
    await draw(fakeApi(saves(jsDetails())));
    await fireEvent.press(await screen.findByTestId('j2f-area-locate'));
    expect(await screen.findByTestId('j2f-area-note')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('j2f-area-change'));
    await fireEvent.changeText(screen.getByTestId('j2f-area-pincode'), '560078');
    expect(await screen.findByText('JP Nagar')).toBeTruthy();
  });

  it('an area that is not in the list can be typed; one the phone cannot place is not saved with the old place', async () => {
    const start = jsDetails();
    const api = await draw(fakeApi(saves(jsDetails({ values: { ...start.values, latitude: 12.9166, longitude: 77.6101 } }))));
    await fireEvent.press(await screen.findByTestId('j2f-area-change'));
    await fireEvent.changeText(screen.getByTestId('j2f-area-search'), 'Manipal');
    await fireEvent.press(screen.getByText('Use "Manipal" as my area'));
    await fireEvent.changeText(screen.getByTestId('j2f-area-pincode'), '576104');
    (placeOfArea as jest.Mock).mockResolvedValueOnce(null);
    await save();
    expect(await screen.findByTestId('j2f-area-note')).toBeTruthy();
    expect(api.updateProfileDetails).not.toHaveBeenCalled();
    (placeOfArea as jest.Mock).mockResolvedValueOnce({ latitude: 13.35, longitude: 74.79 });
    await save();
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-js', { locality: 'Manipal', pincode: '576104', latitude: 13.35, longitude: 74.79 }));
  });

  it('another area with no saved place sends only the area and the PIN code', async () => {
    const api = await draw(fakeApi(saves(jsDetails())));
    await fireEvent.press(await screen.findByTestId('j2f-area-change'));
    await fireEvent.press(screen.getByTestId('j2f-area-area-JP Nagar'));
    await save();
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-js', { locality: 'JP Nagar', pincode: '560078' }));
  });

  it('a second work needs its years; then the whole list goes', async () => {
    const api = await draw(fakeApi(saves(jsDetails())));
    await fireEvent.changeText(await screen.findByTestId('j2f-trade-search'), 'kitchen');
    await fireEvent.press(screen.getByText('Kitchen helper'));
    await save();
    expect(await screen.findByTestId('j2f-trades-problem')).toHaveTextContent('Set the years for each work.');
    expect(api.updateProfileDetails).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByLabelText('More years as Kitchen helper'));
    await save();
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-js', { trades: [{ trade: 'Cook', years: 4 }, { trade: 'Kitchen helper', years: 1 }] }));
  });

  it('under 18 is refused before anything is sent', async () => {
    const api = await draw(fakeApi(saves(jsDetails())));
    await fireEvent.changeText(await screen.findByTestId('j2f-dob-year'), '2015');
    await save();
    expect(await screen.findByTestId('j2f-dateOfBirth-problem')).toHaveTextContent(/aged 18 and above/);
    expect(api.updateProfileDetails).not.toHaveBeenCalled();
  });

  it('a name the team must check first is not shown as saved', async () => {
    const api = await draw(
      fakeApi({ profileDetails: async () => jsDetails(), updateProfileDetails: async () => jsDetails({ pending: { name: { requestedAt: '2026-12-25T05:00:00Z' } } }) }),
    );
    await fireEvent.changeText(await screen.findByTestId('j2f-name'), 'Meena K');
    await save();
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-js', { name: 'Meena K' }));
    const message = await screen.findByTestId('j2f-message');
    expect(message).toHaveTextContent(/Sent to our team to check: full name/);
    expect(message).not.toHaveTextContent(/Saved/);
    expect(screen.getByTestId('j2f-name-pending')).toBeTruthy();
    expect(screen.getByTestId('j2f-name').props.value).toBe('Meena Kumari');
  });

  it('locked after paying: the salary cannot be edited, says why, and "Ask us" sends a real request', async () => {
    const api = await draw(
      fakeApi({
        profileDetails: async () => jsDetails({ locked: { minSalary: 'paid', maxSalary: 'paid', salaryPeriod: 'paid', availableFrom: 'paid' } }),
        requestCallback: async () => ({ id: 'cb-1' }),
      }),
    );
    expect(await screen.findByTestId('j2f-minSalary-locked')).toHaveTextContent('₹18,000');
    expect(screen.getByTestId('j2f-minSalary-why')).toHaveTextContent(/Fixed after your fee was paid/);
    expect(screen.queryByTestId('j2f-minSalary')).toBeNull();
    expect(screen.queryByTestId('j2f-maxSalary')).toBeNull();
    // Other details can still be changed.
    expect(screen.getByTestId('j2f-save')).toBeTruthy();

    await fireEvent.press(screen.getByTestId('j2f-ask-send'));
    expect(await screen.findByTestId('j2f-ask-problem')).toBeTruthy();
    expect(api.requestCallback).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText('Change: Lowest salary you will take'));
    await fireEvent.press(screen.getByTestId('j2f-ask-send'));
    await waitFor(() =>
      expect(api.requestCallback).toHaveBeenCalledWith({ profileId: 'p-js', topic: 'profile_change', when: 'now', from: null, to: null, note: 'Wants to change: Lowest salary' }),
    );
    expect(await screen.findByTestId('j2f-ask-sent')).toBeTruthy();
  });

  it('a detail locked meanwhile (FIELD_LOCKED): says so in plain words and shows the lock', async () => {
    let locked = false;
    await draw(
      fakeApi({
        profileDetails: async () => (locked ? jsDetails({ locked: { minSalary: 'paid', maxSalary: 'paid' } }) : jsDetails()),
        updateProfileDetails: async () => {
          locked = true;
          throw new ApiError({ status: 409, messages: ['This detail cannot be changed in the app.'], body: { code: 'FIELD_LOCKED', field: 'minSalary', reason: 'paid' } });
        },
      }),
    );
    await fireEvent.changeText(await screen.findByTestId('j2f-minSalary'), '17000');
    await save();
    expect(await screen.findByTestId('j2f-minSalary-why')).toBeTruthy();
    expect(screen.getByTestId('j2f-message')).toHaveTextContent(/Lowest salary you will take: this cannot be changed in the app any more\. Nothing was saved/);
    expect(screen.getByTestId('j2f-minSalary-locked')).toHaveTextContent('₹18,000');
  });

  it('a detail the server refuses is marked, and the server\'s own words are never shown', async () => {
    await draw(
      fakeApi({
        profileDetails: async () => jsDetails(),
        updateProfileDetails: async () => {
          throw new ApiError({ status: 400, messages: ['A name has no numbers'], body: { code: 'VALIDATION_FAILED', field: 'name' } });
        },
      }),
    );
    await fireEvent.changeText(await screen.findByTestId('j2f-name'), 'Meena 2');
    await save();
    expect(await screen.findByTestId('j2f-name-problem')).toHaveTextContent('Please check this.');
    expect(screen.queryByText(/has no numbers/)).toBeNull();
    // What was typed stays, to be corrected.
    expect(screen.getByTestId('j2f-name').props.value).toBe('Meena 2');
  });

  it('business owner: before the agreement the details can be changed; an emptied box that was never filled is no change', async () => {
    const api = await draw(fakeApi(saves(bizDetails())), bizProfile);
    await fireEvent.changeText(await screen.findByTestId('j2f-legalName'), 'x');
    await fireEvent.changeText(screen.getByTestId('j2f-legalName'), '');
    await fireEvent.changeText(screen.getByTestId('j2f-billingEmail'), 'bills');
    await save();
    expect(await screen.findByTestId('j2f-billingEmail-problem')).toHaveTextContent(/correct email/);
    await fireEvent.changeText(screen.getByTestId('j2f-billingEmail'), 'bills@test.example');
    await fireEvent.press(screen.getByText('Wed'));
    await save();
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-biz', { billingEmail: 'bills@test.example', workingDays: ['mon', 'tue', 'wed'] }));
  });

  it('a business manager sees everything read-only, with who can change it', async () => {
    const locked: ProfileDetails['locked'] = Object.fromEntries(Object.keys(bizDetails().values).map((key) => [key, 'owner_only' as const]));
    await draw(fakeApi({ profileDetails: async () => bizDetails({ canEdit: false, locked }) }), { ...bizProfile, businessRole: 'manager' });
    expect(await screen.findByTestId('j2f-owner-only')).toHaveTextContent(/Only the owner of the business/);
    expect(screen.queryByTestId('j2f-save')).toBeNull();
    expect(screen.queryByTestId('j2f-name')).toBeNull();
    expect(screen.getByTestId('j2f-businessType-locked')).toHaveTextContent('Restaurant or hotel');
    expect(screen.getByTestId('j2f-workingDays-locked')).toHaveTextContent('Mon, Tue');
    expect(screen.getByTestId('j2f-openingTime-locked')).toHaveTextContent('8:00 AM');
  });

  it('partner: changes what they do, and only that is sent', async () => {
    const start: ProfileDetails = {
      profileId: 'p-ref', kind: 'referral_partner', code: 'RF-0042', canEdit: true, locked: {},
      values: { name: 'Asha', type: 'individual', language: 'en', individualRole: 'auto_driver', partnerBusinessType: null, partnerBusinessName: null, locality: null, pincode: null, latitude: null, longitude: null },
    };
    const api = await draw(fakeApi(saves(start)), refProfile);
    await fireEvent.press(await screen.findByText('Shop owner'));
    expect(screen.queryByTestId('j2f-partnerBusinessName')).toBeNull();
    await save();
    // The area the team never took does not stop this change.
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-ref', { individualRole: 'shop_owner' }));
  });

  it('details that cannot be loaded say so, and can be tried again', async () => {
    const profileDetails = jest.fn().mockRejectedValueOnce(networkError()).mockResolvedValue(jsDetails());
    await draw(fakeApi({ profileDetails }));
    await fireEvent.press(await screen.findByTestId('live-retry'));
    expect(await screen.findByTestId('j2f-name')).toBeTruthy();
  });

  it('checks only what changes, and never lets the list of work go empty', () => {
    const blank = jsDetails({ values: { ...jsDetails().values, shiftPreference: null, trades: [] } });
    const start = startDraft(blank, formOptions);
    expect(problemsOf(blank, start, '2026-12-25')).toEqual({});
    expect(problemsOf(blank, { ...start, pincode: '56' }, '2026-12-25')).toEqual({ pincode: 'form.pincodeInvalid' });
    const saved = jsDetails();
    expect(problemsOf(saved, { ...startDraft(saved, formOptions), trades: [] }, '2026-12-25')).toEqual({ trades: 'form.required' });
  });
});

describe('the switch in J2fSalaryNudge', () => {
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
  });

  it('every other build still draws the sample, with no providers', async () => {
    await render(<V2Provider><J2fSalaryNudge /></V2Provider>);
    expect(screen.getByTestId('j2f-nudge')).toBeTruthy();
  });

  it('the connected build draws the real details', async () => {
    process.env.EXPO_PUBLIC_V2 = '1';
    await renderWithApp(<V2Provider><J2fSalaryNudge /></V2Provider>, { api: fakeApi(saves(jsDetails())), account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('j2f-name')).toBeTruthy();
    expect(screen.queryByTestId('j2f-nudge')).toBeNull();
  });
});
