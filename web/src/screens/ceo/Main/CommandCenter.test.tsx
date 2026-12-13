import { screen, waitFor, within } from '@testing-library/react';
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
    expect(await screen.findByTestId('cc-guarantee-refunded')).toHaveTextContent('₹499 of the payments received are marked refunded or refund approved');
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

// C-1: the "Today" block on top of the Command Center.
const hrRow = (key: string, tone: 'late' | 'due' | 'info', count: number, detail: number | null = null) => ({ key, tone, count, detail, people: [] });
function hrToday(overrides: Record<string, unknown> = {}) {
  return {
    asOf: '2026-11-11',
    rows: [hrRow('confirmed_pay_waiting', 'due', 2), hrRow('wording_drafts', 'info', 3, 1), hrRow('leave_waiting', 'late', 1), hrRow('final_pay_due', 'due', 1), hrRow('papers_missing', 'late', 4)],
    people: { working: 9, joiningSoon: 1, notSignedInYet: 0, onProbation: 2, leftThisMonth: 0 },
    byRole: [{ role: 'call_agent', working: 5, notSignedInYet: 0 }],
    attendance: { signedIn: 8, onLeave: 1, notIn: 2, off: 0 },
    hiring: { openings: 1, openSeats: 2, byStage: { applied: 3 } },
    month: { month: '2026-11', joined: 2, left: 0, attritionPercent: null, absenteeismPercent: null },
    ...overrides,
  };
}
const todayRoutes = (overrides: Record<string, unknown> = {}) =>
  ccRoutes({
    'GET /hr/today': hrToday(),
    'GET /complaints/summary': { open: 3, overdue: 1, toAcknowledge: 1, escalated: 0 },
    'GET /notifications/bell': { openCount: 7, unseenCount: 1, todoCount: 5, infoCount: 2, latest: [], doneToday: [], asOf: '2026-11-11T13:00:00Z' },
    ...overrides,
  });
const hrefOf = (box: HTMLElement, name: RegExp) => within(box).getByRole('link', { name }).getAttribute('href');

