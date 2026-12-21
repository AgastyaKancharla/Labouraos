import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrPerformance from './index';
import HrProbation from '../HR-Probation';

const card = { person: { id: 'p1', code: 'CA-1', name: 'Deepa Nair', role: 'call_agent' }, year: 2026, month: 12, attendance: { full: 10, half: 1, absent: 2, leave: 1, lateDays: 3, lateMinutes: 40 }, quality: { audits: 4, average: 82.5, criticalFails: 0 }, targetsSet: null,
  callScorecard: {
    staffId: 'p1', period: 'probation_w1', periodLabel: 'Week 1 · 2026-12-21 to 2026-12-26', fromYmd: '2026-12-21', toYmd: '2026-12-26', probation: { day: 1, of: 24, joinedOn: '2026-12-16', startsOn: '2026-12-21', endsOn: '2027-01-16' },
    points: 18, pointsTarget: 80, pointsPercent: 23, rag: 'red', standing: 'behind', withTarget: 10, onTarget: 3, behind: 7,
    metrics: [{ key: 'chatsIn5', n: 7, label: 'Chats answered in 5 minutes', unit: 'percent', value: 75, target: { min: 70, max: 70 }, rag: 'green', standing: 'on_target' }],
  } };

describe('HR performance screens', () => {
  it('shows the month card and sends a probation review with its decision', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/performance/people/p1/scorecard': card,
      'GET /hr/performance/people/p1/reviews': { rows: [] },
      'GET /hr/performance/people/p1/pips': { rows: [] },
      'POST /hr/performance/people/p1/reviews': { id: 'r1' },
    });
    renderScreen(<HrPerformance />, { portal: 'hr', path: '/hr/performance/p1', route: '/hr/performance/:id' });
    expect(await screen.findByText(/Call quality: average 82.5 over 4 audits/)).toBeInTheDocument();
    expect(screen.queryByText(/₹|salary/i)).toBeNull();
    // Owner, 21 Dec 2026: a call agent's card shows his scorecard target, never "No targets set for this month".
    expect(screen.getByText('Call agent scorecard · Week 1 · 2026-12-21 to 2026-12-26')).toBeInTheDocument();
    expect(screen.getByText('18 of 80')).toBeInTheDocument();
    expect(screen.getByText('Chats answered in 5 minutes: 75% (target 70%, on target)')).toBeInTheDocument();
    expect(screen.queryByText('No targets set for this month')).toBeNull();
    await userEvent.selectOptions(screen.getByLabelText('Kind'), 'probation');
    await userEvent.selectOptions(screen.getByLabelText('Quality of work (1 to 5)'), '4');
    await userEvent.click(screen.getByRole('button', { name: 'Save review' }));
    const sent = api.calls('POST /hr/performance/people/p1/reviews')[0]?.body as Record<string, unknown>;
    expect(sent).toMatchObject({ kind: 'probation', decision: 'confirm', ratings: { work_quality: 4 } });
  });

  it('flags probation that is due soon or late', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/performance/probation': {
        reminderDays: 14,
        rows: [
          { staffId: 'a', code: 'CA-1', name: 'Asha', role: 'call_agent', teamLeadName: 'Ravi', probationEndsOn: '2026-12-20', daysLeft: 10, reminderDue: true, overdue: false, reviewDone: false, lastDecision: null },
          { staffId: 'b', code: 'CA-2', name: 'Bala', role: 'call_agent', teamLeadName: null, probationEndsOn: '2026-12-05', daysLeft: -5, reminderDue: true, overdue: true, reviewDone: true, lastDecision: 'extend' },
        ],
      },
    });
    renderScreen(<HrProbation />, { portal: 'hr', path: '/hr/probation' });
    expect(await screen.findByText('10 days')).toBeInTheDocument();
    expect(screen.getByText('5 days late')).toBeInTheDocument();
    expect(screen.getByText('Done: Extend')).toBeInTheDocument();
  });
});
