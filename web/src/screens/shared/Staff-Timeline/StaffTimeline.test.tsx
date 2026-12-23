import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import StaffTimelineScreen, { daysCovered } from './index';

const NOW = new Date('2026-11-29T06:00:00.000Z'); // 11:30 AM IST
const bell = { 'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() } };

const timeline = {
  staff: { id: 'staff-ca', name: 'Deepa Nair', code: 'CA-0042', role: 'call_agent' },
  from: '2026-11-23',
  to: '2026-11-29',
  days: [
    {
      id: 'day-1',
      date: '2026-11-29',
      dayType: 'open',
      loginAt: '2026-11-29T04:30:00.000Z',
      logoutAt: null,
      closedReason: null,
      lateMinutes: 0,
      productionSeconds: 3600,
      breakSeconds: 0,
      startOfDaySeconds: 120,
      segments: [
        { status: 'start_of_day', startedAt: '2026-11-29T04:30:00.000Z', endedAt: '2026-11-29T04:32:00.000Z', source: 'staff', approved: null },
        { status: 'available', startedAt: '2026-11-29T04:32:00.000Z', endedAt: '2026-11-29T04:40:00.000Z', source: 'staff', approved: null },
        { status: 'team_meeting', startedAt: '2026-11-29T04:40:00.000Z', endedAt: '2026-11-29T05:00:00.000Z', source: 'staff', approved: null },
        { status: 'training', startedAt: '2026-11-29T05:00:00.000Z', endedAt: null, source: 'staff', approved: null },
      ],
    },
  ],
};

describe('Day timeline (owner decision 29 Nov)', () => {
  it('counts both ends of a range', () => {
    expect(daysCovered('2026-11-23', '2026-11-29')).toBe(7);
    expect(daysCovered('2026-11-29', '2026-11-29')).toBe(1);
  });

  it("shows a Team Lead every status of the agent's day in order, with its times, for the last 7 days", async () => {
    const api = mockApi({ ...bell, 'GET /attendance/staff/staff-ca/timeline': timeline });
    signInAs('team_lead');
    renderScreen(<StaffTimelineScreen />, { portal: 'team-lead', path: '/team-lead/agents/staff-ca/timeline', route: '/team-lead/agents/:staffId/timeline', now: NOW });
    expect(await screen.findByText('Day timeline · Deepa Nair')).toBeInTheDocument();
    const call = api.calls('GET /attendance/staff/staff-ca/timeline')[0];
    expect(call.query.get('from')).toBe('2026-11-23');
    expect(call.query.get('to')).toBe('2026-11-29');
    const rows = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(rows).toHaveLength(4);
    expect(rows[1]).toMatch(/10:02 AM.*10:10 AM/);
    expect(rows[2]).toMatch(/10:10 AM.*10:30 AM.*20m/);
    expect(rows[3]).toMatch(/now$/);
  });

  it('says plainly when a day closed by itself, and why a running Start of day reads 0m (B12, 5 Dec)', async () => {
    const day = (over: Record<string, unknown>) => ({ ...timeline.days[0], ...over });
    mockApi({
      ...bell,
      'GET /attendance/staff/staff-ca/timeline': {
        ...timeline,
        days: [
          day({ id: 'today', productionSeconds: 0, startOfDaySeconds: 0, segments: [{ status: 'start_of_day', startedAt: '2026-11-28T18:33:00.000Z', endedAt: null, source: 'staff', approved: null }] }),
          day({ id: 'yesterday', date: '2026-11-28', dayType: 'half', logoutAt: '2026-11-27T20:38:00.000Z', closedReason: 'auto_closed_no_logout' }),
        ],
      },
    });
    signInAs('team_lead');
    renderScreen(<StaffTimelineScreen />, { portal: 'team-lead', path: '/team-lead/agents/staff-ca/timeline', route: '/team-lead/agents/:staffId/timeline', now: NOW });
    expect(await screen.findByText(/in Start of day since 12:03 AM; time before the shift starts is not counted/i)).toBeInTheDocument();
    const closed = screen.getByText(/no log out, the day was closed by itself at midnight/);
    expect(closed.textContent).not.toMatch(/\(\s*closed|\)\)/);
  });

  it('refuses more than 31 days before asking the server', async () => {
    const api = mockApi({ ...bell, 'GET /attendance/staff/staff-ca/timeline': timeline });
    signInAs('ceo');
    renderScreen(<StaffTimelineScreen />, { portal: 'ceo', path: '/ceo/attendance/staff-ca/timeline', route: '/ceo/attendance/:staffId/timeline', now: NOW });
    await screen.findByText('Day timeline · Deepa Nair');
    const from = screen.getByLabelText('From');
    fireEvent.change(from, { target: { value: '2026-09-01' } });
    expect(await screen.findByRole('alert')).toHaveTextContent('Pick at most 31 days.');
    expect(api.calls('GET /attendance/staff/staff-ca/timeline').every((c) => c.query.get('from') !== '2026-09-01')).toBe(true);
  });
});