describe('CEO Command Center: Today block (C-1)', () => {
  it('lists what is waiting, worst first, each row opening the screen that handles it', async () => {
    mockApi(todayRoutes());
    renderCC();
    const box = await screen.findByTestId('ceo-today');
    await within(box).findByText('1 leave request has waited more than 2 days');
    const rows = within(box).getAllByRole('listitem').map((li) => li.textContent);
    // Red rows come first (refunds, failed payouts, complaints with late ones, late leave), then amber, then grey.
    expect(rows).toEqual([
      '4 refunds are waiting for your decision→',
      '2 payouts failed at the bank→',
      '3 complaints are open, 1 of them late→',
      '1 leave request has waited more than 2 days→',
      '27 people are 0 to 5 days from a refund→',
      '2 people are waiting for you to set their confirmed pay→',
      '1 person who left has final pay due or late→',
      '5 to-dos are waiting in your bell→',
      '3 letters and 1 policy cannot be used until you approve the wording→',
    ]);
    expect(hrefOf(box, /refunds are waiting/)).toBe('/ceo/refunds');
    expect(hrefOf(box, /payouts failed/)).toBe('/ceo/payments/out');
    expect(hrefOf(box, /complaints are open/)).toBe('/ceo/complaints');
    expect(hrefOf(box, /leave request/)).toBe('/ceo/team/leave');
    expect(hrefOf(box, /0 to 5 days from a refund/)).toBe('/ceo/job-seekers/near-refund');
    expect(hrefOf(box, /confirmed pay/)).toBe('/ceo/team/joiners');
    expect(hrefOf(box, /final pay/)).toBe('/ceo/team/settlements');
    expect(hrefOf(box, /to-dos are waiting/)).toBe('/ceo/notifications');
    expect(hrefOf(box, /approve the wording/)).toBe('/ceo/hr-letters');
    // HR rows the CEO does not handle (papers missing) stay on the HR page.
    expect(within(box).queryByText(/papers/i)).toBeNull();
  });

  it('shows staff present, jobs, calls and field numbers as links, using only numbers the server sent', async () => {
    mockApi(todayRoutes());
    renderCC();
    const box = await screen.findByTestId('ceo-today');
    const staff = await within(box).findByRole('link', { name: /Staff today/ });
    expect(staff).toHaveAttribute('href', '/ceo/attendance/live');
    expect(staff).toHaveTextContent('8 signed in');
    expect(staff).toHaveTextContent('1 on leave');
    expect(staff).toHaveTextContent('2 not in yet');
    const jobs = within(box).getByRole('link', { name: /Jobs/ });
    expect(jobs).toHaveAttribute('href', '/ceo/vacancies');
    expect(jobs).toHaveTextContent('12 open · 20 positions');
    expect(jobs).toHaveTextContent('40 filled in November');
    const calls = within(box).getByRole('link', { name: /Calls today/ });
    expect(calls).toHaveAttribute('href', '/ceo/call-center');
    expect(calls).toHaveTextContent('63 calls');
    expect(calls).toHaveTextContent('38% connected');
    expect(calls).toHaveTextContent('5 missed to call back');
    expect(within(box).getByRole('link', { name: /Field today/ })).toHaveAttribute('href', '/ceo/field-ops');
  });

  it('adds only the two new requests (HR today and complaints) and shares the bell with the top bar', async () => {
    const api = mockApi(todayRoutes());
    renderCC();
    await screen.findByTestId('cc-net');
    await within(await screen.findByTestId('ceo-today')).findByRole('link', { name: /Staff today/ });
    expect(api.calls('GET /hr/today')).toHaveLength(1);
    expect(api.calls('GET /complaints/summary')).toHaveLength(1);
    expect(api.calls('GET /notifications/bell')).toHaveLength(1);
    // The seven requests the page always made are still made once each, and no list is downloaded.
    for (const key of ['money', 'pipeline', 'verticals', 'insights']) expect(api.calls(`GET /ceo/command-center/${key}`)).toHaveLength(1);
    expect(api.calls('GET /growth/money-under-guarantee')).toHaveLength(1);
    expect(api.calls('GET /growth/days-to-first-interview/summary')).toHaveLength(1);
    expect(api.calls('GET /system/status/details')).toHaveLength(1);
    expect(api.calls('GET /complaints')).toHaveLength(0);
  });

  it('hides the rows of a request that failed and never breaks the rest of the page', async () => {
    mockApi(todayRoutes({ 'GET /hr/today': apiError(403, 'Forbidden'), 'GET /complaints/summary': apiError(500, 'Internal server error'), 'GET /notifications/bell': apiError(500, 'Internal server error') }));
    renderCC();
    const box = await screen.findByTestId('ceo-today');
    // What the Command Center's own requests gave is still there.
    expect(await within(box).findByText('4 refunds are waiting for your decision')).toBeInTheDocument();
    expect(await within(box).findByText(/could not be checked just now/)).toBeInTheDocument();
    expect(within(box).queryByText(/complaint/)).toBeNull();
    expect(within(box).queryByRole('link', { name: /Staff today/ })).toBeNull();
    expect(within(box).queryByText(/leave request/)).toBeNull();
    expect(await screen.findByTestId('cc-net')).toHaveTextContent('₹8,499');
  });

  it('ignores an HR answer in the wrong shape', async () => {
    mockApi(todayRoutes({ 'GET /hr/today': { rows: 'nope' } }));
    renderCC();
    const box = await screen.findByTestId('ceo-today');
    await within(box).findByText('4 refunds are waiting for your decision');
    expect(within(box).queryByRole('link', { name: /Staff today/ })).toBeNull();
    expect(within(box).queryByText(/confirmed pay/)).toBeNull();
  });

  it('says nothing is waiting only when every source answered and every count is zero', async () => {
    const base = ccRoutes();
    const v = base['GET /ceo/command-center/verticals'] as unknown as Record<string, Record<string, unknown>>;
    const pipe = base['GET /ceo/command-center/pipeline'] as unknown as Record<string, Record<string, unknown>>;
    const none = { count: 0, atStakePaise: 0, buckets: { '0-5': 0, '6-10': 0, '11-15': 0 } };
    mockApi(
      todayRoutes({
        'GET /ceo/command-center/verticals': { ...v, refunds: { ...v.refunds, waiting: 0 }, payments: { ...v.payments, failed: 0 } },
        'GET /ceo/command-center/pipeline': { ...pipe, jobSeekers: { ...pipe.jobSeekers, closeToRefund: none }, businesses: { ...pipe.businesses, closeToRefund: none } },
        'GET /hr/today': hrToday({ rows: [] }),
        'GET /complaints/summary': { open: 0, overdue: 0, toAcknowledge: 0, escalated: 0 },
        'GET /notifications/bell': { openCount: 0, unseenCount: 0, todoCount: 0, infoCount: 0, latest: [], doneToday: [], asOf: '2026-11-11T13:00:00Z' },
      }),
    );
    renderCC();
    expect(await within(await screen.findByTestId('ceo-today')).findByText('Nothing is waiting for you.')).toBeInTheDocument();
  });

  it('does not claim nothing is waiting when a source failed', async () => {
    const base = ccRoutes();
    const v = base['GET /ceo/command-center/verticals'] as unknown as Record<string, Record<string, unknown>>;
    mockApi(todayRoutes({ 'GET /ceo/command-center/verticals': { ...v, refunds: { ...v.refunds, waiting: 0 }, payments: { ...v.payments, failed: 0 } }, 'GET /ceo/command-center/pipeline': apiError(500, 'Internal server error'), 'GET /hr/today': hrToday({ rows: [] }), 'GET /complaints/summary': { open: 0, overdue: 0, toAcknowledge: 0, escalated: 0 }, 'GET /notifications/bell': { openCount: 0, unseenCount: 0, todoCount: 0, latest: [], doneToday: [], asOf: '2026-11-11T13:00:00Z' } }));
    renderCC();
    const box = await screen.findByTestId('ceo-today');
    expect(await within(box).findByText(/could not be checked just now/)).toBeInTheDocument();
    expect(within(box).queryByText('Nothing is waiting for you.')).toBeNull();
  });

  it('asks the new requests again when Refresh is pressed', async () => {
    const api = mockApi(todayRoutes());
    renderCC();
    await within(await screen.findByTestId('ceo-today')).findByRole('link', { name: /Staff today/ });
    await userEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    await waitFor(() => expect(api.calls('GET /hr/today').length).toBeGreaterThan(1));
    expect(api.calls('GET /complaints/summary').length).toBeGreaterThan(1);
  });
});
