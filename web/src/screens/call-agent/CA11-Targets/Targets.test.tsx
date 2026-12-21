import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import MyTargets from './index';

const points = { key: 'points', n: 11, label: 'Points', unit: 'count', better: 'higher', value: 33, per: 'week', gate: false, target: { min: 80, max: 80, storedMin: 80, storedMax: 80, leadCap: null, workingDays: null }, standing: 'behind', rag: 'red' };
const chats = { key: 'chatsIn5', n: 7, label: 'Chats answered in 5 minutes', unit: 'percent', better: 'higher', value: 75, per: 'period', gate: true, target: { min: 70, max: 70, storedMin: 70, storedMax: 70, leadCap: null, workingDays: null }, standing: 'on_target', rag: 'green' };

describe('My targets (CA11)', () => {
  it('shows the scorecard targets of his week (owner, 21 Dec 2026), not the old month targets, and no rupees', async () => {
    const api = mockApi({
      'GET /scorecards': {
        month: '2026-12', calendarWeek: { startYmd: '2026-12-21', endYmd: '2026-12-26' }, measureOnly: false, scope: 'self',
        agents: [{ staffId: 'me', code: 'CA-00042', name: 'Deepa Nair', kind: 'call_agent', teamLeadId: 'tl', rank: { position: 2, of: 2, metric: 'points' }, metrics: [chats, points], period: 'probation_w1', periodLabel: 'Week 1 · 2026-12-21 to 2026-12-26', fromYmd: '2026-12-21', toYmd: '2026-12-26', probation: { day: 1, of: 24, joinedOn: '2026-12-16', startsOn: '2026-12-21', endsOn: '2027-01-16' }, pointsDetail: { value: 33, target: 80, onboardingCapped: false } }],
        ranking: [{ position: 1, name: 'Kiran Kumar', value: 90, me: false }, { position: 2, name: 'Deepa Nair', value: 33, me: true }],
        rankingLabel: 'Points',
      },
    });
    signInAs('call_agent');
    renderScreen(<MyTargets />, { portal: 'call-agent', path: '/call-agent/targets', now: NOW });
    expect(await screen.findByText('My scorecard · Call agent')).toBeInTheDocument();
    expect(screen.getByText(/Day 1 of 24 of probation/)).toBeInTheDocument();
    expect(screen.getByText(/target 70%/)).toBeInTheDocument();
    expect(screen.getByText('1. Kiran Kumar')).toBeInTheDocument();
    expect(screen.queryByText('No target set yet')).toBeNull();
    expect(api.calls('GET /call-work/targets')).toHaveLength(0);
    expect(document.body.textContent).not.toMatch(/₹/);
  });
});
