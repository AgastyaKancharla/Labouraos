import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { attendanceEn } from '../../../attendance/i18n';
import { STAGES } from '../../../callcenter/MissedSummaryStrip';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CeoReports from '.';

/** Plain words part 2 (27 Dec 2026): the Reports top bar, and the dictionary words that replaced the old ones. */
const NOW = new Date('2026-11-16T05:00:00Z');
const common = {
  'GET /login-codes/pending': [],
  'GET /review-flags': [],
  'GET /refunds/due': [],
  'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() },
};
const kept = [
  { week: '2026-11-09', end: '2026-11-15', label: '9–15 Nov', sentAt: '2026-11-16T03:30:00.000Z' },
  { week: '2026-11-02', end: '2026-11-08', label: '2–8 Nov', sentAt: '2026-11-09T03:30:00.000Z' },
];
const reports = {
  kpis: { netPaise: 46800000, changePercent: 18, averageFeePaise: 800000, revenuePerAgentPaise: 4250000, fillRatePercent: 69, averageDaysToFill: 9, refundsPercentOfRevenue: 2.5 },
  totals: { grossPaise: 0, refundsPaidPaise: 0, placementCount: 0 },
  monthly: [{ month: '2026-11', netPaise: 46800000 }],
  funnel: { registered: 1, paid: 1, offered: 1, accepted: 1, joined: 1, paidPercent: 78, offeredPercent: 30, acceptedPercent: 54, joinedPercent: 77, stillWorkingDay60Percent: 88 },
  sources: [],
  bestAreas: [],
  tradesToRecruit: [],
  cohort: { month: '2026-09', size: 10, placedWithinGuaranteePercent: 34, refundedPercent: 6, deactivatedPercent: 19, stillLookingPercent: 41 },
};
const routes = { ...common, 'GET /weekly-reports': kept, 'GET /ceo/reports': reports, 'GET /growth/money-under-guarantee': { range: null }, 'GET /finance/reports': { profit: { profitPaise: 0, costPerPlacementPaise: null } } };

describe('Reports top bar', () => {
  it('has one Download menu (PDF, Excel, government export) and no loose download buttons', async () => {
    mockApi(routes);
    signInAs('ceo');
    renderScreen(<CeoReports />, { portal: 'ceo', path: '/ceo/reports', route: '/ceo/reports', now: NOW });
    const menu = await screen.findByRole('button', { name: 'Download · Reports' });
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Download Excel' })).toBeNull();
    await userEvent.click(menu);
    const items = within(screen.getByRole('menu', { name: 'Download · Reports' })).getAllByRole('menuitem');
    expect(items.map((i) => i.textContent)).toEqual(['PDF', 'Excel', 'Government placement export']);
  });

  it('shows "Saved weekly reports (2)" as a small link, lists the kept weeks, and opens one', async () => {
    const api = mockApi({
      ...routes,
      'GET /weekly-reports/2026-11-09': { week: '2026-11-09', end: '2026-11-15', label: '9–15 Nov', sentAt: '2026-11-16T03:30:00.000Z', content: { week: { start: '2026-11-09', end: '2026-11-15', label: '9–15 Nov' }, rows: [], lastWeek: { from: '', to: '' }, teams: [], reports, guarantee: null } },
    });
    signInAs('ceo');
    renderScreen(<CeoReports />, { portal: 'ceo', path: '/ceo/reports', route: '/ceo/reports', now: NOW });
    const link = await screen.findByRole('button', { name: 'Saved weekly reports (2) · Reports' });
    expect(link).toHaveClass('lb-menu__button--link');
    // The old full-width row (a select and a sentence under the tabs) is gone from the page itself.
    expect(screen.queryByLabelText('Saved weekly reports')).toBeNull();
    await userEvent.click(link);
    const menu = screen.getByRole('menu', { name: 'Saved weekly reports (2) · Reports' });
    expect(within(menu).getByText("Every Monday 9 AM last week's numbers are saved as they stood")).toBeInTheDocument();
    expect(within(menu).getAllByRole('menuitem').map((i) => i.textContent)).toEqual(['Live numbers', expect.stringContaining('9–15 Nov · sent'), expect.stringContaining('2–8 Nov · sent')]);
    await userEvent.click(within(menu).getByRole('menuitem', { name: /9–15 Nov/ }));
    expect(await screen.findByRole('button', { name: 'Back to live numbers' })).toBeInTheDocument();
    await waitFor(() => expect(api.calls('GET /weekly-reports/2026-11-09')).toHaveLength(1));
  });

  it('says "Saved weekly reports (0)" when nothing is kept yet', async () => {
    mockApi({ ...routes, 'GET /weekly-reports': [] });
    signInAs('ceo');
    renderScreen(<CeoReports />, { portal: 'ceo', path: '/ceo/reports', route: '/ceo/reports', now: NOW });
    expect(await screen.findByRole('button', { name: 'Saved weekly reports (0) · Reports' })).toBeInTheDocument();
  });
});

describe('Agent-side attendance words (hours worked, not production)', () => {
  const asked: [string, string][] = [
    ['att.banner.production', 'Counts as hours worked'],
    ['att.banner.notProduction', 'Doesn’t count as hours worked'],
    ['att.tile.production', 'Hours worked'],
    ['att.ended.production', 'Hours worked (incl. {meetings} meetings)'],
    ['att.mine.production', 'Hours worked this month'],
    ['att.mine.col.production', 'Hours worked'],
    ['att.mine.col.countsAs', 'Day counted as'],
  ];
  it.each(asked)('%s reads "%s"', (key, words) => {
    expect((attendanceEn as Record<string, string>)[key]).toBe(words);
  });
  it('no sentence the agent reads still says "production"', () => {
    const left = Object.entries(attendanceEn).filter(([, v]) => /production/i.test(v.replace(/\{[a-z]+\}/gi, '')));
    expect(left).toEqual([]);
  });
});

describe('Missed calls board stage words', () => {
  it('calls the nobody-has-answered-yet stage "Waiting for us"', () => {
    const labels = STAGES.map((s) => s.label);
    expect(labels).toContain('Waiting for us');
    expect(labels.join(' ')).not.toMatch(/touched/i);
  });
});
