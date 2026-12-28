import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import RegisterJobSeeker from '../CA08-Register/index';
import { EMPTY_FORM, type JobSeekerForm } from '../CA08-Register/payload';
import { DraftsChip } from './DraftsChip';
import { readRecord } from './draftStore';

/** Unfinished registrations (Master Guide rev 204, 21 Nov): server drafts; the Drafts chip (28 Dec), Resume / Discard. */
const NOW = new Date('2026-11-21T05:30:00Z');
const housekeeping = { id: 't1', name: 'Housekeeping', salaryMinPaise: 1600000, salaryMaxPaise: 2300000, minimumWageLevel: 'unskilled', legalMinimumPaise: 2340000 };
const draftForm: JobSeekerForm = {
  ...EMPTY_FORM,
  name: 'Kavya Reddy',
  mobile: '9845012345',
  dateOfBirth: '1998-03-14',
  gender: 'female',
};
const serverDraft = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id: 'd-1', kind: 'job_seeker', name: 'Kavya Reddy', phone: '+919845012345', phoneVerified: true, data: draftForm, updatedAt: '2026-11-21T05:00:00Z', ...over,
});
const base = {
  'GET /trades': [housekeeping],
  'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [{ name: 'JP Nagar', pincode: '560078', latitude: 12.9063, longitude: 77.5857 }] },
};

