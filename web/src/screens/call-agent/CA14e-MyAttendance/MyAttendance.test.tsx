import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { MyRequest } from '../../../attendance/api';
import { ATT_NOW, balanceFixture, monthFixture, notStartedToday, openToday, requestsFixture } from '../../../attendance/fixtures';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import MyAttendance from './index';

const path = { portal: 'call-agent' as const, path: '/call-agent/attendance/history', now: ATT_NOW };

describe('My attendance (CA14e)', () => {
  it('shows the month: production against what was needed, make-up owed, leave left, my requests and each day', async () => {
    const api = mockApi({
      'GET /attendance/today': openToday(),
      'GET /attendance/month': monthFixture(),
      'GET /attendance/leave/balance': balanceFixture,
      'GET /attendance/requests/mine': requestsFixture,
    });
    signInAs('call_agent');
    renderScreen(<MyAttendance />, path);
    expect(await screen.findByRole('heading', { name: 'My attendance · November' })).toBeInTheDocument();
    expect(api.calls('GET /attendance/month')[0]!.query.get('month')).toBe('2026-11');
    expect(await screen.findByText('36h 09m')).toBeInTheDocument();
    // 5 days expected so far (3 worked + 1 half + today) × 8h.
    expect(screen.getByText('of 40h 00m needed so far (5 working days)')).toBeInTheDocument();
    expect(screen.getByText('0h 40m')).toHaveStyle({ color: 'var(--tomato)' });
    expect(screen.getByText('short 1h 20m · made up 0h 40m · deducted if not made up by 30 Nov')).toBeInTheDocument();
    expect(await screen.findByText('3 left')).toBeInTheDocument();

    expect(await screen.findByText('Emergency leave · Fri 13 Nov')).toBeInTheDocument();
    expect(screen.getByText('Waiting for your Team Lead')).toHaveClass('ta');
    expect(screen.getByText('Correction · Fri 6 Nov, 9:30 AM–9:52 AM')).toBeInTheDocument();
    expect(screen.getByText('Approved by Ravi')).toHaveClass('tg');
    expect(screen.getByText('Casual leave · Thu 5 Nov')).toBeInTheDocument();

    const table = screen.getByRole('table', { name: 'Each day this month' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(6);
    expect(within(rows[0]!).getByText('Mon 9 Nov')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('in progress')).toBeInTheDocument();
    expect(within(rows[0]!).getByText('Today')).toHaveClass('tb');
    expect(within(rows[2]!).getByText('Fri 6 Nov')).toBeInTheDocument();
    // 29 Nov: AM/PM in the table (an 8:18 PM login read as 8:18).
    expect(within(rows[2]!).getByText('9:52 AM')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('6:31 PM')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Late 22 min · 40m short')).toHaveClass('ta');
    expect(within(rows[3]!).getByText('Casual leave (approved)')).toHaveClass('tc');
    expect(within(rows[4]!).getByText('Half day')).toHaveClass('tr');
    expect(within(rows[5]!).getByText('Full day · +40m make-up')).toHaveClass('tg');
    expect(within(rows[1]!).getByText('Full day')).toHaveClass('tg');

    expect(screen.getByRole('link', { name: 'Request leave' })).toHaveAttribute('href', '/call-agent/attendance/leave');
    expect(screen.getByRole('link', { name: 'Request a correction' })).toHaveAttribute('href', '/call-agent/attendance/correction');
    expect(screen.getByRole('link', { name: 'Payslips' })).toHaveAttribute('href', '/call-agent/attendance/payslip');
    expect(screen.getByText(/8 production hours = a full day; under 4\.5 hours = a half day/)).toBeInTheDocument();
  });

  it('goes back a month, never into the future', async () => {
    const api = mockApi({
      'GET /attendance/today': openToday(),
      'GET /attendance/month': ({ url }: { url: URL }) => monthFixture({ month: url.searchParams.get('month')!, days: [] }),
      'GET /attendance/leave/balance': balanceFixture,
      'GET /attendance/requests/mine': [],
    });
    signInAs('call_agent');
    renderScreen(<MyAttendance />, path);
    expect(await screen.findByRole('button', { name: 'Next month' })).toBeDisabled();
    expect(await screen.findByText('No leave or correction requests yet.')).toBeInTheDocument();
    expect(await screen.findByText('No days recorded this month yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByRole('heading', { name: 'My attendance · October' })).toBeInTheDocument();
    await waitFor(() => expect(api.calls('GET /attendance/month').map((c) => c.query.get('month'))).toContain('2026-10'));
  });

  it('shows an error with a retry', async () => {
    mockApi({
      'GET /attendance/today': openToday(),
      'GET /attendance/month': apiError(500, 'Internal server error'),
      'GET /attendance/leave/balance': balanceFixture,
      'GET /attendance/requests/mine': [],
    });
    signInAs('call_agent');
    renderScreen(<MyAttendance />, path);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });

  it('starts with Today: logged in, still working, productive and unproductive (breaks + idle), late and the status now', async () => {
    mockApi({
      'GET /attendance/today': openToday({ idleSeconds: 6 * 60, lateMinutes: 1 }),
      'GET /attendance/month': monthFixture(),
      'GET /attendance/leave/balance': balanceFixture,
      'GET /attendance/requests/mine': [],
    });
    signInAs('team_lead');
    renderScreen(<MyAttendance />, { portal: 'team-lead', path: '/team-lead/my-attendance/month', now: ATT_NOW });
    const today = await screen.findByTestId('att-today');
    expect(within(today).getByText('Today')).toBeInTheDocument();
    expect(await within(today).findByText('9:31 AM')).toBeInTheDocument();
    expect(within(today).getByText('Still working')).toBeInTheDocument();
    expect(within(today).getByText('3h 34m')).toBeInTheDocument();
    expect(within(today).getByText('0h 21m')).toBeInTheDocument();
    expect(within(today).getByText('Start of day 0m · breaks 15m · idle 6m')).toBeInTheDocument();
    expect(within(today).getByText('1 min')).toBeInTheDocument();
    expect(within(today).getByText(/Active/)).toBeInTheDocument();
    // The month is still below it.
    expect(screen.getByRole('table', { name: 'Each day this month' })).toBeInTheDocument();
  });

  // BUG-CA-06 (live QA): the agent's own view only said "Rejected by tl",
  // with the Team Lead's actual reason nowhere visible.
  it('shows the Team Lead\'s rejection reason on a rejected leave request', async () => {
    const rejected: MyRequest[] = [
      {
        kind: 'leave',
        id: 'l2',
        status: 'rejected',
        reason: 'Family function',
        where: 'decided',
        routeReason: 'team_lead',
        createdAt: '2026-11-28T10:00:00.000Z',
        decided: { at: '2026-11-29T10:00:00.000Z', by: { id: 'tl', code: 'TL-0003', name: 'Ravi Shankar', role: 'team_lead' }, role: 'team_lead', reason: 'test reject' },
        leaveKind: 'casual',
        fromDate: '2026-12-30',
        toDate: '2026-12-30',
        days: 1,
      },
    ];
    mockApi({
      'GET /attendance/today': openToday(),
      'GET /attendance/month': monthFixture(),
      'GET /attendance/leave/balance': balanceFixture,
      'GET /attendance/requests/mine': rejected,
    });
    signInAs('call_agent');
    renderScreen(<MyAttendance />, path);
    expect(await screen.findByText('Casual leave · Wed 30 Dec')).toBeInTheDocument();
    expect(screen.getByText('Rejected by Ravi')).toHaveClass('tt');
    expect(screen.getByText('Reason: “test reject”')).toBeInTheDocument();
  });

  it('shows no rejection-reason line when a request is approved, pending, or the reason is blank', async () => {
    mockApi({
      'GET /attendance/today': openToday(),
      'GET /attendance/month': monthFixture(),
      'GET /attendance/leave/balance': balanceFixture,
      'GET /attendance/requests/mine': requestsFixture,
    });
    signInAs('call_agent');
    renderScreen(<MyAttendance />, path);
    expect(await screen.findByText('Emergency leave · Fri 13 Nov')).toBeInTheDocument();
    expect(screen.queryByText(/^Reason: /)).not.toBeInTheDocument();
  });

  it('says "Not logged in yet today" with the way to start, and shows no Today on an earlier month', async () => {
    mockApi({
      'GET /attendance/today': notStartedToday(),
      'GET /attendance/month': ({ url }: { url: URL }) => monthFixture({ month: url.searchParams.get('month')!, days: [] }),
      'GET /attendance/leave/balance': balanceFixture,
      'GET /attendance/requests/mine': [],
    });
    signInAs('team_lead');
    renderScreen(<MyAttendance />, { portal: 'team-lead', path: '/team-lead/my-attendance/month', now: ATT_NOW });
    const today = await screen.findByTestId('att-today');
    expect(within(today).getByText('Not logged in yet today')).toBeInTheDocument();
    expect(within(today).getByRole('link', { name: 'Start my day' })).toHaveAttribute('href', '/team-lead/my-attendance');
    await userEvent.click(screen.getByRole('button', { name: 'Previous month' }));
    expect(await screen.findByRole('heading', { name: 'My attendance · October' })).toBeInTheDocument();
    expect(screen.queryByTestId('att-today')).toBeNull();
  });
});
