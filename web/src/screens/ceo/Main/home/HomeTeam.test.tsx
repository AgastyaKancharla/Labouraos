import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { periodFor } from '../../../../lib/period';
import { mockApi, renderScreen, signInAs } from '../../../../test/utils';
import { duration } from './format';
import { Section2Agents } from './Section2Agents';
import { Section3StaffDay, shortWords } from './Section3StaffDay';
import { Section7Field } from './Section7Field';
import { axisFor } from './StaffTimeline';
import { Section8Quality } from './Section8Quality';

const NOW = new Date('2026-12-26T14:00:00Z');
const period = periodFor('today', NOW);

const numbers = (over: Record<string, unknown> = {}) => ({
  missed: { given: 456, called: 36, pickedUp: 28, notPickedUp: 8, notCalledYet: 420, connectPercent: 78 },
  live: { rang: null, picked: 33, missed: null },
  registered: { jobSeekers: 7, businesses: 0 },
  paymentsTaken: { jobSeekers: 0, businesses: 0 },
  chats: { given: 13, replied: 0, replyMedianMinutes: null, needReply: 40 },
  ...over,
});

const render = (ui: React.ReactElement) => {
  signInAs('ceo');
  return renderScreen(ui, { portal: 'ceo', path: '/ceo', now: NOW });
};

