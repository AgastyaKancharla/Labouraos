import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import Home from '../MG-Home';
import Plan from '../MG-Plan';
import Pipeline from '../MG-Pipeline';
import Agents from '../MG-Agents';
import Agent from '../MG-Agent';
import Teams from '../MG-Teams';
import TeamLead from '../MG-TL';
import Staff from '../MG-Staff';
import Attendance from '../MG-Attendance';
import Leave from '../MG-Leave';
import CallCenter from '../MG-CallCenter';
import FieldOps from '../MG-FieldOps';
import Flags from '../MG-Flags';
import Targets from '../MG-Targets';
import Reports from '../MG-Reports';
import LoginCodes from '../MG-LoginCodes';
import Notifications from '../MG-Notifications';
import Quality from '../MG-Quality';

const NOW = new Date('2026-11-09T12:30:00Z'); // 18:00 IST, 9 Nov
const common = {
  'GET /login-codes/pending': [],
  'GET /review-flags': [],
  'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() },
};
const render = (ui: React.ReactElement, path: string, route?: string) => {
  signInAs('manager');
  return renderScreen(ui, { portal: 'manager', path, route, now: NOW });
};
const dialog = () => screen.findByRole('dialog');
/** Opens a row's "Edit ▾" or "Access ▾" menu (17 Nov) and returns one of its items. */
async function menuItem(row: HTMLElement, menu: 'Edit' | 'Access', item: string) {
  await userEvent.click(within(row).getByRole('button', { name: new RegExp(`^${menu} · `) }));
  return within(within(row).getByRole('menu')).getByRole('menuitem', { name: item });
}
const f = (done: number, target: number | null, atThisSpeed: number, extra: number | null, verdict: string) => ({ done, target, stillToDo: target === null ? null : Math.max(0, target - done), needPerDay: target === null ? null : 1.6, doingPerDay: 1.2, atThisSpeed, extra, verdict });

const overview = {
  manager: { id: 'm1', code: 'MGR-2', name: 'Priya Sharma' },
  teams: ['Team South', 'Team North'],
  month: { year: 2026, month: 11, key: '2026-11', dayOfMonth: 9, daysInMonth: 30, daysLeft: 21 },
  headline: { withTarget: 3, reached: 1, short: 2, biggestGap: { metric: 'placed', label: 'People placed in jobs', atThisSpeed: 37, target: 45, needPerDay: 1.6, doingPerDay: 1.2 } },
  bringMoney: [
    { metric: 'placed', label: 'People placed in jobs', hint: 'Joined the job', lowerIsBetter: false, ...f(11, 45, 37, -8, 'short') },
    { metric: 'paid', label: 'Paid the registration fee', hint: 'Job seekers who paid', lowerIsBetter: false, ...f(92, 320, 307, -13, 'short') },
    { metric: 'leftWithin30', label: 'Placed people who left within 30 days', hint: 'Each one can mean a free replacement or a refund', lowerIsBetter: true, ...f(1, null, 3, null, 'no_target') },
  ],
  leadToMoney: [{ metric: 'registered', label: 'Job seekers registered', hint: 'Profile made by an agent', lowerIsBetter: false, ...f(141, null, 470, null, 'no_target') }],
  rates: [{ key: 'registerToPay', label: 'Out of every 10 who register, how many pay', now: 6.5, unit: 'out_of_10' }],
  byTeam: [{ teamLeadId: 'tl1', team: 'Team South', teamLead: 'Ravi Shankar', people: 8, atWork: 8, rows: [{ metric: 'placed', label: 'People placed', ...f(7, 25, 23, -2, 'short') }] }],
  byWeek: [{ label: 'Week 1 · 1–7 Nov', soFar: false, registered: { done: 93, target: null }, paid: { done: 62, target: 75 }, businessesSignedUp: { done: 10, target: null }, placed: { done: 8, target: 10 } }],
  losses: [{ step: 'Registered → paid the registration fee', now: 65, why: '18 registration links stuck over 24 h' }],
  attendanceToday: { people: 16, atWork: 14, lateLogins: 3, onLeave: 1, missing: 1, lostSeconds: 22800 },
  watch: { agentsBehind: [{ staff: { id: 'fa2', code: 'FA-2', name: 'Meena R', role: 'field_agent', isIntern: true }, team: 'Team North', done: 2, target: 12 }], openFlags: 2 },
};

