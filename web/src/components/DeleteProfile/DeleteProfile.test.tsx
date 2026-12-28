import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { StaffRole } from '../../auth/roles';
import { apiError, mockApi, renderScreen, signInAs } from '../../test/utils';
import { DeleteProfileButton, DeleteProfileMenu, modeLabel, useDeleteMode } from './DeleteProfile';

/** "Delete profile" / "Ask to delete" (owner, 26 Dec 2026): who sees what, the confirm text, the typed code, the reasons. */
const JS = { kind: 'job_seeker' as const, id: 'js-uuid-1', code: 'JS-00123' };
const BZ = { kind: 'business' as const, id: 'bz-uuid-1', code: 'BZ-00045' };
const free = { kind: 'job_seeker', id: JS.id, code: JS.code, erased: false, blocked: false, reasons: [], mode: 'delete' };
const blocked = {
  ...free,
  blocked: true,
  reasons: [
    { code: 'live_placement', text: 'This profile has a live placement. Wait until it ends.' },
    { code: 'money_pending', text: 'There is unpaid money still pending or approved for this profile. Finish or cancel the payment first.' },
  ],
};

function Mode() {
  return <span data-testid="mode">{String(useDeleteMode())}</span>;
}

beforeEach(() => {
  window.localStorage.clear();
});

describe('who sees what', () => {
  it.each([
    ['ceo', 'Delete profile'],
    ['manager', 'Delete profile'],
    ['call_agent', 'Ask to delete'],
    ['team_lead', 'Ask to delete'],
    ['field_agent', 'Ask to delete'],
  ] as Array<[StaffRole, string]>)('%s gets "%s"', (role, label) => {
    mockApi({});
    signInAs(role);
    renderScreen(<DeleteProfileButton {...JS} />);
    expect(screen.getByRole('button', { name: label })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: label === 'Delete profile' ? 'Ask to delete' : 'Delete profile' })).toBeNull();
  });

  it.each(['hr', 'finance', 'quality_auditor'] as StaffRole[])('%s has no button and no row menu', (role) => {
    mockApi({});
    signInAs(role);
    renderScreen(
      <>
        <DeleteProfileButton {...JS} />
        <DeleteProfileMenu {...JS} name="Ravi" />
        <Mode />
      </>,
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByTestId('mode')).toHaveTextContent('null');
  });

  it('nothing is shown for a profile with no code (not registered yet)', () => {
    mockApi({});
    signInAs('ceo');
    renderScreen(<DeleteProfileButton kind="job_seeker" id="" code="" />);
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('the label follows the mode', () => {
    expect(modeLabel('delete')).toBe('Delete profile');
    expect(modeLabel('ask')).toBe('Ask to delete');
  });
});

