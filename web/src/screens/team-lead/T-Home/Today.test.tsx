import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { TodayBoard } from '../_kit/todayBoard';
import TeamLeadToday from './index';

/** Today, the Team Lead's home (Team Lead redesign, owner 21 Dec 2026). */
const NOW = new Date('2026-12-22T05:30:00Z'); // 11:00 IST
const path = { portal: 'team-lead' as const, path: '/team-lead', now: NOW };

const base = {
  staff: { id: 'ca-1', code: 'CA-0001', name: 'Asha Rao', role: 'call_agent' },
  status: 'on_call',
  since: '2026-12-22T05:25:48Z',
  lateMinutes: 0,
  overBreak: false,
  notLoggedInMinutes: null,
  atBusiness: null,
};
const board: TodayBoard = {
  asOf: NOW.toISOString(),
  date: '2026-12-22',
  teamName: 'Team South',
  rules: { chatRedMinutes: 5, missedCallRedMinutes: 30, teamLeadBellMinutes: 15 },
  actNow: [
    { key: 'chat.c1', kind: 'chat_waiting', tone: 'red', minutes: 7, title: 'Chat waiting 7 min · Ramesh (JS-00012)', detail: null, holder: { id: 'ca-1', name: 'Asha Rao' }, ref: { conversationId: 'c1' } },
    { key: 'missed.cb1', kind: 'missed_call', tone: 'red', minutes: 35, title: 'Missed call not called back · New caller', detail: null, holder: { id: 'ca-2', name: 'Ravi Kumar' }, ref: { callbackId: 'cb1' } },
    { key: 'code.r1', kind: 'login_code', tone: 'red', minutes: 3, title: 'Meena S is waiting for a login code', detail: null, holder: null, ref: { requestId: 'r1', staffId: 'ca-3' } },
    { key: 'request.leave.l1', kind: 'request', tone: 'amber', minutes: 90, title: 'Asha Rao · Emergency leave', detail: 'Wed 23 Dec · 1 day', holder: null, ref: { ref: 'leave.l1', requestKind: 'leave' } },
    { key: 'id.job_seeker.js1', kind: 'id_check', tone: 'amber', minutes: 20, title: 'ID check waiting · Suma (JS-00020)', detail: 'ID card photo to check', holder: { id: 'ca-1', name: 'Asha Rao' }, ref: { subjectType: 'job_seeker', subjectId: 'js1' } },
  ],
  counts: {},
  giveTo: [
    { id: 'ca-1', name: 'Asha Rao', code: 'CA-0001', loggedIn: true },
    { id: 'ca-2', name: 'Ravi Kumar', code: 'CA-0002', loggedIn: false },
  ],
  floor: [
    {
      ...base,
      kind: 'call_agent',
      today: { jobSeekersOnboarded: 3, onboardedTarget: { min: 4, max: 4 }, jobSeekerPayments: 1, businessPayments: 1, interviewsHeld: 2 },
      holding: { chatsWaiting: 2, chatsOver5: 1, oldestChatMinutes: 7, missedCalls: 1, missedOver30: 0, oldestMissedMinutes: 12, noOutcome: 1, followUpsOverdue: 4 },
      week: { points: 42, pointsTarget: 80, pointsPercent: 53, rag: 'red', label: 'Week 1', period: 'probation_w1' },
    },
    {
      ...base,
      staff: { id: 'fa-1', code: 'FA-0001', name: 'Suresh B', role: 'field_agent' },
      status: 'on_visit',
      since: '2026-12-22T05:10:00Z',
      atBusiness: 'Metro Mart',
      kind: 'field_agent',
      today: { visits: 3, businessesOnboarded: 1, interviews: 0, visitsFlagged: 1, firstVisitAt: '2026-12-22T04:35:00Z' },
      measureOnly: true,
    },
  ],
  week: { agents: 2, points: 212, pointsTarget: 300, green: 1, amber: 0, red: 1, measureOnly: 0, labels: ['Week 1'] },
  morningShare: { chats: 14, missedCalls: 5, byAgent: [{ id: 'ca-1', name: 'Asha Rao', chats: 5, missedCalls: 2 }], stillWaiting: 0 },
};

const team = { lead: { id: 'staff-tl', code: 'TL-0003', name: 'Ravi Shankar', role: 'team_lead' }, teamName: 'Team South', manager: { id: 'mg-1', code: 'MGR-0002', name: 'Priya Sharma', role: 'manager' }, members: [] };
const common = {
  'GET /team-lead/team': team,
  'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [] },
  'GET /telephony/missed-calls': { rows: [{ id: 'cb1', ids: ['cb1'], maskedPhone: '98765 43210' }] },
};

