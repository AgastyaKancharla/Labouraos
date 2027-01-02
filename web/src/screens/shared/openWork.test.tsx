import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import { OpenWorkButton } from './openWork';

const answer = {
  counts: { missedCalls: 57, callTasks: 2, followUps: 1, callbackLeads: 0, chats: 12, partnerLeads: 0, signups: 0 },
  total: 72,
  takers: [
    { id: 'n', code: 'CA-00002', name: 'Sahana', parked: false },
    { id: 'p', code: 'CA-00005', name: 'Agastya CA', parked: true },
  ],
};
const show = (mode: 'deactivate' | 'move') => {
  signInAs('ceo');
  return renderScreen(<OpenWorkButton id="s1" name="Sathya C" mode={mode} />, { portal: 'ceo', path: '/ceo/team' });
};

describe('Move their open work', () => {
  it('deactivate: shows the counts and needs a choice before it can be confirmed', async () => {
    const api = mockApi({ 'GET /staff/s1/open-work': answer, 'POST /staff/s1/deactivate': {} });
    show('deactivate');
    await userEvent.click(screen.getByRole('button', { name: 'Deactivate' }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByTestId('open-work-counts')).toHaveTextContent('57 missed calls, 3 follow-ups, 12 chats');
    const confirm = within(dialog).getByRole('button', { name: 'Deactivate' });
    expect(confirm).toBeDisabled();
    expect(within(dialog).getByRole('option', { name: 'Agastya CA · CA-00005 (parked list)' })).toBeInTheDocument();
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: /Move their open work to/ }), 'p');
    await userEvent.click(confirm);
    await waitFor(() => expect(api.calls('POST /staff/s1/deactivate')[0].body).toEqual({ moveToStaffId: 'p' }));
  });

  it('move open work: for an account already switched off', async () => {
    const api = mockApi({ 'GET /staff/s1/open-work': answer, 'POST /staff/s1/move-open-work': {} });
    show('move');
    await userEvent.click(screen.getByRole('button', { name: 'Move open work' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(await within(dialog).findByRole('combobox', { name: /Move their open work to/ }), 'n');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Move open work' }));
    await waitFor(() => expect(api.calls('POST /staff/s1/move-open-work')[0].body).toEqual({ toStaffId: 'n' }));
  });
});