describe('Manager Command Center', () => {
  it('shows plan vs actual in counts (no rupees), teams, attendance and the watch list', async () => {
    const api = mockApi({ ...common, 'GET /manager/overview': overview, 'GET /requests/waiting': [], 'GET /manager/staff': { manager: { id: 'm1', code: 'MGR-2', name: 'Priya Sharma' }, rows: [] } });
    const { container } = render(<Home />, '/manager');
    expect(await screen.findByText("At today's speed we reach 1 of 3 targets")).toBeInTheDocument();
    // Command Center colours: the headline is a gradient hero card.
    expect(screen.getByText("At today's speed we reach 1 of 3 targets").closest('.panel')).toHaveClass('lb-hero-panel');
    expect(screen.getByText(/Biggest gap: people placed in jobs — we'd end at 37 of 45/)).toBeInTheDocument();
    expect(screen.getByText('Short by 8')).toBeInTheDocument();
    expect(screen.getByText('14 / 16')).toBeInTheDocument();
    expect(screen.getByText(/Meena R \(Field · North \(intern\)\)/)).toBeInTheDocument();
    expect(await screen.findByText('Nothing is waiting for you.')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/₹/);
    expect(api.calls('GET /manager/overview')[0].query.get('fromDate')).toBe('2026-10-31T18:30:00.000Z');
  });

  it('5 Dec (S16): dates across two months show the plan for those dates, each month for its days', async () => {
    const periodPlan = { months: ['2026-10', '2026-11'], rows: [{ metric: 'placed', label: 'People placed', target: 11, done: 3 }, { metric: 'paid', label: 'Paid and ID checked', target: 110, done: 12 }] };
    mockApi({ ...common, 'GET /manager/overview': { ...overview, periodPlan }, 'GET /requests/waiting': [], 'GET /manager/staff': { manager: { id: 'm1', code: 'MGR-2', name: 'Priya Sharma' }, rows: [] } });
    render(<Home />, '/manager');
    expect(await screen.findByText('Plan for the picked dates · 2 months')).toBeInTheDocument();
    const row = screen.getAllByRole('row').find((r) => r.textContent?.startsWith('Paid and ID checked'))!;
    expect(row).toHaveTextContent('Paid and ID checked12110');
    expect(screen.getByText(/each month's plan for its days/i)).toBeInTheDocument();
  });

  it('shows the error with a retry', async () => {
    mockApi({ ...common, 'GET /manager/overview': apiError(500, 'Internal server error', 'req-mg1'), 'GET /requests/waiting': [], 'GET /manager/staff': { manager: { id: 'm1', code: 'MGR-2', name: 'Priya Sharma' }, rows: [] } });
    render(<Home />, '/manager');
    expect((await screen.findAllByText('Reference: req-mg1')).length).toBeGreaterThan(0);
  });
});

describe('Plan vs actual', () => {
  it('shows each team and each week, and where people are lost', async () => {
    mockApi({ ...common, 'GET /manager/overview': overview });
    render(<Plan />, '/manager/plan');
    expect(await screen.findByText('Week 1 · 1–7 Nov')).toBeInTheDocument();
    expect(screen.getByText('62 (75)')).toBeInTheDocument();
    expect(screen.getByText('65 in 100')).toBeInTheDocument();
    expect(screen.getByText('Short by 2')).toBeInTheDocument();
  });
});

describe('Pipeline', () => {
  it('shows the funnel, reminds the agent of a close-to-refund job seeker and the agents of stuck work', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/pipeline': {
        funnel: { registered: 141, paid: 92, interviewed: 44, offered: 12, placed: 11, daysToFill: 9 },
        closeToRefund: { windowDays: 15, total: 1, jobSeekers: 1, businesses: 0, rows: [{ kind: 'job_seeker', id: 'js1', code: 'JS-00176', name: 'Imran S', trade: 'Security guard', daysLeft: 5, bucket: '0-5', businessName: null, agent: { id: 'ca2', code: 'CA-2', name: 'Vikram S' }, team: 'Team North', standing: 'Offer sent today' }] },
        stuck: [{ kind: 'registrations', label: 'Registration links not finished > 24 h', count: 18, why: 'Most stop at payment', agents: 3 }],
        oldestVacancies: [{ id: 'v1', code: 'VC-00191', trade: 'Cook', business: { id: 'b1', name: 'Sri Sai Hotel' }, area: 'Jayanagar', openDays: 18, shown: 2, selected: 0, accountAgent: { id: 'fa1', name: 'Kiran Kumar' } }],
      },
      'POST /manager/pipeline/remind': { created: true, taskCode: 'FU-1' },
      'POST /manager/pipeline/stuck/registrations/remind': { reminded: 3 },
    });
    render(<Pipeline />, '/manager/pipeline');
    expect(await screen.findByText('9 days')).toBeInTheDocument();
    expect(screen.getByText('Offer sent today')).toBeInTheDocument();
    expect(screen.getByText('2 shown · 0 selected')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remind the agent' }));
    await waitFor(() => expect(api.calls('POST /manager/pipeline/remind')[0].body).toEqual({ kind: 'job_seeker', id: 'js1' }));
    expect(await screen.findByText('Vikram S will call first')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Remind the agents' }));
    expect(await screen.findByText('Reminded 3 agents')).toBeInTheDocument();
  });
});

const agentRow = { staff: { id: 'ca1', code: 'CA-11', name: 'Arun P', role: 'call_agent', isIntern: false }, team: 'Team North', teamLeadId: 'tl2', main: { metric: 'paid', done: 9, target: 45, percent: 20, atThisSpeed: 30 }, pace: 'behind', attendancePercent: 86, lateLogins: 5, lateMinutes: 74, leaveLeft: 1, openFlags: 0 };

describe('Agents and one agent', () => {
  it('lists agents with pace, attendance and late logins', async () => {
    mockApi({ ...common, 'GET /manager/agents': { month: { year: 2026, month: 11, dayOfMonth: 9, daysInMonth: 30 }, rows: [agentRow] } });
    render(<Agents />, '/manager/agents');
    expect(await screen.findByText('20% · 9 of 45')).toBeInTheDocument();
    expect(screen.getByText('5 · 1 h 14 min')).toBeInTheDocument();
    expect(screen.getAllByText('Behind').length).toBeGreaterThan(0);
  });

  it('shows one agent and gives a written warning with a reason', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/agents/ca1': {
        staff: agentRow.staff,
        team: 'Team North',
        teamLeadId: 'tl2',
        teams: [{ id: 'tl1', team: 'Team South', name: 'Ravi Shankar' }, { id: 'tl2', team: 'Team North', name: 'Fatima Z' }],
        month: { year: 2026, month: 11, dayOfMonth: 9, daysInMonth: 30 },
        // Owner, 21 Dec 2026: a call agent's main target is his scorecard points.
        main: { metric: 'points', done: 9, target: 80, atThisSpeed: null, pace: 'behind' },
        lateLogins: 5,
        lateMinutes: 74,
        lostSeconds: 10140,
        leaveLeft: { casual: 1, emergency: 0 },
        registerToPay: 65,
        targets: [{ key: 'paid', label: 'Paid the registration fee', ...f(9, 45, 30, -15, 'short') }],
        attendance: [{ id: 'd1', date: '2026-11-05', loginAt: '2026-11-05T04:35:00Z', lateMinutes: 35, productionSeconds: 25500, dayType: 'full', countsAs: 'Late · 55m short', shortfallSeconds: 3300 }],
        quality: { averageTalkSeconds: 220, callsThisMonth: 212, stuckRegistrations: 4, followUpsOverdue: 6, flags: [] },
        notes: [{ id: 'n1', kind: 'note', text: 'Practise the fee explanation', createdAt: '2026-11-06T06:00:00Z', author: { id: 'tl2', name: 'Fatima Z', role: 'team_lead' } }],
      },
      'POST /manager/people/ca1/notes': { id: 'n2' },
      'POST /staff/ca1/reporting-line': { ok: true },
      'GET /manager/agents/ca1/calls': {
        date: '2026-11-09',
        calls: [{ id: 'c1', code: 'CL-1', at: '2026-11-09T05:00:00Z', direction: 'outbound', answered: true, durationSec: 125, subject: { type: 'job_seeker', id: 'js1', code: 'JS-00011' }, hasRecording: true }],
      },
      'GET /calls/c1/recording': { url: 'https://rec.example/c1.mp3' },
      'GET /scorecards': {
        month: '2026-12', calendarWeek: { startYmd: '2026-12-21', endYmd: '2026-12-26' }, measureOnly: false, scope: 'tree',
        agents: [{ staffId: 'ca1', code: 'CA-1', name: 'Arun P', kind: 'call_agent', teamLeadId: 'tl2', rank: { position: 1, of: 1, metric: 'points' }, period: 'probation_w1', periodLabel: 'Week 1 · 2026-12-21 to 2026-12-26', probation: { day: 1, of: 24, joinedOn: '2026-12-16', startsOn: '2026-12-21', endsOn: '2027-01-16' }, pointsDetail: { value: 9, target: 80, onboardingCapped: false },
          metrics: [{ key: 'points', n: 11, label: 'Points', unit: 'count', better: 'higher', value: 9, target: { min: 80, max: 80, storedMin: 80, storedMax: 80, leadCap: null, workingDays: null }, standing: 'behind', rag: 'red' }] }],
      },
    });
    render(<Agent />, '/manager/agents/ca1', '/manager/agents/:id');
    expect(await screen.findByText('Arun P · call agent · Team North')).toBeInTheDocument();
    // 5 Dec (S12): the agent's calls, with Listen when a recording is kept; Full report opens this person.
    expect(await screen.findByText('JS-00011')).toBeInTheDocument();
    // The tab opens in the click (popup blockers), then gets the signed link.
    const tab = { opener: {} as unknown, location: { href: '' }, close: vi.fn() };
    const open = vi.spyOn(window, 'open').mockReturnValue(tab as unknown as Window);
    await userEvent.click(screen.getByRole('button', { name: 'Listen' }));
    expect(open).toHaveBeenCalledWith('', '_blank');
    await waitFor(() => expect(tab.location.href).toBe('https://rec.example/c1.mp3'));
    expect(tab.opener).toBeNull();
    open.mockRestore();
    expect(screen.getByRole('link', { name: 'Full report' })).toHaveAttribute('href', '/manager/attendance/person/ca1');
    // The call agent's targets are his scorecard (set by the CEO), not the old monthly table.
    expect(screen.getByText('9 of 80')).toBeInTheDocument();
    expect(await screen.findByText('Scorecard · Arun P')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Change target' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Call agent targets (set by the CEO) →' })).toHaveAttribute('href', '/manager/targets/scorecard');
    expect(screen.getByText('Thu 5')).toBeInTheDocument();
    expect(screen.getByText('Practise the fee explanation')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Give a written warning' }));
    let d = await dialog();
    await userEvent.type(within(d).getByLabelText(/What the warning is for/), 'Late five times');
    await userEvent.click(within(d).getByRole('button', { name: 'Give the warning' }));
    await waitFor(() => expect(api.calls('POST /manager/people/ca1/notes')[0].body).toEqual({ kind: 'written_warning', text: 'Late five times' }));
    await userEvent.click(screen.getByRole('button', { name: 'Move to another team' }));
    d = await dialog();
    await userEvent.type(within(d).getByLabelText(/Reason/), 'Balance the teams');
    await userEvent.click(within(d).getByRole('button', { name: 'Move' }));
    await waitFor(() => expect(api.calls('POST /staff/ca1/reporting-line')[0].body).toEqual({ reportsToId: 'tl1', reason: 'Balance the teams' }));
  });
});

