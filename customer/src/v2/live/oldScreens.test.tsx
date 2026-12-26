import { render, screen, waitFor } from '@testing-library/react-native';
import AppLayout from '../../../app/(app)/_layout';
import SheetDone from '../../../app/sheet-done';
import { usePathname } from '@/test/expo-router-mock';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/push', () => {
  const { Text } = require('react-native');
  return { PushBridge: () => <Text testID="push-bridge">asks for phone notifications</Text> };
});

/** The connected build never lands in the old app: its old addresses go to the start, which opens the remade home. */
describe('the old screens in the connected build', () => {
  const signedIn = { api: fakeApi(), account: account({ pinSet: true, phoneVerified: false, profiles: [jsProfile] }) };

  beforeEach(() => {
    process.env.EXPO_PUBLIC_V2 = '1';
  });
  afterEach(() => {
    delete process.env.EXPO_PUBLIC_V2;
    usePathname.mockReturnValue('/');
  });

  it.each(['/home', '/privacy', '/inbox', '/settings', '/delete-account', '/help'])('%s goes to the start', async (path) => {
    usePathname.mockReturnValue(path);
    await renderWithApp(<AppLayout />, signedIn);
    expect(await screen.findByTestId('redirect')).toHaveTextContent('/');
    expect(screen.queryByTestId('push-bridge')).toBeNull();
  });

  it('the receipt still opens, and never asks for phone notifications', async () => {
    usePathname.mockReturnValue('/receipt');
    await renderWithApp(<AppLayout />, signedIn);
    await waitFor(() => expect(signedIn.api.me).toHaveBeenCalled());
    expect(screen.queryByTestId('redirect')).toBeNull();
    expect(screen.queryByTestId('push-bridge')).toBeNull();
  });

  it('coming back from a link page goes to the start; in the old app it is still Home', async () => {
    const connected = await render(<SheetDone />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/');
    await connected.unmount();
    delete process.env.EXPO_PUBLIC_V2;
    await render(<SheetDone />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/home');
  });

  it('every other build keeps its own screens', async () => {
    delete process.env.EXPO_PUBLIC_V2;
    usePathname.mockReturnValue('/home');
    await renderWithApp(<AppLayout />, signedIn);
    expect(await screen.findByTestId('push-bridge')).toBeTruthy();
  });
});
