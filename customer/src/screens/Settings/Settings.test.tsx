import { fireEvent, screen } from '@testing-library/react-native';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Settings from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('Settings (app v3)', () => {
  it('language, notifications and read-aloud; my details, mobile and Sign out live on Me', async () => {
    await renderWithApp(<Settings />, { api: fakeApi(), account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    expect(await screen.findByTestId('settings-language')).toBeTruthy();
    expect(await screen.findByTestId('notification-settings')).toBeTruthy();
    const listen = screen.getByTestId('settings-read-aloud-switch');
    expect(listen.props.value).toBe(true);
    await fireEvent(listen, 'valueChange', false);
    expect(screen.getByTestId('settings-read-aloud-switch').props.value).toBe(false);
    expect(screen.queryByTestId('settings-sign-out')).toBeNull();
    expect(screen.queryByTestId('settings-details')).toBeNull();
  });
});
