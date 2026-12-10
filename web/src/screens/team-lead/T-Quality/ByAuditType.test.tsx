import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { CallQualityConsole } from './index';
import { ByAuditType, byTypeRows } from './ByAuditType';

const avg = (n: number, a: number | null) => ({ n, avg: a });
const answer = {
  range: { from: '2026-12-07', to: '2026-12-13' },
  teams: [
    {
      teamLead: { id: 'tl1', name: 'Ravi Shankar', teamLead: avg(0, null), auditor: avg(0, null), manager: avg(1, 40), overall: avg(1, 40) },
      agents: [{ staff: { id: 'a1', name: 'Deepa Nair', role: 'call_agent' }, teamLead: avg(2, 70), auditor: avg(2, 45), manager: avg(2, 60), overall: avg(6, 58) }],
      team: { teamLead: avg(2, 70), auditor: avg(2, 45), manager: avg(2, 60), overall: avg(6, 58) },
    },
  ],
};

describe('By audit type', () => {
  it('flattens a team into the Team Lead, his agents and a total row', () => {
    expect(byTypeRows(answer).map((r) => [r.kind, r.name])).toEqual([
      ['lead', 'Ravi Shankar (Team Lead)'],
      ['agent', 'Deepa Nair · Ravi Shankar'],
      ['team', "Ravi Shankar's team, total"],
    ]);
  });

  it('shows the averages with the number of audits, and a dash where there are none', async () => {
    const api = mockApi({ 'GET /manager/quality/by-type': answer });
    signInAs('manager');
    renderScreen(<ByAuditType url="/manager/quality/by-type" from="2026-12-07" to="2026-12-13" />, { portal: 'manager', path: '/manager/quality' });
    const name = await screen.findByText('Deepa Nair · Ravi Shankar');
    const table = screen.getByRole('table', { name: 'Scores by audit type' });
    const row = name.closest('tr') as HTMLElement;
    expect(within(row).getByText('70 (2)')).toBeInTheDocument();
    expect(within(row).getByText('45 (2)')).toBeInTheDocument();
    expect(within(row).getByText('58 (6)')).toBeInTheDocument();
    const lead = within(table).getByText('Ravi Shankar (Team Lead)').closest('tr') as HTMLElement;
    expect(within(lead).getAllByText('—').length).toBeGreaterThanOrEqual(2);
    expect(api.calls('GET /manager/quality/by-type')[0].query.get('from')).toBe('2026-12-07');
  });

  it('is a tab for the Manager only, not for the Team Lead', async () => {
    mockApi({
      'GET /manager/quality': {
        form: { version: 2, passMark: 80, weeklyTarget: 3, groups: [], questions: [], criticalItems: [], coachingActions: ['none'] }, range: { from: '2026-12-07', to: '2026-12-09' },
        summary: { auditsLeft: 0, auditsTarget: 0, auditsDone: 0, auditsByMe: 0, perAgentTarget: 3, agents: 0, calls: 0, in: 0, out: 0, audited: 0, teamScore: null, criticalFails: 0 },
        agents: [], criticalFailList: [],
      },
      'GET /manager/quality/by-type': answer,
      'GET /quality/reviews': { status: 'open', counts: { open: 0, with_manager: 0, decided: 0, closed: 0 }, rows: [] },
      'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: '2026-12-09T06:00:00.000Z' },
    });
    signInAs('manager');
    renderScreen(<CallQualityConsole base="/manager" title="Call quality" subtitle="" flagGoesTo="the CEO" />, { portal: 'manager', path: '/manager/quality' });
    await userEvent.click(await screen.findByRole('tab', { name: 'By audit type' }));
    expect(await screen.findByTestId('by-audit-type')).toBeInTheDocument();
  });
});
