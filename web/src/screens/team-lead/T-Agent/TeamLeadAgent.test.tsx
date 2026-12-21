import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import TeamLeadAgent from '.';

const sneha = { id: 'ca-3', code: 'CA-0009', name: 'Sneha K', role: 'call_agent' };
const day = (date: string, dayType: string, loginAt: string | null, productionSeconds = 0) => ({ id: date, date, dayType, loginAt, lateMinutes: 0, productionSeconds, changed: false, leaveKind: null });

describe('T-Agent attendance (30 Nov)', () => {
  it('shows a day off the agent worked as "Day off, worked"; idle days off stay hidden', async () => {
    signInAs('team_lead');
    mockApi({
      'GET /team-lead/team': { manager: null, members: [] },
      'GET /team-lead/agents/ca-3': {
        staff: sneha,
        main: { label: 'Paid the ₹499 fee', target: 45, done: 2, projection: 3, verdict: null },
        lateLogins: { count: 0, minutes: 0 },
        leaveLeft: { casual: 0, emergency: 0, total: 0 },
        callQuality: null,
        targets: [],
        pendingTargetChanges: [],
        attendance: [day('2026-11-28', 'absent', null), day('2026-11-29', 'off', '2026-11-29T05:35:00Z', 8 * 3600), day('2026-11-22', 'off', null)],
        scoredCalls: [],
        notes: [],
      },
    });
    // 21 Dec 2026 (Team Lead redesign): the agent page has tabs; attendance is one of them.
    renderScreen(<TeamLeadAgent />, { portal: 'team-lead', path: '/team-lead/agents/ca-3?tab=attendance', route: '/team-lead/agents/:id' });
    expect(await screen.findByText('Day off, worked')).toBeInTheDocument();
    expect(screen.getByText('Absent')).toBeInTheDocument();
    expect(screen.queryByText('Day off')).toBeNull();
  });
});

