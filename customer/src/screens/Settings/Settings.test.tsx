import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Settings from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('Settings', () => {
  it('5 Dec: signing out goes back to the welcome cards (they have "Already registered? Sign in")', async () => {
    const api = fakeApi();
    await renderWithApp(<Settings />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('settings-sign-out'));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/welcome'));
    expect(api.signOut).toHaveBeenCalled();
  });
});
