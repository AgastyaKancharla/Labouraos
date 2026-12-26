import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { account, bizProfile, jsProfile, refProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import MyProfiles from '../MyProfiles';
import RolePicker from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

beforeEach(() => jest.clearAllMocks());

describe('Role picker', () => {
  it('first sign-in: three large choices, each opens its registration', async () => {
    await renderWithApp(<RolePicker />, { account: account() });
    expect(await screen.findByText('What do you want to do?')).toBeTruthy();
    expect(screen.getByTestId('role-job_seeker')).toHaveTextContent(/I want a job/);
    expect(screen.getByTestId('role-business')).toHaveTextContent(/I need staff/);
    expect(screen.getByTestId('role-referral_partner')).toHaveTextContent(/I refer people and earn/);
    await fireEvent.press(screen.getByTestId('role-business'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/register/business'));
    await fireEvent.press(screen.getByTestId('role-job_seeker'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/register/job-seeker'));
  });

  it('starts the sign-up on the server (tracker stage A); an existing profile of that kind opens instead', async () => {
    const api = fakeApi({ startSignup: async () => ({ existingProfileId: 'p-js' }), me: async () => account({ profiles: [] }) });
    await renderWithApp(<RolePicker />, { api, account: account() });
    await fireEvent.press(await screen.findByTestId('role-job_seeker'));
    await waitFor(() => expect(api.startSignup).toHaveBeenCalledWith('job_seeker'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
    expect(router.push).not.toHaveBeenCalled();
  });

  it('21 Dec: a number our team already registered gets "we will call you", not a form that ends in "already registered"', async () => {
    const api = fakeApi({ startSignup: async () => ({ existingProfileId: null, alreadyRegistered: true }) });
    await renderWithApp(<RolePicker />, { api, account: account() });
    expect(screen.queryByTestId('role-already-registered')).toBeNull();
    await fireEvent.press(await screen.findByTestId('role-job_seeker'));
    expect(await screen.findByTestId('role-already-registered')).toHaveTextContent(/This number is already registered with Laboura\..*We'll call you to connect it to the app\./);
    expect(router.push).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('21 Dec: the same words when the welcome card sent the person here (?registered=1)', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValueOnce({ registered: '1' });
    await renderWithApp(<RolePicker />, { account: account() });
    expect(await screen.findByTestId('role-already-registered')).toBeTruthy();
  });

  it('5 Dec: adding a second profile opens its form filled from one I have (a person’s profile before a business)', async () => {
    await renderWithApp(<RolePicker />, { account: account({ profiles: [bizProfile, jsProfile] }) });
    await fireEvent.press(await screen.findByTestId('role-referral_partner'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/register/referral?from=p-js'));
  });

  it('one mobile number is one job seeker and one partner; a second business is allowed', async () => {
    await renderWithApp(<RolePicker />, { account: account({ profiles: [jsProfile, refProfile, bizProfile] }) });
    expect(await screen.findByText('Add a profile')).toBeTruthy();
    expect(screen.getByTestId('role-job_seeker')).toBeDisabled();
    expect(screen.getByTestId('role-referral_partner')).toBeDisabled();
    expect(screen.getByTestId('role-job_seeker')).toHaveTextContent(/Already added/);
    expect(screen.getByTestId('role-business')).not.toBeDisabled();
  });
});

describe('My profiles', () => {
  it('21 Dec: "+ Add another" on a number our team registered says we will call, with no form', async () => {
    const api = fakeApi();
    api.startSignup.mockResolvedValue({ existingProfileId: null, alreadyRegistered: true });
    await renderWithApp(<MyProfiles />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: bizProfile.id });
    await fireEvent.press(await screen.findByTestId('profiles-add-job_seeker'));
    expect(await screen.findByTestId('profiles-already-registered')).toHaveTextContent(/We'll call you to connect it to the app/);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('lists every profile, a pencil on the current one, switches Home to the one tapped, and offers other ways to use Laboura', async () => {
    const api = fakeApi();
    api.startSignup.mockResolvedValue({ existingProfileId: null });
    const { storage } = await renderWithApp(<MyProfiles />, { api, account: account({ profiles: [jsProfile, refProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByText('Ravi · Job seeker')).toBeTruthy();
    expect(screen.getByText('Test Partner · Referral partner')).toBeTruthy();
    expect(screen.getByText('Using now')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('profile-edit-p-js'));
    expect(router.push).toHaveBeenCalledWith('/edit-details?profileId=p-js');
    expect(screen.queryByTestId('profile-edit-p-ref')).toBeNull();
    // Already a job seeker and a partner: only "I need staff" is offered.
    expect(screen.queryByTestId('profiles-add-referral_partner')).toBeNull();
    await fireEvent.press(screen.getByTestId('profiles-add-business'));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith(expect.stringContaining('/register/business')));
    await fireEvent.press(screen.getByTestId('profile-p-ref'));
    expect(router.replace).toHaveBeenCalledWith('/home');
    expect(await storage.getItem('laboura_active_profile')).toBe('p-ref');
    expect(api.setLastProfile).toHaveBeenCalledWith('p-ref');
  });
});
