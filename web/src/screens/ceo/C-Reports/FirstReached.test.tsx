import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CeoReports from '.';

/** B09 (27 Dec 2026): "How they first reached us (measured)" beside "What they told the agent". */
const NOW = new Date('2026-11-16T05:00:00Z');
const reports = {
  kpis: { netPaise: 46800000, changePercent: 18, averageFeePaise: 800000, revenuePerAgentPaise: 4250000, fillRatePercent: 69, averageDaysToFill: 9, refundsPercentOfRevenue: 2.5 },
  totals: { grossPaise: 0, refundsPaidPaise: 0, placementCount: 0 },
  monthly: [{ month: '2026-11', netPaise: 46800000 }],
  funnel: { registered: 1, paid: 1, offered: 1, accepted: 1, joined: 1, paidPercent: 78, offeredPercent: 30, acceptedPercent: 54, joinedPercent: 77, stillWorkingDay60Percent: 88 },
  sources: [{ source: 'social_media', registered: 209, paid: 12, placed: 1, revenuePaise: 0 }],
  bestAreas: [],
  tradesToRecruit: [],
  cohort: { month: '2026-09', size: 10, placedWithinGuaranteePercent: 34, refundedPercent: 6, deactivatedPercent: 19, stillLookingPercent: 41 },
};
const reach = (name: string, contacted: number, registered: number, paid: number) => ({ reach: name, contacted, registered, paid });
const split = {
  contacted: 100,
  byChannel: { whatsapp: 60, call: 20, both: 15, pickedUpOnly: 5 },
  novelty: { new: 90, cameBefore: 10 },
  state: { answered: 40, waiting: 60 },
  firstReached: [reach('meta_ad', 30, 10, 3), reach('whatsapp', 40, 12, 2), reach('missed_call', 20, 4, 1), reach('picked_up_call', 5, 2, 0), reach('customer_app', 3, 3, 1), reach('field_visit', 2, 2, 0), reach('referral_link', 0, 0, 0)],
};
const routes = {
  'GET /login-codes/pending': [],
  'GET /review-flags': [],
  'GET /refunds/due': [],
  'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() },
  'GET /weekly-reports': [],
  'GET /ceo/reports': reports,
  'GET /growth/money-under-guarantee': { range: null },
  'GET /finance/reports': { profit: { profitPaise: 0, costPerPlacementPaise: null } },
  'GET /ceo/scoreboard': { date: '2026-11-01', from: '2026-11-01', to: '2026-11-16', leads: 100, contactSplit: split },
};

describe('Reports: how people first reached us', () => {
  it('shows the measured table first and the agent’s answer as a second table, with the grey line', async () => {
    mockApi(routes);
    signInAs('ceo');
    renderScreen(<CeoReports />, { portal: 'ceo', path: '/ceo/reports', route: '/ceo/reports', now: NOW });
    const table = await screen.findByTestId('first-reached');
    expect(screen.getByRole('heading', { name: 'How they first reached us (measured)' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'What they told the agent' })).toBeInTheDocument();
    const names = within(table).getAllByRole('row').slice(1, 8).map((r) => r.querySelector('td')?.textContent);
    expect(names).toEqual(['Meta ad click on WhatsApp', 'WhatsApp, no ad', 'Missed call', 'Call we picked up', 'Laboura app', 'Field visit', 'Referral link']);
    expect(screen.getByText(/Different phone numbers that wrote or rang in this period/)).toHaveAttribute('data-counts');
  });

  it('the contacted column adds up to the total, and every number opens its list for the same days', async () => {
    mockApi(routes);
    signInAs('ceo');
    renderScreen(<CeoReports />, { portal: 'ceo', path: '/ceo/reports', route: '/ceo/reports', now: NOW });
    const table = await screen.findByTestId('first-reached');
    const rows = [...table.querySelectorAll('tbody tr[data-reach]')];
    expect(rows.reduce((n, r) => n + Number(r.querySelectorAll('td')[1].textContent), 0)).toBe(100);
    const total = within(screen.getByTestId('first-reached-total'));
    expect(total.getAllByRole('link').map((a) => a.textContent)).toEqual(['100', '33', '7']);
    const ad = rows[0].querySelectorAll('a');
    expect([...ad].map((a) => a.getAttribute('href'))).toEqual([
      '/ceo/contacted?from=2026-11-01&to=2026-11-16&reach=meta_ad',
      '/ceo/contacted?from=2026-11-01&to=2026-11-16&reach=meta_ad&step=registered',
      '/ceo/contacted?from=2026-11-01&to=2026-11-16&reach=meta_ad&step=paid',
    ]);
    expect(total.getAllByRole('link')[0]).toHaveAttribute('href', '/ceo/contacted?from=2026-11-01&to=2026-11-16');
  });

  it('an older server without the split: the agent’s answer table still shows', async () => {
    mockApi({ ...routes, 'GET /ceo/scoreboard': { date: '2026-11-01', leads: 100 } });
    signInAs('ceo');
    renderScreen(<CeoReports />, { portal: 'ceo', path: '/ceo/reports', route: '/ceo/reports', now: NOW });
    expect(await screen.findByRole('heading', { name: 'What they told the agent' })).toBeInTheDocument();
    expect(screen.queryByTestId('first-reached')).toBeNull();
  });
});
