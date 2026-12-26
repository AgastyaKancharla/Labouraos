import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ProfileDeletionRequestsCard } from './ProfileDeletionRequests';

const row = {
  id: 'pd1',
  kind: 'job_seeker',
  code: 'JS-00321',
  reason: 'wrong_or_duplicate',
  reasonLabel: 'Wrong or duplicate profile',
  note: null,
  status: 'open',
  requestedBy: { id: 'a1', name: 'Deepa Nair', role: 'call_agent' },
  askedAt: '2026-12-24T06:30:00Z',
  ageDays: 2,
  erased: false,
  blockers: [] as { code: string; text: string }[],
  decidedAt: null,
  decisionNote: null,
};
const list = (rows: unknown[]) => ({ 'GET /profile-deletions': { summary: { open: rows.length }, rows } });
const render = () => {
  signInAs('ceo');
  return renderScreen(<ProfileDeletionRequestsCard />, { portal: 'ceo', path: '/ceo/privacy' });
};

describe('C-Privacy: Ask to delete requests from the team', () => {
  it('shows the code, why, who asked and that it can be deleted, with no name or number of the person', async () => {
    mockApi(list([{ ...row, reason: 'other', reasonLabel: 'Other', note: 'Left the city' }]));
    render();
    const line = await screen.findByTestId('delete-request-pd1');
    for (const text of ['JS-00321', 'Job seeker', 'Other', 'Left the city', 'Deepa Nair', 'Call agent', 'Yes']) expect(within(line).getByText(text)).toBeInTheDocument();
    expect(within(line).getByRole('link', { name: 'JS-00321' })).toHaveAttribute('href', '/ceo/person/JS-00321');
    expect(line.textContent).not.toMatch(/\+91|\d{10}/);
  });

  it('says so when nobody asked', async () => {
    mockApi(list([]));
    render();
    expect(await screen.findByText('Nobody has asked to delete a profile.')).toBeInTheDocument();
  });

  it('Approve runs the erase after the confirm, with the exact sentence', async () => {
    const api = mockApi({ ...list([row]), 'POST /profile-deletions/pd1/approve': { id: 'pd1', status: 'approved' } });
    render();
    const line = await screen.findByTestId('delete-request-pd1');
    await userEvent.click(within(line).getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('This removes the name, phone numbers, photo and ID details of JS-00321 for ever. Payments and invoices stay. It cannot be undone.')).toBeInTheDocument();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(api.calls('POST /profile-deletions/pd1/approve')).toHaveLength(1));
  });

  it('Approve is off while something stands in the way, and the reason is shown in plain words', async () => {
    mockApi(list([{ ...row, blockers: [{ code: 'open_interview', text: 'There is an open interview.' }] }]));
    render();
    const line = await screen.findByTestId('delete-request-pd1');
    expect(within(line).getByText('Not yet')).toBeInTheDocument();
    expect(within(line).getByText('There is an open interview.')).toBeInTheDocument();
    expect(within(line).getByRole('button', { name: 'Approve' })).toBeDisabled();
  });

  it('Decline needs a reason and sends it', async () => {
    const api = mockApi({ ...list([row]), 'POST /profile-deletions/pd1/decline': { id: 'pd1', status: 'declined' } });
    render();
    const line = await screen.findByTestId('delete-request-pd1');
    await userEvent.click(within(line).getByRole('button', { name: 'Decline' }));
    const dialog = await screen.findByRole('dialog');
    const confirm = within(dialog).getByRole('button', { name: 'Decline' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Why it is declined/), 'Still wants a job');
    await userEvent.click(confirm);
    await waitFor(() => expect(api.calls('POST /profile-deletions/pd1/decline')[0].body).toEqual({ note: 'Still wants a job' }));
  });

  it('a profile already deleted can be approved to close the request', async () => {
    mockApi(list([{ ...row, erased: true }]));
    render();
    const line = await screen.findByTestId('delete-request-pd1');
    expect(within(line).getByText('Already deleted')).toBeInTheDocument();
    expect(within(line).getByRole('button', { name: 'Approve' })).toBeEnabled();
  });
});
