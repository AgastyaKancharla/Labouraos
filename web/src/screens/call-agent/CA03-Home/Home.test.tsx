import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LIVE_REFRESH } from '../../../lib/liveRefresh';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { homeData, NOW, workItem } from '../_lib/fixtures';
import { barFor } from './MyDay';
import Home from './index';

const path = { portal: 'call-agent' as const, path: '/call-agent', now: NOW };

const stuckRow = (over: Record<string, unknown> = {}) => ({
  kind: 'job_seeker', id: 'js9', code: 'JS-00301', name: 'Pooja Nair', owner: { name: 'Me', code: 'CA-1' }, ownerId: 'me',
  step: 'payment', state: 'stuck', reason: null, waitingForTeamLead: false, actions: ['payment_link', 'someone_else_pays'], since: '2026-11-10T05:00:00Z', ...over,
});
const stuckList = (rows: unknown[] = []) => ({ 'GET /profile-stuck/list': { rows } });
const extra = (over: Record<string, unknown> = {}) => ({
  'GET /call-work/home-extra': { added: { jobSeekers: 3, businesses: 1, vacancies: 2, partners: 0 }, given: { total: 5, done: 2 }, app: [], chats: {}, ...over },
});
const myDay = {
  'GET /call-work/my-day': {
    range: 'today', received: { picked: 4, missed: 2 }, dialled: { connected: 20, noAnswer: 11 }, talkSeconds: 6480, answered: 24, workedSeconds: 12840,
    conversionPercent: 13, jobSeekers: { registered: 3, consented: 2 }, jobSeekerPayments: 1, businesses: { registered: 1, onboarded: 0 }, businessPayments: 0, interviews: 1,
  },
};
const scorecard = {
  'GET /scorecards': {
    month: '2026-11', calendarWeek: { startYmd: '2026-11-09', endYmd: '2026-11-14' }, measureOnly: false, scope: 'self',
    agents: [{
      staffId: 'me', code: 'CA-1', name: 'Me', kind: 'call_agent', teamLeadId: 'tl', rank: { position: 1, of: 1, metric: 'points' },
      periodLabel: 'Week 1', pointsDetail: { value: 33, target: 80, onboardingCapped: false },
      metrics: [
        { key: 'interviewsHeld', label: 'Interviews held', unit: 'count', better: 'higher', value: 1, target: { min: 6, max: 8 } },
        { key: 'points', label: 'Points', unit: 'count', better: 'higher', value: 33, target: { min: 80, max: 80 } },
      ],
    }],
  },
};
const noChats = { 'GET /app-chats': { chats: [] } };
const emptyWork = { items: [], counts: { all: 0, callbacks: 0, follow_ups: 0, offers: 0, new_leads: 0, priority: 0, app_signups: 0 } };
const all = (over: Record<string, unknown> = {}) => ({ 'GET /call-work/home': homeData(), ...stuckList(), ...extra(), ...myDay, ...scorecard, ...noChats, ...over });

const open = (routes: Record<string, unknown>) => {
  const api = mockApi(routes);
  signInAs('call_agent');
  renderScreen(<Home />, path);
  return api;
};

const item = (over: Parameters<typeof workItem>[0]) => workItem({ priority: false, daysLeft: null, guaranteeDay: null, guaranteeDays: null, ...over });
const missed = item({ key: 'inbound:m1', kind: 'missed_call', subjectId: 'js5', code: 'JS-00500', name: 'Imran Khan', detail: { callbackTaskId: 'm1', lastCalledAt: '2026-11-11T05:00:00Z', count: 1, tried: 0 } });
const promised = item({ key: 'follow_up:f1', kind: 'follow_up', category: 'follow_ups', subjectId: 'js6', code: 'JS-00501', name: 'Geeta Rao', detail: { followUpKind: 'not_selected_day_7' } });
const oldCaller = { callbackTaskId: 'cb9', callbackTaskIds: ['cb9'], count: 1, maskedPhone: '98765 47788', firstCalledAt: '2026-11-09T04:00:00Z', lastCalledAt: '2026-11-09T05:00:00Z' };