describe('CEO Home sections 2, 3, 7, 8', () => {
  it('agents: the design columns in order, red cells, – for rings, and a number opens its list', async () => {
    const rows = [
      { staffId: 'a', code: 'CA-00002', name: 'Sahana', loggedIn: true, worked: true, ...numbers() },
      { staffId: 'b', code: 'CA-00001', name: 'Sathya', loggedIn: true, worked: false, ...numbers() },
    ];
    const api = mockApi({
      'GET /ceo/home/agents': { loggedIn: 2, worked: 1, rows, total: numbers() },
      'GET /ceo/home/agents/list': { count: 1, rows: [{ code: 'JS-1', name: 'Ravi', last4: '4321', at: '2026-12-26T09:06:00Z' }] },
    });
    render(<Section2Agents period={period} />);
    expect(await screen.findByText('2 call agents logged in · 1 worked')).toBeInTheDocument();
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads.slice(7)).toEqual(['Given', 'She called', 'Picked up', 'Not picked up', 'Not called yet', 'Connect rate', 'Rang her', 'She picked', 'She missed', 'Job seekers', 'Businesses', 'Job seekers', 'Businesses', 'New chats given', 'She replied', 'Reply speed', 'Still need a reply'].slice(0));
    const row = screen.getByTestId('agent-CA-00002');
    expect([...row.querySelectorAll('[data-red]')].map((e) => e.textContent)).toEqual(['420', '0', '40']);
    expect(row).not.toHaveClass('h-bad');
    expect(screen.getByTestId('agent-CA-00001')).toHaveClass('h-bad');
    expect(screen.getByTestId('agents-check')).toHaveTextContent('Given 36 + 420 = 456');
    expect(screen.getByTestId('agents-scroll')).toHaveStyle({ maxHeight: '420px' });
    await userEvent.click(within(row).getByRole('button', { name: 'Sahana · Given 456' }));
    expect(await screen.findByText('Ravi · JS-1 · ••••4321')).toBeInTheDocument();
    expect(screen.getByText('26 Dec 2:36 PM')).toBeInTheDocument();
    expect(api.calls('GET /ceo/home/agents/list')[0].query.get('cell')).toBe('given');
    expect(document.body.textContent).not.toContain('₹');
  });

  it('agents: recorded rings show as numbers and the "not recorded" note goes', async () => {
    const live = { live: { rang: 9, picked: 7, missed: 2 } };
    mockApi({ 'GET /ceo/home/agents': { loggedIn: 1, worked: 1, rows: [{ staffId: 'a', code: 'CA-00002', name: 'Sahana', loggedIn: true, worked: true, ...numbers(live) }], total: numbers(live) } });
    render(<Section2Agents period={period} />);
    const row = await screen.findByTestId('agent-CA-00002');
    expect(within(row).getByRole('button', { name: 'Sahana · Rang her 9' })).toBeInTheDocument();
    expect(within(row).getByRole('button', { name: 'Sahana · She missed 2' })).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('not recorded');
  });

  it('staff day: 12-hour times, the line of times, the parts of the short time and the team strip', async () => {
    const row = (i: number) => ({
      staffId: `s${i}`,
      code: `CA-${i}`,
      name: `Person ${i}`,
      ymd: '2026-12-26',
      now: 'signed_out',
      shift: { start: '09:30', end: '18:30' },
      loginAt: '2026-12-26T04:12:00Z',
      lateMinutes: 12,
      logoutAt: '2026-12-26T12:54:00Z',
      earlyMinutes: 6,
      stayedMinutes: 0,
      startOfDaySeconds: 0,
      productionSeconds: 436 * 60,
      targetSeconds: 8 * 3600,
      breaks: [{ kind: 'short', n: 1, startedAt: '2026-12-26T06:06:00Z', endedAt: '2026-12-26T06:28:00Z', seconds: 22 * 60, overMinutes: 7 }],
      breakSeconds: 63 * 60,
      breakAllowanceSeconds: 3600,
      idle: [],
      idleSeconds: 0,
      shortSeconds: 44 * 60,
      shortParts: { late: 12, early: 6, extraBreak: 3, idle: 23, startOfDay: 0, stayedExtra: 0, other: 0 },
      segments: [
        { status: 'available', startedAt: '2026-12-26T04:12:00Z', endedAt: '2026-12-26T06:06:00Z' },
        { status: 'short_break', startedAt: '2026-12-26T06:06:00Z', endedAt: '2026-12-26T06:28:00Z' },
      ],
    });
    mockApi({
      'GET /ceo/home/staff-day': {
        shift: { start: '09:30', end: '18:30', graceMinutes: 10, productionSeconds: 8 * 3600, shortBreaks: 2, shortBreakMinutes: 15, lunchMinutes: 30 },
        days: ['2026-12-26'],
        rows: Array.from({ length: 60 }, (_, i) => row(i)),
        team: { productionSeconds: 3600, targetSeconds: 7200, breakSeconds: 60, breakAllowanceSeconds: 3600, overBreak: 2, withBreaks: 3, late: 3, loggedIn: 3, lateMinutes: 270, shortSeconds: 261 * 60 },
      },
    });
    render(<Section3StaffDay period={period} />);
    const first = await screen.findByTestId('staff-CA-0-2026-12-26');
    expect(first).toHaveTextContent('9:42 AM');
    expect(first).toHaveTextContent('6:24 PM');
    expect(first).toHaveTextContent('7 h 16 min');
    expect(first).toHaveTextContent('late 12 + left early 6 + extra break 3 + idle 23');
    expect(screen.getAllByTestId('staff-timeline')[0]).toHaveTextContent('in 9:42 AM→ Short break 11:36 AM–11:58 AM→ out 6:24 PM');
    expect(screen.getByTestId('staff-team')).toHaveTextContent('total 4 h 30 min late');
    expect(screen.getByTestId('staff-scroll')).toHaveStyle({ maxHeight: '520px' });
    expect(screen.getByText(/shift 9:30 AM – 6:30 PM · 10 min grace · 8 h production/)).toBeInTheDocument();
  });

  it('staff day: a 5:31 AM sign-in keeps its day bar, on one scale with everyone, with nothing cut off', async () => {
    const person = (code: string, loginAt: string) => ({
      staffId: code,
      code,
      name: code,
      ymd: '2026-12-26',
      now: 'available',
      shift: { start: '09:30', end: '18:30' },
      loginAt,
      lateMinutes: 0,
      logoutAt: null,
      earlyMinutes: 0,
      stayedMinutes: 0,
      startOfDaySeconds: 0,
      productionSeconds: 3600,
      targetSeconds: 8 * 3600,
      breaks: [],
      breakSeconds: 0,
      breakAllowanceSeconds: 3600,
      idle: [],
      idleSeconds: 0,
      shortSeconds: 0,
      shortParts: { late: 0, early: 0, extraBreak: 0, idle: 0, startOfDay: 0, stayedExtra: 0, other: 0 },
      segments: [
        { status: 'start_of_day', startedAt: loginAt, endedAt: loginAt },
        { status: 'available', startedAt: loginAt, endedAt: '2026-12-26T03:23:00Z' },
        { status: 'idle', startedAt: '2026-12-26T03:23:00Z', endedAt: '2026-12-26T03:57:00Z' },
        { status: 'available', startedAt: '2026-12-26T03:57:00Z', endedAt: null },
      ],
    });
    mockApi({
      'GET /ceo/home/staff-day': {
        shift: { start: '09:30', end: '18:30', graceMinutes: 10, productionSeconds: 8 * 3600, shortBreaks: 2, shortBreakMinutes: 15, lunchMinutes: 30 },
        days: ['2026-12-26'],
        rows: [person('CA-2', '2026-12-26T04:05:00Z'), person('CA-1', '2026-12-26T00:01:00Z')],
        team: { productionSeconds: 7200, targetSeconds: 57600, breakSeconds: 0, breakAllowanceSeconds: 7200, overBreak: 0, withBreaks: 0, late: 0, loggedIn: 2, lateMinutes: 0, shortSeconds: 0 },
      },
    });
    render(<Section3StaffDay period={period} />);
    await screen.findByTestId('staff-CA-1-2026-12-26');
    const [other, early] = screen.getAllByTestId('staff-timeline');
    expect(early).toHaveTextContent('in 5:31 AM→ Start of day 5:31 AM–5:31 AM→ Idle 8:53 AM–9:27 AM');
    const bars = [...early.querySelectorAll<HTMLElement>('.h-bar span')];
    // The scale runs from 5 AM to 8 PM (it is 7:30 PM), so 5:31 is inside it, and every part has a place on the bar.
    expect(parseFloat(bars[1].style.left)).toBeCloseTo((31 * 100) / (15 * 60), 3);
    expect(parseFloat(bars[1].style.width)).toBeGreaterThan(0);
    // 9:30 AM sits at the same place for both people.
    const mark = (el: HTMLElement) => el.querySelector<HTMLElement>('.h-mark')!.style.left;
    expect(mark(early)).toBe(mark(other));
    expect(screen.getByTestId('staff-scroll').style.maxHeight).toBe('');
  });

  it('staff day: the scale stretches to now for someone still in late in the evening', () => {
    const rows = [{ ymd: '2026-12-26', loginAt: '2026-12-26T04:00:00Z', logoutAt: null, segments: [{ status: 'available', startedAt: '2026-12-26T04:00:00Z', endedAt: null }] }];
    expect(axisFor(rows, new Date('2026-12-26T14:40:00Z'))).toEqual({ from: 9 * 60, to: 21 * 60 });
  });

  it('writes the parts that count against the others', () => {
    expect(shortWords({ late: 221, early: 0, extraBreak: -60, idle: 0, startOfDay: 0, stayedExtra: 8, other: 0 }, false)).toBe('late 3 h 41 − break time not taken 1 h − stayed 8 min extra');
    expect(duration(63 * 60)).toBe('1 h 03 min');
    expect(duration(0)).toBe('0');
  });

  it('field: the four tiles and their sums', async () => {
    mockApi({
      'GET /ceo/home/field': {
        agents: { active: 0, switchedOff: [{ code: 'FA-1', name: 'Harshith', at: '2026-12-26T08:00:00Z' }, { code: 'FA-2', name: 'Raghubabu', at: '2026-12-26T08:00:00Z' }] },
        visits: { count: 163, allDays: 163, byOutcome: { interested_later: 95, owner_not_there: 33, not_interested: 22, onboarded: 11, no_outcome: 2 } },
        shopsWithoutAgent: { count: 11, byAgent: [{ name: 'Harshith', shops: 10 }, { name: 'Raghubabu', shops: 1 }] },
        visitsToCheck: { count: 127, visitShort: 125, visitFarFromPin: 2 },
        nobodyGoingBack: 95,
      },
    });
    render(<Section7Field period={period} />);
    expect(await screen.findByTestId('field-visits-check')).toHaveTextContent('95 + 33 + 22 + 11 + 2 = 163');
    expect(screen.getByTestId('field-shops-check')).toHaveTextContent('10 + 1 = 11');
    expect(screen.getByTestId('field-flags-check')).toHaveTextContent('125 + 2 = 127');
    expect(screen.getByText('Harshith, Raghubabu')).toBeInTheDocument();
    expect(screen.getByText('Do: give these 11 to a call agent')).toBeInTheDocument();
    expect(screen.getByTestId('field-going-back')).toHaveTextContent('95 shops nobody is assigned to go back');
  });

  it('quality: check lines, the Meta note only with a spam-limit failure, and the switches shown', async () => {
    mockApi({
      'GET /ceo/home/quality': {
        calls: { answered: 555, withRecording: 514, checked: 0, target: 6, targetPerAgent: 2, agents: 3, averageScore: null, criticalFails: 0 },
        flags: { count: 154, byKind: [{ kind: 'visit_short', count: 125 }, { kind: 'payment_mismatch', count: 29 }] },
        messages: { days: 7, failed: 890, byCode: [{ code: '131048', count: 628 }, { code: 'WINDOW_CLOSED', count: 262 }], missedCallAmongMetaLimit: 545, consentLinksAmongMetaLimit: 29, notApprovedTemplates: [], stoppedBySwitch: 1977 },
        bankStatementUploadedAt: null,
        switches: [
          { key: 'auto_messages', label: 'Automatic messages', value: 'off', default: 'on', changedAt: '2026-12-22T00:00:00Z' },
          { key: 'link_chat_only', label: 'x', value: 'on', default: 'on', changedAt: null },
          { key: 'flood_mode', label: 'Flood mode', value: 'off', default: 'off', changedAt: null },
        ],
      },
    });
    render(<Section8Quality period={period} />);
    expect(await screen.findByTestId('quality-flags-check')).toHaveTextContent('125 + 29 = 154');
    expect(screen.getByTestId('quality-failed-check')).toHaveTextContent('628 + 262 = 890');
    expect(screen.getByTestId('quality-meta-note')).toHaveTextContent('stopped 29 consent links');
    expect(screen.getByText('Links as chat only')).toBeInTheDocument();
    expect(screen.queryByText('Flood mode')).toBeNull();
    expect(screen.getByText('1,977')).toBeInTheDocument();
    expect(screen.getByText(/none uploaded on the statement page yet/)).toBeInTheDocument();
  });
});

