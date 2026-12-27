import { fireEvent, screen } from '@testing-library/react-native';
import { Linking } from 'react-native';
import { PRIVACY_URL } from '@/screens/Privacy';
import { openSecureSheet } from '@/sheet/openSheet';
import { router } from '@/test/expo-router-mock';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import LiveX4Privacy from './LiveX4Privacy';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
jest.mock('@/sheet/openSheet', () => ({ ...jest.requireActual('@/sheet/openSheet'), openSecureSheet: jest.fn(async () => 'returned') }));

const config = async () => ({
  googleSignIn: false,
  googleWebClientId: null,
  googleIosClientId: null,
  appleSignIn: false,
  otpTestMode: false,
  signInMode: 'pin' as const,
  company: { legalName: 'Laboura Private Limited', cin: 'U-TEST', registeredOffice: '1 Test Road', gstin: null, grievanceOfficer: { name: 'Test Officer', phone: null, email: 'officer@example.test' } },
});

beforeEach(() => {
  jest.clearAllMocks();
});

describe('connected build: privacy', () => {
  it('opens without a sign-in, says only what is true, and opens the real policy', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const api = fakeApi({ config });
    await renderWithApp(<LiveX4Privacy />, { api });
    expect(screen.getByText('If you pay Laboura, you pay by UPI from your own UPI app. This app never asks for your UPI PIN, card number or bank password.')).toBeTruthy();
    expect(screen.queryByText(/no payment is taken/i)).toBeNull();
    expect(screen.queryByText(/test build/i)).toBeNull();
    expect(screen.getByText(/a selfie and your government ID/)).toBeTruthy();
    // Nothing from the sample page's summary of terms that are not in force.
    expect(screen.queryByText(/3 jobs/)).toBeNull();
    expect(screen.queryByText(/Nobody sees your number/)).toBeNull();
    expect(await screen.findByTestId('x4-company')).toHaveTextContent(/Laboura Private Limited.*Grievance Officer: Test Officer/);
    expect(screen.queryByTestId('x4-delete')).toBeNull();
    expect(screen.getByText('This page opens without logging in, and shows in the language you chose.')).toBeTruthy();
    // Help needs a sign-in, so it is not offered here; nor is a document the app has no page for.
    expect(screen.queryByTestId('x4-help')).toBeNull();
    expect(screen.queryByText(/Terms for job seekers|₹|30 days|8 years/)).toBeNull();
    expect(api.signedCopies).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('x4-privacy-open'));
    expect(open).toHaveBeenCalledWith(PRIVACY_URL);
    open.mockRestore();
  });

  it('signed in: the documents the person agreed to, and Delete my account', async () => {
    const signedCopies = async () => [{ kind: 'job_seeker_terms', title: 'Job seeker terms', version: '1.4', signedAt: '2026-12-01T05:30:00.000Z', copyUrl: 'https://app.test/copy/1' }] as never;
    await renderWithApp(<LiveX4Privacy />, { api: fakeApi({ config, signedCopies }), account: account({ profiles: [jsProfile] }) });
    const row = await screen.findByTestId('x4-signed-job_seeker_terms');
    expect(row).toHaveTextContent(/Job seeker terms.*You agreed on Tue 1 Dec/);
    await fireEvent.press(row);
    expect(openSecureSheet).toHaveBeenCalledWith('https://app.test/copy/1');
    await fireEvent.press(screen.getByTestId('x4-delete'));
    expect(router.push).toHaveBeenCalledWith('/v2/X3Delete');
    for (const [row, to] of [['x4-alerts', '/v2/X1Alerts'], ['x4-details', '/v2/J2fSalaryNudge'], ['x4-copy', '/v2/X2Help'], ['x4-help', '/v2/X2Help']] as const) {
      await fireEvent.press(screen.getByTestId(row));
      expect(router.push).toHaveBeenLastCalledWith(to);
    }
  });

  it('the Delete row says "at once" only for a server that can do it', async () => {
    const signedCopies = async () => [] as never;
    const info = { guaranteeRunning: false, kept: [], openRequest: false };
    const old = await renderWithApp(<LiveX4Privacy />, { api: fakeApi({ config, signedCopies, deletionInfo: async () => info }), account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByText('Our team finishes it within 30 days')).toBeTruthy();
    await old.unmount();
    await renderWithApp(<LiveX4Privacy />, { api: fakeApi({ config, signedCopies, deletionInfo: async () => ({ ...info, canDeleteNow: true }) }), account: account({ profiles: [jsProfile] }) });
    expect(await screen.findByText('Deleted at once when nothing is waiting')).toBeTruthy();
  });
});
