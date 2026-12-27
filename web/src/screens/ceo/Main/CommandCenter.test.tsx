import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import CommandCenter from './index';

const NOW = new Date('2026-11-11T13:00:00Z'); // Wednesday 11 Nov, 18:30 IST
// The whole Command Center renders (sidebar, bell, every block): give a busy test machine room.
vi.setConfig({ testTimeout: 15_000 });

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
      payouts: { duePaise: 40000, dueCount: 2, referralDueCount: 1, failedCount: 1 },
      bankNotLinked: { count: 29, paise: 527100 },
    },
    'GET /matches/overview': {
      openVacancies: 10, sameWork: { none: 6, oneOrTwo: 3, threeOrMore: 1 }, withRelated: { none: 2, oneOrTwo: 3, threeOrMore: 5 },
      stuck: { ownerNotConfirmed: { vacancies: 3, oldestDays: 6 }, businessCheckOrPayment: { vacancies: 10, oldestDays: 4 } },
      peopleWithoutVacancy: [{ trade: 'Security guard', people: 13 }], recruitFor: [{ trade: 'Waiter', openings: 7, people: 0 }],
      askToRaise: { businesses: 2, gapFromPaise: 100000, gapToPaise: 500000 },
    },
    'GET /ceo/command-center/pipeline': {
      jobSeekers: { registered: 412, stuckBeforePaying: 92, paid: 320, paidPercent: 78, offered: 96, accepted: 52, declined: 44, acceptedPercent: 54, joined: 40, joinedPercent: 77, closeToRefund: near(23, 1147700) },
      businesses: { fieldVisits: 88, signedUp: 58, vacanciesAdded: 40, openingsAdded: 58, openNow: { vacancies: 20, people: 53 }, filled: 40, fillPercent: 69, droppedOut: 5, replacingNow: 4, closeToRefund: near(4, 3776000) },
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
      callCenter: { callsMade: 63, madePickedUp: 24, connectPercent: 38, incomingPickedUp: 9, missedPeople: 7, missedRings: 11, missedWaiting: 5, missedWaitingRings: 8 },
      fieldOps: { visitsToday: 14, vacanciesThisWeek: 9, geofenceToday: 1, agentsInField: 3 },
      team: { accounts: 11, twoFactorOnAllManagement: true, invitesPending: 2, signedInNow: 7 },
    },
    'GET /ceo/command-center/insights': {
      revenueByWeek: [
        { week: '2026-10-01', end: '2026-10-07', netPaise: 9200000 },
        { week: '2026-11-05', end: '2026-11-11', netPaise: 12600000 },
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
    'GET /attendance/live': { asOf: '2026-11-11T13:00:00Z', counts: {}, people: [] },
    ...overrides,
  };
}

function renderCC() {
  signInAs('ceo');
  return renderScreen(<CommandCenter />, { portal: 'ceo', path: '/ceo', now: NOW });
}

/** The page opens on Today (28 Dec 2026); these tests read the month's numbers. */
async function renderMonth() {
  const view = renderCC();
  await userEvent.click(screen.getByRole('button', { name: 'This month' }));
  return view;
}