describe('Teams and a Team Lead', () => {
  it('shows team scorecards and the reporting tree', async () => {
    mockApi({
      ...common,
      'GET /manager/teams': {
        manager: { id: 'm1', name: 'Priya Sharma' },
        cards: [{ teamLeadId: 'tl1', team: 'Team South', teamLead: { id: 'tl1', name: 'Ravi Shankar', code: 'TL-3' }, callAgents: 3, fieldAgents: 2, callScorecards: { agents: 3, green: 1, amber: 0, red: 2, measureOnly: 0 }, placed: f(7, 25, 23, -2, 'short'), verdict: 'behind', attendancePercent: 97, lostThisWeekSeconds: 15000, requestsWaiting: 1, averageAnswerHours: 3, claimsDecided: 5, claimsOnTime: 5 }],
        reportingTree: [{ teamLeadId: 'tl1', team: 'Team South', teamLead: 'Ravi Shankar', agents: [{ id: 'ca1', name: 'Deepa Nair', role: 'call_agent', isIntern: false }] }],
        unassigned: [],
        table: [{ teamLeadId: 'tl1', team: 'Team South', registered: 88, paid: 58, businessesSignedUp: 10, interviewsDone: 27, placed: 7, lateLogins: 6, openFlags: 1 }],
      },
    });
    render(<Teams />, '/manager/teams');
    expect(await screen.findByText('7 of 25 placed · at this speed 23')).toBeInTheDocument();
    // Owner, 21 Dec 2026: the team's call agents on their scorecard points target.
    expect(screen.getByText('1 on target · 2 behind')).toBeInTheDocument();
    expect(screen.getByText('Deepa Nair (call)')).toBeInTheDocument();
    expect(screen.getByText('5 of 5')).toBeInTheDocument();
  });

  it("shows a Team Lead's members and own work", async () => {
    mockApi({
      ...common,
      'GET /manager/teams/tl2': {
        teamLead: { id: 'tl2', code: 'TL-4', name: 'Fatima Z' },
        team: 'Team North',
        placed: f(4, 20, 13, -7, 'short'),
        attendancePercent: 91,
        lostThisWeekSeconds: 41700,
        averageAnswerHours: 19,
        requestsWaiting: 2,
        claimsDecided: 4,
        claimsOnTime: 3,
        members: [{ staff: { id: 'fa2', code: 'FA-2', name: 'Meena R', role: 'field_agent', isIntern: true }, percent: 17, pace: 'behind', lateLogins: 1, lateMinutes: 5, leaveLeft: 2 }],
        ownWork: { workedDays: 8, expectedDays: 8, lateLogins: 0, loginCodesGiven: 41, visitsAssigned: 18, visitsOpen: 6, claimsLateHours: [52], leave: [] },
        notes: [],
      },
    });
    render(<TeamLead />, '/manager/teams/tl2', '/manager/teams/:id');
    expect(await screen.findByText('Team North · Fatima Z')).toBeInTheDocument();
    expect(screen.getByText('13 of 20')).toBeInTheDocument();
    expect(screen.getByText('Field (intern)')).toBeInTheDocument();
    expect(screen.getByText('1 decided late (52 h)')).toBeInTheDocument();
    // Owner, 21 Dec 2026: with no end-of-day note sent yet the panel says so.
    expect(screen.getByText(/No note sent yet\. Fatima sends one from the Day report before 6:30 PM\./)).toBeInTheDocument();
  });

  it("shows the Team Lead's end-of-day notes: went well, stuck, needs from you (owner, 21 Dec 2026)", async () => {
    mockApi({
      ...common,
      'GET /manager/teams/tl2': {
        teamLead: { id: 'tl2', code: 'TL-4', name: 'Fatima Z' },
        team: 'Team North',
        placed: f(4, 20, 13, -7, 'short'),
        attendancePercent: 91,
        lostThisWeekSeconds: 0,
        averageAnswerHours: null,
        requestsWaiting: 0,
        claimsDecided: 0,
        claimsOnTime: 0,
        members: [],
        ownWork: { workedDays: 8, expectedDays: 8, lateLogins: 0, loginCodesGiven: 0, visitsAssigned: 0, visitsOpen: 0, claimsLateHours: [], leave: [] },
        notes: [],
        dayNotes: [
          { id: 'n2', date: '2026-12-22', wentWell: 'Asha closed two payments', stuck: 'Three owners did not pick up', needFromManager: 'A second headset', sentAt: '2026-12-22T12:40:00Z', sentLate: false },
          { id: 'n1', date: '2026-12-21', wentWell: 'Everyone logged in on time', stuck: '', needFromManager: '', sentAt: '2026-12-21T13:10:00Z', sentLate: true },
        ],
      },
    });
    render(<TeamLead />, '/manager/teams/tl2', '/manager/teams/:id');
    expect(await screen.findByRole('heading', { name: "Fatima's end-of-day notes" })).toBeInTheDocument();
    const notes = screen.getAllByTestId('day-note');
    expect(notes).toHaveLength(2);
    expect(within(notes[0]).getByText('Asha closed two payments')).toBeInTheDocument();
    expect(within(notes[0]).getByText('Three owners did not pick up')).toBeInTheDocument();
    expect(within(notes[0]).getByText('A second headset')).toBeInTheDocument();
    expect(within(notes[0]).queryByText('Sent after 6:30 PM')).toBeNull();
    expect(within(notes[1]).getByText('Sent after 6:30 PM')).toBeInTheDocument();
  });
});

const staffResponse = {
  manager: { id: 'm1', name: 'Priya Sharma' },
  rows: [
    { id: 'tl1', code: 'TL-3', name: 'Ravi Shankar', role: 'team_lead', isIntern: false, team: 'Team South', teamLeadId: 'tl1', reportsTo: { id: 'm1', name: 'Priya Sharma', role: 'manager', isYou: true }, state: 'active', locked: null, pendingDevice: null, approvedDevices: [], joinedOn: null },
    { id: 'ca9', code: 'CA-9', name: 'Arun P', role: 'call_agent', isIntern: false, team: 'Team North', teamLeadId: 'tl2', reportsTo: { id: 'tl2', name: 'Fatima Z', role: 'team_lead', isYou: false }, state: 'locked', locked: { byManager: false, until: '2026-11-09T13:00:00Z', reason: '5 wrong passwords' }, pendingDevice: null, approvedDevices: [], joinedOn: null },
  ],
  reportsToOptions: [
    { id: 'tl1', name: 'Ravi Shankar', role: 'team_lead', team: 'Team South' },
    { id: 'tl2', name: 'Fatima Z', role: 'team_lead', team: 'Team North' },
    { id: 'tl4', name: 'Kiran New', role: 'team_lead', team: 'Team East', notSignedInYet: true },
    { id: 'm1', name: 'Priya Sharma', role: 'manager', team: null },
  ],
  creatableRoles: ['team_lead', 'call_agent', 'field_agent'],
};

