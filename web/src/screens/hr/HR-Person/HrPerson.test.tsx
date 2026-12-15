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
    { key: 'login_created', label: 'Employee record made', help: null, kind: 'auto', required: true, allowNotNeeded: false, needsDate: false, state: 'done', note: null, onDate: null, dueOn: null, late: false, doneAt: null, detail: null },
  ],
  requiredCount: 3,
  requiredDone: 1,
  openCount: 2,
  lateCount: 1,
  complete: false,
  ...over,
});

/** The page opens on the step named in the address, so each test opens the step it is about. */
function open(step: number | 'other' = 1) {
  signInAs('hr');
  renderScreen(<HrPerson />, { portal: 'hr', path: `/hr/people/p1?step=${step}`, route: '/hr/people/:id' });
}

describe('HR-Person', () => {
  it('shows the master record, the last 4 of PAN and the joining file, and nothing in full', async () => {
    mockApi({ 'GET /hr/people/p1': person() });
    open(2);
    expect(await screen.findByText('CA-0007 · Call agent · Working')).toBeInTheDocument();
    expect(screen.getByText(/PAN: ends 234F/)).toBeInTheDocument();
    expect(screen.getByText(/number ends 3210/)).toBeInTheDocument();
    expect(screen.queryByText(/ABCDE/)).toBeNull();
    expect(screen.queryByText(/salary|₹|aadhaar number:/i)).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /^Documents/ }));
    expect(await screen.findByText(/2 of 3 needed papers in/)).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Joining file' });
    expect(within(table).getByText('PAN card copy')).toBeInTheDocument();
    expect(within(table).getByText('Missing')).toBeInTheDocument();
  });

  it('shows PAN in full only after Show, which calls the audited reveal', async () => {
    const api = mockApi({
      'GET /hr/people/p1': person(),
      'POST /hr/people/p1/reveal': { field: 'pan', pan: 'ABCDE1234F', remainingThisHour: 19 },
    });
    open(2);
    await userEvent.click(await screen.findByRole('button', { name: 'Show PAN' }));
    expect(await screen.findByText(/PAN: ABCDE1234F/)).toBeInTheDocument();
    expect(api.calls('POST /hr/people/p1/reveal')[0]?.body).toEqual({ field: 'pan' });
  });

  it('saves only what was typed: empty encrypted boxes are not sent', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/profile': person() });
    open(1);
    const designation = await screen.findByLabelText('Designation');
    await userEvent.clear(designation);
    await userEvent.type(designation, 'Senior call agent');
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/profile')).toHaveLength(1));
    const body = api.calls('PUT /hr/people/p1/profile')[0]?.body as Record<string, unknown>;
    expect(body.designation).toBe('Senior call agent');
    expect(body).not.toHaveProperty('pan');
    // Step 2 sends the private boxes only when something was typed in them.
    await userEvent.type(await screen.findByLabelText('Father\'s or spouse\'s name'), 'Mohan');
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/profile')).toHaveLength(2));
    const second = api.calls('PUT /hr/people/p1/profile')[1]?.body as Record<string, unknown>;
    expect(second.fatherSpouseName).toBe('Mohan');
    expect(second).not.toHaveProperty('pan');
    expect(second).not.toHaveProperty('address');
    expect(second).not.toHaveProperty('emergencyPhone');
    expect(JSON.stringify([body, second])).not.toMatch(/aadhaar/i);
  });

  it('a call agent has a Call track; a field agent does not', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/profile': person() });
    open(1);
    await userEvent.selectOptions(await screen.findByLabelText('Call track'), 'business');
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/profile')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/profile')[0]?.body).toMatchObject({ callTrack: 'business' });
  });

  it('a field agent has no Call track box and sends none', async () => {
    const base = person();
    const api = mockApi({ 'GET /hr/people/p1': person({ staff: { ...base.staff, role: 'field_agent' } }), 'PUT /hr/people/p1/profile': person() });
    open(1);
    await screen.findByLabelText('Designation');
    expect(screen.queryByLabelText('Call track')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/profile')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/profile')[0]?.body).not.toHaveProperty('callTrack');
  });

  it('marks a paper as received', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/documents/bank_proof': person() });
    open(4);
    await userEvent.selectOptions(await screen.findByLabelText('Mark Bank proof (cancelled cheque or passbook page)'), 'received');
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/documents/bank_proof')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/documents/bank_proof')[0]?.body).toEqual({ status: 'received', note: null, expiresOn: null });
  });

  it('shows the policy sign-off and the letters of the person, and no amount', async () => {
    mockApi({
      'GET /hr/people/p1': person(),
      'GET /hr/people/p1/policy-acceptances': {
        staffId: 'p1',
        policies: [{ key: 'code_of_conduct', title: 'Code of conduct and discipline', summary: 'x', version: 1, required: true, state: 'missing', signedVersion: null, acceptedAt: null, method: null, recordedByName: null, acceptanceId: null, hasScan: false }],
        requiredCount: 1,
        signedCount: 0,
        notApprovedYet: [],
      },
      'GET /hr/letter-templates': { templates: [], placeholders: [] },
      'GET /hr/people/p1/letters': { letters: [{ id: 'l1', refNo: 'APPT-2026-000001', templateKey: 'appointment_letter', templateVersion: 1, title: 'Appointment letter', kind: 'appointment', needsMoney: true, sha256: 'a', issuedAt: '2026-12-10T05:00:00.000Z', issuedByName: 'Agastya Kancharla', acknowledgedAt: null, canDownload: false, text: null }] },
    });
    open(5);
    expect(await screen.findByText('Policies · 0 of 1 required signed')).toBeInTheDocument();
    expect(await screen.findByText('APPT-2026-000001')).toBeInTheDocument();
    expect(screen.getByText('Only the CEO can open this one')).toBeInTheDocument();
    expect(screen.queryByText(/Rs\s?\d|₹/)).toBeNull();
  });

  it('shows the onboarding checklist with the late ESI timer, and HR marks a step done or not needed', async () => {
    const api = mockApi({
      'GET /hr/people/p1': person(),
      'GET /hr/people/p1/checklist/onboarding': checklist('onboarding'),
      'GET /hr/people/p1/checklist/exit': checklist('exit', { steps: [], requiredCount: 0, requiredDone: 0, openCount: 0, lateCount: 0 }),
      'PUT /hr/people/p1/checklist/onboarding/offer_accepted': checklist('onboarding'),
      'PUT /hr/people/p1/checklist/onboarding/esi_enrolment': checklist('onboarding'),
    });
    open('other');
    expect(await screen.findByText(/Onboarding · 1 of 3 steps done · 1 late/)).toBeInTheDocument();
    expect(screen.getByText(/Late · was due 2026-12-05/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mark Employee record made done' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Mark Offer accepted done' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/checklist/onboarding/offer_accepted')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/checklist/onboarding/offer_accepted')[0]?.body).toEqual({ status: 'done', note: null, onDate: null });
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('Salary above the limit');
    await userEvent.click(screen.getByRole('button', { name: 'Mark ESI enrolment not needed' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/checklist/onboarding/esi_enrolment')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/checklist/onboarding/esi_enrolment')[0]?.body).toEqual({ status: 'not_needed', note: 'Salary above the limit', onDate: null });
    prompt.mockRestore();
  });

  it('uploads a scan for a paper and shows Open and Remove once a file is there', async () => {
    const withFile = person({ joiningFile: { items: [item({ key: 'pan_card', label: 'PAN card copy', state: 'done', status: 'received', hasFile: true, fileName: 'pan.pdf' }), item({ key: 'bank_proof', label: 'Bank proof', hasFile: false })], requiredCount: 2, requiredDone: 1 } });
    const { fetch: fetchMock } = mockApi({ 'GET /hr/people/p1': withFile, 'POST /hr/people/p1/documents/bank_proof/file': withFile });
    open(4);
    expect(await screen.findByRole('button', { name: 'Open PAN card copy file' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove PAN card copy file' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open Bank proof file' })).toBeNull();
    const input = screen.getByLabelText('Upload Bank proof') as HTMLInputElement;
    await userEvent.upload(input, new File(['%PDF-1.4 x'], 'bank.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(fetchMock.mock.calls.some((c) => String(c[0]).includes('/hr/people/p1/documents/bank_proof/file'))).toBe(true));
    const call = fetchMock.mock.calls.find((c) => String(c[0]).includes('/documents/bank_proof/file'));
    const init = call?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect((init.body as FormData).get('file')).toBeInstanceOf(File);
  });

  it('shows whether menstrual leave is declared and lets HR clear it with a reason category', async () => {
    const api = mockApi({
      'GET /hr/people/p1': person({ menstrualLeave: { declared: true, declaredAt: '2026-12-01T05:00:00.000Z' } }),
      'PUT /hr/people/p1/menstrual-leave': person({ menstrualLeave: { declared: false, declaredAt: null } }),
    });
    open('other');
    expect(await screen.findByText(/Menstrual leave: declared on/)).toBeInTheDocument();
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Reason' }), 'recorded_by_mistake');
    await userEvent.click(screen.getByRole('button', { name: 'Clear' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/menstrual-leave')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/menstrual-leave')[0]!.body).toEqual({ declared: false, reasonCategory: 'recorded_by_mistake' });
    expect(await screen.findByText('Menstrual leave: not declared')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Record on request' })).toBeInTheDocument();
  });

  it('rejecting a paper asks for the reason in a form on the page, not a browser box, and checks the reason', async () => {
    const prompt = vi.spyOn(window, 'prompt').mockReturnValue('typed in a browser box');
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/documents/pan_card': person() });
    open(4);
    const mark = await screen.findByRole('combobox', { name: 'Mark PAN card copy' });
    await userEvent.selectOptions(mark, 'rejected');
    expect(prompt).not.toHaveBeenCalled();
    const form = await screen.findByRole('dialog');
    expect(within(form).getByText(/why is it rejected/)).toBeInTheDocument();
    // an empty reason is refused here, nothing is sent
    await userEvent.click(within(form).getByRole('button', { name: 'Reject paper' }));
    expect(await within(form).findByText('Write a short reason before saving')).toBeInTheDocument();
    expect(api.calls('PUT /hr/people/p1/documents/pan_card')).toHaveLength(0);
    await userEvent.type(within(form).getByLabelText(/Reason/), 'Photo is blurred');
    await userEvent.click(within(form).getByRole('button', { name: 'Reject paper' }));
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/documents/pan_card')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/documents/pan_card')[0]?.body).toEqual({ status: 'rejected', note: 'Photo is blurred', expiresOn: null });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    prompt.mockRestore();
  });

  it('cancelling the reason form sends nothing, and a mark with no question (checked) is sent at once', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/documents/pan_card': person() });
    open(4);
    const mark = await screen.findByRole('combobox', { name: 'Mark PAN card copy' });
    await userEvent.selectOptions(mark, 'rejected');
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.calls('PUT /hr/people/p1/documents/pan_card')).toHaveLength(0);
    await userEvent.selectOptions(mark, 'verified');
    await waitFor(() => expect(api.calls('PUT /hr/people/p1/documents/pan_card')).toHaveLength(1));
    expect(api.calls('PUT /hr/people/p1/documents/pan_card')[0]?.body).toEqual({ status: 'verified', note: null, expiresOn: null });
  });
});
