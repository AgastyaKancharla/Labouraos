import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { MyScorecard, TeamScorecards } from './Scorecards';

const metric = (key: string, label: string, unit: string, value: number | null, basis?: number) => ({ key, label, unit, better: 'higher', value, basis });

describe('Agent scorecards', () => {
  it('an agent sees his own card and the team ranking on the main figure only', async () => {
    mockApi({
      'GET /scorecards': {
        month: '2026-12',
        measureOnly: true,
        scope: 'self',
        agents: [
          {
            staffId: 'ca-1', code: 'CA-00001', name: 'Asha', kind: 'call_supply', teamLeadId: 'tl', rank: { position: 2, of: 2, metric: 'jobSeekersActivated' },
            metrics: [metric('jobSeekersActivated', 'Job seekers activated', 'count', 4), metric('speedToFirstReply', 'Speed to first reply (minutes)', 'minutes', 12, 6), metric('refundRate', 'Refund rate', 'percent', null)],
          },
        ],
        ranking: [
          { position: 1, name: 'Bhanu', value: 9, me: false },
          { position: 2, name: 'Asha', value: 4, me: true },
        ],
      },
    });
    signInAs('call_agent');
    renderScreen(<MyScorecard />, { portal: 'call-agent', path: '/call-agent/targets' });
    expect(await screen.findByText('My scorecard · Call agent 1 · job seeker calls')).toBeInTheDocument();
    expect(screen.getByText('12 min')).toBeInTheDocument();
    expect(screen.getByText('—')).toBeInTheDocument();
    expect(screen.getByText('Team ranking · Job seekers activated')).toBeInTheDocument();
    expect(screen.getByText('1. Bhanu')).toBeInTheDocument();
    expect(screen.getByText('(you)')).toBeInTheDocument();
  });

  it('a Team Lead sees one table per kind of agent with the team total', async () => {
    mockApi({
      'GET /scorecards': {
        month: '2026-12',
        measureOnly: true,
        scope: 'team',
        agents: [
          { staffId: 'fa-1', code: 'FA-00001', name: 'Dev', kind: 'field', teamLeadId: 'tl', rank: { position: 1, of: 1, metric: 'placementsClosed' }, metrics: [metric('placementsClosed', 'Placements closed', 'count', 3)] },
        ],
        totals: [{ kind: 'field', agents: 1, metrics: [metric('placementsClosed', 'Placements closed', 'count', 3)] }],
      },
    });
    signInAs('team_lead');
    renderScreen(<TeamScorecards />, { portal: 'team-lead', path: '/team-lead/targets' });
    expect(await screen.findByText('Agent scorecards · Field agents · 2026-12')).toBeInTheDocument();
    expect(screen.getByText('Team (1): Placements closed 3')).toBeInTheDocument();
    expect(screen.queryByText(/Call agent 1/)).not.toBeInTheDocument();
  });
});
