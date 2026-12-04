import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { ATT_NOW, balanceFixture, monthFixture, notStartedToday, openToday } from './fixtures';
import Attendance from '../screens/call-agent/CA14b-AttendanceActive';

/**
 * 3 Dec test round (Agastya: "take a corporate approach"): someone on approved leave today
 * is warned before starting work, because starting work cancels today's leave.
 */
const BODY = 'You’re on approved leave today. If you start work, today’s leave is cancelled and the day goes back to your leave balance.';
const bell = { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: ATT_NOW.toISOString() };
const routes = { 'GET /attendance/month': monthFixture(), 'GET /attendance/leave/balance': balanceFixture, 'GET /notifications/bell': bell };
const onLeave = () => notStartedToday({ dayType: 'leave', onApprovedLeave: true, startsAtSignIn: true });

describe('starting work on a day of approved leave', () => {
  beforeEach(() => sessionStorage.clear());

  it('warns at once; “Stay on leave” starts nothing, and “Start work and cancel today’s leave” starts the day with the confirmation', async () => {
    const api = mockApi({ ...routes, 'GET /attendance/today': onLeave(), 'POST /attendance/login': openToday({ status: 'start_of_day', startsAtSignIn: true }) });
    signInAs('call_agent');
    renderScreen(<Attendance />, { portal: 'call-agent', path: '/call-agent/attendance', now: ATT_NOW });

    const dialog = await screen.findByRole('dialog', { name: 'You’re on approved leave today' });
    expect(dialog).toHaveTextContent(BODY);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Stay on leave' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.calls('POST /attendance/login')).toHaveLength(0);
    // The screen still says so, and offers to start work (never "Sign in again").
    expect(screen.getByTestId('att-on-leave')).toHaveTextContent(BODY);
    expect(screen.queryByRole('button', { name: 'Sign in again' })).not.toBeInTheDocument();

    await userEvent.click(screen.getAllByRole('button', { name: 'Start work' }).find((b) => b.classList.contains('lb-att-cta'))!);
    const again = await screen.findByRole('dialog', { name: 'You’re on approved leave today' });
    await userEvent.click(within(again).getByRole('button', { name: 'Start work and cancel today’s leave' }));
    await waitFor(() => expect(api.calls('POST /attendance/login')).toHaveLength(1));
    expect(api.calls('POST /attendance/login')[0]!.body).toEqual({ cancelTodaysLeave: true });
    expect(await screen.findByText('Today’s leave is cancelled and the day is back in your leave balance. Your day has started.')).toBeInTheDocument();
  });

  it('asks only once per day in a tab: coming back after “Stay on leave” does not ask again by itself', async () => {
    mockApi({ ...routes, 'GET /attendance/today': onLeave() });
    signInAs('call_agent');
    const first = renderScreen(<Attendance />, { portal: 'call-agent', path: '/call-agent/attendance', now: ATT_NOW });
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Stay on leave' }));
    first.unmount();
    renderScreen(<Attendance />, { portal: 'call-agent', path: '/call-agent/attendance', now: ATT_NOW });
    expect(await screen.findByTestId('att-on-leave')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('when the server refuses Start my day because of approved leave, the same warning opens instead of an error', async () => {
    sessionStorage.setItem(`lb-att-leave-asked:${notStartedToday().date}`, '1');
    const api = mockApi({
      ...routes,
      'GET /attendance/today': notStartedToday(),
      'POST /attendance/login': ({ body }: { body: { cancelTodaysLeave?: boolean } }) =>
        body?.cancelTodaysLeave
          ? openToday()
          : { status: 409, body: { statusCode: 409, message: 'You’re on approved leave today.', details: { code: 'ON_APPROVED_LEAVE' } } },
    });
    signInAs('finance');
    renderScreen(<Attendance />, { portal: 'finance', path: '/finance/my-attendance', now: ATT_NOW });
    await screen.findByText('9:30 AM – 6:30 PM');
    await userEvent.click(screen.getAllByRole('button', { name: 'Start my day' }).find((b) => b.classList.contains('lb-att-cta'))!);
    const dialog = await screen.findByRole('dialog', { name: 'You’re on approved leave today' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Start work and cancel today’s leave' }));
    await waitFor(() => expect(api.calls('POST /attendance/login')).toHaveLength(2));
    expect(api.calls('POST /attendance/login').map((c) => c.body)).toEqual([{}, { cancelTodaysLeave: true }]);
  });
});
