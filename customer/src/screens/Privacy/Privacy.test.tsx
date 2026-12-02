import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { openSecureSheet } from '@/sheet/openSheet';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Privacy from './index';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/sheet/openSheet', () => ({ openSecureSheet: jest.fn(async () => 'returned') }));

describe('Privacy: my signed copy (3 Dec, item 12)', () => {
  it('opens the person\'s own signed copy in the secure sheet', async () => {
    const api = fakeApi({ signedCopyLink: async () => ({ url: 'https://app.test/legal-copy/job_seeker/js1?token=t' }) });
    await renderWithApp(<Privacy />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });
    await fireEvent.press(await screen.findByTestId('privacy-copy'));
    await waitFor(() => expect(openSecureSheet).toHaveBeenCalledWith('https://app.test/legal-copy/job_seeker/js1?token=t'));
    expect(api.signedCopyLink).toHaveBeenCalledWith(jsProfile.id);
  });
});
