import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import { kiran, renderWithApp } from '@/test/render';
import { interview, routeTable, settings } from '@/test/selling-fixtures';
import InterviewDayScreen from '.';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

describe('FA16 Interview day', () => {
  it('shows the GPS distance from the shop and marks "candidate arrived" with GPS', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-3' });
    const future = new Date(Date.now() + 3600_000).toISOString();
    const { route, calls } = routeTable({
      '/screens/field-selling/interviews/iv-3': interview({ id: 'iv-3', interviewType: 'at_shop', firstWithBusiness: true, slotEndsAt: future }),
      '/screens/field-selling/settings': settings,
      'POST /field-selling/interviews/iv-3/arrival': { interviewId: 'iv-3', arrivedAt: '2026-11-11T05:24:00Z', distanceM: 0 },
    });
    await renderWithApp(<InterviewDayScreen />, { signedInAs: kiran, route });
    await waitFor(() => expect(screen.getByTestId('gps')).toHaveTextContent(/You are at the shopGPS · 0 m/));
    expect(screen.getByText(/first interview with this business/)).toBeTruthy();
    await fireEvent.press(screen.getByTestId('came-no_show'));
    expect(screen.getByTestId('save')).toBeDisabled(); // only after the interview time is over
    await fireEvent.press(screen.getByTestId('came-arrived'));
    await fireEvent.press(screen.getByTestId('save'));
    await waitFor(() => expect(calls).toContainEqual({
      method: 'POST', path: '/field-selling/interviews/iv-3/arrival',
      body: { arrived: true, latitude: 12.9116, longitude: 77.6389, accuracyM: 12 },
    }));
  });
});

describe('FA16 fixes of 21 Nov', () => {
  it('a candidate who has not replied to the offer can be marked Arrived (counts as accepting); only Arrived is offered', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-4' });
    const future = new Date(Date.now() + 3600_000).toISOString();
    const { route, calls } = routeTable({
      '/screens/field-selling/interviews/iv-4': interview({ id: 'iv-4', status: 'offered', interviewType: 'at_shop', slotEndsAt: future }),
      '/screens/field-selling/settings': settings,
      'POST /field-selling/interviews/iv-4/arrival': { interviewId: 'iv-4', candidateArrivedAt: '2026-11-11T05:24:00Z', distanceM: 0 },
    });
    await renderWithApp(<InterviewDayScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('offered-hint'));
    expect(screen.getByTestId('offered-hint')).toHaveTextContent(/counts as accepting the offer/);
    expect(screen.queryByTestId('came-no_show')).toBeNull();
    await fireEvent.press(screen.getByTestId('came-arrived'));
    await fireEvent.press(screen.getByTestId('save'));
    await waitFor(() => expect(calls).toContainEqual({
      method: 'POST', path: '/field-selling/interviews/iv-4/arrival',
      body: { arrived: true, latitude: 12.9116, longitude: 77.6389, accuracyM: 12 },
    }));
  });

  it("once he has arrived, the owner's decision opens from the screen", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-5' });
    const { route } = routeTable({
      '/screens/field-selling/interviews/iv-5': interview({ id: 'iv-5', status: 'confirmed', interviewType: 'at_shop', candidateArrivedAt: '2026-11-11T05:24:00Z', resultRecordedAt: null }),
      '/screens/field-selling/settings': settings,
    });
    await renderWithApp(<InterviewDayScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('owner-decision'));
    await fireEvent.press(screen.getByTestId('owner-decision'));
    const { router } = jest.requireMock('expo-router') as { router: { push: jest.Mock } };
    expect(router.push).toHaveBeenLastCalledWith('/businesses/interview/iv-5/owner');
  });
});

describe('FA16 fixes of 4 Dec 2026', () => {
  it("shows the owner's deadline from the interview itself (IST), without waiting for the settings", async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-6' });
    const { route } = routeTable({
      '/screens/field-selling/interviews/iv-6': interview({ id: 'iv-6', resultDueAt: '2026-11-11T14:30:00Z' }),
      // The settings never answer: this screen must not depend on them.
      '/screens/field-selling/settings': () => ({ status: 500, body: { message: 'down' } }),
    });
    await renderWithApp(<InterviewDayScreen />, { signedInAs: kiran, route });
    expect(await screen.findByText('Owner gives the result by OTP (in the app, or when we call)')).toBeTruthy();
    expect(screen.queryByTestId('resend-result-link')).toBeNull(); // no result request yet
  });

  it('resends the result link to the owner once the request went and no result is recorded', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-7' });
    const { route, calls } = routeTable({
      '/screens/field-selling/interviews/iv-7': interview({ id: 'iv-7', status: 'confirmed', resultRequestSentAt: '2026-11-11T07:00:00Z', resultRecordedAt: null }),
      '/screens/field-selling/settings': settings,
      'POST /interviews/iv-7/resend-result-link': { interviewId: 'iv-7', sent: true, nextAllowedAt: '2026-11-11T08:00:00Z', linkExpiresAt: '2026-11-12T07:00:00Z' },
    });
    await renderWithApp(<InterviewDayScreen />, { signedInAs: kiran, route });
    await waitFor(() => screen.getByTestId('resend-result-link'));
    await fireEvent.press(screen.getByTestId('resend-result-link'));
    await waitFor(() => expect(calls).toContainEqual({ method: 'POST', path: '/interviews/iv-7/resend-result-link', body: {} }));
    expect(await screen.findByTestId('resend-result-sent')).toHaveTextContent(/sent again after 1:30 PM/);
  });

  it('no resend button once the result is recorded', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'iv-8' });
    const { route } = routeTable({
      '/screens/field-selling/interviews/iv-8': interview({ id: 'iv-8', status: 'completed', result: 'not_selected', resultRequestSentAt: '2026-11-11T07:00:00Z', resultRecordedAt: '2026-11-11T09:00:00Z' }),
      '/screens/field-selling/settings': settings,
    });
    await renderWithApp(<InterviewDayScreen />, { signedInAs: kiran, route });
    await screen.findByText(/Owner gives the result by OTP/);
    expect(screen.queryByTestId('resend-result-link')).toBeNull();
  });
});
