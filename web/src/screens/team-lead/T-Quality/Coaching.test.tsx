import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import TeamLeadQuality from './index';

/** Coaching additions on the Team Lead's Coaching page (Team Lead redesign, owner 21 Dec 2026). */
const NOW = new Date('2026-12-22T06:30:00Z');
const board = {
  form: { version: 2, passMark: 80, weeklyTarget: 2, groups: [], questions: [], criticalItems: [], coachingActions: ['none'] },
  range: { from: '2026-12-21', to: '2026-12-22' },
  summary: { auditsLeft: 2, auditsTarget: 4, auditsDone: 2, auditsByMe: 2, perAgentTarget: 2, targetPeriod: 'week', auditKind: 'team_lead', agents: 2, calls: 10, in: 4, out: 6, audited: 2, teamScore: 45, criticalFails: 1 },
  agents: [],
  criticalFailList: [],
  coaching: {
    notCoachedYet: [
      { auditId: 'au-1', callId: 'c1', callCode: 'CL-00001', agent: { id: 'ca-1', name: 'Asha Rao' }, score: 0, criticalFail: true, at: '2026-12-21T09:00:00Z' },
      { auditId: 'au-2', callId: 'c2', callCode: 'CL-00002', agent: { id: 'ca-2', name: 'Ravi Kumar' }, score: 72, criticalFail: false, at: '2026-12-21T10:00:00Z' },
    ],
    notCoachedCount: 2,
    agents: [
      { staff: { id: 'ca-1', code: 'CA-0001', name: 'Asha Rao', role: 'call_agent' }, lastCoachedAt: null, lastCoachedDaysAgo: null, auditsNotCoached: 1 },
      { staff: { id: 'ca-2', code: 'CA-0002', name: 'Ravi Kumar', role: 'call_agent' }, lastCoachedAt: '2026-12-19T06:00:00Z', lastCoachedDaysAgo: 3, auditsNotCoached: 1 },
    ],
  },
};
const routes = {
  'GET /team-lead/quality': board,
  'GET /quality/reviews': { rows: [] },
  'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [] },
  'POST /team-lead/agents/ca-1/notes': { id: 'n1' },
};

describe('Coaching (T-Quality) for a Team Lead', () => {
  it('lists audits not coached yet, saves a note linked to the audit, and says when each agent was last coached', async () => {
    const api = mockApi(routes);
    signInAs('team_lead');
    renderScreen(<TeamLeadQuality />, { portal: 'team-lead', path: '/team-lead/quality', now: NOW });
    expect(await screen.findByRole('heading', { name: 'Coaching', level: 1 })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Not coached yet (2)' })).toBeInTheDocument();
    const rows = within(screen.getByRole('list', { name: 'Audits not coached yet' })).getAllByRole('listitem');
    expect(within(rows[0]).getByText('Asha Rao · Critical fail')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Ravi Kumar · 72 / 100')).toBeInTheDocument();
    expect(screen.getByText('Not coached yet')).toBeInTheDocument();
    expect(screen.getByText('Last coached 3 days ago')).toBeInTheDocument();

    await userEvent.click(within(rows[0]).getByRole('button', { name: 'Write coaching note for Asha Rao, CL-00001' }));
    await userEvent.type(screen.getByLabelText('What you agreed with Asha'), 'Say the recording line first');
    await userEvent.click(screen.getByRole('button', { name: 'Save note' }));
    await waitFor(() => expect(api.calls('POST /team-lead/agents/ca-1/notes')[0]?.body).toEqual({ text: 'Say the recording line first', callQualityScoreId: 'au-1' }));
    expect(await screen.findByText('Coaching note saved')).toBeInTheDocument();
  });
});