describe('Unfinished registrations in the call agent console (21 Nov)', () => {
  it('the chip counts every draft; Discard asks once and deletes only that one', async () => {
    const user = userEvent.setup();
    let drafts = [serverDraft({ slot: 'a' }), serverDraft({ id: 'd-2', slot: 'b', name: null, phone: null, phoneVerified: false, data: { name: '' } })];
    const api = mockApi({
      ...base,
      'GET /registration-drafts': () => ({ drafts }),
      'DELETE /registration-drafts': ({ url }: { url: URL }) => {
        drafts = drafts.filter((d) => d.slot !== url.searchParams.get('slot'));
        return { deleted: 1 };
      },
    });
    signInAs('call_agent');
    renderScreen(<DraftsChip />, { portal: 'call-agent', path: '/call-agent', now: NOW });
    await user.click(await screen.findByRole('button', { name: /Drafts \(2\)/ }));
    expect(screen.getByText('Kavya Reddy')).toBeInTheDocument();
    expect(screen.getByText('Untitled')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Discard' })[0]!);
    expect(await screen.findByRole('dialog', { name: 'Discard this unfinished registration?' })).toBeInTheDocument();
    expect(api.calls('DELETE /registration-drafts')).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Yes, discard' }));
    await waitFor(() => expect(api.calls('DELETE /registration-drafts')).toHaveLength(1));
    expect(api.calls('DELETE /registration-drafts')[0]!.query.get('slot')).toBe('a');
    expect(await screen.findByRole('button', { name: /Drafts \(1\)/ })).toBeInTheDocument();
  });

  it('Resume keeps the draft in this browser and the number still checked', async () => {
    const user = userEvent.setup();
    mockApi({ ...base, 'GET /registration-drafts': { drafts: [serverDraft({ slot: 'r', updatedAt: new Date().toISOString() })] } });
    signInAs('call_agent');
    renderScreen(<DraftsChip />, { portal: 'call-agent', path: '/call-agent', now: NOW });
    await user.click(await screen.findByRole('button', { name: /Drafts \(1\)/ }));
    await user.click(screen.getByRole('button', { name: 'Resume' }));
    expect(readRecord('staff-ca', 'r')!.data).toMatchObject({ name: 'Kavya Reddy', mobile: '9845012345' });
    expect(sessionStorage.getItem('laboura.draft.verified.job_seeker.staff-ca')).toBe('+919845012345');
  });

  it('the resumed form opens with every field and the mobile checked', async () => {
    mockApi({ ...base, 'GET /registration-drafts': { drafts: [] }, 'PUT /registration-drafts': serverDraft() });
    signInAs('call_agent');
    localStorage.setItem('laboura.draft.job-seeker.staff-ca', JSON.stringify(draftForm));
    sessionStorage.setItem('laboura.draft.open.job-seeker.staff-ca', 'draft');
    sessionStorage.setItem('laboura.draft.verified.job_seeker.staff-ca', '+919845012345');
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    expect(await screen.findByText('✓ Verified')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Full name/)).toHaveValue('Kavya Reddy');
  });

  it('a new registration opens empty and is saved beside the waiting draft, never over it', async () => {
    const user = userEvent.setup();
    const api = mockApi({ ...base, 'GET /registration-drafts': { drafts: [serverDraft({ slot: 'n' })] }, 'PUT /registration-drafts': serverDraft() });
    signInAs('call_agent');
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    const name = await screen.findByLabelText(/^Full name/);
    expect(name).toHaveValue('');
    await user.type(name, 'Ravi');
    await waitFor(() => expect(api.calls('PUT /registration-drafts').length).toBeGreaterThan(0), { timeout: 3000 });
    const body = api.calls('PUT /registration-drafts').at(-1)!.body as { slot: string };
    expect(body.slot).toBeTruthy();
    expect(body.slot).not.toBe('n');
    expect(await screen.findByRole('button', { name: /Drafts \(1\)/ })).toBeInTheDocument();
  });

  it('autosaves the form on the server as the agent types (call agent console only)', async () => {
    const user = userEvent.setup();
    const api = mockApi({ ...base, 'GET /registration-drafts': { drafts: [] }, 'PUT /registration-drafts': serverDraft({ phoneVerified: false }) });
    signInAs('call_agent');
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await user.type(await screen.findByLabelText(/^Full name/), 'Ravi');
    await waitFor(() => expect(api.calls('PUT /registration-drafts').length).toBeGreaterThan(0), { timeout: 3000 });
    const last = api.calls('PUT /registration-drafts').at(-1)!.body as { kind: string; name: string; data: { name: string }; otpRequestId: string | null };
    expect(last).toMatchObject({ kind: 'job_seeker', name: 'Ravi', data: { name: 'Ravi' }, otpRequestId: null });
  });

  it('29 Nov: Discard on the form deletes the server draft and does not save the emptied form back', async () => {
    const user = userEvent.setup();
    sessionStorage.setItem('laboura.draft.job-seeker.staff-ca', JSON.stringify(draftForm));
    sessionStorage.setItem('laboura.draft.open.job-seeker.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
    const api = mockApi({
      ...base,
      'GET /registration-drafts': { drafts: [] },
      'PUT /registration-drafts': serverDraft(),
      'DELETE /registration-drafts': { deleted: 1 },
    });
    signInAs('call_agent');
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await user.click(await screen.findByRole('button', { name: /Discard draft/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, discard' }));
    await waitFor(() => expect(api.calls('DELETE /registration-drafts')).toHaveLength(1));
    const savesAfterDiscard = api.calls('PUT /registration-drafts').length;
    await new Promise((r) => setTimeout(r, 1200));
    expect(api.calls('PUT /registration-drafts')).toHaveLength(savesAfterDiscard);
    // Typing again saves again.
    await user.type(screen.getByLabelText(/^Full name/), 'Ravi');
    await waitFor(() => expect(api.calls('PUT /registration-drafts').length).toBeGreaterThan(savesAfterDiscard), { timeout: 3000 });
  });

  it('29 Nov (review on #209): Discard on a draft that was already blank does not swallow the first edit', async () => {
    const user = userEvent.setup();
    // A restored draft with nothing in it: Discard changes nothing on screen.
    sessionStorage.setItem('laboura.draft.job-seeker.staff-ca', JSON.stringify({}));
    sessionStorage.setItem('laboura.draft.open.job-seeker.staff-ca', 'draft'); // opened by Resume (owner, 17 Dec 2026)
    const api = mockApi({
      ...base,
      'GET /registration-drafts': { drafts: [] },
      'PUT /registration-drafts': serverDraft(),
      'DELETE /registration-drafts': { deleted: 1 },
    });
    signInAs('call_agent');
    renderScreen(<RegisterJobSeeker />, { portal: 'call-agent', path: '/call-agent/register/job-seeker', now: NOW });
    await user.click(await screen.findByRole('button', { name: /Discard draft/ }));
    await user.click(await screen.findByRole('button', { name: 'Yes, discard' }));
    await waitFor(() => expect(api.calls('DELETE /registration-drafts')).toHaveLength(1));
    const savesAfterDiscard = api.calls('PUT /registration-drafts').length;
    // One letter is the agent's whole edit: it must still be saved.
    await user.type(screen.getByLabelText(/^Full name/), 'R');
    await waitFor(() => expect(api.calls('PUT /registration-drafts').length).toBeGreaterThan(savesAfterDiscard), { timeout: 3000 });
    const last = api.calls('PUT /registration-drafts').at(-1)!.body as { name: string };
    expect(last.name).toBe('R');
  });

  it('the CEO’s copy of the form (another portal) saves no server draft', async () => {
    const user = userEvent.setup();
    const api = mockApi({ ...base, 'PUT /registration-drafts': serverDraft() });
    signInAs('ceo');
    renderScreen(<RegisterJobSeeker />, { portal: 'ceo', path: '/ceo/register/job-seeker', now: NOW });
    await user.type(await screen.findByLabelText(/^Full name/), 'Ravi');
    await new Promise((r) => setTimeout(r, 1200));
    expect(api.calls('PUT /registration-drafts')).toHaveLength(0);
    expect(api.calls('GET /registration-drafts')).toHaveLength(0);
  });
});
