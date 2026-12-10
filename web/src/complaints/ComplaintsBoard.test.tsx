import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../test/utils';
import { ComplaintsBoard } from './ComplaintsBoard';

const row = (over: Record<string, unknown> = {}) => ({
  id: 'c1', code: 'CP-00001', complainantKind: 'job_seeker', complainantCode: 'JS-00001', category: 'refund', categoryLabel: 'Refund', channel: 'call',
  summary: 'He has not got his refund', routedTo: 'team_lead', ownerName: 'Sneha (TL-00001)', status: 'new', statusLabel: 'New',
  createdAt: '2026-12-10T05:00:00Z', ackDueAt: '2026-12-11T05:00:00Z', acknowledgedAt: null, dueAt: '2026-12-12T05:00:00Z',
  overdue: false, ackOverdue: false, escalationLevel: 0, reopenCount: 0, outcome: null, resolvedAt: null, canAct: true, canReopen: false, mine: true, ...over,
});

describe('Complaints board', () => {
  it('lists what is with me, opens one, acknowledges it and resolves it with what was done', async () => {
    const api = mockApi({
      'GET /complaints': { rows: [row(), row({ id: 'c2', code: 'CP-00002', status: 'in_progress', statusLabel: 'In progress', overdue: true, escalationLevel: 1 })] },
      'GET /complaints/summary': { open: 2, overdue: 1, toAcknowledge: 1, escalated: 1 },
      'GET /complaints/c1': { ...row(), loggedBy: 'Asha (CA-00001)', closedBy: null, events: [{ id: 'e1', kind: 'logged', by: 'Asha (CA-00001)', note: null, at: '2026-12-10T05:00:00Z' }] },
      'POST /complaints/c1/acknowledge': row({ status: 'in_progress' }),
      'POST /complaints/c1/resolve': row({ status: 'resolved' }),
    });
    signInAs('team_lead');
    renderScreen(<ComplaintsBoard eyebrow="Team Lead" subtitle="Complaints" />, { portal: 'team-lead', path: '/team-lead/complaints' });
    expect(await screen.findByText('CP-00002')).toBeInTheDocument();
    expect(screen.getAllByText('Overdue').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText('Manager knows')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'CP-00001' }));
    expect(await screen.findByText('He has not got his refund')).toBeInTheDocument();
    await userEvent.click(await screen.findByRole('button', { name: 'Acknowledge' }));
    const ack = await screen.findByRole('dialog');
    await userEvent.click(within(ack).getByRole('button', { name: 'Acknowledge' }));
    await waitFor(() => expect(api.calls('POST /complaints/c1/acknowledge')).toHaveLength(1));
    await userEvent.click(await screen.findByRole('button', { name: 'Resolve' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/What was done/), 'Refund released and the customer told');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark resolved' }));
    await waitFor(() => expect(api.calls('POST /complaints/c1/resolve')[0]?.body).toEqual({ outcome: 'Refund released and the customer told' }));
  });

  it('shows no work buttons to someone who cannot act, and logs a complaint with the fields the server needs', async () => {
    const api = mockApi({
      'GET /complaints': { rows: [row({ canAct: false })] },
      'GET /complaints/summary': { open: 1, overdue: 0, toAcknowledge: 0, escalated: 0 },
      'GET /complaints/c1': { ...row({ canAct: false }), loggedBy: 'Asha (CA-00001)', closedBy: null, events: [] },
      'POST /complaints': { id: 'c9', code: 'CP-00009' },
    });
    signInAs('call_agent');
    renderScreen(<ComplaintsBoard eyebrow="Call agent" subtitle="Yours" />, { portal: 'call-agent', path: '/call-agent/complaints' });
    await userEvent.click(await screen.findByRole('button', { name: 'CP-00001' }));
    expect(await screen.findByText('He has not got his refund')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Acknowledge' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Resolve' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Log a complaint' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/What they said/), 'The agent was rude on the phone');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Log it' }));
    await waitFor(() => expect(api.calls('POST /complaints')[0]?.body).toMatchObject({ complainantKind: 'job_seeker', category: 'refund', channel: 'call', summary: 'The agent was rude on the phone' }));
  });
});