describe('Staff & access', () => {
  it('gives a new temporary password (shown once) and resets sign-in completely; unlocks with a reason', async () => {
    const temp = { staff: { id: 'tl1', code: 'TL-3', name: 'Ravi Shankar', role: 'team_lead' }, tempPassword: 'K7M4-Q2PX', tempPasswordExpiresAt: '2026-11-10T12:30:00Z' };
    const api = mockApi({
      ...common,
      'GET /manager/staff': staffResponse,
      'POST /staff/tl1/temp-password': temp,
      'POST /staff/tl1/reset-sign-in': { ...temp, tempPassword: 'Q2PX-K7M4' },
      'POST /staff/ca9/unlock': { success: true },
    });
    render(<Staff />, '/manager/staff');
    expect((await screen.findAllByText('Locked · 5 wrong passwords')).length).toBeGreaterThan(0);
    const row = screen.getByText('Ravi Shankar').closest('tr') as HTMLElement;
    await userEvent.click(await menuItem(row, 'Access', 'New temporary password'));
    let d = await dialog();
    expect(within(d).getByText(/replaces any earlier one/)).toBeInTheDocument();
    await userEvent.click(within(d).getByRole('button', { name: 'New temporary password' }));
    await waitFor(() => expect(api.calls('POST /staff/tl1/temp-password')).toHaveLength(1));
    expect(await screen.findByTestId('temp-password')).toHaveTextContent('K7M4-Q2PX');
    // A Team Lead's temporary password is read out on a call: Copy only, never a WhatsApp link.
    expect(screen.queryByTestId('temp-password-whatsapp')).toBeNull();
    expect(screen.getByTestId('temp-password-read-out')).toHaveTextContent(/Read it to them on a call/);
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    await userEvent.click(await menuItem(row, 'Access', 'Reset sign-in completely'));
    d = await dialog();
    await userEvent.click(within(d).getByRole('button', { name: 'Reset sign-in completely' }));
    await waitFor(() => expect(api.calls('POST /staff/tl1/reset-sign-in')).toHaveLength(1));
    expect(await screen.findByTestId('temp-password')).toHaveTextContent('Q2PX-K7M4');
    await userEvent.click(screen.getByRole('button', { name: 'Done' }));

    const locked = screen.getByText('Arun P').closest('tr') as HTMLElement;
    await userEvent.click(await menuItem(locked, 'Access', 'Unlock'));
    d = await dialog();
    await userEvent.type(within(d).getByLabelText(/Reason/), 'Checked with him');
    await userEvent.click(within(d).getByRole('button', { name: 'Unlock' }));
    await waitFor(() => expect(api.calls('POST /staff/ca9/unlock')[0].body).toEqual({ reason: 'Checked with him' }));
  });

  it('5 Dec (S7): Deactivate needs a reason; people who left show under "Left / inactive" with Reactivate', async () => {
    const left = { ...staffResponse.rows[0], id: 'ca7', code: 'CA-7', name: 'Gone Agent', role: 'call_agent', state: 'deactivated', locked: null, pendingDevice: null, approvedDevices: [], leftOn: '2026-11-08T06:00:00Z', leftReason: 'Left on 8 Nov' };
    const api = mockApi({
      ...common,
      'GET /manager/staff': { ...staffResponse, leftRows: [left] },
      'POST /staff/tl1/deactivate': { staff: {}, sessionsRevoked: 0 },
      'POST /staff/ca7/reactivate': { staff: { id: 'ca7', code: 'CA-7', name: 'Gone Agent', role: 'call_agent' }, tempPassword: 'K7M4-Q2PX', tempPasswordExpiresAt: '2026-11-10T12:30:00Z' },
    });
    render(<Staff />, '/manager/staff');
    const row = (await screen.findByText('Ravi Shankar')).closest('tr') as HTMLElement;
    expect(screen.queryByText('Gone Agent')).toBeNull();
    await userEvent.click(await menuItem(row, 'Access', 'Deactivate'));
    const d = await dialog();
    expect(within(d).getByRole('button', { name: 'Deactivate' })).toBeDisabled();
    await userEvent.type(within(d).getByLabelText(/Why/), 'Left on 5 Dec');
    await userEvent.click(within(d).getByRole('button', { name: 'Deactivate' }));
    await waitFor(() => expect(api.calls('POST /staff/tl1/deactivate')[0].body).toEqual({ reason: 'Left on 5 Dec' }));

    await userEvent.click(screen.getByRole('checkbox', { name: /Show people who left/ }));
    const goneRow = (await screen.findByText('Gone Agent')).closest('tr') as HTMLElement;
    expect(within(goneRow).getByText(/Left \/ inactive/)).toBeInTheDocument();
    // 5 Dec (TL / Manager test): the reason typed at deactivation is on the row.
    expect(within(goneRow).getByText(/Left on 8 Nov/)).toBeInTheDocument();
    await userEvent.click(within(goneRow).getByRole('button', { name: /Reactivate/ }));
    const r = await dialog();
    await userEvent.click(within(r).getAllByRole('button', { name: /Reactivate/ }).pop()!);
    await waitFor(() => expect(api.calls('POST /staff/ca7/reactivate')).toHaveLength(1));
  });

  it('adds an intern field agent under a Team Lead (one not signed in yet is offered), with a start date, and shows the temporary password', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/staff': staffResponse,
      'POST /staff': { staff: { id: 'fa31', code: 'FA-0031', name: 'Meena R', role: 'field_agent' }, tempPassword: 'K7M4-Q2PX', tempPasswordExpiresAt: '2026-11-10T12:30:00Z' },
    });
    render(<Staff />, '/manager/staff');
    await screen.findAllByText('Ravi Shankar');
    expect(screen.getByRole('option', { name: /Kiran New · Team Lead · .* \(not signed in yet\)/ })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText(/Full name/), 'Meena R');
    const roles = screen.getAllByLabelText(/^Role/);
    await userEvent.selectOptions(roles[roles.length - 1], 'field_agent:intern');
    await userEvent.selectOptions(screen.getByLabelText(/Reports to/), 'tl2');
    await userEvent.click(screen.getByRole('button', { name: 'Add · get temporary password' }));
    await waitFor(() => expect(api.calls('POST /staff')[0].body).toEqual({ name: 'Meena R', role: 'field_agent', teamLeadId: 'tl2', intern: true, joinedOn: '2026-11-09' }));
    expect(await screen.findByTestId('temp-password')).toHaveTextContent('K7M4-Q2PX');
    expect(screen.getByTestId('temp-password-whatsapp').getAttribute('href')).toContain('wa.me');
    // An answer without the server's addresses (an older server) names this page's own address, never a fixed host.
    expect(decodeURIComponent(screen.getByTestId('temp-password-whatsapp').getAttribute('href') ?? '')).toContain(`Open ${window.location.host}/login (field agents: ${window.location.host}/field)`);
    expect(screen.queryByTestId('temp-password-read-out')).toBeNull();
  });
});

