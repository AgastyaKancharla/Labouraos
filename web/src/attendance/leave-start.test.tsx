import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { sessionStore } from '../auth/session';
import { translate } from '../i18n/I18nProvider';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { ATT_NOW, balanceFixture, monthFixture, notStartedToday, openToday } from './fixtures';
import Attendance from '../screens/call-agent/CA14b-AttendanceActive';
import { requestChip } from '../screens/call-agent/CA14e-MyAttendance/chips';
import { decidedStatusLabel, decidedStatusTone } from './requestStatus';

/**
 * 3 Dec test round (Agastya: "take a corporate approach"): someone on approved leave today
 * is warned before starting work, because starting work cancels today's leave.
 */
const BODY = 'You’re on approved leave today. If you start work, today’s leave is cancelled and the day goes back to your leave balance.';
const bell = { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: ATT_NOW.toISOString() };
const routes = { 'GET /attendance/month': monthFixture(), 'GET /attendance/leave/balance': balanceFixture, 'GET /notifications/bell': bell };
const onLeave = () => notStartedToday({ dayType: 'leave', onApprovedLeave: true, startsAtSignIn: true });

describe('starting work on a day of approved leave', () => {
  it('warns at once and cannot be waved away; “Start work and cancel today’s leave” starts the day with the confirmation', async () => {
    const api = mockApi({ ...routes, 'GET /attendance/today': onLeave(), 'POST /attendance/login': openToday({ status: 'start_of_day', startsAtSignIn: true }) });
    signInAs('call_agent');
    renderScreen(<Attendance />, { portal: 'call-agent', path: '/call-agent/attendance', now: ATT_NOW });

    const dialog = await screen.findByRole('dialog', { name: 'You’re on approved leave today' });
    expect(dialog).toHaveTextContent(BODY);
    // Only the two answers close it: no Escape, no close button.
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('dialog', { name: 'You’re on approved leave today' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Close' })).not.toBeInTheDocument();
    // The screen behind says so too, and never offers "Sign in again".
    expect(screen.getByTestId('att-on-leave')).toHaveTextContent(BODY);
    expect(screen.queryByRole('button', { name: 'Sign out and sign in again' })).not.toBeInTheDocument();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Start work and cancel today’s leave' }));
    await waitFor(() => expect(api.calls('POST /attendance/login')).toHaveLength(1));
    expect(api.calls('POST /attendance/login')[0]!.body).toEqual({ cancelTodaysLeave: true });
    expect(await screen.findByText('Today’s leave is cancelled and the day is back in your leave balance. Your day has started.')).toBeInTheDocument();
  });

  it('“Stay on leave” starts nothing and signs out: “Enjoy your leave — you’ve been signed out.”', async () => {
    const api = mockApi({ ...routes, 'GET /attendance/today': onLeave(), 'POST /auth/logout': { success: true } });
    signInAs('call_agent');
    renderScreen(<Attendance />, { portal: 'call-agent', path: '/call-agent/attendance', now: ATT_NOW });
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Stay on leave' }));
    await waitFor(() => expect(api.calls('POST /auth/logout')).toHaveLength(1));
    await waitFor(() => expect(sessionStore.get()).toBeNull());
    expect(api.calls('POST /attendance/login')).toHaveLength(0);
    expect(translate('en', 'auth.signedOut.on_leave')).toBe('Enjoy your leave — you\'ve been signed out.');
  });

  it('when the server refuses Start my day because of approved leave, the same warning opens instead of an error', async () => {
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

describe('a leave cancelled because the person came to work', () => {
  it('reads “Cancelled — came to work” on the T/MG/C screens and in My requests, never as waiting or rejected', () => {
    expect(decidedStatusLabel('cancelled')).toBe('Cancelled — came to work');
    expect(decidedStatusTone('cancelled')).toBe('muted');
    expect(decidedStatusLabel('approved')).toBe('Approved');
    expect(decidedStatusLabel('rejected')).toBe('Rejected');
    const chip = requestChip({ kind: 'leave', id: 'l9', status: 'cancelled', reason: 'Trip', where: 'decided', routeReason: 'team_lead', createdAt: ATT_NOW.toISOString(), decided: { at: ATT_NOW.toISOString(), by: { id: 'tl', code: 'TL-1', name: 'Ravi M', role: 'team_lead' }, role: 'team_lead', reason: null } });
    expect(chip.key).toBe('att.req.cancelled');
    expect(translate('en', 'att.req.cancelled')).toBe('Cancelled — came to work');
  });
});
