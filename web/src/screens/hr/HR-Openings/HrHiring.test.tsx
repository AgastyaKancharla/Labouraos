import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrOpenings from './index';
import HrCandidates from '../HR-Candidates';
import CHrOpenings from '../../ceo/C-HrOpenings';

const opening = (over: Record<string, unknown> = {}) => ({ id: 'o1', role: 'call_agent', teamLeadId: null, headcount: 2, neededBy: null, status: 'requested', salaryRangeSet: false, note: null, joined: 0, createdAt: '2026-12-10T00:00:00Z', ...over });

describe('Hiring screens', () => {
  it('HR sees that a pay range is set but never an amount, and can ask to hire once needed-by and a note are given', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/hiring/openings': { rows: [opening({ status: 'approved', salaryRangeSet: true })] },
      'POST /hr/hiring/openings': opening(),
    });
    renderScreen(<HrOpenings />, { portal: 'hr', path: '/hr/openings' });
    expect(await screen.findByText('Set by the CEO')).toBeInTheDocument();
    expect(screen.getByText('Ask to hire. The CEO approves the opening. Pay is set on the joiner.')).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).toBeNull();
    // BUG-HR-03: Send stays off until HR gives a needed-by date and a note, not just the role/headcount defaults.
    expect(screen.getByRole('button', { name: 'Send request' })).toBeDisabled();
    await userEvent.type(screen.getByLabelText(/Needed by/), '2027-01-15');
    await userEvent.type(screen.getByLabelText(/Note \(about the job only\)/), 'Covering an upcoming leaver');
    expect(screen.getByRole('button', { name: 'Send request' })).toBeEnabled();
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(api.calls('POST /hr/hiring/openings')[0]?.body).toMatchObject({ role: 'call_agent', headcount: 1, neededBy: '2027-01-15', note: 'Covering an upcoming leaver' });
  });

  it('BUG-HR-03: pressing Send on a pristine, unedited form (defaults only) sends no request', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/hiring/openings': { rows: [] },
      'POST /hr/hiring/openings': opening(),
    });
    renderScreen(<HrOpenings />, { portal: 'hr', path: '/hr/openings' });
    await screen.findByRole('button', { name: 'Send request' });
    // Nothing was typed: role and headcount are still only their silent defaults.
    await userEvent.click(screen.getByRole('button', { name: 'Send request' }));
    expect(api.calls('POST /hr/hiring/openings')).toHaveLength(0);
  });

  it('lists candidates with the phone as last 4 digits only and a next-move menu', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/hiring/candidates': { rows: [{ id: 'c1', openingId: null, name: 'Asha K', role: 'call_agent', source: 'walk_in', stage: 'applied', reasonCategory: null, phoneLast4: '4321', consentGiven: true, deleteAfter: null, joinedStaffId: null, createdAt: '2026-12-10T00:00:00Z' }] },
      'GET /hr/hiring/openings': { rows: [] },
    });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    expect(await screen.findByText('Asha K')).toBeInTheDocument();
    expect(screen.getByText('ends 4321')).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Move Asha K' })).toBeInTheDocument();
  });

  it('the CEO sees the pay range and an approve button for a request', async () => {
    signInAs('ceo');
    mockApi({ 'GET /hr/hiring/openings': { rows: [opening(), opening({ id: 'o2', status: 'approved', salaryRangeSet: true, salaryMinPaise: 1800000, salaryMaxPaise: 2200000 })] } });
    renderScreen(<CHrOpenings />, { portal: 'ceo', path: '/ceo/team/hiring' });
    expect(await screen.findByText('₹18,000 to ₹22,000')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Approve Call agent opening' })).toBeInTheDocument();
  });

  const candidate = (over: Record<string, unknown> = {}) => ({ id: 'c1', openingId: null, name: 'Asha K', role: 'call_agent', source: 'walk_in', stage: 'interview', reasonCategory: null, phoneLast4: '4321', consentGiven: true, deleteAfter: null, joinedStaffId: null, createdAt: '2026-12-10T00:00:00Z', ...over });
  const optionsOf = (name: string) => within(screen.getByRole('combobox', { name })).getAllByRole('option').map((o) => o.textContent);

  it('never offers "Joined" in the Move to list, and points an accepted offer to New joiners', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/hiring/candidates': { rows: [candidate({ id: 'c1', name: 'Asha K', stage: 'offer_accepted' }), candidate({ id: 'c2', name: 'Ravi T', stage: 'offer_sent' })] },
      'GET /hr/hiring/openings': { rows: [] },
    });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    await screen.findByText('Asha K');
    expect(optionsOf('Move Asha K')).toEqual(['Change…', 'Withdrew']);
    expect(optionsOf('Move Ravi T')).toEqual(['Change…', 'Offer accepted', 'Rejected', 'Withdrew']);
    expect(screen.getByRole('link', { name: 'Make the employee record on New joiners' })).toBeInTheDocument();
  });

  it('an accepted offer names the right place or person for each role', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/hiring/candidates': {
        rows: [
          candidate({ id: 'c1', name: 'Asha K', stage: 'offer_accepted' }),
          candidate({ id: 'c2', name: 'ZTEST HR 1', role: 'hr', stage: 'offer_accepted' }),
          candidate({ id: 'c3', name: 'Dup Name', stage: 'offer_accepted', possibleLogin: { id: 's1', code: 'CA-00012' } }),
        ],
      },
      'GET /hr/hiring/openings': { rows: [] },
    });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    await screen.findByText('Asha K');
    // Only the ordinary role gets the link; HR is told it is the CEO's; a same-name login is flagged and is never linked.
    expect(screen.getAllByRole('link', { name: 'Make the employee record on New joiners' })).toHaveLength(1);
    expect(screen.getByText('The CEO makes this employee record. HR and CEO records are made by the CEO.')).toBeInTheDocument();
    expect(screen.getByText(/An employee record for this name already exists \(CA-00012\)/)).toBeInTheDocument();
    expect(optionsOf('Move ZTEST HR 1')).toEqual(['Change…', 'Withdrew']);
  });

  it('rejecting asks for a reason in a form (no browser pop-up) and sends the chosen key', async () => {
    signInAs('hr');
    const prompt = vi.spyOn(window, 'prompt');
    const api = mockApi({
      'GET /hr/hiring/candidates': { rows: [candidate()] },
      'GET /hr/hiring/openings': { rows: [] },
      'PUT /hr/hiring/candidates/c1/stage': { id: 'c1' },
    });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    await screen.findByText('Asha K');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Move Asha K' }), 'rejected');
    const dialog = await screen.findByRole('dialog', { name: 'Why is Asha K rejected?' });
    // Plain-English labels, never the raw keys.
    expect(within(dialog).getByRole('option', { name: 'Skills not suitable' })).toBeInTheDocument();
    expect(within(dialog).queryByText('not_suitable_skills')).toBeNull();
    // No reason chosen: a clear error and nothing is sent.
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject candidate' }));
    expect(within(dialog).getByText('Pick a reason from the list before saving')).toBeInTheDocument();
    expect(api.calls('PUT /hr/hiring/candidates/c1/stage')).toHaveLength(0);
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: /Reason/ }), 'not_suitable_skills');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Reject candidate' }));
    await vi.waitFor(() => expect(api.calls('PUT /hr/hiring/candidates/c1/stage')).toHaveLength(1));
    expect(api.calls('PUT /hr/hiring/candidates/c1/stage')[0]?.body).toEqual({ stage: 'rejected', reasonCategory: 'not_suitable_skills' });
    expect(prompt).not.toHaveBeenCalled();
  });

  it('withdrawing also asks for a reason in the form; a move with no reason sends no reason', async () => {
    signInAs('hr');
    const api = mockApi({
      'GET /hr/hiring/candidates': { rows: [candidate({ stage: 'applied' })] },
      'GET /hr/hiring/openings': { rows: [] },
      'PUT /hr/hiring/candidates/c1/stage': { id: 'c1' },
    });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    await screen.findByText('Asha K');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Move Asha K' }), 'screening');
    await vi.waitFor(() => expect(api.calls('PUT /hr/hiring/candidates/c1/stage')).toHaveLength(1));
    expect(api.calls('PUT /hr/hiring/candidates/c1/stage')[0]?.body).toEqual({ stage: 'screening' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Move Asha K' }), 'withdrawn');
    const dialog = await screen.findByRole('dialog', { name: 'Why did Asha K withdraw?' });
    await userEvent.selectOptions(within(dialog).getByRole('combobox', { name: /Reason/ }), 'took_another_job');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Mark as withdrew' }));
    await vi.waitFor(() => expect(api.calls('PUT /hr/hiring/candidates/c1/stage')).toHaveLength(2));
    expect(api.calls('PUT /hr/hiring/candidates/c1/stage')[1]?.body).toEqual({ stage: 'withdrawn', reasonCategory: 'took_another_job' });
  });

  it('cancelling the reason form sends nothing', async () => {
    signInAs('hr');
    const api = mockApi({ 'GET /hr/hiring/candidates': { rows: [candidate()] }, 'GET /hr/hiring/openings': { rows: [] } });
    renderScreen(<HrCandidates />, { portal: 'hr', path: '/hr/candidates' });
    await screen.findByText('Asha K');
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Move Asha K' }), 'rejected');
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(api.calls('PUT /hr/hiring/candidates/c1/stage')).toHaveLength(0);
  });

  it('shows Filled, not Open, once everyone wanted has joined (display only)', async () => {
    signInAs('ceo');
    mockApi({
      'GET /hr/hiring/openings': {
        rows: [
          opening({ id: 'o1', status: 'approved', salaryRangeSet: true, headcount: 1, joined: 1 }),
          opening({ id: 'o2', status: 'approved', salaryRangeSet: true, headcount: 2, joined: 1 }),
          opening({ id: 'o3', status: 'requested', headcount: 2, joined: 0 }),
        ],
      },
    });
    renderScreen(<CHrOpenings />, { portal: 'ceo', path: '/ceo/team/hiring' });
    expect(await screen.findByText('1 of 1 joined')).toBeInTheDocument();
    const rowOf = (text: string) => screen.getByText(text).closest('tr') as HTMLElement;
    expect(within(rowOf('1 of 1 joined')).getByText('Filled')).toBeInTheDocument();
    expect(within(rowOf('1 of 1 joined')).queryByText('Open')).toBeNull();
    expect(within(rowOf('1 of 2 joined')).getByText('Open')).toBeInTheDocument();
    expect(within(rowOf('0 of 2 joined')).getByText('Waiting for the CEO')).toBeInTheDocument();
  });

  describe('CEO approval form', () => {
    const open = async () => {
      signInAs('ceo');
      const prompt = vi.spyOn(window, 'prompt');
      const api = mockApi({
        'GET /hr/hiring/openings': { rows: [opening()] },
        'POST /hr/hiring/openings/o1/approve': { id: 'o1' },
      });
      renderScreen(<CHrOpenings />, { portal: 'ceo', path: '/ceo/team/hiring' });
      await userEvent.click(await screen.findByRole('button', { name: 'Approve Call agent opening' }));
      const dialog = await screen.findByRole('dialog', { name: 'Approve the Call agent opening' });
      return { api, dialog, prompt };
    };
    const type = async (dialog: HTMLElement, label: string, text: string) => userEvent.type(within(dialog).getByLabelText(new RegExp(label)), text);
    const approveCalls = (api: Awaited<ReturnType<typeof open>>['api']) => api.calls('POST /hr/hiring/openings/o1/approve');

    it('sends the typed rupees as integer paise, with no browser pop-up', async () => {
      const { api, dialog, prompt } = await open();
      await type(dialog, 'Lowest monthly pay', '18,000');
      await type(dialog, 'Highest monthly pay', '22000');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
      await vi.waitFor(() => expect(approveCalls(api)).toHaveLength(1));
      expect(approveCalls(api)[0]?.body).toEqual({ salaryMinPaise: 1_800_000, salaryMaxPaise: 2_200_000 });
      expect(prompt).not.toHaveBeenCalled();
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });

    it('asks for both amounts and sends nothing while one is empty', async () => {
      const { api, dialog } = await open();
      await type(dialog, 'Lowest monthly pay', '18000');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
      expect(within(dialog).getByText('Enter the highest monthly pay')).toBeInTheDocument();
      expect(approveCalls(api)).toHaveLength(0);
    });

    it('refuses a lowest pay above the highest, and an amount over the limit, with a clear message', async () => {
      const { api, dialog } = await open();
      await type(dialog, 'Lowest monthly pay', '25000');
      await type(dialog, 'Highest monthly pay', '20000');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
      expect(within(dialog).getByText('The lowest pay cannot be more than the highest')).toBeInTheDocument();
      await userEvent.clear(within(dialog).getByLabelText(/Highest monthly pay/));
      await type(dialog, 'Highest monthly pay', '1000001');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
      expect(within(dialog).getByText('The highest monthly pay cannot be more than ₹10,00,000')).toBeInTheDocument();
      expect(approveCalls(api)).toHaveLength(0);
    });

    it('keeps the form open and shows the server message when the server refuses', async () => {
      signInAs('ceo');
      const api = mockApi({
        'GET /hr/hiring/openings': { rows: [opening()] },
        'POST /hr/hiring/openings/o1/approve': apiError(409, 'Only a requested opening can be approved'),
      });
      renderScreen(<CHrOpenings />, { portal: 'ceo', path: '/ceo/team/hiring' });
      await userEvent.click(await screen.findByRole('button', { name: 'Approve Call agent opening' }));
      const dialog = await screen.findByRole('dialog');
      await type(dialog, 'Lowest monthly pay', '18000');
      await type(dialog, 'Highest monthly pay', '22000');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Approve' }));
      expect(await within(dialog).findByText('Only a requested opening can be approved')).toBeInTheDocument();
      expect(approveCalls(api)).toHaveLength(1);
    });
  });
});