describe('Attendance and leave', () => {
  it('shows the day and changes a day with a reason', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/attendance': {
        from: '2026-11-09',
        to: '2026-11-09',
        singleDay: true,
        rows: [{ staff: { id: 'ca1', code: 'CA-1', name: 'Rahul M', role: 'call_agent', isIntern: false }, team: 'Team South', dayId: 'day1', loginAt: '2026-11-09T04:11:00Z', logoutAt: null, dayType: 'open', countsAs: 'Working', change: null, productionSeconds: 23400, lateMinutes: 11, lateDays: 1, fullDays: 0, halfDays: 0, absentDays: 0, leaveDays: 0, lostSeconds: 0 }],
        summary: { people: 16, atWork: 14, lateLogins: 3, missing: 1, lostSeconds: 0, lostTodaySeconds: 22800, lostThisWeekSeconds: 56700 },
      },
      'POST /attendance/days/day1/day-type': { ok: true },
    });
    render(<Attendance />, '/manager/attendance');
    expect(await screen.findByText('14 / 16')).toBeInTheDocument();
    expect(screen.getByText('6h 20m')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Change day…' }));
    const d = await dialog();
    await userEvent.selectOptions(within(d).getByLabelText(/Counts as/), 'half');
    await userEvent.type(within(d).getByLabelText(/Reason/), 'Left early, approved');
    await userEvent.click(within(d).getByRole('button', { name: 'Change' }));
    await waitFor(() => expect(api.calls('POST /attendance/days/day1/day-type')[0].body).toEqual({ dayType: 'half', reason: 'Left early, approved' }));
    expect(screen.getByRole('link', { name: "One person's report · Rahul M" })).toHaveAttribute('href', '/manager/attendance/person/ca1');
  });

  it("one person's report for a Manager: their own people, breaks per day, back to Attendance", async () => {
    const api = mockApi({
      ...common,
      'GET /attendance/report': {
        staff: { id: 'ca1', code: 'CA-1', name: 'Rahul M', role: 'call_agent' },
        from: '2026-11-01',
        to: '2026-11-09',
        lateLogins: { count: 0, days: [] },
        days: [{ id: 'd1', date: '2026-11-09', dayType: 'full', loginAt: '2026-11-09T04:00:00Z', logoutAt: '2026-11-09T13:00:00Z', lateMinutes: 0, productionSeconds: 28800, breakOverSeconds: 0, breakCount: 3, extraBreaks: 1, idleSeconds: 0, shortfallSeconds: 0, makeUpSeconds: 0, hoursLostSeconds: 0, leaveKind: null, change: null }],
        totals: { productionSeconds: 28800, hoursLostSeconds: 0, lateLogins: 0, absentDays: 0, shortfallSeconds: 0, makeUpSeconds: 0 },
      },
      'GET /attendance/leave/balance': { casual: { left: 1 }, emergency: { left: 1 } },
      'GET /manager/staff': { rows: [{ id: 'ca1', name: 'Rahul M', role: 'call_agent', state: 'active' }] },
    });
    const { default: Person } = await import('../../ceo/C-Att-Person');
    render(<Person />, '/manager/attendance/person/ca1', '/manager/attendance/person/:staffId');
    expect(await screen.findByText('3 · 1 extra')).toBeInTheDocument();
    expect(api.calls('GET /manager/staff')).toHaveLength(1);
    expect(api.calls('GET /ceo/team')).toHaveLength(0);
    expect(screen.getAllByRole('link', { name: /Attendance/ }).some((a) => a.getAttribute('href') === '/manager/attendance')).toBe(true);
  });

  it('shows who is off, heavy planned leave and balances', async () => {
    mockApi({
      ...common,
      'GET /manager/leave': {
        month: '2026-11',
        summary: { offToday: 1, offNext7: 4, withTeamLeads: 1, waitingForYou: 3, atOrOver3: 1 },
        off: [{ id: 'l1', staff: { id: 'tl1', name: 'Ravi Shankar', role: 'team_lead', isIntern: false }, team: 'Team South', kind: 'casual', from: '2026-11-12', to: '2026-11-13', days: 2, status: 'pending', where: 'With the Manager', withTeamLead: false, withManager: true, decidedBy: null, waitingHours: 5 }],
        heavy: [{ staff: { id: 'ca2', name: 'Vikram S', role: 'call_agent', isIntern: false }, team: 'Team North', taken: 2, takenDates: [], pending: 5, wouldBe: 7, requestId: 'l2' }],
        balances: [{ staff: { id: 'ca1', name: 'Deepa Nair', role: 'call_agent', isIntern: false }, team: 'Team South', plannedLeft: 2, emergencyLeft: 2, plannedUsedThisMonth: 0, emergencyUsedThisMonth: 0 }],
      },
    });
    render(<Leave />, '/manager/leave');
    expect(await screen.findByText('Waiting · you')).toBeInTheDocument();
    expect(screen.getByText('Asking for 5 more · would be 7 · you decide')).toBeInTheDocument();
    expect(screen.getByText('Deepa Nair')).toBeInTheDocument();
  });
});

describe('Work boards', () => {
  it('call center lists call agents with today\'s counts', async () => {
    mockApi({
      ...common,
      'GET /manager/call-center': {
        summary: { onCallsNow: 3, calls: 190, connectPercent: 49, registrations: 15, followUpsOverdue: 5, missedIncoming: 2, averageTalkSeconds: 200 },
        rows: [{ staff: { id: 'ca1', code: 'CA-1', name: 'Deepa Nair', role: 'call_agent', isIntern: false }, team: 'Team South', now: { status: 'available', since: null, overBreak: false, idleSeconds: 0 }, calls: 58, answered: 31, connectPercent: 53, talkSeconds: 7560, registered: 6, paid: 3, followUpsOverdue: 0 }],
        overdueFollowUps: [],
        missed: [],
      },
    });
    render(<CallCenter />, '/manager/call-center');
    expect(await screen.findByText('190')).toBeInTheDocument();
    expect(screen.getByText('2h 06m')).toBeInTheDocument();
  });

  it('field ops assigns a visit request', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/field-ops': {
        summary: { visits: 15, onboarded: 3, requestsToAssign: 1, shortVisitsFlagged: 2, proofProblems: 0 },
        visitsByTeam: [{ teamLeadId: 'tl2', team: 'Team North', visitsThisWeek: 21 }],
        rows: [],
        requests: [{ id: 'a1', business: { id: 'b1', code: 'BZ-1', name: 'Annapoorna Mess', locality: 'Jayanagar' }, purpose: 'verification', createdAt: NOW.toISOString(), suggested: null }],
        agents: [{ id: 'fa1', name: 'Kiran Kumar', onLeave: false }],
      },
      'POST /businesses/b1/visit-assignments/a1/assign': { ok: true },
    });
    render(<FieldOps />, '/manager/field-ops');
    expect(await screen.findByText('Annapoorna Mess · Jayanagar')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    const d = await dialog();
    await userEvent.click(within(d).getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(api.calls('POST /businesses/b1/visit-assignments/a1/assign')[0].body).toEqual({ assignedStaffId: 'fa1' }));
  });

  it('flags: resolves a quality flag and sends another to the CEO with a note', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/flags': {
        summary: { open: 3, forCeo: 1, resolvedThisMonth: 7 },
        rows: [
          { id: 'f1', code: 'RF-1', kind: 'visit_short', title: 'Short visit', subjectType: 'staff', subjectId: 'x', details: null, raisedAt: NOW.toISOString(), staff: { id: 'fa3', code: 'FA-3', name: 'Arun S', role: 'field_agent' }, team: 'Team North', isIntern: false, ownerRole: 'team_lead', goesToCeo: false, escalated: null, canResolve: true, canEscalate: false },
          { id: 'f2', code: 'RF-2', kind: 'duplicate_business', title: 'Possible duplicate business', subjectType: 'business', subjectId: 'b', details: null, raisedAt: NOW.toISOString(), staff: null, team: null, isIntern: false, ownerRole: 'manager', goesToCeo: false, escalated: null, canResolve: true, canEscalate: true },
          { id: 'f3', code: 'RF-3', kind: 'visits_too_far_apart', title: 'Two shops too far apart', subjectType: 'staff', subjectId: 'y', details: null, raisedAt: NOW.toISOString(), staff: { id: 'fa3', code: 'FA-3', name: 'Arun S', role: 'field_agent' }, team: 'Team North', isIntern: false, ownerRole: 'ceo', goesToCeo: true, escalated: { at: NOW.toISOString(), by: { id: 'm1', name: 'Priya Sharma', role: 'manager' }, note: 'Pattern' }, canResolve: false, canEscalate: false },
        ],
      },
      'POST /manager/flags/f1/resolve': { ok: true },
      'POST /manager/flags/f2/escalate': { ok: true },
    });
    const { container } = render(<Flags />, '/manager/flags');
    expect(await screen.findByText('Sent to the CEO')).toBeInTheDocument();
    expect(screen.getByText('No one in particular')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/₹/);
    await userEvent.click(screen.getAllByRole('button', { name: 'Resolve' })[0]);
    let d = await dialog();
    await userEvent.type(within(d).getByLabelText(/What you found/), 'Owner was out');
    await userEvent.click(within(d).getByRole('button', { name: 'Resolve' }));
    await waitFor(() => expect(api.calls('POST /manager/flags/f1/resolve')[0].body).toEqual({ resolution: 'Owner was out', status: 'resolved' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send to CEO' }));
    d = await dialog();
    const send = within(d).getByRole('button', { name: 'Send to CEO' });
    expect(send).toBeDisabled();
    await userEvent.type(within(d).getByLabelText(/Note for the CEO/), 'Same owner, two names');
    await userEvent.click(send);
    await waitFor(() => expect(api.calls('POST /manager/flags/f2/escalate')[0].body).toEqual({ note: 'Same owner, two names' }));
  });
});

