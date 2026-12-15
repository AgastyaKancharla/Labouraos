import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { segments } from '@/test/expo-router-mock';
import { kiran, renderWithApp } from '@/test/render';
import { routeTable } from '@/test/selling-fixtures';
import { businessPage } from '@/test/redesign-fixtures';
import VacancyOtpScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));
beforeEach(() => {
  jest.clearAllMocks();
  segments.current = ['(app)', '(tabs)', 'businesses', 'vacancy', '[id]'];
});

const raw = { id: 'vac-2', code: 'VC', businessId: 'b-1', status: 'awaiting_confirmation', confirmedAt: null, confirmedByName: null };
const on = { status: 'ok', smsCodes: false, cardPayments: false, noCodeProof: true, noCodeGates: ['vacancy'] };

describe('FA17b with NO_CODE_PROOF', () => {
  it('on: confirm on the recorded call (script, note, Save) and no owner code box', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-2', otp: 'otp-3', last4: '4321' });
    const { route, calls } = routeTable({
      '/health': on,
      '/vacancies/vac-2': raw,
      '/field-work/businesses/b-1/page': () => ({ status: 200, body: businessPage() }),
      'POST /vacancies/vac-2/confirm': {},
    });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-call'));
    expect(screen.queryByTestId('vacancy-otp-code')).toBeNull();
    expect(screen.getByTestId('vacancy-call-script')).toBeTruthy();
    // A note is needed first.
    await fireEvent.press(screen.getByTestId('vacancy-call-save'));
    expect(calls.some((c) => c.path === '/vacancies/vac-2/confirm')).toBe(false);
    // Four letters are too short (the server wants five).
    await fireEvent.changeText(screen.getByTestId('vacancy-call-note'), 'Yes.');
    await fireEvent.press(screen.getByTestId('vacancy-call-save'));
    expect(calls.some((c) => c.path === '/vacancies/vac-2/confirm')).toBe(false);
    await fireEvent.changeText(screen.getByTestId('vacancy-call-note'), 'Owner agreed on the call');
    await fireEvent.press(screen.getByTestId('vacancy-call-save'));
    await waitFor(() => expect(calls.some((c) => c.path === '/vacancies/vac-2/confirm')).toBe(true));
    const sent = calls.find((c) => c.path === '/vacancies/vac-2/confirm')!.body as Record<string, unknown>;
    expect(sent).toMatchObject({ method: 'recorded_call', note: 'Owner agreed on the call' });
    expect(sent).not.toHaveProperty('code');
    expect(sent).not.toHaveProperty('otpRequestId');
  });

  it('on but the server refuses (no answered call yet): its words are shown', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-2', otp: 'otp-3', last4: '4321' });
    const { route } = routeTable({
      '/health': on,
      '/vacancies/vac-2': raw,
      '/field-work/businesses/b-1/page': () => ({ status: 200, body: businessPage() }),
      'POST /vacancies/vac-2/confirm': () => ({ status: 409, body: { statusCode: 409, message: 'Call the owner from the app first.' } }),
    });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-call'));
    await fireEvent.changeText(screen.getByTestId('vacancy-call-note'), 'Owner agreed');
    await fireEvent.press(screen.getByTestId('vacancy-call-save'));
    await waitFor(() => screen.getByTestId('vacancy-call-error'));
    expect(screen.getByTestId('vacancy-call-error')).toHaveTextContent('Call the owner from the app first.');
  });

  it('off: the owner code box, no recorded-call block', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'vac-2', otp: 'otp-3', last4: '4321' });
    const { route } = routeTable({
      '/vacancies/vac-2': raw,
      '/field-work/businesses/b-1/page': () => ({ status: 200, body: businessPage() }),
    });
    await renderWithApp(<VacancyOtpScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('vacancy-otp-code'));
    expect(screen.queryByTestId('vacancy-call')).toBeNull();
  });
});
