import { fireEvent, screen } from '@testing-library/react-native';
import { openSecureSheet } from '@/sheet/openSheet';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Privacy from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/sheet/openSheet', () => ({ openSecureSheet: jest.fn(async () => 'returned') }));

/** Item 12 (3 Dec 2026): the person's signed copies open as printable pages. */
describe('Privacy: my signed documents', () => {
  it('lists the signed terms and opens the printable copy', async () => {
    const url = 'https://app.test/legal/copy/acc-1?token=abc';
    const api = fakeApi({ signedCopies: jest.fn(async () => [{ kind: 'job_seeker_terms', title: 'Job seeker terms', signedAt: '2026-12-01T06:00:00Z', copyUrl: url }]) });
    await renderWithApp(<Privacy />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: 'p-js' });
    await fireEvent.press(await screen.findByTestId('privacy-signed-job_seeker_terms'));
    expect(api.signedCopies).toHaveBeenCalledWith('p-js');
    expect(openSecureSheet).toHaveBeenCalledWith(url);
  });

  it('shows nothing when nothing is signed yet', async () => {
    const api = fakeApi({ signedCopies: jest.fn(async () => []) });
    await renderWithApp(<Privacy />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: 'p-js' });
    await screen.findByTestId('privacy');
    expect(screen.queryByTestId('privacy-signed')).toBeNull();
  });
});
