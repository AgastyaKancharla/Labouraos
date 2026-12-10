import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrPerson from './index';

const item = (over: Record<string, unknown>) => ({ group: 'identity', source: 'document', required: true, hasExpiry: false, state: 'missing', status: null, note: null, expiresOn: null, checkedAt: null, ...over });

const person = (over: Record<string, unknown> = {}) => ({
  staff: { id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'active', email: 'deepa@laboura.test', city: 'Bengaluru', isIntern: false, joinedOn: '2026-08-01', reportsToName: 'Ravi Shankar', teamLeadName: 'Ravi Shankar' },
  profile: {
    legalName: 'Deepa Nair', dateOfBirth: '1999-05-14', designation: 'Call agent', employmentType: 'full_time', probationEndsOn: null, confirmedOn: null, noticeDays: 30, uan: '100123456789', uanKycDone: false, esiNumber: null, esiRegisteredOn: null, dlExpiry: null,
    pan: { set: true, last4: '234F' }, address: { set: true }, emergencyContact: { set: true, phoneLast4: '3210' },
  },
  joiningFile: {
    items: [item({ key: 'pan_card', label: 'PAN card copy', state: 'done', status: 'received' }), item({ key: 'bank_proof', label: 'Bank proof (cancelled cheque or passbook page)' }), item({ key: 'date_of_birth', label: 'Date of birth (18 or older)', source: 'profile', state: 'done' })],
    requiredCount: 3,
    requiredDone: 2,
  },
  ...over,
});

const checklist = (list: string, over: Record<string, unknown> = {}) => ({
  list,
  started: list === 'onboarding',
  lastWorkingOn: null,
  steps: [
    { key: 'offer_accepted', label: 'Offer accepted', help: null, kind: 'manual', required: true, allowNotNeeded: false, needsDate: false, state: 'open', note: null, onDate: null, dueOn: null, late: false, doneAt: null, detail: null },
    { key: 'esi_enrolment', label: 'ESI enrolment', help: 'Only if ESI applies', kind: 'auto', required: true, allowNotNeeded: true, needsDate: false, state: 'open', note: null, onDate: null, dueOn: '2026-12-05', late: true, doneAt: null, detail: null },
    { key: 'login_created', label: 'Login created', help: null, kind: 'auto', required: true, allowNotNeeded: false, needsDate: false, state: 'done', note: null, onDate: null, dueOn: null, late: false, doneAt: null, detail: null },
  ],
  requiredCount: 3,
  requiredDone: 1,
  openCount: 2,
  lateCount: 1,
  complete: false,
  ...over,
});

function open() {
  signInAs('hr');
  renderScreen(<HrPerson />, { portal: 'hr', path: '/hr/people/p1', route: '/hr/people/:id' });
}

describe('HR-Person', () => {
  it('shows the master record, the last 4 of PAN and the joining file, and nothing in full', async () => {
    mockApi({ 'GET /hr/people/p1': person() });
    open();
    expect(await screen.findByText('CA-0007 · Call agent · Working')).toBeInTheDocument();
    expect(screen.getByText(/PAN: ends 234F/)).toBeInTheDocument();
    expect(screen.getByText(/number ends 3210/)).toBeInTheDocument();
    expect(screen.queryByText(/ABCDE/)).toBeNull();
    expect(screen.queryByText(/salary|₹|aadhaar number:/i)).toBeNull();
    expect(screen.getByText(/2 of 3 needed papers in/)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Joining file' });
    expect(within(table).getByText('PAN card copy')).toBeInTheDocument();
    expect(within(table).getByText('Missing')).toBeInTheDocument();
  });

  it('shows PAN in full only after Show, which calls the audited reveal', async () => {
    const api = mockApi({
      'GET /hr/people/p1': person(),
      'POST /hr/people/p1/reveal': { field: 'pan', pan: 'ABCDE1234F', remainingThisHour: 19 },
    });
    open();
    await userEvent.click(await screen.findByRole('button', { name: 'Show PAN' }));
    expect(await screen.findByText(/PAN: ABCDE1234F/)).toBeInTheDocument();
    expect(api.calls('POST /hr/people/p1/reveal')[0]?.body).toEqual({ field: 'pan' });
  });

  it('saves only what was typed: empty encrypted boxes are not sent', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/profile': person() });
    open();
    const designation = await screen.findByLabelText('Designation');
    await userEvent.clear(designation);
    await userEvent.type(designation, 'Senior call agent');
    await userEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/profile')).toHaveLength(1));
    const body = api.calls('PUT /hr/people/p1/profile')[0]?.body as Record<string, unknown>;
    expect(body.designation).toBe('Senior call agent');
    expect(body).not.toHaveProperty('pan');
    expect(body).not.toHaveProperty('address');
    expect(body).not.toHaveProperty('emergencyPhone');
    expect(JSON.stringify(body)).not.toMatch(/aadhaar/i);
  });

  it('marks a paper as received', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/documents/bank_proof': person() });
    open();
    await userEvent.selectOptions(await screen.findByLabelText('Mark Bank proof (cancelled cheque or passbook page)'), 'received');
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/documents/bank_proof')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/documents/bank_proof')[0]?.body).toEqual({ status: 'received', note: null, expiresOn: null });
  });

  it('shows the onboarding checklist with the late ESI timer, and HR marks a step done or not needed', async () => {
    const api = mockApi({
      'GET /hr/people/p1': person(),
      'GET /hr/people/p1/checklist/onboarding': checklist('onboarding'),
      'GET /hr/people/p1/checklist/exit': checklist('exit', { steps: [], requiredCount: 0, requiredDone: 0, openCount: 0, lateCount: 0 }),
      'PUT /hr/people/p1/checklist/onboarding/offer_accepted': checklist('onboarding'),
      'PUT /hr/people/p1/checklist/onboarding/esi_enrolment': checklist('onboarding'),
    });
    open();
    expect(await screen.findByText(/Onboarding · 1 of 3 steps done · 1 late/)).toBeInTheDocument();
    expect(screen.getByText(/Late · was due 2026-12-05/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark Login created done' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Mark Offer accepted done' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/checklist/onboarding/offer_accepted')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/checklist/onboarding/offer_accepted')[0]?.body).toEqual({ status: 'done', note: null, onDate: null });
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('Salary above the limit');
    await userEvent.click(screen.getByRole('button', { name: 'Mark ESI enrolment not needed' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/checklist/onboarding/esi_enrolment')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/checklist/onboarding/esi_enrolment')[0]?.body).toEqual({ status: 'not_needed', note: 'Salary above the limit', onDate: null });
    prompt.mockRestore();
  });
});
