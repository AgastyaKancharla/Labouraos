import { screen } from '@testing-library/react';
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
    renderScreen(<TeamLeadAgent />, { portal: 'team-lead', path: '/team-lead/agents/ca-3', route: '/team-lead/agents/:id' });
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
