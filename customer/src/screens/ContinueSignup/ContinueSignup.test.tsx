import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { signupIntent } from '@/auth/signupIntent';
import { account, bizProfile, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import ContinueSignup from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

/** After sign-in from a welcome card (owner, 2 Dec 2026). */
describe('Continue after sign-in', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    signupIntent.clear();
  });

  it('a new number goes straight to the sign-up form for the card tapped', async () => {
    signupIntent.set('business');
    const api = fakeApi();
    await renderWithApp(<ContinueSignup />, { api, account: account() });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/register/business'));
    expect(api.startSignup).toHaveBeenCalledWith('business');
    expect(signupIntent.get()).toBeNull();
  });

  it('21 Dec: a number our team registered goes to the role picker, which says we will call (no form)', async () => {
    signupIntent.set('job_seeker');
    const api = fakeApi({ startSignup: async () => ({ existingProfileId: null, alreadyRegistered: true }) });
    await renderWithApp(<ContinueSignup />, { api, account: account() });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/role?registered=1'));
    expect(router.replace).not.toHaveBeenCalledWith('/register/job-seeker');
  });

  it('a number that already has that profile opens it, with nothing to fill again', async () => {
    signupIntent.set('job_seeker');
    await renderWithApp(<ContinueSignup />, { account: account({ profiles: [jsProfile] }) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/home'));
  });

  it('a job seeker who tapped Hire staff is welcomed back and offered to reuse the details', async () => {
    signupIntent.set('business');
    await renderWithApp(<ContinueSignup />, { account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByTestId('continue-title')).toHaveTextContent('Welcome back, Ravi');
    expect(screen.getByTestId('continue-offer')).toHaveTextContent(/You don’t have a Business profile yet\. Shall we use the same details to create it\?/);
    await act(async () => fireEvent.press(screen.getByTestId('continue-reuse')));
    expect(router.replace).toHaveBeenCalledWith('/register/business?from=p-js');
  });

  it('or opens the profile already held', async () => {
    signupIntent.set('referral_partner');
    await renderWithApp(<ContinueSignup />, { account: account({ profiles: [bizProfile] }) });
    await act(async () => fireEvent.press(await screen.findByTestId('continue-open')));
    expect(router.replace).toHaveBeenCalledWith('/home');
  });
});
