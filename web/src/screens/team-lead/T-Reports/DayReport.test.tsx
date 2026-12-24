import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import TeamLeadDayReport, { type DayReport } from './index';

/** Day report and the end-of-day note to the Manager (Team Lead redesign, owner 21 Dec 2026). */
const NOW = new Date('2026-12-22T11:30:00Z'); // 17:00 IST
const path = { portal: 'team-lead' as const, path: '/team-lead/reports', now: NOW };

const report: DayReport = {
  date: '2026-12-22',
  teamName: 'Team South',
  manager: { id: 'mg-1', name: 'Priya Sharma' },
  agents: [
    { staff: { id: 'ca-1', name: 'Asha Rao' }, jobSeekersOnboarded: 3, jobSeekerPayments: 2, businessOnboarded: 1, businessPayments: 0, interviewsHeld: 1, chatsIn5Percent: 80, missedCallsIn30Percent: null, recordsCompletePercent: 92, stillOpen: { chatsWaiting: 1, missedCalls: 0, noOutcome: 2 } },
  ],
  fieldAgents: [{ staff: { id: 'fa-1', name: 'Suresh B' }, visits: 4, businessesOnboarded: 1 }],
  stillOpen: { chatsWaiting: 3, chatsWithNobody: 1, missedCalls: 2, missedCallsWithNobody: 0, noOutcome: 2 },
  week: { agents: 1, points: 42, pointsTarget: 80, green: 0, amber: 0, red: 1 },
  tomorrow: { date: '2026-12-23', interviewsBooked: 4, onLeave: [{ id: 'ca-2', name: 'Ravi Kumar', halfDay: true }] },
  note: null,
  noteRules: { maxLength: 500, dueBy: '18:30', pastDue: false },
};
const common = {
  'GET /team-lead/team': { lead: {}, teamName: 'Team South', manager: { id: 'mg-1', name: 'Priya Sharma' }, members: [] },
  'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [] },
};
const sentNote = { wentWell: 'Asha closed two payments', stuck: '', needFromManager: 'A second headset', sent: true, sentAt: '2026-12-22T11:31:00Z', sentLate: false, savedAt: '2026-12-22T11:31:00Z' };

describe('Team Lead day report (T-Reports)', () => {
  it('shows today in scorecard words, what is still open and tomorrow, with no rupee amount', async () => {
    mockApi({ ...common, 'GET /team-lead/day-report': report });
    signInAs('team_lead');
    renderScreen(<TeamLeadDayReport />, path);
    expect(screen.getByRole('heading', { name: 'Day report', level: 1 })).toBeInTheDocument();
    expect(within(screen.getByRole('tablist', { name: 'Day report' })).getAllByRole('tab').map((t) => t.textContent)).toEqual(['Today', 'Past days', 'Leads today']);
    const asha = await screen.findByRole('article', { name: 'Asha Rao today' });
    expect(within(asha).getByText('Job seekers onboarded').previousSibling).toHaveTextContent('3');
    expect(within(asha).getByText('Records complete').previousSibling).toHaveTextContent('92%');
    expect(within(asha).getByText('Chats in 5 min: 80%')).toBeInTheDocument();
    expect(within(asha).getByText('Missed calls in 30 min: —')).toBeInTheDocument();
    expect(within(asha).getByText('2 with no outcome')).toHaveClass('is-red');
    expect(screen.getByText('3 chats waiting (1 with nobody)')).toBeInTheDocument();
    expect(screen.getByText('2 missed calls not called back')).toBeInTheDocument();
    expect(screen.getByText('4 interviews booked')).toBeInTheDocument();
    expect(screen.getByText('On leave: Ravi Kumar (half day)')).toBeInTheDocument();
    expect(screen.getByText(/Week so far: 42 of 80 points/)).toBeInTheDocument();
    expect(screen.getByText('Send before 6:30 PM')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/₹|Rs\.? ?\d/);
  });

  it('saves the three boxes for later, then sends them to the Manager; a sent note is fixed', async () => {
    const api = mockApi({
      ...common,
      'GET /team-lead/day-report': report,
      'POST /team-lead/day-report': ({ body }: { body: unknown }) => ({ date: '2026-12-22', note: (body as { send: boolean }).send ? sentNote : { ...sentNote, sent: false, sentAt: null } }),
    });
    signInAs('team_lead');
    renderScreen(<TeamLeadDayReport />, path);
    const send = await screen.findByRole('button', { name: 'Send to Priya' });
    // Nothing typed yet: nothing to send.
    expect(send).toBeDisabled();
    await userEvent.type(screen.getByLabelText('What went well'), 'Asha closed two payments');
    await userEvent.type(screen.getByLabelText('What you need from Priya'), 'A second headset');
    await userEvent.click(screen.getByRole('button', { name: 'Save for later' }));
    await waitFor(() => expect(api.calls('POST /team-lead/day-report')[0]?.body).toEqual({ wentWell: 'Asha closed two payments', stuck: '', needFromManager: 'A second headset', send: false }));
    expect(await screen.findByText('Saved. Not sent yet.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Send to Priya' }));
    await waitFor(() => expect(api.calls('POST /team-lead/day-report')[1]?.body).toMatchObject({ send: true, wentWell: 'Asha closed two payments' }));
    expect(await screen.findByText("Today's note is sent. It cannot be changed. Tomorrow starts a new one.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send to Priya' })).toBeNull();
    expect(screen.getByLabelText('What went well')).toHaveAttribute('readonly');
  });

  it('past 6:30 PM it says so; the server refusal is shown; with no Manager it cannot be sent', async () => {
    mockApi({ ...common, 'GET /team-lead/day-report': { ...report, manager: null, noteRules: { ...report.noteRules, pastDue: true } }, 'POST /team-lead/day-report': apiError(400, 'Do not put a phone number in the note') });
    signInAs('team_lead');
    renderScreen(<TeamLeadDayReport />, path);
    expect(await screen.findByText('Past 6:30 PM · send it now')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('What is stuck'), 'Call 98765 43210');
    expect(screen.getByRole('button', { name: 'Send to your Manager' })).toBeDisabled();
    expect(screen.getByText(/You have no Manager above you yet/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save for later' }));
    expect(await screen.findByText('Do not put a phone number in the note')).toBeInTheDocument();
  });

  it('shows an error with retry when the report fails', async () => {
    mockApi({ ...common, 'GET /team-lead/day-report': apiError(500, 'Internal server error') });
    signInAs('team_lead');
    renderScreen(<TeamLeadDayReport />, path);
    expect(await screen.findByRole('button', { name: /try again|retry/i })).toBeInTheDocument();
  });
});
