import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderScreen, signInAs } from '../../test/utils';
import { MatchmakerOversight, type MatchmakerView } from './MatchmakerOversight';

const view: MatchmakerView = {
  counts: { resultsWaiting: { count: 3, chaseDueCount: 2, olderThan24hCount: 2, oldestDays: 4 }, feeUnpaid: { count: 5, pastWindowCount: 4, oldestDays: 9 } },
  recentResults: [
    { interviewId: 'i1', interviewCode: 'IV-1', businessName: 'Green Leaf Café', candidateFirstName: 'Imran', result: 'candidate_no_show', source: 'agent_call', recordedAt: '2026-12-12T05:00:00Z', recordedBy: { id: 's1', code: 'S-1', name: 'Deepa Nair', role: 'call_agent' } },
    { interviewId: 'i2', interviewCode: 'IV-2', businessName: 'Sri Sai Hotel', candidateFirstName: 'Manju', result: 'selected', source: 'owner_link', recordedAt: '2026-12-12T04:00:00Z', recordedBy: null },
  ],
  noShowReview: [
    { interviewId: 'i1', interviewCode: 'IV-1', businessName: 'Green Leaf Café', candidateFirstName: 'Imran', result: 'candidate_no_show', source: 'agent_call', recordedAt: '2026-12-12T05:00:00Z', recordedBy: { id: 's1', code: 'S-1', name: 'Deepa Nair', role: 'call_agent' }, note: 'Owner said he never came', callRecordId: null },
  ],
};

describe('Matchmaker oversight (Team Lead and Manager, 12 Dec 2026)', () => {
  it('shows counts and ages, who recorded each result and how, and the agent no-show to review, with no rupee text', async () => {
    signInAs('team_lead');
    const { container } = renderScreen(<MatchmakerOversight view={view} loading={false} />);
    expect(await screen.findByText('Results older than 24 h')).toBeInTheDocument();
    expect(screen.getByText('oldest 4 days')).toBeInTheDocument();
    expect(screen.getByText('oldest 9 days')).toBeInTheDocument();
    const recent = screen.getByRole('table', { name: 'Results recorded lately' });
    expect(within(recent).getByText('Agent, from his call (no code)')).toBeInTheDocument();
    expect(within(recent).getByText('Deepa Nair')).toBeInTheDocument();
    expect(within(recent).getByText("Owner's own link")).toBeInTheDocument();
    expect(within(recent).getByText('The owner')).toBeInTheDocument();
    const review = screen.getByRole('table', { name: 'No-shows to review' });
    expect(within(review).getByText('Owner said he never came')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/₹/);
  });

  it('a Manager answer has no review list', async () => {
    signInAs('manager');
    renderScreen(<MatchmakerOversight view={{ ...view, noShowReview: undefined }} loading={false} />);
    await screen.findByText('Results older than 24 h');
    expect(screen.queryByRole('table', { name: 'No-shows to review' })).toBeNull();
  });
});
