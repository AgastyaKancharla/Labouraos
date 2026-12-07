import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { ProfileDetails } from '@/api/types';
import { account, bizHome, bizProfile, jsProfile, refProfile, runningJsHome } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Me, { strengthOf } from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const details = (values: ProfileDetails['values']): ProfileDetails => ({ profileId: 'p-js', kind: 'job_seeker', code: 'JS-1234', canEdit: true, values, locked: {} });

describe('Me (app v3)', () => {
  it('job seeker: who I am with badges, profile strength, account places and sign out', async () => {
    const api = fakeApi({
      home: async () => runningJsHome(),
      profileDetails: async () => details({ trades: [{ trade: 'Cook', years: 2 }], spokenLanguages: ['Kannada'], availableFrom: '2026-12-01' }),
    });
    await renderWithApp(<Me />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('me-badge-id')).toHaveTextContent('ID verified');
    expect(screen.getByTestId('me-badge-paid')).toHaveTextContent('₹499 paid');
    expect(await screen.findByTestId('me-strength-missing')).toHaveTextContent(/your home on the map/);
    expect(screen.getByTestId('me-mobile')).toHaveTextContent('Mobile ending 4321');
    expect(screen.getByTestId('me-refer')).toHaveTextContent(/Refer and earn ₹150/);
    await fireEvent.press(screen.getByTestId('me-profiles'));
    expect(router.push).toHaveBeenCalledWith('/profiles');
    await fireEvent.press(screen.getByTestId('me-requests'));
    expect(router.push).toHaveBeenCalledWith('/requests');
    await fireEvent.press(screen.getByTestId('me-sign-out'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/welcome'));
    expect(api.signOut).toHaveBeenCalled();
  });

  it('the page is called Profile; a language is applied in place from the 3-column grid', async () => {
    const api = fakeApi({ home: async () => runningJsHome(), profileDetails: async () => details({}) });
    await renderWithApp(<Me />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect((await screen.findAllByText('Profile')).length).toBeGreaterThan(0);
    expect(screen.getByTestId('me-language-hi')).toHaveTextContent('हिन्दी');
    await fireEvent.press(screen.getByTestId('me-language-kn'));
    await waitFor(() => expect(screen.getByTestId('me-language-kn').props.accessibilityState.selected).toBe(true));
  });

  it('business owner: Team and shifts live here, Payments opens as a page', async () => {
    const api = fakeApi({ home: async () => bizHome(), shifts: async () => [] });
    await renderWithApp(<Me />, { api, account: account({ profiles: [bizProfile] }), activeProfileId: bizProfile.id });
    await fireEvent.press(await screen.findByTestId('me-team'));
    expect(router.push).toHaveBeenCalledWith('/team');
    await fireEvent.press(screen.getByTestId('me-payments'));
    expect(router.push).toHaveBeenCalledWith('/payments');
    expect(screen.queryByTestId('me-strength')).toBeNull();
  });

  it('referral partner: Earnings instead of Payments, no "Refer and earn"', async () => {
    const api = fakeApi({ home: async () => { throw new Error('offline'); } });
    await renderWithApp(<Me />, { api, account: account({ profiles: [refProfile] }), activeProfileId: refProfile.id });
    await fireEvent.press(await screen.findByTestId('me-earnings'));
    expect(router.replace).toHaveBeenCalledWith('/earnings');
    expect(screen.queryByTestId('me-refer')).toBeNull();
  });

  it('profile strength counts selfie, trades, languages, pin and start date', () => {
    const full = details({ trades: [{ trade: 'Cook', years: 1 }], spokenLanguages: ['Hindi'], latitude: 12.9, longitude: 77.6, availableFrom: '2026-12-01' });
    expect(strengthOf(full, runningJsHome())).toEqual({ done: 5, total: 5, missing: null });
    expect(strengthOf(details({}), runningJsHome({ steps: { phone: 'done', profile: 'done', consent: 'done', selfie: 'not_started', idCheck: 'done', payment: 'done' } })).missing).toBe('me.strength.photo');
  });
});