const pv = (o: Record<string, number | null>) => ({ registered: null, paid: null, businessesSignedUp: null, vacancies: null, interviewsDone: null, placed: null, repeatBusinesses: null, leftWithin30: null, ...o });
const splitPlan = {
  company: pv({ registered: 400, paid: 320, businessesSignedUp: 60, placed: 45 }),
  teams: [{ teamLeadId: 'tl1', team: 'Team South', teamLead: 'Ravi Shankar', split: pv({ registered: 225, paid: 180, businessesSignedUp: 33, placed: 25 }), agents: pv({ paid: 45 }) }],
  otherTeams: pv({ registered: 175, paid: 140, businessesSignedUp: 27, placed: 20 }),
  total: pv({ registered: 400, paid: 320, businessesSignedUp: 60, placed: 45 }),
  difference: pv({ registered: 0, paid: 0, businessesSignedUp: 0, placed: 0 }),
};

describe('Targets, reports, login codes, notifications', () => {
  it("targets: splits the CEO's plan into teams and shows whether it adds up", async () => {
    const api = mockApi({
      ...common,
      'GET /manager/targets': { year: 2026, month: 11, editable: true, previous: { year: 2026, month: 10, targets: 0 }, whole: {}, teams: [{ teamLeadId: 'tl1', team: 'Team South', candidatesActivated: null, vacanciesCaptured: null, placementsClosed: null, repeatBusinesses: null }], plan: splitPlan, agents: [], leaderboard: [] },
      'PUT /manager/targets/split': { created: 0, updated: 1, unchanged: 0 },
    });
    const { container } = render(<Targets />, '/manager/targets');
    expect(await screen.findByText('Teams under other Managers')).toBeInTheDocument();
    expect(screen.getByText('CEO plan · whole team')).toBeInTheDocument();
    expect(screen.getAllByText('Adds up')).toHaveLength(4);
    const paid = screen.getByLabelText('Paid for Team South');
    await userEvent.clear(paid);
    await userEvent.type(paid, '170');
    expect(screen.getByText('10 still to split')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save split' }));
    await waitFor(() => expect(api.calls('PUT /manager/targets/split')[0].body).toEqual({ year: 2026, month: 11, rows: [{ teamLeadId: 'tl1', paid: 170 }] }));
    expect(container.textContent).not.toMatch(/₹/);
  });

  it('targets: the automatic split shows Automatic / Set by hand, resets a value, flags a team and transfers a target', async () => {
    const autoPlan = {
      ...splitPlan,
      automatic: true,
      share: pv({ registered: 225, paid: 180, businessesSignedUp: 33, placed: 25 }),
      teams: [{ ...splitPlan.teams[0], handSet: ['paid'], flags: ['No field agents in Team South for placements: 25 stays with the team'] }],
    };
    // Owner, 21 Dec 2026: the monthly numbers here are field agents'; call agents show their scorecard instead.
    const agent = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
      staff: { id, code: id, name, role: 'field_agent', isIntern: false },
      team: 'Team South',
      teamLeadId: 'tl1',
      targetId: `t-${id}`,
      target: { candidatesActivated: null, vacanciesCaptured: null, placementsClosed: 9, repeatBusinesses: 2 },
      main: { metric: 'placed', done: 1, target: 9, percent: 11 },
      pace: 'behind',
      handSet: [],
      ...extra,
    });
    const caller = {
      ...agent('ca1', 'Ravi Call'),
      staff: { id: 'ca1', code: 'ca1', name: 'Ravi Call', role: 'call_agent', isIntern: false },
      target: { candidatesActivated: 90, vacanciesCaptured: 4, placementsClosed: null, repeatBusinesses: null },
      main: { metric: 'points', done: 18, target: 80, percent: 23 },
      scorecard: { staffId: 'ca1', period: 'probation_w1', periodLabel: 'Week 1 · 2026-12-21 to 2026-12-26', fromYmd: '2026-12-21', toYmd: '2026-12-26', probation: null, points: 18, pointsTarget: 80, pointsPercent: 23, rag: 'red', standing: 'behind', withTarget: 10, onTarget: 3, behind: 7 },
    };
    const api = mockApi({
      ...common,
      'GET /manager/targets': {
        year: 2026,
        month: 11,
        editable: true,
        previous: { year: 2026, month: 10, targets: 0 },
        whole: {},
        teams: [{ teamLeadId: 'tl1', team: 'Team South', candidatesActivated: null, vacanciesCaptured: null, placementsClosed: 18, repeatBusinesses: 4 }],
        plan: autoPlan,
        agents: [caller, agent('fa1', 'Deepa Nair', { handSet: ['placementsClosed'] }), agent('fa2', 'Arun Kumar')],
        left: [{ staff: { id: 'fa9', code: 'fa9', name: 'Gone Agent', role: 'field_agent' }, target: { candidatesActivated: null, vacanciesCaptured: null, placementsClosed: 5, repeatBusinesses: null } }],
        leaderboard: [],
      },
      'POST /manager/targets/reset': { reset: ['placementsClosed'] },
      'POST /manager/targets/transfer': { moved: { placementsClosed: 20 }, from: 'fa9', to: 'fa2' },
    });
    render(<Targets />, '/manager/targets');
    expect(await screen.findByText('Your share · by agents in your teams')).toBeInTheDocument();
    expect(screen.getByText('No field agents in Team South for placements: 25 stays with the team')).toBeInTheDocument();
    expect(screen.getAllByText('Set by hand').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Automatic').length).toBeGreaterThan(0);
    // The call agent: his scorecard, no monthly inputs, no transfer.
    expect(screen.getAllByText('18 of 80 points').length).toBeGreaterThan(0);
    expect(screen.queryByLabelText('Paid registrations for Ravi Call')).toBeNull();
    expect(screen.getByRole('link', { name: 'call agent targets' })).toHaveAttribute('href', '/manager/targets/scorecard');
    await userEvent.click(screen.getByRole('button', { name: 'Reset Placements for Deepa Nair to automatic' }));
    await waitFor(() => expect(api.calls('POST /manager/targets/reset')[0].body).toEqual({ year: 2026, month: 11, kind: 'agent', id: 'fa1', key: 'placementsClosed' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reset Paid for Team South to automatic' }));
    await waitFor(() => expect(api.calls('POST /manager/targets/reset')[1].body).toEqual({ year: 2026, month: 11, kind: 'team', id: 'tl1', key: 'paid' }));
    // A leaver's unreached part goes to an agent of the same kind.
    expect(screen.getByText('Left this month')).toBeInTheDocument();
    const buttons = screen.getAllByRole('button', { name: 'Transfer target' });
    await userEvent.click(buttons[buttons.length - 1]);
    const d = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(d).getByLabelText('Agent who receives the target'), 'fa2');
    await userEvent.click(within(d).getByRole('button', { name: 'Transfer' }));
    await waitFor(() => expect(api.calls('POST /manager/targets/transfer')[0].body).toEqual({ year: 2026, month: 11, fromStaffId: 'fa9', toStaffId: 'fa2' }));
    expect(await screen.findByText('Target transferred · 20 moved')).toBeInTheDocument();
  });

  it('targets: saves an edited agent target and copies from last month', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/targets': {
        year: 2026,
        month: 11,
        editable: true,
        previous: { year: 2026, month: 10, targets: 2 },
        whole: { candidatesActivated: 45, vacanciesCaptured: null, placementsClosed: null, repeatBusinesses: null },
        teams: [{ teamLeadId: 'tl1', team: 'Team South', candidatesActivated: 45, vacanciesCaptured: null, placementsClosed: null, repeatBusinesses: null }],
        plan: splitPlan,
        agents: [{ staff: { id: 'fa1', code: 'FA-1', name: 'Deepa Nair', role: 'field_agent', isIntern: false }, team: 'Team South', teamLeadId: 'tl1', targetId: 't1', target: { candidatesActivated: null, vacanciesCaptured: null, placementsClosed: 45, repeatBusinesses: null }, main: { metric: 'placed', done: 27, target: 45, percent: 60 }, pace: 'on_pace' }],
        leaderboard: [
          { position: 1, staff: { id: 'ca1', code: 'CA-1', name: 'Ravi Call', role: 'call_agent', isIntern: false }, team: 'Team South', main: { metric: 'points', done: 18, target: 80, percent: 23 }, scorecard: { staffId: 'ca1', period: 'probation_w1', periodLabel: 'Week 1 · 2026-12-21 to 2026-12-26', fromYmd: '2026-12-21', toYmd: '2026-12-26', probation: null, points: 18, pointsTarget: 80, pointsPercent: 23, rag: 'red', standing: 'behind', withTarget: 10, onTarget: 3, behind: 7 } },
          { position: 2, staff: { id: 'fa1', code: 'FA-1', name: 'Deepa Nair', role: 'field_agent', isIntern: false }, team: 'Team South', main: { metric: 'placed', done: 27, target: 45, percent: 60 } },
        ],
      },
      'PUT /manager/targets': { created: 0, updated: 1, skipped: 0 },
      'POST /manager/targets/copy': { copied: 2, skipped: [] },
    });
    render(<Targets />, '/manager/targets');
    const input = await screen.findByLabelText('Placements for Deepa Nair');
    await userEvent.clear(input);
    await userEvent.type(input, '50');
    await userEvent.click(screen.getByRole('button', { name: 'Save targets' }));
    await waitFor(() => expect(api.calls('PUT /manager/targets')[0].body).toEqual({ year: 2026, month: 11, rows: [{ staffId: 'fa1', placementsClosed: 50 }] }));
    await userEvent.click(screen.getByRole('button', { name: 'Copy from October' }));
    await waitFor(() => expect(api.calls('POST /manager/targets/copy')[0].body).toEqual({ fromYear: 2026, fromMonth: 10, toYear: 2026, toMonth: 11 }));
    expect(screen.getByText('27 placements')).toBeInTheDocument();
    expect(screen.getByText('18 of 80 points')).toBeInTheDocument();
    expect(screen.getByText('23%')).toBeInTheDocument();
  });

  it('weekly reports: one row per week and each team\'s last week', async () => {
    mockApi({
      ...common,
      'GET /manager/reports/weekly': {
        rows: [{ from: '2026-11-02T18:30:00Z', to: '2026-11-09T18:29:59Z', startDay: '2026-11-03', registered: 93, paid: 62, businessesSignedUp: 10, interviewsDone: 36, placed: 8, attendancePercent: 96, lostSeconds: 34200, placementTarget: 10, reached: false }],
        lastWeek: { from: '', to: '' },
        teams: [{ teamLeadId: 'tl1', team: 'Team South', teamLead: 'Ravi', placed: 5, placementPlan: 6, paid: 38, attendancePercent: 97, lateLogins: 4, best: { staff: { id: 'fa1', name: 'Kiran Kumar' }, placed: 3, paid: 2 }, needsHelp: null }],
      },
    });
    render(<Reports />, '/manager/reports');
    expect(await screen.findByText('93')).toBeInTheDocument();
    expect(screen.getByText('Short')).toBeInTheDocument();
    expect(screen.getByText('5 (plan 6)')).toBeInTheDocument();
  });

  it('login codes: shows the code to read out for a waiting request', async () => {
    const api = mockApi({
      ...common,
      'GET /login-codes/pending': [{ id: 'r1', createdAt: NOW.toISOString(), expiresAt: '2026-11-09T12:35:00Z', staff: { id: 'tl1', name: 'Ravi Shankar', code: 'TL-3', role: 'team_lead' }, staffDevice: { id: 'd1', label: 'Office PC 1', platform: 'Windows' } }],
      'GET /manager/login-codes': { summary: { waiting: 1, codesToday: 6, locked: 0 }, codes: [{ id: 'c1', at: '2026-11-09T03:52:00Z', to: { id: 'tl1', name: 'Ravi Shankar', code: 'TL-3' }, givenBy: { id: 'm1', name: 'Priya Sharma', role: 'manager', isYou: true }, device: 'Office PC 1', used: true }] },
      'POST /login-codes/r1/reveal': { code: '503827' },
    });
    render(<LoginCodes />, '/manager/login-codes');
    expect((await screen.findAllByText('Priya (you)')).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Show code' }));
    expect(await screen.findByText('5 0 3 8 2 7')).toBeInTheDocument();
    expect(api.calls('POST /login-codes/r1/reveal')).toHaveLength(1);
    // Owner, 17 Dec 2026: × closes the shown code.
    await userEvent.click(screen.getByRole('button', { name: 'Close the code' }));
    expect(screen.queryByText('5 0 3 8 2 7')).not.toBeInTheDocument();
  });

  it('notifications: filters by type', async () => {
    mockApi({
      ...common,
      'GET /notifications': { openCount: 1, unseenCount: 0, total: 2, items: [
        { id: 'n1', kind: 'leave_request', title: 'Ravi Shankar asked for 2 days off', body: '12–13 Nov', link: '/manager/requests', subjectType: 'leave', subjectId: 'l1', status: 'open', seen: true, createdAt: NOW.toISOString(), seenAt: null, clearedAt: null, clearedReason: null, clearedBy: null },
        { id: 'n2', kind: 'review_flag', title: '2 shop visits under 3 minutes', body: null, link: '/manager/flags', subjectType: 'flag', subjectId: 'f1', status: 'open', seen: true, createdAt: NOW.toISOString(), seenAt: null, clearedAt: null, clearedReason: null, clearedBy: null },
      ] },
    });
    render(<Notifications />, '/manager/notifications');
    expect(await screen.findByText('Ravi Shankar asked for 2 days off')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'Quality');
    expect(screen.queryByText('Ravi Shankar asked for 2 days off')).not.toBeInTheDocument();
    expect(screen.getByText('2 shop visits under 3 minutes')).toBeInTheDocument();
  });

  it('notifications: WhatsApp waiting is its own type, not "People" (S18, 5 Dec)', async () => {
    mockApi({
      ...common,
      'GET /notifications': { openCount: 2, unseenCount: 0, total: 2, items: [
        { id: 'n1', kind: 'whatsapp_waiting', title: 'WhatsApp unanswered for 2 hours', body: null, link: '/manager/whatsapp', subjectType: 'whatsapp', subjectId: 'w1', status: 'open', seen: true, createdAt: NOW.toISOString(), seenAt: null, clearedAt: null, clearedReason: null, clearedBy: null },
        { id: 'n2', kind: 'break_overrun', title: 'Ravi is 20 minutes over his break', body: null, link: null, subjectType: 'staff', subjectId: 's1', status: 'open', seen: true, createdAt: NOW.toISOString(), seenAt: null, clearedAt: null, clearedReason: null, clearedBy: null },
      ] },
    });
    render(<Notifications />, '/manager/notifications');
    expect(await screen.findByText('WhatsApp unanswered for 2 hours')).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'People');
    expect(screen.queryByText('WhatsApp unanswered for 2 hours')).not.toBeInTheDocument();
    await userEvent.selectOptions(screen.getByLabelText('Type'), 'WhatsApp and calls');
    expect(screen.getByText('WhatsApp unanswered for 2 hours')).toBeInTheDocument();
    expect(screen.queryByText('Ravi is 20 minutes over his break')).not.toBeInTheDocument();
  });

  it('rev 169: ID cards no other Team Lead of the city can check wait for the Manager, who opens one and decides', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/flags': { summary: { open: 0, forCeo: 0, resolvedThisMonth: 0 }, rows: [] },
      'GET /identity/other-id/waiting': {
        rows: [{ subjectType: 'job_seeker', person: { id: 'w1', code: 'JS-00410', name: 'Anil R', city: 'Mysuru' }, registeredBy: { name: 'Kiran', role: 'team_lead' }, hasSelfie: true, method: 'voter_id', idNumberLast4: '4567', sentAt: NOW.toISOString(), photoKept: true }],
      },
      'GET /identity/job-seekers/w1/aadhaar-check': {
        check: {
          method: 'voter_id', status: 'pending', verifiedByUidai: false, maskedReference: null, checkedAt: NOW.toISOString(), idNumberLast4: '4567',
          nameMatches: null, isAdult: null, phoneLinked: null, nameOnId: null, dateOfBirth: null, gender: null, area: null, pincode: null,
          under18Stop: false, photo: { kind: 'id_card_photo', kept: true, deletedReason: null, deletedAt: null, expiresAt: NOW.toISOString() },
        },
        decision: { canDecide: true, mode: 'manager_or_ceo', reason: null },
        idPhotoUrl: 'https://signed/card.jpg', qrPhotoUrl: 'https://signed/card.jpg', selfieUrl: 'https://signed/selfie.jpg',
      },
      'POST /identity/job-seekers/w1/other-id/decision': { verdict: 'ok', otherIdDecided: 'verified' },
    });
    render(<Flags />, '/manager/flags');
    expect(await screen.findByText('Waiting for your check · 1')).toBeInTheDocument();
    expect(screen.getByText(/Voter ID …4567 · Mysuru/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show the ID check' }));
    expect(await screen.findByText(/No other Team Lead in this city can check it/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    const d = await dialog();
    await userEvent.click(within(d).getByRole('button', { name: /looks right/i }));
    await waitFor(() => expect(api.calls('POST /identity/job-seekers/w1/other-id/decision')[0].body).toEqual({ verdict: 'ok' }));
  });

  it('rev 181 (H2): a Manager confirms a possible match with a banned person, with a reason', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/flags': {
        summary: { open: 1, forCeo: 0, resolvedThisMonth: 0 },
        rows: [{ id: 'f8', code: 'RF-8', kind: 'possible_banned_person', title: 'Possibly the same person as a banned person', subjectType: 'job_seeker', subjectId: 'j', details: { banId: 'b1', bannedCode: 'JS-00090', subjectCode: 'JS-00501', idType: 'pan', matchedOn: 'other_id' }, raisedAt: NOW.toISOString(), staff: null, team: null, isIntern: false, ownerRole: 'manager', goesToCeo: false, escalated: null, canResolve: true, canEscalate: true }],
      },
      'GET /identity/other-id/waiting': { rows: [] },
      'POST /permanent-bans/possible-matches/f8/confirm': { decision: 'same_person' },
    });
    render(<Flags />, '/manager/flags');
    expect(await screen.findByText(/JS-00501's pan matches banned JS-00090/)).toBeInTheDocument();
    expect(screen.getByText('Possibly a banned person')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Resolve' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Confirm — same person' }));
    const d = await dialog();
    const confirm = within(d).getByRole('button', { name: 'Confirm — same person' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(d).getByLabelText(/Why you are sure/), 'Same photo and address');
    await userEvent.click(confirm);
    await waitFor(() => expect(api.calls('POST /permanent-bans/possible-matches/f8/confirm')[0].body).toEqual({ reason: 'Same photo and address' }));
  });

  it('rev 169: a registration a Team Lead made, with no other Team Lead in the city, is checked by the Manager from the waiting list', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/flags': { summary: { open: 0, forCeo: 0, resolvedThisMonth: 0 }, rows: [] },
      'GET /identity/other-id/waiting': {
        rows: [{ kind: 'registration', subjectType: 'job_seeker', person: { id: 'g1', code: 'JS-00420', name: 'Suma K', city: 'Mysuru' }, registeredBy: { name: 'Kiran', role: 'team_lead' }, hasSelfie: true, method: 'aadhaar_qr', idNumberLast4: null, sentAt: NOW.toISOString(), photoKept: true }],
      },
      'POST /identity/job-seekers/g1/registration-check': { verdict: 'fake', flagId: 'f9', otherIdDecided: null, photosDeleted: 1 },
    });
    render(<Flags />, '/manager/flags');
    expect(await screen.findByText(/Registration to check · Mysuru/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Fake · flag it' }));
    const d = await dialog();
    await userEvent.type(within(d).getByRole('textbox'), 'Selfie is a photo of a photo');
    await userEvent.click(within(d).getByRole('button', { name: /Flag JS-00420 as fake/ }));
    await waitFor(() => expect(api.calls('POST /identity/job-seekers/g1/registration-check')[0].body).toEqual({ verdict: 'fake', note: 'Selfie is a photo of a photo' }));
  });
});