describe('Team Lead Today (T-Home)', () => {
  it('asks for one board and shows act now, the floor and the week in scorecard points', async () => {
    const api = mockApi({ ...common, 'GET /team-lead/today-board': board });
    signInAs('team_lead');
    renderScreen(<TeamLeadToday />, path);
    expect(await screen.findByRole('heading', { name: 'Act now (5)' })).toBeInTheDocument();
    // The page asks for the board, not for the old home's lists (the menu badges are the shell's own requests).
    expect(api.calls('GET /team-lead/today-board').length).toBeGreaterThan(0);
    for (const old of ['/team-lead/targets', '/team-lead/today', '/team-lead/work', '/team-lead/pipeline', '/attendance/live', '/team-lead/close-to-refund', '/growth/shortage-tasks', '/growth/days-to-first-interview']) {
      expect(api.calls(`GET ${old}`)).toHaveLength(0);
    }
    const list = screen.getByRole('list', { name: 'Act now' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(5);
    expect(within(rows[0]).getByText('Chat waiting 7 min · Ramesh (JS-00012)')).toBeInTheDocument();
    expect(within(rows[0]).getByText(/With Asha Rao/)).toBeInTheDocument();
    expect(within(rows[0]).getByRole('link', { name: 'Open chat' })).toHaveAttribute('href', '/team-lead/whatsapp?c=c1');
    // The Team Lead sees the missed caller's whole number (read from the audited missed-call list).
    expect(await within(rows[1]).findByText(/98765 43210/)).toBeInTheDocument();
    expect(within(rows[2]).getByRole('link', { name: 'Show code' })).toHaveAttribute('href', '/team-lead/approvals?tab=login');
    expect(within(rows[3]).getByRole('link', { name: 'Approve or reject' })).toHaveAttribute('href', '/team-lead/requests/leave.l1');
    expect(within(rows[4]).getByRole('link', { name: 'Check' })).toHaveAttribute('href', '/team-lead/approvals?tab=id-checks');

    // The floor: one card per agent, today's numbers in scorecard words, what he holds, the week's points.
    const asha = screen.getByRole('article', { name: 'Asha Rao' });
    expect(within(asha).getByText('On a call · 04:12')).toBeInTheDocument();
    expect(within(asha).getByText('3 of 4')).toBeInTheDocument();
    expect(within(asha).getByText(/2 chats waiting \(oldest 7 min\)/)).toHaveClass('is-red');
    expect(within(asha).getByText(/1 with no outcome/)).toBeInTheDocument();
    expect(within(asha).getByText(/of 80 points/)).toBeInTheDocument();
    expect(within(asha).getByRole('link', { name: 'Open' })).toHaveAttribute('href', '/team-lead/agents/ca-1');
    const suresh = screen.getByRole('article', { name: 'Suresh B' });
    expect(within(suresh).getByText('Measure only')).toBeInTheDocument();
    expect(within(suresh).getByText('At Metro Mart')).toBeInTheDocument();

    // The week: scorecard points, never the old month plan.
    expect(screen.getByText(/Team this week:/)).toHaveTextContent('Team this week: 212 of 300 points · 1 green, 0 amber, 1 red (Week 1)');
    expect(screen.getByText(/Overnight: 14 chats and 5 missed calls shared out/)).toBeInTheDocument();
    expect(screen.getByText(/A chat turns red here after 5 working minutes and a missed call after 30\. Your bell for a waiting chat rings at 15 minutes\./)).toBeInTheDocument();
    expect(screen.queryByText(/targets will be reached|No team targets set|month's targets/)).toBeNull();
    // No rupee amount anywhere on the page.
    expect(document.body.textContent).not.toMatch(/₹|Rs\.? ?\d/);
    // Nobody may give away all of an agent's work in one go.
    expect(screen.queryByRole('button', { name: /all of .* work/i })).toBeNull();
  });

  it('gives one waiting chat to another agent, then reads the board again', async () => {
    const api = mockApi({ ...common, 'GET /team-lead/today-board': board, 'POST /whatsapp/conversations/c1/assign': { ok: true } });
    signInAs('team_lead');
    renderScreen(<TeamLeadToday />, path);
    const select = await screen.findByRole('combobox', { name: 'Give to (Chat waiting 7 min · Ramesh (JS-00012))' });
    // The agent who holds it is not offered.
    expect(within(select).queryByRole('option', { name: 'Asha Rao' })).toBeNull();
    await userEvent.selectOptions(select, 'ca-2');
    await userEvent.click(screen.getByRole('button', { name: 'Give' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/c1/assign')[0]?.body).toEqual({ staffId: 'ca-2' }));
    await waitFor(() => expect(api.calls('GET /team-lead/today-board').some((c) => c.query.get('fresh') === '1')).toBe(true));
  });

  it('reminds an agent from his card', async () => {
    const api = mockApi({ ...common, 'GET /team-lead/today-board': board, 'POST /team-lead/remind': { ok: true } });
    signInAs('team_lead');
    renderScreen(<TeamLeadToday />, path);
    await userEvent.click(await screen.findByRole('button', { name: 'Remind Asha Rao' }));
    await waitFor(() => expect(api.calls('POST /team-lead/remind')[0]?.body).toMatchObject({ staffId: 'ca-1' }));
    expect(await screen.findByText('Reminder sent to Asha Rao')).toBeInTheDocument();
  });

  it('says so when nothing needs the Team Lead and when nobody reports to him', async () => {
    mockApi({ ...common, 'GET /team-lead/today-board': { ...board, actNow: [], floor: [], week: { ...board.week, agents: 0 }, morningShare: null } });
    signInAs('team_lead');
    renderScreen(<TeamLeadToday />, path);
    expect(await screen.findByText('Nothing needs you right now. Next check: the floor below.')).toBeInTheDocument();
    expect(screen.getByText('Nobody reports to you yet.')).toBeInTheDocument();
    expect(screen.getByText('Your Manager or the CEO adds people to your team.')).toBeInTheDocument();
  });

  it('shows an error with retry when the board fails', async () => {
    mockApi({ ...common, 'GET /team-lead/today-board': apiError(500, 'Internal server error') });
    signInAs('team_lead');
    renderScreen(<TeamLeadToday />, path);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });
});