describe('CEO / Manager: Delete profile', () => {
  it.each<StaffRole>(['ceo', 'manager'])('%s: the dialog says what goes, wants the code typed, then deletes', async (role) => {
    const api = mockApi({
      [`GET /job-seekers/${JS.id}/erase-check`]: free,
      [`POST /job-seekers/${JS.id}/erase`]: { message: 'ok', code: JS.code },
    });
    signInAs(role);
    const onDone = vi.fn();
    renderScreen(<DeleteProfileButton {...JS} onDone={onDone} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete profile' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('delete-what')).toHaveTextContent(
      'This removes the name, phone numbers, photo and ID details of JS-00123 for ever. Payments and invoices stay. It cannot be undone.',
    );
    const confirm = within(dialog).getByRole('button', { name: 'Delete profile' });
    const box = within(dialog).getByLabelText('Type JS-00123 to confirm');
    await waitFor(() => expect(api.calls(`GET /job-seekers/${JS.id}/erase-check`)).toHaveLength(1));
    expect(confirm).toBeDisabled();

    await userEvent.type(box, 'JS-00124');
    expect(confirm).toBeDisabled();
    await userEvent.clear(box);
    await userEvent.type(box, 'js-00123');
    await waitFor(() => expect(confirm).toBeEnabled());
    expect(api.calls(`POST /job-seekers/${JS.id}/erase`)).toHaveLength(0);

    await userEvent.click(confirm);
    await waitFor(() => expect(api.calls(`POST /job-seekers/${JS.id}/erase`)).toHaveLength(1));
    expect(await screen.findByText('JS-00123 is deleted. Payments and invoices stay.')).toBeInTheDocument();
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    // The button is gone: there is nothing left to delete.
    expect(screen.queryByRole('button', { name: 'Delete profile' })).toBeNull();
  });

  it('a business uses its own routes and code', async () => {
    const api = mockApi({
      [`GET /businesses/${BZ.id}/erase-check`]: { ...free, kind: 'business', id: BZ.id, code: BZ.code },
      [`POST /businesses/${BZ.id}/erase`]: { message: 'ok' },
    });
    signInAs('ceo');
    renderScreen(<DeleteProfileButton {...BZ} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete profile' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('delete-what')).toHaveTextContent('of BZ-00045 for ever');
    await userEvent.type(within(dialog).getByLabelText('Type BZ-00045 to confirm'), 'BZ-00045');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(api.calls(`POST /businesses/${BZ.id}/erase`)).toHaveLength(1));
  });

  it('shows every reason in plain words and cannot be confirmed while something stands in the way', async () => {
    const api = mockApi({ [`GET /job-seekers/${JS.id}/erase-check`]: blocked, [`POST /job-seekers/${JS.id}/erase`]: { message: 'ok' } });
    signInAs('ceo');
    renderScreen(<DeleteProfileButton {...JS} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete profile' }));
    const dialog = await screen.findByRole('dialog');
    const list = await within(dialog).findByTestId('delete-blockers');
    expect(within(list).getByText('JS-00123 cannot be deleted yet:')).toBeInTheDocument();
    expect(within(list).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'This profile has a live placement. Wait until it ends.',
      'There is unpaid money still pending or approved for this profile. Finish or cancel the payment first.',
    ]);
    expect(within(dialog).getByLabelText('Type JS-00123 to confirm')).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Delete profile' })).toBeDisabled();
    expect(api.calls(`POST /job-seekers/${JS.id}/erase`)).toHaveLength(0);
  });

  it('when the server refuses (409), the reason is shown and the dialog stays', async () => {
    mockApi({
      [`GET /job-seekers/${JS.id}/erase-check`]: free,
      [`POST /job-seekers/${JS.id}/erase`]: apiError(409, 'This profile cannot be deleted now. A refund is still owed to this person. It is paid first, then the profile can be deleted.'),
    });
    signInAs('ceo');
    renderScreen(<DeleteProfileButton {...JS} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete profile' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Type JS-00123 to confirm'), 'JS-00123');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }));
    expect(await screen.findByText(/A refund is still owed to this person/)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('Cancel closes it and deletes nothing', async () => {
    const api = mockApi({ [`GET /job-seekers/${JS.id}/erase-check`]: free });
    signInAs('ceo');
    renderScreen(<DeleteProfileButton {...JS} />);
    await userEvent.click(screen.getByRole('button', { name: 'Delete profile' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.calls(`POST /job-seekers/${JS.id}/erase`)).toHaveLength(0);
  });
});

describe('Call agent / field agent / Team Lead: Ask to delete', () => {
  it.each<StaffRole>(['call_agent', 'field_agent', 'team_lead'])('%s: a reason is required, then the request goes to the CEO and nothing is deleted', async (role) => {
    const api = mockApi({
      [`GET /job-seekers/${JS.id}/erase-check`]: { ...free, mode: 'ask' },
      [`POST /job-seekers/${JS.id}/delete-request`]: { id: 'req-1', status: 'open', code: JS.code, alreadyAsked: false },
    });
    signInAs(role);
    renderScreen(<DeleteProfileButton {...JS} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ask to delete' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByTestId('ask-what')).toHaveTextContent('The CEO decides. Nothing is deleted until the CEO approves.');
    // No typed code for an agent: only a reason.
    expect(within(dialog).queryByLabelText(/Type JS-00123/)).toBeNull();
    const send = within(dialog).getByRole('button', { name: 'Ask the CEO' });
    expect(send).toBeDisabled();

    const reason = within(dialog).getByLabelText(/Why delete it/);
    expect(within(reason).getAllByRole('option').map((o) => o.textContent)).toEqual([
      'Choose why',
      'Does not want a job',
      'Wrong or duplicate profile',
      'Asked us to delete',
      'Other (write why)',
    ]);
    await userEvent.selectOptions(reason, 'does_not_want_job');
    await waitFor(() => expect(send).toBeEnabled());
    await userEvent.click(send);
    await waitFor(() => expect(api.calls(`POST /job-seekers/${JS.id}/delete-request`)).toHaveLength(1));
    expect(api.calls(`POST /job-seekers/${JS.id}/delete-request`)[0].body).toEqual({ reason: 'does_not_want_job' });
    expect(api.calls(`POST /job-seekers/${JS.id}/erase`)).toHaveLength(0);
    expect(await screen.findByText('Asked. The CEO will decide on JS-00123. Nothing is deleted yet.')).toBeInTheDocument();
  });

  it('"Other" needs a note, and the note travels with the request', async () => {
    const api = mockApi({
      [`GET /businesses/${BZ.id}/erase-check`]: { ...free, kind: 'business', mode: 'ask' },
      [`POST /businesses/${BZ.id}/delete-request`]: { id: 'req-2', status: 'open', code: BZ.code, alreadyAsked: false },
    });
    signInAs('call_agent');
    renderScreen(<DeleteProfileButton {...BZ} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ask to delete' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(within(dialog).getByLabelText(/Why delete it/), 'other');
    const send = within(dialog).getByRole('button', { name: 'Ask the CEO' });
    expect(send).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Write why/), 'Shop closed for good');
    await waitFor(() => expect(send).toBeEnabled());
    await userEvent.click(send);
    await waitFor(() => expect(api.calls(`POST /businesses/${BZ.id}/delete-request`)).toHaveLength(1));
    expect(api.calls(`POST /businesses/${BZ.id}/delete-request`)[0].body).toEqual({ reason: 'other', note: 'Shop closed for good' });
  });

  it('says so when the CEO was already asked, and tells the agent what is in the way for now', async () => {
    mockApi({
      [`GET /job-seekers/${JS.id}/erase-check`]: { ...blocked, mode: 'ask' },
      [`POST /job-seekers/${JS.id}/delete-request`]: { id: 'req-1', status: 'open', code: JS.code, alreadyAsked: true },
    });
    signInAs('call_agent');
    renderScreen(<DeleteProfileButton {...JS} />);
    await userEvent.click(screen.getByRole('button', { name: 'Ask to delete' }));
    const dialog = await screen.findByRole('dialog');
    const list = await within(dialog).findByTestId('delete-blockers');
    expect(within(list).getByText('For now it could not be deleted, because:')).toBeInTheDocument();
    // Asking is still allowed: the CEO sees the same reasons.
    await userEvent.selectOptions(within(dialog).getByLabelText(/Why delete it/), 'wrong_or_duplicate');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Ask the CEO' }));
    expect(await screen.findByText('The CEO was already asked about JS-00123.')).toBeInTheDocument();
  });
});

describe('the row menu', () => {
  it('opens a "More" menu with the one action; a click there never reaches the row', async () => {
    mockApi({ [`GET /job-seekers/${JS.id}/erase-check`]: free });
    signInAs('ceo');
    const rowClick = vi.fn();
    renderScreen(
      <div onClick={rowClick}>
        <DeleteProfileMenu {...JS} name="Ravi Kumar" />
      </div>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'More · Ravi Kumar' }));
    const item = screen.getByRole('menuitem', { name: 'Delete profile' });
    await userEvent.click(item);
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(screen.getByLabelText('Type JS-00123 to confirm')).toBeInTheDocument();
    expect(rowClick).not.toHaveBeenCalled();
  });

  it('an agent\'s menu item says "Ask to delete"', async () => {
    mockApi({ [`GET /job-seekers/${JS.id}/erase-check`]: { ...free, mode: 'ask' } });
    signInAs('call_agent');
    renderScreen(<DeleteProfileMenu {...JS} name="Ravi Kumar" />);
    await userEvent.click(screen.getByRole('button', { name: 'More · Ravi Kumar' }));
    await userEvent.click(screen.getByRole('menuitem', { name: 'Ask to delete' }));
    expect(await screen.findByRole('dialog')).toHaveTextContent('Ask to delete');
  });
});
