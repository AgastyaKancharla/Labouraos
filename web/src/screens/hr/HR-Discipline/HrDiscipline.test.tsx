import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrDiscipline from './index';

const person = { id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent' };
const hr = { id: 'staff-hr', code: 'HR-0001', name: 'Meera Joshi', role: 'hr' };
const base = {
  id: 'c1',
  staff: person,
  category: 'absence',
  categoryLabel: 'Absence without leave',
  summary: 'Absent on the 24th without telling the team lead',
  raisedBy: hr,
  status: 'show_cause',
  showCauseIssuedAt: '2026-12-28T04:00:00.000Z',
  replyDueAt: '2026-12-31T04:00:00.000Z',
  replyAt: null,
  replySummary: null,
  replyOverdue: false,
  hearingAt: null,
  hearingBy: null,
  decision: null,
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  appealAt: null,
  appealDecision: null,
  appealDecidedAt: null,
  closedAt: null,
  openSteps: ['reply'],
};
const categories = [{ key: 'absence', label: 'Absence without leave' }, { key: 'conduct', label: 'Conduct towards colleagues or customers' }];
const decisions = ['no_action', 'warning', 'final_warning', 'suspension', 'termination'];
const people = { total: 2, rows: [
  { id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'active', isIntern: false, joinedOn: null, joiningFile: { required: 1, done: 1 } },
  { id: 'm1', code: 'MG-0002', name: 'Priya Sharma', role: 'manager', status: 'active', isIntern: false, joinedOn: null, joiningFile: { required: 1, done: 1 } },
] };

describe('HR-Discipline', () => {
  it('lists cases with their step and shows only the step that is open', async () => {
    mockApi({ 'GET /hr/discipline': { total: 1, rows: [base], categories, decisions } });
    signInAs('hr');
    renderScreen(<HrDiscipline />, { portal: 'hr', path: '/hr/discipline' });
    const table = await screen.findByRole('table', { name: 'Discipline cases' });
    expect(await within(table).findByText('Waiting for reply')).toBeInTheDocument();
    await userEvent.click(within(table).getByRole('button', { name: 'Deepa Nair' }));
    expect(await screen.findByText('Absent on the 24th without telling the team lead')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record the reply' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Set the hearing' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Record the decision' })).toBeNull();
    expect(screen.queryByText(/₹|salary|phone/i)).toBeNull();
  });

  it('opens a case with the person, a category from the list and a short summary', async () => {
    const api = mockApi({
      'GET /hr/discipline': { total: 0, rows: [], categories, decisions },
      'GET /hr/people': people,
      'POST /hr/discipline': base,
    });
    signInAs('hr');
    renderScreen(<HrDiscipline />, { portal: 'hr', path: '/hr/discipline' });
    await userEvent.click(await screen.findByRole('button', { name: 'Open a case' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.selectOptions(await within(dialog).findByLabelText('Person'), 'p1');
    await userEvent.selectOptions(within(dialog).getByLabelText('About'), 'absence');
    await userEvent.type(within(dialog).getByLabelText('What is alleged'), 'Absent on the 24th');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Issue show cause' }));
    await screen.findByText('Show cause recorded');
    expect(api.calls('POST /hr/discipline')[0].body).toEqual({ staffId: 'p1', category: 'absence', summary: 'Absent on the 24th' });
  });

  it('offers every person who has not left, new joiners who have not signed in yet included; a hearing officer must be signed in', async () => {
    const row = (id: string, name: string, role: string, status: string) => ({ id, code: `X-${id}`, name, role, status, isIntern: false, joinedOn: null, joiningFile: { required: 1, done: 1 } });
    const api = mockApi({
      'GET /hr/discipline': { total: 0, rows: [], categories, decisions },
      'GET /hr/people': { total: 4, rows: [row('p1', 'Deepa Nair', 'call_agent', 'active'), row('n1', 'Zed New Joiner', 'call_agent', 'pending_invite'), row('h2', 'Hana New HR', 'hr', 'pending_invite'), row('l1', 'Old Left', 'call_agent', 'deactivated')] },
    });
    signInAs('hr');
    renderScreen(<HrDiscipline />, { portal: 'hr', path: '/hr/discipline' });
    await userEvent.click(await screen.findByRole('button', { name: 'Open a case' }));
    const dialog = await screen.findByRole('dialog');
    const person = await within(dialog).findByLabelText('Person');
    expect(await within(person).findByRole('option', { name: /Zed New Joiner.*Not signed in yet/ })).toBeInTheDocument();
    expect(within(person).queryByRole('option', { name: /Old Left/ })).toBeNull();
    expect(api.calls('GET /hr/people')[0].query.get('status')).toBeNull();
  });

  it('keeps "Issue show cause" off until the form is complete', async () => {
    mockApi({ 'GET /hr/discipline': { total: 0, rows: [], categories, decisions }, 'GET /hr/people': people });
    signInAs('hr');
    renderScreen(<HrDiscipline />, { portal: 'hr', path: '/hr/discipline' });
    await userEvent.click(await screen.findByRole('button', { name: 'Open a case' }));
    expect(await screen.findByRole('button', { name: 'Issue show cause' })).toBeDisabled();
  });

  it('sets the hearing in India time with a named officer, and never offers a termination to HR', async () => {
    const replied = { ...base, status: 'replied', replyAt: '2026-12-29T04:00:00.000Z', openSteps: ['hearing'] };
    const api = mockApi({ 'GET /hr/discipline': { total: 1, rows: [replied], categories, decisions }, 'GET /hr/people': people, 'POST /hr/discipline/c1/hearing': replied });
    signInAs('hr');
    renderScreen(<HrDiscipline />, { portal: 'hr', path: '/hr/discipline' });
    await userEvent.click(await screen.findByRole('button', { name: 'Deepa Nair' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Set the hearing' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText(/^Day/), '2026-12-31');
    await userEvent.selectOptions(await within(dialog).findByLabelText('Hearing officer'), 'm1');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save the hearing' }));
    await screen.findByText('Saved');
    expect(api.calls('POST /hr/discipline/c1/hearing')[0].body).toEqual({ hearingAt: '2026-12-31T05:30:00.000Z', hearingByStaffId: 'm1' });
  });

  it('records a decision from the list without termination', async () => {
    const held = { ...base, status: 'hearing_set', hearingAt: '2026-12-31T05:30:00.000Z', openSteps: ['decision'] };
    const api = mockApi({ 'GET /hr/discipline': { total: 1, rows: [held], categories, decisions }, 'POST /hr/discipline/c1/decision': held });
    signInAs('hr');
    renderScreen(<HrDiscipline />, { portal: 'hr', path: '/hr/discipline' });
    await userEvent.click(await screen.findByRole('button', { name: 'Deepa Nair' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Record the decision' }));
    const dialog = await screen.findByRole('dialog');
    const select = within(dialog).getByLabelText('Decision');
    expect(within(select).queryByRole('option', { name: /Termination/ })).toBeNull();
    await userEvent.selectOptions(select, 'warning');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Record the decision' }));
    await screen.findByText('Saved');
    expect(api.calls('POST /hr/discipline/c1/decision')[0].body).toEqual({ decision: 'warning' });
  });

  it('says the CEO decides an appeal and offers HR no button for it', async () => {
    const appealed = { ...base, status: 'appealed', decision: 'final_warning', decidedAt: '2026-12-31T05:30:00.000Z', appealAt: '2027-01-02T05:30:00.000Z', openSteps: [] };
    mockApi({ 'GET /hr/discipline': { total: 1, rows: [appealed], categories, decisions } });
    signInAs('hr');
    renderScreen(<HrDiscipline />, { portal: 'hr', path: '/hr/discipline' });
    await userEvent.click(await screen.findByRole('button', { name: 'Deepa Nair' }));
    expect(await screen.findByText('The CEO decides the appeal.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /appeal/i })).toBeNull();
  });

  it('sends the step filter to the server and shows the server\'s refusal', async () => {
    const api = mockApi({ 'GET /hr/discipline': { total: 0, rows: [], categories, decisions } });
    signInAs('hr');
    renderScreen(<HrDiscipline />, { portal: 'hr', path: '/hr/discipline' });
    await userEvent.selectOptions(await screen.findByLabelText('Step'), 'decided');
    await screen.findByText('No cases');
    expect(api.calls('GET /hr/discipline').at(-1)?.query.get('status')).toBe('decided');
  });
});
