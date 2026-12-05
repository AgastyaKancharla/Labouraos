import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import CommandCenter from './index';

const NOW = new Date('2026-11-11T13:00:00Z'); // Wednesday 11 Nov, 18:30 IST

const near = (count: number, atStakePaise: number) => ({ count, atStakePaise, buckets: { '0-5': count, '6-10': 0, '11-15': 0 } });

function ccRoutes(overrides: Record<string, unknown> = {}) {
  return {
    'GET /ceo/command-center/money': {
      activationPaise: 99800,
      activationCount: 2,
      placementFeePaise: 800000,
      placementCount: 1,
      gstPaise: 144000,
      grossPaise: 899800,
      refundsPaidPaise: 49900,
      netPaise: 849900,
      receivedInclGstPaise: 1043800,
      changePercent: 18,
      refundExposure: { owedNowPaise: 849900, owedNowCount: 2, atRiskPaise: 249500, totalPaise: 1099400 },
      payouts: { duePaise: 40000, dueCount: 2, referralDueCount: 1, rewardDueCount: 1, failedCount: 1 },
    },
    'GET /ceo/command-center/pipeline': {
      jobSeekers: { registered: 412, stuckBeforePaying: 92, paid: 320, paidPercent: 78, offered: 96, accepted: 52, declined: 44, acceptedPercent: 54, joined: 40, joinedPercent: 77, closeToRefund: near(23, 1147700) },
      businesses: { fieldVisits: 88, signedUp: 58, vacanciesAdded: 40, openingsAdded: 58, filled: 40, fillPercent: 69, droppedOut: 5, replacingNow: 4, closeToRefund: near(4, 3776000) },
      windowDays: 15,
    },
    'GET /ceo/command-center/verticals': {
      jobSeekers: { activeInPool: 128, nearRefund: 5, atTwoHits: 3, waitingOnKyc: 14 },
      referrals: { partners: 22, individual: 15, business: 7, referredJoined: 9, payoutsDueCount: 6, payoutsDuePaise: 120000 },
      businesses: { active: 54, signedInRange: 3, geofenceFlagged: 1, topArea: 'Koramangala' },
      vacancies: { open: 12, positions: 20, over15Days: 3, replacements: 2, averageDaysToFill: 9 },
      placements: { working: 37, replacing: 4, paused: 1, cleared: 18 },
      payments: { receivedInclGstPaise: 53700000, failed: 2, processing: 3, settled: 360 },
      refunds: { waiting: 4, waitingPaise: 1987800, businessCount: 2, businessPaise: 1888000, jobSeekerCount: 2, jobSeekerPaise: 99800, oldestDays: 2 },
      callCenter: { callsToday: 63, connectPercent: 38, missedToReturn: 5 },
      fieldOps: { visitsToday: 14, vacanciesThisWeek: 9, geofenceToday: 1, agentsInField: 3 },
      team: { accounts: 11, twoFactorOnAllManagement: true, invitesPending: 2, signedInNow: 7 },
    },
    'GET /ceo/command-center/insights': {
      revenueByWeek: [
        { week: '2026-10-01', netPaise: 9200000 },
        { week: '2026-11-05', netPaise: 12600000 },
      ],
      joinedByWeek: [
        { week: '2026-10-01', count: 6 },
        { week: '2026-11-05', count: 12 },
      ],
      supplyDemand: [{ trade: 'Cook', pool: 9, open: 6 }],
      shortTrades: ['Cook'],
      team: { callAgents: [{ id: 'c1', name: 'Deepa Nair', calls: 22, connects: 9, connectPercent: 41 }], fieldAgents: [{ id: 'f1', name: 'Kiran Kumar', vacancies: 4, topArea: 'Koramangala' }] },
      openVacanciesByArea: [{ name: 'Koramangala', count: 4 }],
      openVacanciesTotal: 12,
      activity: [{ id: 'a1', at: '2026-11-11T12:58:00Z', actor: 'Priya Sharma', action: 'refund_approved', entityType: 'payment', entityCode: 'PL-00052' }],
      pricing: { activationFeePaise: 49900, guaranteeDays: 30, placementFeePercent: 50, gstPercent: 18, replacementWindowDays: 60, replacementSearchDays: 15, referralPayoutPaise: 20000, effectiveFrom: '2026-10-20T00:00:00Z' },
    },
    'GET /growth/money-under-guarantee': {
      range: {
        from: '2026-11-01',
        to: '2026-11-11',
        total: { receivedPaise: 1043800, couldGoBackPaise: 600000, safelyEarnedPaise: 443800, refundedPaise: 0 },
        activation: { receivedPaise: 99800, couldGoBackPaise: 99800, safelyEarnedPaise: 0, refundedPaise: 0 },
        placementFee: { receivedPaise: 944000, couldGoBackPaise: 500200, safelyEarnedPaise: 443800, refundedPaise: 0 },
      },
      asOfNow: { total: { receivedPaise: 0, couldGoBackPaise: 0, safelyEarnedPaise: 0, refundedPaise: 0 } },
    },
    'GET /growth/days-to-first-interview/summary': { minDays: 10, waitingCount: 7, waitingAnyDays: 30, oldestDays: 14 },
    'GET /system/status/details': { status: 'healthy', idCheck: { status: 'up' }, components: [{ name: 'PostgreSQL Database', status: 'healthy' }] },
    'GET /login-codes/pending': [],
    'GET /review-flags': [],
    'GET /refunds/due': [],
    ...overrides,
  };
}

