import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, searchParams } from '@/test/expo-router-mock';
import type { ProfileDetails } from '@/api/types';
import { account, bizProfile, jsProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Me from '../Me';
import MyProfiles from '../MyProfiles';
import EditDetails from '.';
import { askNote, changesOf, draftFrom } from './fields';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

const jsDetails = (over: Partial<ProfileDetails> = {}): ProfileDetails => ({
  profileId: 'p-js',
  kind: 'job_seeker',
  code: 'JS-1234',
  canEdit: true,
  values: {
    name: 'Ravi Kumar', dateOfBirth: '1996-05-10', gender: 'male', messageLanguage: 'en', locality: 'BTM Layout', pincode: '560076', latitude: null, longitude: null,
    travelDistanceKm: 10, trades: [{ trade: 'Cook', years: 4 }], availableFrom: '2026-12-10', minSalary: 1_800_000, maxSalary: 2_200_000, salaryPeriod: 'monthly',
    shiftPreference: 'day', jobType: 'full_time', spokenLanguages: ['Kannada'],
  },
  locked: {},
  ...over,
});

describe('My details (6 Dec 2026, dashboard 7 Dec 2026)', () => {
  it('a pencil per row opens a sheet for that detail; Save sends only what changed and refreshes the account', async () => {
    const api = fakeApi({
      profileDetails: async () => jsDetails(),
      updateProfileDetails: async (_id, changes) => jsDetails({ values: { ...jsDetails().values, ...changes } }),
    });
    searchParams.current = { profileId: 'p-js' };
    await renderWithApp(<EditDetails />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('details-row-name-value')).toHaveTextContent('Ravi Kumar');
    expect(screen.getByTestId('details-row-dob-value')).toHaveTextContent(/10 May 1996/);
    expect(screen.getByTestId('details-row-area-value')).toHaveTextContent('BTM Layout · 560076');
    expect(screen.getByTestId('details-row-trades-value')).toHaveTextContent('Cook · 4 years');
    await fireEvent.press(screen.getByTestId('details-edit-area'));
    // Nothing changed yet.
    await fireEvent.press(await screen.findByTestId('details-save'));
    expect(await screen.findByTestId('details-message')).toHaveTextContent(/Nothing has changed/);
    expect(api.updateProfileDetails).not.toHaveBeenCalled();
    const meCalls = api.me.mock.calls.length;
    await fireEvent.changeText(screen.getByTestId('details-pincode'), '560078');
    await fireEvent.press(screen.getByTestId('details-save'));
    await waitFor(() => expect(api.updateProfileDetails).toHaveBeenCalledWith('p-js', { pincode: '560078' }));
    await waitFor(() => expect(api.me.mock.calls.length).toBeGreaterThan(meCalls));
    expect(await screen.findByTestId('details-row-area-value')).toHaveTextContent('BTM Layout · 560078');
  });

  it('a new name that waits for the team shows "Checking new name" while the old name stays', async () => {
    const api = fakeApi({
      profileDetails: async () => jsDetails(),
      updateProfileDetails: async () => jsDetails({ pending: { name: { requestedAt: '2026-12-07T05:00:00Z' } } }),
      home: async () => ({ kind: 'job_seeker', steps: { idCheck: 'done' } }) as never,
    });
    await renderWithApp(<EditDetails />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('details-edit-name'));
    expect(await screen.findByTestId('details-sheet-note')).toHaveTextContent(/If the new name matches it, it changes at once/);
    await fireEvent.changeText(screen.getByTestId('details-name'), 'Ravi K Kumar');
    await fireEvent.press(screen.getByTestId('details-save'));
    expect(await screen.findByTestId('details-row-name-pending')).toHaveTextContent('Checking new name');
    expect(screen.getByTestId('details-row-name-value')).toHaveTextContent('Ravi Kumar');
    expect(screen.getByTestId('details-message')).toHaveTextContent(/Laboura team checks/);
  });

  it('a locked salary and start date show as fixed; "Ask us" sends a callback naming them in English', async () => {
    const api = fakeApi({
      profileDetails: async () => jsDetails({ locked: { minSalary: 'paid', maxSalary: 'paid', availableFrom: 'paid', salaryPeriod: 'paid' } }),
      requestCallback: async () => ({ id: 'cb-1' }),
    });
    await renderWithApp(<EditDetails />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('details-salary-locked')).toHaveTextContent(/₹18,000/);
    expect(screen.getByText('Fixed for your 30 days')).toBeTruthy();
    expect(screen.queryByTestId('details-edit-salary')).toBeNull();
    await fireEvent.press(screen.getByTestId('details-salary-ask'));
    await waitFor(() =>
      expect(api.requestCallback).toHaveBeenCalledWith({ profileId: 'p-js', topic: 'profile_change', when: 'now', from: null, to: null, note: 'Wants to change: Available from, Lowest salary, Highest salary' }),
    );
    expect(await screen.findByTestId('details-salary-ask-sent')).toBeTruthy();
  });

  it('a field locked meanwhile (409 FIELD_LOCKED): the reason shows and the detail reloads', async () => {
    let locked = false;
    const api = fakeApi({
      profileDetails: async () => (locked ? jsDetails({ locked: { name: 'id_checking', dateOfBirth: 'id_checking', gender: 'id_checking' } }) : jsDetails()),
      updateProfileDetails: async () => {
        locked = true;
        const { ApiError } = jest.requireActual('@/api/errors');
        throw new ApiError({ status: 409, messages: ['locked'], body: { code: 'FIELD_LOCKED', field: 'name', reason: 'id_checking' } });
      },
    });
    await renderWithApp(<EditDetails />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('details-edit-name'));
    await fireEvent.changeText(await screen.findByTestId('details-name'), 'Someone Else');
    await fireEvent.press(screen.getByTestId('details-save'));
    expect(await screen.findByTestId('details-message')).toHaveTextContent(/can't be changed in the app/);
    expect(await screen.findByTestId('details-name-why')).toHaveTextContent(/being checked/);
  });

  it('under 18 is refused in the app before anything is sent', async () => {
    const api = fakeApi({ profileDetails: async () => jsDetails(), updateProfileDetails: jest.fn() });
    await renderWithApp(<EditDetails />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await screen.findByTestId('details-dashboard');
    const d = jsDetails();
    const draft = { ...draftFrom(d), dateOfBirth: '2015-01-01' };
    const { validateDraft } = jest.requireActual('./fields');
    expect(validateDraft(d, draft, '2026-12-06')).toMatchObject({ dateOfBirth: 'details.under18' });
    expect(api.updateProfileDetails).not.toHaveBeenCalled();
  });

  it('a business manager sees everything read-only, with "Only the owner…"', async () => {
    const manager = { ...bizProfile, businessRole: 'manager' as const };
    const api = fakeApi({
      profileDetails: async () => ({
        profileId: 'p-biz', kind: 'business', code: 'BZ-0318', canEdit: false,
        values: { name: 'Test Tiffins', businessType: 'restaurant_hotel', locality: 'JP Nagar', pincode: '560078', openingTime: '08:00', workingDays: ['mon', 'tue'] },
        locked: { name: 'owner_only', businessType: 'owner_only', locality: 'owner_only', pincode: 'owner_only', openingTime: 'owner_only', workingDays: 'owner_only' },
      }),
    });
    await renderWithApp(<EditDetails />, { api, account: account({ profiles: [manager] }), activeProfileId: manager.id });
    expect(await screen.findByTestId('details-owner-only')).toHaveTextContent(/Only the owner/);
    expect(screen.queryByTestId('details-save')).toBeNull();
    expect(screen.getByTestId('details-businessType-value')).toHaveTextContent('Restaurant or hotel');
    expect(screen.getByTestId('details-workingDays-value')).toHaveTextContent('Mon, Tue');
    expect(screen.getByTestId('details-openingTime-why')).toHaveTextContent(/Only the business owner/);
  });

  it('a referral partner (person) sees what he does, not the business fields', async () => {
    const api = fakeApi({
      profileDetails: async () => ({
        profileId: 'p-ref', kind: 'referral_partner', code: 'RF-0042', canEdit: true,
        values: { name: 'Asha', language: 'en', individualRole: 'auto_driver', partnerBusinessType: null, partnerBusinessName: null, locality: 'BTM Layout', pincode: '560076', latitude: 12.9, longitude: 77.6 },
        locked: { name: 'id_verified' },
      }),
    });
    await renderWithApp(<EditDetails />, { api, account: account({ profiles: [refProfile] }), activeProfileId: refProfile.id });
    expect(await screen.findByTestId('details-individualRole')).toBeTruthy();
    expect(screen.queryByTestId('details-partnerBusinessName')).toBeNull();
    expect(screen.getByTestId('details-name-locked')).toBeTruthy();
  });

  it('pin changes go as latitude + longitude; trades go as names with years', () => {
    const d = jsDetails({ values: { ...jsDetails().values, latitude: 12.9, longitude: 77.6 } });
    const draft = { ...draftFrom(d), pin: { latitude: 12.95, longitude: 77.61 }, trades: [{ trade: '__other__', otherName: 'Tandoor', years: 2 }] };
    expect(changesOf(d, draft)).toEqual({ latitude: 12.95, longitude: 77.61, trades: [{ trade: 'Tandoor', years: 2 }] });
    expect(askNote(d, ['trades', 'minSalary'])).toBe('Wants to change: Work and experience, Lowest salary');
  });
});

describe('where My details opens', () => {
  it('Me (app v3): My details for the profile on Home, and the mobile number with Change', async () => {
    await renderWithApp(<Me />, { account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('me-mobile')).toHaveTextContent(/ending 4321/);
    await fireEvent.press(screen.getByTestId('me-details'));
    expect(router.push).toHaveBeenCalledWith('/edit-details?profileId=p-js');
    await fireEvent.press(screen.getByTestId('me-mobile-change'));
    expect(router.push).toHaveBeenCalledWith('/change-phone');
  });

  it('My profiles: a "Details of …" button for each profile', async () => {
    await renderWithApp(<MyProfiles />, { account: account({ profiles: [jsProfile, bizProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('profile-edit-p-biz'));
    expect(router.push).toHaveBeenCalledWith('/edit-details?profileId=p-biz');
  });
});
