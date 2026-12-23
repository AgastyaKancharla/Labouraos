import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrCandidate from './index';

const interviewers = {
  rows: [
    { id: 'p1', code: 'MG-0001', name: 'Meera Manager', role: 'manager' },
    { id: 'ceo1', code: 'CEO-0001', name: 'Agastya', role: 'ceo' },
  ],
};
const detail = (rounds: unknown[]) => ({
  id: 'c1',
  openingId: null,
  name: 'Ravi K',
  role: 'field_agent',
  source: 'walk_in',
  stage: 'interview',
  track: null,
  reasonCategory: null,
  phoneLast4: null,
  consentGiven: true,
  deleteAfter: null,
  joinedStaffId: null,
  createdAt: '2026-12-10T00:00:00Z',
  rounds,
  kit: null,
});
const row = (over: Record<string, unknown>) => ({ id: 'r1', candidateId: 'c1', kind: 'manager', kitKey: null, roundNo: null, interviewerStaffId: 'ceo1', scheduledAt: '2026-12-14T12:30:00.000Z', result: null, scores: null, reasonCategory: null, note: null, decidedAt: null, ...over });

function open(rounds: unknown[], extra: Record<string, unknown> = {}) {
  signInAs('hr');
  const api = mockApi({
    'GET /hr/people': { rows: [] },
    'GET /hr/hiring/interviewers': interviewers,
    'GET /hr/hiring/candidates/c1': detail(rounds),
    ...extra,
  });
  renderScreen(<HrCandidate />, { portal: 'hr', path: '/hr/candidates/c1', route: '/hr/candidates/:id' });
  return api;
}

describe('HR-Candidate interview rounds (India time, CEO as interviewer)', () => {
  it('shows the time in India time (12:30 UTC is 18:00) and names the CEO as the interviewer', async () => {
    open([row({})]);
    const table = await screen.findByRole('table', { name: 'Interview rounds' });
    expect(await within(table).findByText('14 Dec 6:00 PM')).toBeInTheDocument();
    expect(within(table).getByText('Agastya')).toBeInTheDocument();
    expect(within(table).getByText('When (India time)')).toBeInTheDocument();
  });

  it('shows the right day when UTC is still on the day before (20:00 UTC is 01:30 the next day)', async () => {
    open([row({ scheduledAt: '2026-12-14T20:00:00.000Z' })]);
    const table = await screen.findByRole('table', { name: 'Interview rounds' });
    expect(await within(table).findByText('15 Dec 1:30 AM')).toBeInTheDocument();
  });

  it('offers the CEO in the interviewer list and sends 18:00 typed as 18:00 India time', async () => {
    const api = open([], { 'POST /hr/hiring/candidates/c1/rounds': {} });
    const picker = await screen.findByRole('combobox', { name: 'Interviewer' });
    await waitFor(() => expect(within(picker).getByRole('option', { name: 'Agastya · CEO' })).toBeInTheDocument());
    await userEvent.selectOptions(picker, 'ceo1');
    await userEvent.type(screen.getByLabelText('Date and time (India time)'), '2026-12-14T18:00');
    await userEvent.click(screen.getByRole('button', { name: 'Schedule' }));
    await waitFor(() => expect(api.calls('POST /hr/hiring/candidates/c1/rounds')).toHaveLength(1));
    expect(api.calls('POST /hr/hiring/candidates/c1/rounds')[0]?.body).toEqual({ kind: 'voice', interviewerStaffId: 'ceo1', scheduledAt: '2026-12-14T12:30:00.000Z' });
  });
});