describe('Call agent Home (CA03)', () => {
  it('greets the agent, says the queue, and has four action cards with today’s own counts', async () => {
    open(all({ 'GET /call-work/home': { ...homeData(), workQueue: 'chats' } }));
    expect(screen.getByRole('heading', { name: /^Good morning/ })).toBeInTheDocument();
    expect(await screen.findByTestId('home-queue')).toHaveTextContent('Your queue: Chats');
    const nav = screen.getByRole('navigation', { name: 'Register and add' });
    await waitFor(() => expect(nav).toHaveTextContent('Today: 3 registered'));
    const hrefs = within(nav).getAllByRole('link').map((l) => l.getAttribute('href'));
    expect(hrefs).toHaveLength(4);
    expect(within(nav).getByRole('link', { name: /Register a job seeker/ })).toHaveAttribute('href', expect.stringContaining('/call-agent/'));
    expect(new Set(hrefs).size).toBe(4);
    expect(within(nav).getByRole('link', { name: /Add a vacancy/ })).toHaveTextContent('Today: 2 added');
  });

  it('has none of the removed sections and no rupee amount except the fee’s name', async () => {
    open(all());
    await screen.findByText('Nothing waiting', { selector: '[data-testid="box-stuck"] p' });
    await waitFor(() => expect(screen.getAllByTestId('day-tile')).toHaveLength(10));
    for (const gone of [/Call next/, /Matchmaker/i, /My work today/, /My points/, /near day 30/, /WhatsApp waiting/, /Missed calls \(/, /Signed up in the app/, /Follow-ups due/]) {
      expect(screen.queryByText(gone)).toBeNull();
    }
    expect(document.body.textContent!.replace(/₹99 payment/g, '')).not.toMatch(/₹/);
  });

  it('shows each box empty', async () => {
    open(all({ 'GET /call-work/home': homeData({ work: emptyWork }) }));
    for (const id of ['box-stuck', 'box-callback', 'box-app', 'box-whatsapp']) {
      expect(await within(await screen.findByTestId(id)).findByText('Nothing waiting')).toBeInTheDocument();
    }
  });

  it('lists stuck registrations oldest first, with Call, the link button, SMS and Copy', async () => {
    const api = open(all({
      ...stuckList([stuckRow(), stuckRow({ id: 'js11', code: 'JS-00311', name: 'Older Person', step: 'consent', actions: ['registration_link'], since: '2026-11-01T05:00:00Z' })]),
      'POST /consent/links': { ok: true },
    }));
    const box = await screen.findByTestId('box-stuck');
    const rows = await within(box).findAllByTestId('stuck-row');
    expect(rows[0]).toHaveTextContent('Older Person');
    expect(within(rows[1]!).getByTestId('row-status')).toHaveTextContent('Stuck at payment');
    expect(within(rows[1]!).getByRole('button', { name: 'Call Pooja Nair' })).toBeInTheDocument();
    expect(within(rows[1]!).getByTestId('stuck-copy-payment_link')).toBeInTheDocument();
    await userEvent.click(within(rows[1]!).getByRole('button', { name: 'Send ₹99 payment link' }));
    await waitFor(() => expect(api.calls('POST /consent/links')).toHaveLength(1));
    expect(api.calls('POST /consent/links')[0]!.body).toEqual({ jobSeekerId: 'js9', channel: 'whatsapp', kind: 'first_payment' });
  });

  it('puts every number to ring in one Call back list and filters it by tag', async () => {
    const api = open(all({
      'GET /call-work/home': homeData({ work: emptyWork, callBack: [missed, promised], newCallers: [oldCaller] }),
      'POST /telephony/callbacks/cb9/complete': { ok: true },
    }));
    const box = await screen.findByTestId('box-callback');
    expect(await within(box).findAllByTestId('back-row')).toHaveLength(3);
    expect(within(box).getByTestId('given-today')).toHaveTextContent('Given to you today: 5 · done 2');
    expect(within(box).getByText('New number ••••7788')).toBeInTheDocument();
    await userEvent.click(within(box).getByRole('button', { name: 'Missed today 1' }));
    expect(within(box).getAllByTestId('back-row')).toHaveLength(1);
    expect(within(box).getByText('Imran Khan')).toBeInTheDocument();
    await userEvent.click(within(box).getByRole('button', { name: 'You promised 1' }));
    expect(within(box).getByText('Geeta Rao')).toBeInTheDocument();
    await userEvent.click(within(box).getByRole('button', { name: 'Given to you 1' }));
    await userEvent.click(within(box).getByRole('button', { name: 'Not a lead' }));
    await waitFor(() => expect(api.calls('POST /telephony/callbacks/cb9/complete')).toHaveLength(1));
  });

  it('shows app sign-ups, call requests and app chats, and the agent’s own WhatsApp chats', async () => {
    open(all({
      ...extra({
        app: [{ key: 'tracker:t1', trackerId: 't1', tag: 'payment', kind: 'job_seeker', name: 'Manjunath', code: 'JS-00600', phone: '98765 40000', subjectType: 'job_seeker', subjectId: 'js60', step: 'payment', stuckReason: 'UPI failed twice', at: '2026-11-10T05:00:00Z' }],
        chats: { c1: { unread: 2, why: 'registered' } },
      }),
      'GET /app-chats': { chats: [{ id: 'a1', person: { code: 'JS-00601', name: 'Imran' }, summary: 'interview time not showing', waitingSince: '2026-11-11T05:00:00Z', last: null }] },
      'GET /call-work/home': homeData({
        work: emptyWork,
        whatsapp: { waiting: [{ kind: 'conversation', id: 'c1', name: 'Kavya', maskedPhone: '98765 41122', waitingSince: '2026-11-11T05:30:00Z', assignedAt: null, assignmentReason: null }], waitingForYou: [] },
      }),
    }));
    const app = await screen.findByTestId('box-app');
    await waitFor(() => expect(within(app).getAllByTestId('app-row')).toHaveLength(2));
    expect(app).toHaveTextContent('UPI failed twice');
    expect(within(app).getByRole('button', { name: 'Call Manjunath' })).toBeInTheDocument();
    expect(app).toHaveTextContent('interview time not showing');
    const wa = screen.getByTestId('box-whatsapp');
    await waitFor(() => expect(wa).toHaveTextContent('You registered them'));
    expect(wa).toHaveTextContent('2 new');
    expect(within(wa).getByRole('link', { name: 'Open Kavya' })).toHaveAttribute('href', '/call-agent/whatsapp?c=c1');
  });

  it('shows ten My day tiles and asks again for Yesterday; targets are tiles with the points line', async () => {
    const api = open(all());
    await waitFor(() => expect(screen.getByTestId('my-day')).toHaveTextContent('picked 4 · missed 2'));
    await userEvent.click(screen.getByRole('button', { name: 'Yesterday' }));
    await waitFor(() => expect(api.calls('GET /call-work/my-day').length).toBeGreaterThan(1));
    const week = screen.getByTestId('week-targets');
    await waitFor(() => expect(within(week).getAllByTestId('target-tile')).toHaveLength(1));
    expect(week).toHaveTextContent('points 33 of 80');
    expect(week).toHaveTextContent('of 6-8');
  });

  it('colours a target bar red under 40%, amber under 80%, green from 80%', () => {
    const at = (value: number) => barFor({ value, target: { min: 10, max: 10, storedMin: 10, storedMax: 10, leadCap: null, workingDays: null } })!.colour;
    expect([at(3), at(4), at(7), at(8)]).toEqual(['#dc2626', '#d97706', '#d97706', '#16a34a']);
    expect(barFor({ value: null, target: null })).toBeNull();
  });

  it('shows an error with retry', async () => {
    let fail = true;
    open(all({ 'GET /call-work/home': () => (fail ? apiError(500, 'Internal server error') : homeData({ work: emptyWork })) }));
    const retry = await screen.findByRole('button', { name: /try again/i });
    fail = false;
    await userEvent.click(retry);
    await waitFor(() => expect(screen.queryByRole('button', { name: /try again/i })).toBeNull());
  });
});

describe('Call agent Home work list', () => {
  it('is built to ask again every 30 seconds and on coming back to the tab', () => {
    expect(LIVE_REFRESH).toEqual({ refetchInterval: 30_000, refetchOnWindowFocus: 'always' });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    signInAs('call_agent');
    mockApi(all());
    renderScreen(
      <QueryClientProvider client={client}>
        <Home />
      </QueryClientProvider>,
      path,
    );
    for (const queryKey of [['call-work', 'home'], ['call-work', 'home-extra'], ['app-chats', 'waiting'], ['profile-stuck']]) {
      const query = client.getQueryCache().find({ queryKey, exact: false });
      expect(query?.observers[0].options, queryKey.join('/')).toMatchObject(LIVE_REFRESH);
    }
  });
});