function renderCC() {
  signInAs('ceo');
  return renderScreen(<CommandCenter />, { portal: 'ceo', path: '/ceo', now: NOW });
}

describe('CEO Command Center (Main.dc.html)', () => {
  it('greets the CEO and shows the money row computed by the server for the month', async () => {
    const api = mockApi(ccRoutes());
    renderCC();
    expect(screen.getByRole('heading', { level: 1, name: 'Good evening, Agastya' })).toBeInTheDocument();
    expect(screen.getByText('Money · November')).toBeInTheDocument();
    expect(await screen.findByTestId('cc-net')).toHaveTextContent('₹8,499');
    expect(screen.getByText('Gross ₹8,998 − refunds paid ₹499 · excludes GST')).toBeInTheDocument();
    expect(screen.getByText(/↑ 18% vs the period before/)).toBeInTheDocument();
    expect(screen.getByTestId('cc-exposure')).toHaveTextContent('₹10,994');
    expect(screen.getByTestId('cc-payouts')).toHaveTextContent('₹400');
    expect(screen.getByText('1 failed')).toBeInTheDocument();
    expect(screen.getByTestId('cc-gst')).toHaveTextContent('₹1,440');
    expect(await screen.findByTestId('cc-under-guarantee')).toHaveTextContent('₹6,000');
    expect(await screen.findByTestId('cc-first-interview')).toHaveTextContent('7 paid job seekers with no interview 10+ days after paying');

    // One summary request for the selected range; no list is downloaded to add up in the browser.
    const q = api.calls('GET /ceo/command-center/money')[0].query;
    expect(q.get('fromDate')).toBe('2026-10-31T18:30:00.000Z');
    expect(q.get('toDate')).toBe('2026-11-11T18:29:59.999Z');
    expect(api.calls('GET /payments')).toHaveLength(0);
    expect(api.calls('GET /growth/money-under-guarantee')[0].query.get('from')).toBe('2026-11-01');
  });

  it('shows the pipeline, verticals, charts and health, every number linking to its list', async () => {
    mockApi(ccRoutes());
    renderCC();
    expect(await screen.findByRole('link', { name: /Registered in November\s*412/ }, { timeout: 5000 })).toHaveAttribute('href', '/ceo/job-seekers');
    expect(screen.getByRole('link', { name: /Joined\s*40/ })).toHaveAttribute('href', '/ceo/placements');
    const near = screen.getAllByRole('link', { name: /Close to a refund · next 15 days/ });
    expect(near[0]).toHaveAttribute('href', '/ceo/job-seekers/near-refund');
    expect(near[0]).toHaveTextContent('₹11,477 at stake');
    expect(await screen.findByRole('link', { name: /Job Seekers.*128.*active in pool/s })).toHaveAttribute('href', '/ceo/job-seekers');
    expect(screen.getByRole('link', { name: /Refund Approvals.*waiting/s })).toHaveAttribute('href', '/ceo/refunds');
    expect(await screen.findByText('Priya Sharma approved refund')).toBeInTheDocument();
    expect(screen.getByText(/Short on cook/)).toBeInTheDocument();
    expect(screen.getByText('All running')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Net revenue/ })).toHaveAttribute('href', '/ceo/reports');
    expect(screen.getByRole('link', { name: /Payouts due/ })).toHaveAttribute('href', '/ceo/payments/out');
  });

  it('CEO check 5 Dec: one cohort in the pipeline, "1 day", labelled top area, readable activity, ₹499 and no-bypass in pricing', async () => {
    const base = ccRoutes();
    const v = base['GET /ceo/command-center/verticals'] as unknown as Record<string, Record<string, unknown>>;
    const ins = base['GET /ceo/command-center/insights'] as Record<string, unknown>;
    const pipe = base['GET /ceo/command-center/pipeline'] as unknown as Record<string, Record<string, unknown>>;
    mockApi(
      ccRoutes({
        'GET /ceo/command-center/pipeline': { ...pipe, jobSeekers: { ...pipe.jobSeekers, registered: 8, paid: 2, paidPercent: 25, offered: 1, offeredPercent: 50, accepted: 1, acceptedPercent: 100, declined: 0 } },
        'GET /ceo/command-center/verticals': {
          ...v,
          businesses: { ...v.businesses, topArea: 'JP Nagar', topAreaSigned: 1 },
          vacancies: { ...v.vacancies, averageDaysToFill: 1 },
        },
        'GET /ceo/command-center/insights': {
          ...ins,
          activity: [{ id: 'a2', at: '2026-11-11T12:58:00Z', actor: null, action: 'job_seeker.hit', entityType: 'job_seeker', entityCode: 'JS-T0004' }],
          pricing: { ...(ins.pricing as Record<string, unknown>), placementFeePercent: 15, gstPercent: 0, firstHireFeePaise: 49900, firstHireRefundDays: 15, noBypassMonths: 12, noBypassPercent: 22.5 },
        },
      }),
    );
    renderCC();
    expect(await screen.findByText(/Job seekers who registered in November · each step counts the same people/)).toBeInTheDocument();
    expect(await screen.findByText('25% of those registered in November')).toBeInTheDocument();
    expect(screen.getByText('50% of those who paid')).toBeInTheDocument();
    expect(await screen.findByText('Avg time to fill: 1 day')).toBeInTheDocument();
    expect(screen.getByText('Top area: JP Nagar · most signed businesses (1)')).toBeInTheDocument();
    expect(await screen.findByText('System recorded a hit on')).toBeInTheDocument();
    expect(screen.getByText(/Business first hire · no guarantee/)).toBeInTheDocument();
    expect(screen.getByText(/No-bypass · of first month's salary, hired within 12 months/)).toBeInTheDocument();
    // Owner 5 Dec 2026: the fee + 50% on top (15% × 1.5).
    expect(screen.getByText('22.5%')).toBeInTheDocument();
  });

  it('CEO check 5 Dec: an approved refund not paid yet is owed now, and the guarantee parts add up to the total', async () => {
    const base = ccRoutes();
    const money = base['GET /ceo/command-center/money'] as Record<string, unknown>;
    const g = base['GET /growth/money-under-guarantee'] as { range: Record<string, unknown> };
    mockApi(
      ccRoutes({
        'GET /ceo/command-center/money': { ...money, refundExposure: { owedNowPaise: 49900, owedNowCount: 1, approvedToPayPaise: 49900, approvedToPayCount: 1, atRiskPaise: 0, totalPaise: 49900 } },
        'GET /growth/money-under-guarantee': { ...g, range: { ...g.range, total: { receivedPaise: 2094300, couldGoBackPaise: 1894700, safelyEarnedPaise: 149700, refundedPaise: 49900 } } },
      }),
    );
    renderCC();
    expect(await screen.findByTestId('cc-approved-to-pay')).toHaveTextContent('incl. ₹499 approved, waiting for Finance to pay');
    expect(await screen.findByTestId('cc-guarantee-refunded')).toHaveTextContent('₹499 refunded or refund approved');
  });

  it('shows paid no-bypass charges in the net revenue breakdown when there are any', async () => {
    const money = ccRoutes()['GET /ceo/command-center/money'] as Record<string, unknown>;
    mockApi(ccRoutes({ 'GET /ceo/command-center/money': { ...money, bypassChargePaise: 900000, bypassChargeCount: 1, grossPaise: 1799800, netPaise: 1749900 } }));
    renderCC();
    expect(await screen.findByTestId('cc-net')).toHaveTextContent('₹17,499');
    expect(screen.getByText('No-bypass charges ₹9,000 · 1')).toBeInTheDocument();
  });

  it('leaves the no-bypass line out when there are none', async () => {
    mockApi(ccRoutes());
    renderCC();
    await screen.findByTestId('cc-net');
    expect(screen.queryByText(/No-bypass charges/)).not.toBeInTheDocument();
  });

  it('shows no notifications card on the page (they live only in the bell, decided 16 Nov)', async () => {
    mockApi(ccRoutes());
    renderCC();
    expect(await screen.findByTestId('cc-net')).toBeInTheDocument();
    expect(screen.queryByTestId('home-notifications')).toBeNull();
    expect(screen.queryByText('See all notifications →')).toBeNull();
  });

  it('shows skeletons while loading', () => {
    mockApi(ccRoutes({ 'GET /ceo/command-center/money': () => new Promise(() => {}) }));
    renderCC();
    expect(screen.getByRole('link', { name: /Net revenue/ })).toHaveAttribute('aria-busy', 'true');
  });

  it('shows an error with the reference and retries with Refresh', async () => {
    let fail = true;
    const money = ccRoutes()['GET /ceo/command-center/money'];
    mockApi(ccRoutes({ 'GET /ceo/command-center/money': () => (fail ? apiError(500, 'Internal server error', 'req-77') : money) }));
    renderCC();
    expect(await screen.findByText('Reference: req-77')).toBeInTheDocument();
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    await waitFor(() => expect(screen.getByTestId('cc-exposure')).toHaveTextContent('₹10,994'));
  });

  it('asks the server again when the period changes', async () => {
    const api = mockApi(ccRoutes());
    renderCC();
    await screen.findByTestId('cc-net');
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    expect(screen.getByText('Money · Today')).toBeInTheDocument();
    await waitFor(() => expect(api.calls('GET /ceo/command-center/money').length).toBeGreaterThan(1));
    const last = api.calls('GET /ceo/command-center/money').at(-1)!.query;
    expect(last.get('fromDate')).toBe('2026-11-10T18:30:00.000Z');
  });
});
