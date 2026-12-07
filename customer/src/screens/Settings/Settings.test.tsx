import { screen } from '@testing-library/react-native';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Settings from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('Settings (app v3)', () => {
  it('language and notifications, no read-aloud (removed 7 Dec); my details, mobile and Sign out live on Me', async () => {
    await renderWithApp(<Settings />, { api: fakeApi(), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('settings-language')).toBeTruthy();
    expect(await screen.findByTestId('notification-settings')).toBeTruthy();
    expect(screen.queryByTestId('settings-read-aloud')).toBeNull();
    expect(screen.queryByTestId('settings-sign-out')).toBeNull();
    expect(screen.queryByTestId('settings-details')).toBeNull();
  });
});
