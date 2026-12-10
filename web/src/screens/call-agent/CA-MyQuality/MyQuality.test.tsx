import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { auditRow, list, summary } from '../_quality/fixtures';
import MyQuality from './index';

const path = { portal: 'call-agent' as const, path: '/call-agent/quality' };
const bell = { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: '2026-12-09T06:00:00.000Z' };

describe('My quality (call agent, audit feedback 9 Dec 2026)', () => {
  it('shows this week and this month with an average per kind of review, the last 8 weeks and what to work on', async () => {
    mockApi({ 'GET /me/quality': list(), 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<MyQuality />, path);
    const week = await screen.findByTestId('period-This week');
    expect(within(week).getByText('84')).toBeInTheDocument();
    expect(within(week).getByText(/3 reviews/)).toBeInTheDocument();
    expect(within(week).getByText(/1 FAIL/)).toBeInTheDocument();
    const types = within(week).getAllByTestId('period-type');
    expect(types.map((r) => r.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Team Lead audit'), expect.stringContaining('Manager spot check')]));
    expect(within(screen.getByTestId('period-This month')).getByText('81')).toBeInTheDocument();
    expect(within(screen.getByTestId('last-weeks')).getAllByRole('listitem')).toHaveLength(8);
    const missed = screen.getByTestId('most-missed');
    expect(within(missed).getByText('A1')).toBeInTheDocument();
    expect(within(missed).getByText('missed in 3 of 5 calls')).toBeInTheDocument();
  });

  it('puts last week and last month at the top, in the same words as the Monday bell, and says so when there were none', async () => {
    mockApi({
      'GET /me/quality': list([auditRow()], { summary: summary({ lastMonth: { ...summary().lastMonth, count: 0, average: null, criticalFails: 0, text: 'Last month: 0 reviews, average — (pass 80). 0 fails.' } }) }),
      'GET /notifications/bell': bell,
    });
    signInAs('call_agent');
    renderScreen(<MyQuality />, path);
    const block = await screen.findByTestId('last-summary');
    expect(within(block).getByText('Last week: 3 reviews, average 82 (pass 80). Most missed: B3 (Said the call notice). 0 fails.')).toBeInTheDocument();
    expect(within(block).getByText('Last month: no reviews of your calls.')).toBeInTheDocument();
  });

  it('lists his reviews: who reviewed, score or FAIL, status, new messages, and what needs "I have read this"; a row opens the review', async () => {
    mockApi({
      'GET /me/quality': list([
        auditRow({ id: 'a1' }),
        auditRow({ id: 'a2', score: 0, criticalFail: true, band: 'fail', status: 'new', needsAcknowledge: true, unreadMessages: 2, auditLabel: 'Manager spot check', by: { name: 'Anil', role: 'manager' }, callCode: 'CR-00042' }),
        auditRow({ id: 'a3', status: 'under_review', unreadMessages: 1, isRecheck: true }),
      ]),
      'GET /notifications/bell': bell,
    });
    signInAs('call_agent');
    renderScreen(<MyQuality />, path);
    const fail = await screen.findByTestId('audit-row-a2');
    expect(within(fail).getByText('FAIL')).toBeInTheDocument();
    expect(within(fail).getByText('New')).toBeInTheDocument();
    expect(within(fail).getByText('2 new messages')).toBeInTheDocument();
    expect(within(fail).getByTestId('needs-read')).toHaveTextContent('I have read this');
    expect(within(fail).getByText(/Manager spot check · Anil/)).toBeInTheDocument();
    expect(fail).toHaveAttribute('href', '/call-agent/quality/a2');
    const ok = screen.getByTestId('audit-row-a1');
    expect(within(ok).getByText('88')).toBeInTheDocument();
    expect(within(ok).getByText('Read')).toBeInTheDocument();
    expect(within(ok).queryByTestId('row-unread')).toBeNull();
    const checking = screen.getByTestId('audit-row-a3');
    expect(within(checking).getByText('Under review')).toBeInTheDocument();
    expect(within(checking).getByText('1 new message')).toBeInTheDocument();
    expect(within(checking).getByText(/Re-check/)).toBeInTheDocument();
  });

  it('asks the server for one month when he picks it, and says so when the month is empty', async () => {
    const api = mockApi({
      'GET /me/quality': ({ url }: { url: URL }) => (url.searchParams.get('month') === '2026-11' ? list([], { total: 0 }) : list()),
      'GET /notifications/bell': bell,
    });
    signInAs('call_agent');
    renderScreen(<MyQuality />, path);
    await screen.findByTestId('audit-row-a1');
    await userEvent.type(screen.getByLabelText('Month'), '2026-11');
    expect(await screen.findByText('No reviews in this month.')).toBeInTheDocument();
    expect(api.calls('GET /me/quality').some((c) => c.query.get('month') === '2026-11')).toBe(true);
  });

  it('says what happens when there is nothing yet, and shows no one else\'s data', async () => {
    mockApi({ 'GET /me/quality': list([], { total: 0, summary: summary({ week: { from: '2026-12-07', average: null, count: 0, criticalFails: 0, passMark: 80, byType: [] }, mostMissed: [] }) }), 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<MyQuality />, path);
    expect(await screen.findByText(/No reviews of your calls yet/)).toBeInTheDocument();
    expect(screen.queryByText(/ranking|team average|leaderboard/i)).toBeNull();
  });

  it('shows the server\'s refusal instead of an empty page', async () => {
    mockApi({ 'GET /me/quality': { status: 403, body: { statusCode: 403, message: 'Not for this role' } }, 'GET /notifications/bell': bell });
    signInAs('call_agent');
    renderScreen(<MyQuality />, path);
    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
  });

  it('works in the Team Lead portal for the audits of his own calls: rows open his own /my-quality page', async () => {
    mockApi({ 'GET /me/quality': list([auditRow({ id: 'a7', auditLabel: 'Manager spot check', by: { name: 'Anil', role: 'manager' } })]), 'GET /notifications/bell': bell });
    signInAs('team_lead');
    renderScreen(<MyQuality />, { portal: 'team-lead', path: '/team-lead/my-quality' });
    const row = await screen.findByTestId('audit-row-a7');
    expect(row).toHaveAttribute('href', '/team-lead/my-quality/a7');
    expect(within(row).getByText(/Manager spot check · Anil/)).toBeInTheDocument();
  });
});
