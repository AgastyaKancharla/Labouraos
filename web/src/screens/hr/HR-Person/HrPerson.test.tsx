import { describe, expect, it } from 'vitest';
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
    open();
    expect(await screen.findByText('Policies · 0 of 1 required signed')).toBeInTheDocument();
    expect(await screen.findByText('APPT-2026-000001')).toBeInTheDocument();
    expect(screen.getByText('Only the CEO can open this one')).toBeInTheDocument();
    expect(screen.queryByText(/Rs\s?\d|₹/)).toBeNull();
  });
});