describe('Call quality for a Manager (MG-Quality)', () => {
  const lead = { id: 'tl1', code: 'TL-1', name: 'Ravi Shankar', role: 'team_lead' };
  const agent = { id: 'ca1', code: 'CA-1', name: 'Sneha K', role: 'call_agent' };
  const bits = { calls: 5, in: 1, out: 4, notAnswered: 1, unanswered: 1, answered: 4, dead: 1, short: 1, medium: 1, long: 1, avgTalkSec: 90, audited: 0, auditsDone: 1, auditsTarget: 3, auditsLeft: 2, score: null, criticalFails: 0, openFlags: 0, dialpad: null };
  const form = { version: 2, passMark: 80, weeklyTarget: 3, groups: [], questions: [], criticalItems: [], coachingActions: ['none'] };

  it('lists his Team Leads and agents from /manager/quality, never the Team Lead route, and opens a call list', async () => {
    const api = mockApi({
      ...common,
      'GET /manager/quality': {
        form, range: { from: '2026-11-01', to: '2026-11-09' },
        summary: { auditsLeft: 7, auditsTarget: 9, auditsDone: 2, auditsByMe: 1, perAgentTarget: 3, agents: 3, calls: 10, in: 2, out: 8, audited: 0, teamScore: null, criticalFails: 0 },
        agents: [{ staff: lead, teamLead: null, ...bits }, { staff: agent, teamLead: 'Ravi Shankar', ...bits }],
        criticalFailList: [{ callId: 'c9', callCode: 'CR-9', agent: 'Sneha K', score: 0, criticalFails: ['X1'], at: NOW.toISOString() }],
      },
      'GET /manager/quality/agents/ca1/calls': { staff: agent, total: 0, page: 1, pageSize: 50, dialpad: null, rows: [] },
    });
    render(<Quality />, '/manager/quality');
    expect(await screen.findByText('Ravi Shankar (Team Lead)')).toBeInTheDocument();
    expect(screen.getByText('2 of 9')).toBeInTheDocument();
    expect(screen.getByText('Critical fails this month')).toBeInTheDocument();
    expect(screen.queryByText('Picked for you today')).not.toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Open calls' })[1]);
    await waitFor(() => expect(api.calls('GET /manager/quality/agents/ca1/calls')).toHaveLength(1));
    expect(api.calls('GET /team-lead/quality')).toHaveLength(0);
  });
});