describe('T-Agent targets (owner, 21 Dec 2026)', () => {
  it('a call agent shows his scorecard against its targets, with no monthly target to ask about', async () => {
    signInAs('team_lead');
    const points = { key: 'points', n: 11, label: 'Points', unit: 'count', better: 'higher', value: 18, per: 'week', gate: false, target: { min: 80, max: 80, storedMin: 80, storedMax: 80, leadCap: null, workingDays: null }, standing: 'behind', rag: 'red' };
    mockApi({
      'GET /team-lead/team': { manager: { id: 'm', name: 'Priya Sharma' }, members: [] },
      'GET /team-lead/agents/ca-3': {
        staff: sneha,
        main: { label: 'Scorecard points · Week 1', target: 80, done: 18, projection: 18, verdict: 'Behind · Week 1' },
        lateLogins: { count: 0, minutes: 0 },
        leaveLeft: { casual: 0, emergency: 0, total: 0 },
        callQuality: null,
        targets: [],
        pendingTargetChanges: [],
        attendance: [],
        scoredCalls: [],
        notes: [],
      },
      'GET /scorecards': {
        month: '2026-12', calendarWeek: { startYmd: '2026-12-21', endYmd: '2026-12-26' }, measureOnly: false, scope: 'team',
        agents: [{ staffId: 'ca-3', code: 'CA-0009', name: 'Sneha K', kind: 'call_agent', teamLeadId: 'tl', rank: { position: 1, of: 1, metric: 'points' }, metrics: [points], period: 'probation_w1', periodLabel: 'Week 1 · 2026-12-21 to 2026-12-26', probation: { day: 1, of: 24, joinedOn: '2026-12-16', startsOn: '2026-12-21', endsOn: '2027-01-16' }, pointsDetail: { value: 18, target: 80, onboardingCapped: false } }],
      },
    });
    renderScreen(<TeamLeadAgent />, { portal: 'team-lead', path: '/team-lead/agents/ca-3', route: '/team-lead/agents/:id' });
    expect(await screen.findByText('Scorecard · Sneha K')).toBeInTheDocument();
    expect(screen.getByText('18 of 80')).toBeInTheDocument();
    expect(screen.getByText('Behind · Week 1')).toBeInTheDocument();
    expect(screen.queryByText('Targets · this month')).toBeNull();
    expect(screen.queryByRole('button', { name: /change a target/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Call agent targets (set by the CEO) →' })).toHaveAttribute('href', '/team-lead/targets/scorecard');
  });
});

describe('T-Agent tabs (Team Lead redesign, owner 21 Dec 2026)', () => {
  const detail = {
    staff: sneha,
    main: { label: 'Scorecard points · Week 1', target: 80, done: 18, projection: 18, verdict: 'Behind · Week 1' },
    lateLogins: { count: 0, minutes: 0 },
    leaveLeft: { casual: 0, emergency: 0, total: 0 },
    callQuality: 45,
    targets: [],
    pendingTargetChanges: [],
    attendance: [],
    scoredCalls: [],
    notes: [],
    openWork: { chatsWaiting: 2, chatsOver5: 1, oldestChatMinutes: 7, missedCalls: 1, missedOver30: 0, oldestMissedMinutes: 12, callsWithNoOutcome: 0, followUpsOverdue: 3, registrationsNotFinished: 1 },
  };
  const calls = {
    total: 2,
    rows: [
      { id: 'c1', code: 'CL-00001', at: '2026-12-22T05:00:00Z', direction: 'outbound', with: 'JS-00012 · Ramesh', phoneLast4: '3210', phone: '98765 43210', durationSec: 190, answered: true, outcome: 'interested', hasRecording: true, noRecordingReason: null, audits: [], auditedByMe: false },
      { id: 'c2', code: 'CL-00002', at: '2026-12-22T04:00:00Z', direction: 'inbound', with: null, phoneLast4: '1111', durationSec: null, answered: false, outcome: null, hasRecording: false, noRecordingReason: 'Not answered', audits: [], auditedByMe: false },
    ],
  };
  const routes = {
    'GET /team-lead/team': { manager: { id: 'm', name: 'Priya Sharma' }, members: [] },
    'GET /team-lead/agents/ca-3': detail,
    'GET /team-lead/quality/agents/ca-3/calls': calls,
    'GET /calls/c1/recording': { url: 'https://files.test/c1.mp3' },
  };

  it('has five tabs, one quality figure and no second targets table', async () => {
    signInAs('team_lead');
    mockApi(routes);
    renderScreen(<TeamLeadAgent />, { portal: 'team-lead', path: '/team-lead/agents/ca-3', route: '/team-lead/agents/:id' });
    const tabs = await screen.findByRole('tablist', { name: 'Sneha K' });
    expect(within(tabs).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Scorecard', 'Today', 'Calls', 'Coaching notes', 'Attendance']);
    expect(screen.getByText('45 / 100')).toBeInTheDocument();
    expect(screen.queryByText('Targets · this month')).toBeNull();
    // The old wording is gone: the Team Lead sees whole phone numbers.
    expect(screen.queryByText(/Phone numbers stay hidden/)).toBeNull();
  });

  it('Today: what the agent holds, with no button to give all his work away', async () => {
    signInAs('team_lead');
    mockApi(routes);
    renderScreen(<TeamLeadAgent />, { portal: 'team-lead', path: '/team-lead/agents/ca-3?tab=today', route: '/team-lead/agents/:id' });
    expect(await screen.findByText(/2 chats waiting for an answer · oldest 7 min/)).toBeInTheDocument();
    expect(screen.getByText('1 late')).toBeInTheDocument();
    expect(screen.getByText(/3 follow-ups overdue/)).toBeInTheDocument();
    expect(screen.getByText(/Whatever an agent takes stays with that agent/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /give/i })).toBeNull();
  });

  it('Calls: the whole number, a Play button on a recording, and "Audit this call" opens Coaching on it', async () => {
    signInAs('team_lead');
    const api = mockApi(routes);
    renderScreen(<TeamLeadAgent />, { portal: 'team-lead', path: '/team-lead/agents/ca-3?tab=calls', route: '/team-lead/agents/:id' });
    expect((await screen.findAllByText(/98765 43210/)).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('link', { name: 'Audit this call' })[0]).toHaveAttribute('href', '/team-lead/quality?agent=ca-3&call=c1');
    // Nothing is fetched until Play is pressed.
    expect(api.calls('GET /calls/c1/recording')).toHaveLength(0);
    await userEvent.click(screen.getAllByRole('button', { name: '▶ Play' })[0]);
    await waitFor(() => expect(api.calls('GET /calls/c1/recording')).toHaveLength(1));
    expect((await screen.findAllByLabelText('Call recording'))[0]).toHaveAttribute('src', 'https://files.test/c1.mp3');
    expect(screen.getAllByText('Not answered').length).toBeGreaterThan(0);
  });
});