describe('CEO Home: switched-off logins and live refresh', () => {
  const off = { loggedIn: 1, worked: 1, switchedOff: ['Sathya', 'Latha'], total: numbers() };

  it('agents: only the rows sent are listed, with the grey line under the table', async () => {
    mockApi({ 'GET /ceo/home/agents': { ...off, rows: [{ staffId: 'a', code: 'CA-00002', name: 'Sahana', loggedIn: true, worked: true, ...numbers() }] } });
    render(<Section2Agents period={period} />);
    expect(await screen.findByTestId('agents-off')).toHaveTextContent('Switched off: Sathya, Latha — their work today is in Total');
    expect(screen.queryByTestId('agent-CA-00001')).not.toBeInTheDocument();
  });

  it('agents and staff day ask again every 30 seconds and on coming back to the tab', async () => {
    mockApi({ 'GET /ceo/home/agents': { ...off, rows: [] }, 'GET /ceo/home/staff-day': { shift: { start: '09:30', end: '18:30', graceMinutes: 10, productionSeconds: 28800, shortBreaks: 2, shortBreakMinutes: 15, lunchMinutes: 30 }, days: [], rows: [], switchedOff: [], team: { productionSeconds: 0, targetSeconds: 0, breakSeconds: 0, breakAllowanceSeconds: 0, overBreak: 0, withBreaks: 0, late: 0, loggedIn: 0, lateMinutes: 0, shortSeconds: 0 } } });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    signInAs('ceo');
    renderScreen(
      <QueryClientProvider client={client}>
        <Section2Agents period={period} />
        <Section3StaffDay period={period} />
      </QueryClientProvider>,
      { portal: 'ceo', path: '/ceo', now: NOW },
    );
    await screen.findByTestId('agents-off');
    for (const section of ['agents', 'staff-day']) {
      const query = client.getQueryCache().find({ queryKey: ['ceo-home', section], exact: false });
      expect(query?.observers[0].options).toMatchObject({ refetchInterval: 30_000, refetchOnWindowFocus: 'always' });
      expect(query?.observers[0].options.refetchIntervalInBackground).toBeFalsy();
    }
  });
});
