import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../../call-agent/_lib/fixtures';
import { outcomeOptionsFixture } from '../ContactOutcome/fixtures';
import { LeadsHomeCard } from './LeadsHomeCard';
import LeadsToday, { type LeadsReport } from './LeadsToday';

const report = (over: Partial<LeadsReport> = {}): LeadsReport => ({
  from: '2026-11-10T18:30:00.000Z',
  to: '2026-11-10T18:30:00.000Z',
  groupBy: 'agent',
  totals: { chatsLanded: 55, chatsReplied: 50, callsAnswered: 12, missedCalls: 6, missedCallsCalledBack: 5, withOutcome: 40, handled: 62, outcomePercent: 65, untouched: 22, noReply48h: 4, callsWaitingForOutcome: 1 },
  outcomes: outcomeOptionsFixture.outcomes.map((o, i) => ({ code: o.code, label: o.label, group: o.group, count: i })),
  groups: [{ key: 'a1', label: 'CA-00001 Deepa', chatsLanded: 30, callsAnswered: 7, missedCalls: 3, outcomes: { registered: 9 } }],
  funnel: { landed: 73, replied: 60, registered: 9, linkOpened: 7, done: 4, paid: 3 },
  notInterestedReasons: [{ code: 'fee_too_high', label: 'Fee too high', count: 8 }],
  ...over,
});

describe('Leads today', () => {
  it('shows today by agent: totals, % with an outcome, funnel, outcomes and ranked reasons', async () => {
    const api = mockApi({ 'GET /reports/contact-outcomes': report() });
    signInAs('team_lead');
    renderScreen(<LeadsToday />, { portal: 'team-lead', path: '/team-lead/leads-today', route: '/team-lead/leads-today', now: NOW });
    expect(await screen.findByText('65%')).toBeInTheDocument();
    expect(screen.getByText('55')).toBeInTheDocument();
    expect(screen.getByLabelText('Why they said no')).toHaveTextContent('Fee too high · 8');
    expect(screen.getByText('CA-00001 Deepa')).toBeInTheDocument();
    expect(screen.getByText('Paid (Rs 99 now + Rs 400 later)')).toBeInTheDocument();
    const q = api.calls('GET /reports/contact-outcomes')[0]!.query;
    expect(q.get('groupBy')).toBe('agent');
    expect(q.get('from')).toBe(q.get('to'));
  });

  it('groups by source when asked', async () => {
    const api = mockApi({ 'GET /reports/contact-outcomes': report() });
    signInAs('ceo');
    renderScreen(<LeadsToday />, { portal: 'ceo', path: '/ceo/leads-today', route: '/ceo/leads-today', now: NOW });
    await screen.findByText('65%');
    await userEvent.click(screen.getByRole('button', { name: 'By source' }));
    await waitFor(() => expect(api.calls('GET /reports/contact-outcomes').some((c) => c.query.get('groupBy') === 'source')).toBe(true));
  });

  it('says so when there is nothing for the dates', async () => {
    mockApi({ 'GET /reports/contact-outcomes': report({ groups: [] }) });
    signInAs('manager');
    renderScreen(<LeadsToday />, { portal: 'manager', path: '/manager/leads-today', route: '/manager/leads-today', now: NOW });
    expect(await screen.findByText('Nothing yet for these dates.')).toBeInTheDocument();
  });
});

describe('Leads home card', () => {
  it("shows the agent's own numbers and opens Leads today", async () => {
    mockApi({ 'GET /contact-outcomes/mine': report().totals });
    signInAs('call_agent');
    renderScreen(<LeadsHomeCard />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent', now: NOW });
    const card = await screen.findByTestId('leads-home-card');
    expect(card).toHaveTextContent('65%');
    expect(card).toHaveTextContent('22');
    expect(screen.getByRole('link', { name: 'Open Leads today' })).toHaveAttribute('href', '/call-agent/leads-today');
  });
});
