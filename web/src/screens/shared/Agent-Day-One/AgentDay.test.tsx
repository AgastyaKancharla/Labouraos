import { fireEvent, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import AgentDayOne from './index';
import AgentDayList from '../Agent-Day/index';

const NOW = new Date('2026-12-21T06:30:00.000Z'); // 12:00 noon IST
const bell = { 'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() } };

const base = {
  date: '2026-12-21', isToday: true, today: '2026-12-21', asOf: NOW.toISOString(),
  staff: { id: 'ca1', code: 'CA-0042', name: 'Deepa Nair', role: 'call_agent', status: 'active', reportsTo: { id: 'tl1', name: 'Ravi TL', role: 'team_lead' } },
  attendance: {
    loggedIn: true, dayType: 'open', loginAt: '2026-12-21T03:45:00.000Z', logoutAt: null, closedReason: null, lateMinutes: 0, productionSeconds: 7200, breakSeconds: 2520, breakOverSeconds: 120, idleSeconds: 300, startOfDaySeconds: 0, resumeCount: 0,
    breaks: { count: 2, overCount: 1, items: [
      { kind: 'short_break', startedAt: '2026-12-21T05:30:00.000Z', endedAt: '2026-12-21T05:47:00.000Z', running: false, seconds: 1020, allowanceSeconds: 900, exceeded: true, overSeconds: 120 },
      { kind: 'lunch', startedAt: '2026-12-21T07:30:00.000Z', endedAt: '2026-12-21T07:55:00.000Z', running: false, seconds: 1500, allowanceSeconds: 1800, exceeded: false, overSeconds: 0 },
    ] },
  },
  calls: { made: 12, taken: 2, total: 14, answered: 9, connectPercent: 64, talkSeconds: 1500, dialpad: 1, missedHanded: 3, missedCalledBack: 2 },
  whatsapp: { received: 10, replied: 8, replyPercent: 80, waiting: 2, medianReplyMinutes: 3.5, answeredFast: 6, answeredFastOf: 9, missedFast: 1, missedFastOf: 2 },
  outcomes: { total: 7, byOutcome: [{ code: 'registered', label: 'Registered / link sent', count: 4 }, { code: 'not_interested', label: 'Not interested', count: 3 }], callsWithoutOutcome: 1 },
  registrations: {
    jobSeekers: { count: 2, complete: 1, cut: false, people: [{ id: 'js1', code: 'JS-1', name: 'Venkatesh', step: 'selfie', state: 'in_progress', reason: 'Selfie not taken yet' }, { id: 'js2', code: 'JS-2', name: 'Manoj', step: 'complete', state: 'done', reason: null }] },
    businesses: 1, partners: 0, interviews: { booked: 2, byStatus: [{ status: 'confirmed', count: 2 }] },
  },
  field: null,
};

describe('Agent day', () => {
  it('shows a call agent\'s whole day on the IST clock: login, breaks over or not, calls, chats, outcomes, registrations', async () => {
    const api = mockApi({ ...bell, 'GET /staff-day/ca1': base });
    signInAs('team_lead');
    renderScreen(<AgentDayOne />, { portal: 'team-lead', path: '/team-lead/agent-day/ca1', route: '/team-lead/agent-day/:staffId', now: NOW });
    expect(await screen.findByText('Agent day · Deepa Nair')).toBeInTheDocument();
    // 03:45 UTC is 9:15 in India.
    expect(screen.getByText(/9:15/)).toBeInTheDocument();
    const breaks = screen.getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(breaks.some((t) => /Short break.*11:00.*11:17.*Over by 2m/.test(t))).toBe(true);
    expect(breaks.some((t) => /Lunch.*Within the limit/.test(t))).toBe(true);
    expect(screen.getByText('64%')).toBeInTheDocument();
    expect(screen.getByText('80%')).toBeInTheDocument();
    expect(screen.getByText('3.5 min')).toBeInTheDocument();
    expect(breaks.some((t) => /Registered \/ link sent: 4/.test(t))).toBe(true);
    expect(screen.getByText('Selfie')).toBeInTheDocument();
    expect(screen.getByText('Complete')).toBeInTheDocument();
    expect(screen.queryByText('Field work')).toBeNull();
    expect(document.body.textContent).not.toMatch(/₹|Rs\./);
    expect(api.calls('GET /staff-day/ca1')[0].query.get('date')).toBeNull();
  });

  it('asks for Yesterday and for any date', async () => {
    const api = mockApi({ ...bell, 'GET /staff-day/ca1': base });
    signInAs('ceo');
    renderScreen(<AgentDayOne />, { portal: 'ceo', path: '/ceo/agent-day/ca1', route: '/ceo/agent-day/:staffId', now: NOW });
    await screen.findByText('Agent day · Deepa Nair');
    fireEvent.click(screen.getByRole('button', { name: 'Yesterday' }));
    await screen.findByText('Agent day · Deepa Nair');
    await vi_waitFor(() => api.calls('GET /staff-day/ca1').some((c) => c.query.get('date') === '2026-12-20'));
    fireEvent.change(screen.getByLabelText('Any date'), { target: { value: '2026-12-15' } });
    await vi_waitFor(() => api.calls('GET /staff-day/ca1').some((c) => c.query.get('date') === '2026-12-15'));
  });

  it("shows a field agent's check-ins, visits and businesses added, and no chat card", async () => {
    mockApi({
      ...bell,
      'GET /staff-day/fa1': {
        ...base,
        staff: { ...base.staff, id: 'fa1', name: 'Kiran Field', role: 'field_agent', code: 'FA-0007' },
        whatsapp: null,
        field: {
          visits: { count: 1, geofenceMismatches: 1, cut: false, items: [{ id: 'v1', at: '2026-12-21T05:30:00.000Z', shop: 'Lakeview Bakery', business: null, purpose: null, outcome: 'interested', minutes: 10, geofenceFlag: true, hasBoardPhoto: false }] },
          checkIns: { count: 2, firstAt: '2026-12-21T04:00:00.000Z', lastAt: '2026-12-21T11:00:00.000Z' },
          businessesAdded: 3, vacanciesAdded: 1,
        },
      },
    });
    signInAs('manager');
    renderScreen(<AgentDayOne />, { portal: 'manager', path: '/manager/agent-day/fa1', route: '/manager/agent-day/:staffId', now: NOW });
    expect(await screen.findByText('Agent day · Kiran Field')).toBeInTheDocument();
    expect(screen.getByText('Field work')).toBeInTheDocument();
    expect(screen.queryByText('Chats given')).toBeNull();
    expect(screen.getByText(/Lakeview Bakery/)).toBeInTheDocument();
    expect(screen.getAllByText('Location mismatch').length).toBeGreaterThan(0);
    expect(screen.getByText('Dialpad calls')).toBeInTheDocument();
  });

  it('lists the agents with their status and opens one', async () => {
    mockApi({
      ...bell,
      'GET /staff-day': { asOf: NOW.toISOString(), today: '2026-12-21', people: [
        { staff: { id: 'ca1', code: 'CA-0042', name: 'Deepa Nair', role: 'call_agent' }, status: 'short_break', since: null, loginAt: '2026-12-21T03:45:00.000Z', lateMinutes: 0, overBreak: true, atBusiness: null },
        { staff: { id: 'fa1', code: 'FA-0007', name: 'Kiran Field', role: 'field_agent' }, status: 'on_visit', since: null, loginAt: null, lateMinutes: 0, overBreak: false, atBusiness: 'Lakeview Bakery' },
      ] },
    });
    signInAs('ceo');
    renderScreen(<AgentDayList />, { portal: 'ceo', path: '/ceo/agent-day', now: NOW });
    expect(await screen.findByText('Deepa Nair')).toBeInTheDocument();
    expect(screen.getByText('Kiran Field')).toBeInTheDocument();
    expect(screen.getByText(/over break time/)).toBeInTheDocument();
    expect(screen.getByText('at Lakeview Bakery')).toBeInTheDocument();
  });
});

import { waitFor } from '@testing-library/react';
async function vi_waitFor(check: () => boolean) {
  await waitFor(() => expect(check()).toBe(true));
}
