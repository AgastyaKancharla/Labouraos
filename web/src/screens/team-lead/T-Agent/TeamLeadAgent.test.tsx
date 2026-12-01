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