describe('CEO Command Center (Main.dc.html)', () => {
  it('greets the CEO and shows the money row computed by the server for the month', async () => {
    const api = mockApi(ccRoutes());
    await renderMonth();
    expect(screen.getByRole('heading', { level: 1, name: 'Good evening, Agastya' })).toBeInTheDocument();
    expect(screen.getByText('Money · November')).toBeInTheDocument();
    expect(await screen.findByTestId('cc-net')).toHaveTextContent('₹8,499');
    // 18 Dec 2026: small icon tiles; the longer lines are the tile's tooltip and part of its link name.
    const net = screen.getByRole('link', { name: /Money earned/ });
    expect(net).toHaveTextContent('Gross ₹8,998 − refunds paid ₹499 · excludes GST');
    expect(net).toHaveTextContent('↑ 18% vs the period before');
    expect(net.getAttribute('title')).toContain('Gross ₹8,998 − refunds paid ₹499 · excludes GST');
    expect(net.closest('.ceo-minis')).not.toBeNull();
    expect(screen.getByTestId('cc-exposure')).toHaveTextContent('₹10,994');
    expect(screen.getByTestId('cc-payouts')).toHaveTextContent('₹400');
    expect(screen.getByText('1 failed')).toBeInTheDocument();
    expect(screen.getByTestId('cc-gst')).toHaveTextContent('₹1,440');
    expect(await screen.findByTestId('cc-under-guarantee')).toHaveTextContent('₹6,000');
    expect(await screen.findByTestId('cc-first-interview')).toHaveTextContent('7 paid job seekers with no meeting fixed 10+ days after paying');

    // One summary request for the selected range; no list is downloaded to add up in the browser.
    const q = api.calls('GET /ceo/command-center/money').find((c) => c.query.get('fromDate') === '2026-10-31T18:30:00.000Z')!.query;
    expect(q.get('fromDate')).toBe('2026-10-31T18:30:00.000Z');
    expect(q.get('toDate')).toBe('2026-11-11T18:29:59.999Z');
    expect(api.calls('GET /payments')).toHaveLength(0);
    expect(api.calls('GET /growth/money-under-guarantee').at(-1)!.query.get('from')).toBe('2026-11-01');
  });

  it('shows the pipeline, verticals, charts and health, every number linking to its list', async () => {
    mockApi(ccRoutes());
    await renderMonth();
    expect(await screen.findByRole('link', { name: /Registered in November\s*412/ }, { timeout: 5000 })).toHaveAttribute('href', '/ceo/job-seekers');
    expect(screen.getByRole('link', { name: /Joined\s*40/ })).toHaveAttribute('href', '/ceo/placements');
    const near = screen.getAllByRole('link', { name: /Close to a refund · next 15 days/ });
    expect(near[0]).toHaveAttribute('href', '/ceo/job-seekers/near-refund');
    expect(near[0]).toHaveTextContent('₹11,477 at stake');
    expect(await screen.findByRole('link', { name: /Job Seekers.*128.*in pool/s })).toHaveAttribute('href', '/ceo/job-seekers');
    expect(screen.getByRole('link', { name: /Refund Approvals.*waiting/s })).toHaveAttribute('href', '/ceo/refunds');
    expect(await screen.findByText('Priya Sharma approved refund')).toBeInTheDocument();
    expect(screen.getByText(/Short on cook/)).toBeInTheDocument();
    expect(screen.getByText('All running')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Money earned/ })).toHaveAttribute('href', '/ceo/reports');
    expect(screen.getByRole('link', { name: /Payouts due/ })).toHaveAttribute('href', '/ceo/payments/out');
  });

  it('Revenue by week and Joined by week: real Monday-to-Sunday dates, the running week marked, details on hover', async () => {
    mockApi(
      ccRoutes({
        'GET /ceo/command-center/insights': {
          revenueByWeek: [
            { week: '2026-11-02', weekEnd: '2026-11-08', running: false, netPaise: 9200000 },
            { week: '2026-11-09', weekEnd: '2026-11-15', running: true, netPaise: 12600000 },
          ],
          joinedByWeek: [
            { week: '2026-11-02', weekEnd: '2026-11-08', running: false, count: 6 },
            { week: '2026-11-09', weekEnd: '2026-11-15', running: true, count: 12 },
          ],
          supplyDemand: [{ trade: 'Cook', pool: 9, open: 6 }],
          shortTrades: ['Cook'],
          team: { callAgents: [], fieldAgents: [] },
          openVacanciesByArea: [{ name: 'Koramangala', count: 4 }],
          openVacanciesTotal: 12,
          activity: [],
          pricing: { activationFeePaise: 49900, guaranteeDays: 30, placementFeePercent: 50, gstPercent: 18, replacementWindowDays: 60, replacementSearchDays: 15, referralPayoutPaise: 20000, effectiveFrom: '2026-10-20T00:00:00Z' },
        },
      }),
    );
    renderCC();
    await screen.findByRole('heading', { name: 'Revenue by week' });
    await waitFor(() => expect(screen.getAllByText('2–8 Nov').length).toBeGreaterThan(0));
    expect(screen.getAllByText('9–15 Nov').length).toBe(2); // once on each weekly chart
    expect(screen.getAllByText('running')).toHaveLength(2);
    const user = userEvent.setup();
    const running = screen.getAllByText('9–15 Nov')[0].closest('.bar-col') as HTMLElement;
    await user.hover(running);
    const tip = await screen.findByRole('tooltip');
    expect(tip).toHaveTextContent('9–15 Nov (this week, still running)');
    expect(tip).toHaveTextContent('Money earned');
    expect(tip).toHaveTextContent('₹1.26L');
    expect(tip).toHaveTextContent('Money received without GST, minus refunds paid, from Monday to Sunday.');
    await user.unhover(running);
    await user.hover(screen.getAllByText('2–8 Nov')[0].closest('.bar-col') as HTMLElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent('2–8 Nov');
    expect(screen.getByRole('tooltip')).not.toHaveTextContent('still running');
    // supply vs demand and open vacancies by area give details too
    await user.hover(screen.getByText('Cook').closest('.hbar-row') as HTMLElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Candidates in pool');
    expect(screen.getByRole('tooltip')).toHaveTextContent('People needed');
    await user.hover(screen.getByText('Koramangala', { selector: '.hbar-row span' }).closest('.hbar-row') as HTMLElement);
    expect(screen.getByRole('tooltip')).toHaveTextContent('Open vacancies in this area');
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
    await renderMonth();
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
    await screen.findByTestId('cc-exposure');
    expect(screen.getByRole('link', { name: /Refunds we owe or may owe/ })).toHaveTextContent('incl. ₹499 approved, waiting for Finance to pay');
    expect(await screen.findByTestId('cc-guarantee-refunded')).toHaveTextContent('₹499 refunded or refund approved');
  });

  it('shows paid no-bypass charges in the net revenue breakdown when there are any', async () => {
    const money = ccRoutes()['GET /ceo/command-center/money'] as Record<string, unknown>;
    mockApi(ccRoutes({ 'GET /ceo/command-center/money': { ...money, bypassChargePaise: 900000, bypassChargeCount: 1, grossPaise: 1799800, netPaise: 1749900 } }));
    renderCC();
    expect(await screen.findByTestId('cc-net')).toHaveTextContent('₹17,499');
    expect(screen.getByRole('link', { name: /Money earned/ })).toHaveTextContent('No-bypass charges ₹9,000 · 1');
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
    expect(screen.getByRole('link', { name: /Money earned/ })).toHaveAttribute('aria-busy', 'true');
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

  it('opens on Today and asks the server again when the period changes', async () => {
    const api = mockApi(ccRoutes());
    renderCC();
    await screen.findByTestId('cc-net');
    expect(screen.getByText('Money · Today')).toBeInTheDocument();
    expect(api.calls('GET /ceo/command-center/pipeline')[0].query.get('fromDate')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'This week' }));
    await waitFor(() => expect(api.calls('GET /ceo/command-center/money').at(-1)!.query.get('fromDate')).toBe('2026-11-04T18:30:00.000Z'));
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
// Home's eight numbers: the staff number is the last to arrive (HR today), so it marks "loaded".
const homeLoaded = async () => {
  const box = await screen.findByTestId('ceo-home-eight');
  await waitFor(() => expect(within(box).getByTestId('h8-staff')).toHaveTextContent(/\d/));
  return box;
};

describe('CEO Command Center: Today row, and "Needs you" in the bell (C-1; owner, 18 Dec 2026)', () => {
  const openBell = async (name: string | RegExp) => {
    await userEvent.click(await screen.findByRole('button', { name }, { timeout: 5000 }));
    return screen.findByRole('dialog', { name: 'Notifications' });
  };
  const pinnedRows = (panel: HTMLElement) => within(panel).queryAllByTestId(/^bell-item-needs-you-/).map((row) => row.textContent);

  it('has no "Needs you" list or review pill on the page: the rows are in the bell, worst first, each opening its screen', async () => {
    mockApi(todayRoutes());
    renderCC();
    await screen.findByTestId('ceo-home-eight');
    expect(screen.queryByRole('list', { name: 'Needs you' })).toBeNull();
    expect(screen.queryByText(/need your review/)).toBeNull();
    // 7 open in the bell (no badgeCount from this server) + the 8 "Needs you" rows, none of them already in the bell.
    const panel = await openBell('Notifications, 15 waiting');
    expect(within(panel).getByRole('tab', { name: 'To do · 13' })).toBeInTheDocument();
    expect(pinnedRows(panel)).toEqual([
      'Needs you4 refunds are waiting for your decision →',
      'Needs you2 payouts failed at the bank →',
      'Needs you3 complaints are open, 1 of them late →',
      'Needs you1 leave request has waited more than 2 days →',
      'Needs you27 people are 0 to 5 days from a refund →',
      'Needs you2 people are waiting for you to set their confirmed pay →',
      'Needs you1 person who left has final pay due or late →',
      'Needs you3 letters and 1 policy cannot be used until you approve the wording →',
    ]);
    expect(hrefOf(panel, /refunds are waiting/)).toBe('/ceo/refunds');
    expect(hrefOf(panel, /payouts failed/)).toBe('/ceo/payments/out');
    expect(hrefOf(panel, /complaints are open/)).toBe('/ceo/complaints');
    expect(hrefOf(panel, /leave request/)).toBe('/ceo/team/leave');
    expect(hrefOf(panel, /0 to 5 days from a refund/)).toBe('/ceo/job-seekers/near-refund');
    expect(hrefOf(panel, /confirmed pay/)).toBe('/ceo/team/joiners');
    expect(hrefOf(panel, /final pay/)).toBe('/ceo/team/settlements');
    expect(hrefOf(panel, /approve the wording/)).toBe('/ceo/hr-letters');
    // No "to-dos are waiting in your bell" row inside the bell itself; HR rows the CEO does not handle stay on the HR page.
    expect(within(panel).queryByText(/to-dos are waiting/)).toBeNull();
    expect(within(panel).queryByText(/papers/i)).toBeNull();
    // A live count has no Done: it clears by itself.
    expect(within(within(panel).getByTestId('bell-item-needs-you-refunds')).queryByRole('button', { name: 'Done' })).toBeNull();
  });

  it('does not count a row again when the bell already holds that work one by one', async () => {
    const refundBell = { id: 'n1', kind: 'refund_needs_ceo', title: 'Refund PL-00052 needs your approval', body: '₹499', link: '/ceo/refunds', subjectType: 'payment', subjectId: 'p1', status: 'open', category: 'todo', seen: false, createdAt: '2026-11-11T12:00:00Z', seenAt: null, clearedAt: null, clearedReason: null, clearedBy: null };
    mockApi(todayRoutes({ 'GET /notifications/bell': { openCount: 1, unseenCount: 1, todoCount: 1, infoCount: 0, badgeCount: 1, latest: [refundBell], doneToday: [], asOf: '2026-11-11T13:00:00Z' } }));
    renderCC();
    // 1 from the server + 7 rows: the refunds row is shown but already counted by the refund's own bell.
    const panel = await openBell('Notifications, 8 waiting');
    expect(pinnedRows(panel)[0]).toBe('Needs you4 refunds are waiting for your decision →');
    expect(within(panel).getByText('Refund PL-00052 needs your approval')).toBeInTheDocument();
  });

  it('adds only the two requests (HR today and complaints), shared with the bell, and the bell is asked once', async () => {
    const api = mockApi(todayRoutes());
    renderCC();
    await screen.findByTestId('cc-net');
    await homeLoaded();
    await screen.findByRole('button', { name: 'Notifications, 15 waiting' }, { timeout: 5000 });
    expect(api.calls('GET /hr/today')).toHaveLength(1);
    expect(api.calls('GET /complaints/summary')).toHaveLength(1);
    expect(api.calls('GET /notifications/bell')).toHaveLength(1);
    // The bell reads the Command Center's own answers: the seven requests the page always made are still made once each.
    // The page opens on Today; the bell's "Needs you" rows read the month, so each of these is asked once per range.
    for (const key of ['money', 'pipeline', 'verticals', 'insights']) {
      const ranges = api.calls(`GET /ceo/command-center/${key}`).map((c) => c.query.get('fromDate'));
      expect(new Set(ranges).size).toBe(ranges.length);
      expect(ranges.length).toBeLessThanOrEqual(2);
    }
    expect(api.calls('GET /growth/money-under-guarantee')).toHaveLength(1);
    expect(api.calls('GET /growth/days-to-first-interview/summary')).toHaveLength(1);
    expect(api.calls('GET /system/status/details')).toHaveLength(1);
    expect(api.calls('GET /complaints')).toHaveLength(0);
  });

  it('leaves out the rows and tile of a request that failed and never breaks the rest of the page', async () => {
    mockApi(todayRoutes({ 'GET /hr/today': apiError(403, 'Forbidden'), 'GET /complaints/summary': apiError(500, 'Internal server error') }));
    renderCC();
    expect(await screen.findByTestId('cc-net')).toHaveTextContent('₹8,499');
    const box = await screen.findByTestId('ceo-home-eight');
    await within(box).findByTestId('h8-calls-made');
    await waitFor(() => expect(within(box).getByTestId('h8-calls-made')).toHaveTextContent('63'));
    // The staff number is left out (shown as a dash) when its request failed or came in the wrong shape.
    expect(within(box).getByTestId('h8-staff')).toHaveTextContent('—');
    // 7 + refunds, payouts failed and close to a refund.
    const panel = await openBell('Notifications, 10 waiting');
    expect(pinnedRows(panel)).toEqual(['Needs you4 refunds are waiting for your decision →', 'Needs you2 payouts failed at the bank →', 'Needs you27 people are 0 to 5 days from a refund →']);
  });

  it('ignores an HR answer in the wrong shape', async () => {
    mockApi(todayRoutes({ 'GET /hr/today': { rows: 'nope' } }));
    renderCC();
    const box = await screen.findByTestId('ceo-home-eight');
    await within(box).findByTestId('h8-calls-made');
    await waitFor(() => expect(within(box).getByTestId('h8-calls-made')).toHaveTextContent('63'));
    // The staff number is left out (shown as a dash) when its request failed or came in the wrong shape.
    expect(within(box).getByTestId('h8-staff')).toHaveTextContent('—');
    const panel = await openBell('Notifications, 11 waiting');
    expect(within(panel).queryByText(/confirmed pay/)).toBeNull();
  });

  it('adds nothing to the bell when every count is zero', async () => {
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
    await homeLoaded();
    const panel = await openBell('Notifications');
    expect(pinnedRows(panel)).toEqual([]);
    expect(within(panel).getByText('Nothing to do right now.')).toBeInTheDocument();
  });

  it('asks the shared requests again when Refresh is pressed', async () => {
    const api = mockApi(todayRoutes());
    renderCC();
    await homeLoaded();
    await userEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    await waitFor(() => expect(api.calls('GET /hr/today').length).toBeGreaterThan(1));
    expect(api.calls('GET /complaints/summary').length).toBeGreaterThan(1);
  });
});

describe("CEO Command Center: Who's doing what now (owner, 18 Dec 2026)", () => {
  const person = (id: string, code: string, name: string, role: string, status: string, extra: Record<string, unknown> = {}) => ({
    staff: { id, code, name, role },
    status,
    since: null,
    loginAt: '2026-11-11T04:00:00Z',
    lateMinutes: 0,
    productionSeconds: 0,
    breakSeconds: 0,
    breakOverSeconds: 0,
    overBreak: false,
    idle: status === 'idle',
    idleSeconds: status === 'idle' ? 360 : 0,
    atBusiness: null,
    ...extra,
  });
  const live = {
    asOf: '2026-11-11T13:00:00Z',
    counts: {},
    people: [
      person('s1', 'TL-0001', 'Priya Sharma', 'team_lead', 'available', { since: '2026-11-11T10:00:00Z' }),
      person('s2', 'CA-0042', 'Deepa Nair', 'call_agent', 'on_call', { since: '2026-11-11T12:57:30Z' }),
      person('s3', 'FA-0007', 'Kiran Kumar', 'field_agent', 'on_visit', { since: '2026-11-11T12:40:00Z', atBusiness: { id: 'b1', code: 'BZ-0012', name: 'Tumble Dry' } }),
      person('s4', 'CA-0043', 'Asha Rao', 'call_agent', 'idle'),
      person('s5', 'CA-0044', 'Ravi Gowda', 'call_agent', 'not_logged_in'),
      person('s6', 'MG-0001', 'Meera Iyer', 'manager', 'available'),
      person('s7', 'FN-0001', 'Farah Khan', 'finance', 'available'),
    ],
  };

  it('lists the agents and Team Leads signed in with what each is doing, busy first, linking to the person and the live board', async () => {
    const api = mockApi(todayRoutes({ 'GET /attendance/live': live }));
    renderCC();
    const card = await screen.findByTestId('ceo-who');
    const list = await within(card).findByRole('list', { name: 'Who is doing what' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((r) => r.getAttribute('data-staff'))).toEqual(['CA-0042', 'FA-0007', 'TL-0001', 'CA-0043']);
    expect(rows[0]).toHaveTextContent('Deepa Nair');
    expect(rows[0]).toHaveTextContent('Call');
    expect(rows[0]).toHaveTextContent('On call · 02:30');
    expect(rows[1]).toHaveTextContent('On visit');
    expect(within(rows[1]).getByRole('link', { name: 'at Tumble Dry' })).toHaveAttribute('href', '/ceo/businesses/b1');
    expect(rows[3]).toHaveTextContent('Idle · 6 min');
    expect(within(rows[0]).getByRole('link', { name: 'Deepa Nair' })).toHaveAttribute('href', '/ceo/attendance/s2');
    // Managers and Finance are not agents; someone not signed in is counted, not listed.
    expect(within(card).queryByText('Meera Iyer')).toBeNull();
    expect(within(card).queryByText('Farah Khan')).toBeNull();
    expect(within(card).queryByText('Ravi Gowda')).toBeNull();
    expect(within(card).getByText('4 signed in')).toBeInTheDocument();
    expect(within(card).getByText('1 on a call')).toBeInTheDocument();
    expect(within(card).getByText('1 on a visit')).toBeInTheDocument();
    expect(within(card).getByText('1 idle')).toBeInTheDocument();
    expect(within(card).getByText('1 not in yet')).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Full live board →' })).toHaveAttribute('href', '/ceo/attendance/live');
    // The same live board the Team Lead console and the CEO's live board read, asked once.
    expect(api.calls('GET /attendance/live')).toHaveLength(1);
  });

  it('says so when nobody is signed in, and shows an error with Retry when the board cannot load', async () => {
    mockApi(todayRoutes({ 'GET /attendance/live': { ...live, people: [live.people[4]] } }));
    const first = renderCC();
    expect(await within(await screen.findByTestId('ceo-who')).findByText('Nobody is signed in right now.')).toBeInTheDocument();
    first.unmount();
    mockApi(todayRoutes({ 'GET /attendance/live': apiError(500, 'Internal server error', 'req-88') }));
    renderCC();
    expect(await within(await screen.findByTestId('ceo-who')).findByText('Reference: req-88', {}, { timeout: 5000 })).toBeInTheDocument();
  });

  it('Matching (owner, 22 Dec 2026): where vacancies and people are not meeting, each line opening its list', async () => {
    mockApi(ccRoutes());
    signInAs('ceo');
    renderScreen(<CommandCenter />, { portal: 'ceo', path: '/ceo', now: NOW });
    expect(await screen.findByText('2 have nobody · 3 have 1–2 people · 5 have 3 or more')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Stuck: owner not confirmed/ })).toHaveTextContent('3 · longest 6 days');
    expect(screen.getByRole('link', { name: /People but no vacancy/ })).toHaveTextContent('Security guard 13');
    expect(screen.getByRole('link', { name: /Recruit for/ })).toHaveTextContent('Waiter 0/7');
    expect(screen.getByRole('link', { name: /raise the pay/ })).toHaveTextContent('2 businesses · gap ₹1,000 to ₹5,000');
  });
});

describe('CEO Home: the eight numbers (owner, 23 Dec 2026; the switch was removed)', () => {
  const board = { date: '2026-11-11', leads: 12, newLeads: 9, closed: 3, closedDefinition: 'job_seeker_paid_499', couldNotClose: 9, couldNotCloseReasons: [], couldNotCloseNoReason: 0, businessesOnboarded: 2, businessesStaffed: 1, revenueTodayPaise: 149700 };

  it('seven tiles, each number opening its list, in place of the scoreboard, the four Today tiles and the eleven small ones', async () => {
    mockApi(todayRoutes({ 'GET /ceo/scoreboard': board }));
    renderCC();
    const box = await screen.findByTestId('ceo-home-eight');
    expect(within(box).getByTestId('h8-grid').children).toHaveLength(7);
    expect(await within(box).findByText('₹1,497')).toBeInTheDocument();
    await waitFor(() => expect(within(box).getByTestId('h8-calls-made')).toHaveTextContent('63'));
    await waitFor(() => expect(within(box).getByTestId('h8-staff')).toHaveTextContent(/\d/));
    expect(within(box).getByTestId('h8-calls-made').getAttribute('href')).toMatch(/^\/ceo\/contacted\?.*box=calls_made$/);
    expect(within(box).getByTestId('h8-staff')).toHaveAttribute('href', '/ceo/attendance/live');
    for (const old of ['h8-closed', 'h8-not-closed', 'h8-onboarded', 'h8-staffed', 'h8-calls-to-us', 'h8-missed-waiting']) expect(within(box).queryByTestId(old)).toBeNull();
    expect(screen.queryByTestId('ceo-scoreboard')).toBeNull();
    expect(screen.queryByTestId('ceo-today')).toBeNull();
    // Nothing else on Home was removed.
    expect(await screen.findByTestId('cc-net')).toBeInTheDocument();
  });
});

// Owner, 27 Dec 2026 (build 1, "wrong numbers"): every number on Home is one fact, in people, with its period named.
describe('CEO Home: the numbers that were wrong (27 Dec 2026)', () => {
  const board = { date: '2026-11-11', leads: 12, newLeads: 9, closed: 3, closedDefinition: 'job_seeker_paid_499', couldNotClose: 9, couldNotCloseReasons: [], couldNotCloseNoReason: 0, businessesOnboarded: 2, businessesStaffed: 1, revenueTodayPaise: 149700 };
  const withStaff = (v: Record<string, unknown> = {}) => {
    const base = ccRoutes()['GET /ceo/command-center/verticals'] as Record<string, unknown>;
    return { ...base, staffStarted: { started: 3, expected: 5 }, ...v };
  };

  it('calls we made and calls to us are never added together; staff reads "3 of 5"', async () => {
    mockApi(todayRoutes({ 'GET /ceo/scoreboard': board, 'GET /ceo/command-center/verticals': withStaff() }));
    renderCC();
    const box = await homeLoaded();
    await waitFor(() => expect(within(box).getByTestId('h8-calls-made')).toHaveTextContent('Outgoing · we called them63'));
    expect(within(box).getByTestId('h8-calls-made-picked')).toHaveTextContent('Picked up24');
    expect(within(box).getByTestId('h8-calls-made-not-picked')).toHaveTextContent('Not picked up39');
    expect(within(box).getByTestId('h8-staff')).toHaveTextContent('3 of 5');
    expect(within(box).getByTestId('h8-staff-box')).toHaveTextContent('started their day');
  });

  it('Calls and Staff follow the chosen period: the request carries the dates', async () => {
    const api = mockApi(todayRoutes({ 'GET /ceo/scoreboard': board, 'GET /ceo/command-center/verticals': withStaff() }));
    renderCC();
    await homeLoaded();
    await userEvent.click(screen.getByRole('button', { name: 'Today' }));
    await waitFor(() => expect(api.calls('GET /ceo/command-center/verticals').length).toBeGreaterThan(1));
    const last = api.calls('GET /ceo/command-center/verticals').at(-1)!.query;
    expect(last.get('fromDate')).toBe('2026-11-10T18:30:00.000Z');
    expect(last.get('toDate')).toBeTruthy();
    const box = await screen.findByTestId('ceo-home-eight');
    await waitFor(() => expect(within(box).getByTestId('h8-staff')).toHaveTextContent('3 of 5'));
    expect(within(box).queryByText(/always show today/i)).toBeNull();
  });

  it('"Bank money not linked yet" shows the rupees and the count, and opens the Money page', async () => {
    mockApi(todayRoutes({ 'GET /ceo/scoreboard': board }));
    renderCC();
    const box = await homeLoaded();
    const tile = await within(box).findByTestId('h8-bank-not-linked');
    expect(within(box).getByTestId('h8-money-box')).toHaveTextContent('Bank money not linked yet');
    expect(tile).toHaveTextContent('₹5,271');
    expect(within(box).getByTestId('h8-bank-credits')).toHaveTextContent('29 bank credits not tied to a person yet');
    expect(tile).toHaveAttribute('href', '/ceo/payments');
  });

  it('counts each rupee once: money probably received already is told apart, with the bank total split', async () => {
    const money = ccRoutes()['GET /ceo/command-center/money'] as Record<string, unknown>;
    const bankNotLinked = { count: 29, paise: 527100, probablyCountedPaise: 99800, probablyCountedCount: 2, linkedPaise: 318400, totalPaise: 845500 };
    mockApi(todayRoutes({ 'GET /ceo/scoreboard': board, 'GET /ceo/command-center/money': { ...money, bankNotLinked } }));
    renderCC();
    const box = await homeLoaded();
    expect(await within(box).findByTestId('h8-bank-not-linked')).toHaveTextContent('₹4,273');
    expect(within(box).getByTestId('h8-bank-credits')).toHaveTextContent('27 bank credits');
    // The explanation is in the box the Money tile opens, never on the tile (owner, 27 Dec).
    await userEvent.click(within(box).getByRole('button', { name: 'Money' }));
    const opened = within(box).getByTestId('h8-tile-box');
    expect(opened).toHaveTextContent('₹998 more is probably already in Money received');
    expect(opened).toHaveTextContent('In the bank ₹8,455 = linked ₹3,184 + paid outside, bank line not linked ₹998 + not linked ₹4,273.');
  });

  it('leaves the bank tile out when the server sends no figure (nothing is invented)', async () => {
    const money = ccRoutes()['GET /ceo/command-center/money'] as Record<string, unknown>;
    const { bankNotLinked: _gone, ...without } = money;
    mockApi(todayRoutes({ 'GET /ceo/scoreboard': board, 'GET /ceo/command-center/money': without }));
    renderCC();
    const box = await homeLoaded();
    expect(within(box).queryByTestId('h8-bank-not-linked')).toBeNull();
  });

  it('Job openings: "26 vacancies · 60 people needed" with "open now" beside it', async () => {
    const pipe = ccRoutes()['GET /ceo/command-center/pipeline'] as { businesses: Record<string, unknown> };
    mockApi(
      todayRoutes({
        'GET /ceo/scoreboard': board,
        'GET /ceo/command-center/pipeline': { ...pipe, businesses: { ...pipe.businesses, vacanciesAdded: 26, openingsAdded: 60, openNow: { vacancies: 20, people: 53 } } },
      }),
    );
    renderCC();
    expect(await screen.findByTestId('cc-openings-added')).toHaveTextContent('26 vacancies · 60 people needed');
    expect(screen.getByTestId('cc-openings-open')).toHaveTextContent('open now 20 vacancies · 53 people needed');
  });

  it('Revenue by week bars are named with the real dates they cover, not a start day alone', async () => {
    mockApi(todayRoutes({ 'GET /ceo/scoreboard': board }));
    renderCC();
    await screen.findByTestId('cc-net');
    // Revenue by week and Candidates joined by week both name their bars with the real dates, so a week can appear on both charts.
    expect((await screen.findAllByText('1–7 Oct')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('5–11 Nov').length).toBeGreaterThanOrEqual(1);
  });

  it('"Lines in use" is not on Home', async () => {
    mockApi(todayRoutes({ 'GET /ceo/scoreboard': board }));
    renderCC();
    await homeLoaded();
    expect(screen.queryByText(/Lines in use/i)).toBeNull();
  });

  it('hides "with ID not checked" and "with 2 of 3 no-shows" while their switches are off, and shows each when its switch is on', async () => {
    mockApi(todayRoutes({ 'GET /ceo/scoreboard': board, 'GET /runtime-switches/mine': { outcomeGate: true, inboxScreen: false, floodMode: false, automaticHits: false, idCheck: false } }));
    const first = renderCC();
    await screen.findByRole('link', { name: /Job Seekers.*128.*in pool/s });
    expect(screen.getByText(/near the 30-day refund deadline/)).toBeInTheDocument();
    expect(screen.queryByText(/with ID not checked/)).toBeNull();
    expect(screen.queryByText(/with 2 of 3 no-shows/)).toBeNull();
    first.unmount();

    mockApi(todayRoutes({ 'GET /ceo/scoreboard': board, 'GET /runtime-switches/mine': { outcomeGate: true, inboxScreen: false, floodMode: false, automaticHits: true, idCheck: true } }));
    renderCC();
    expect(await screen.findByText('14 with ID not checked')).toBeInTheDocument();
    expect(await screen.findByText('3 with 2 of 3 no-shows')).toBeInTheDocument();
  });
});
