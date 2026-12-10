import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrPolicies from './index';

const policyVersion = (over: Record<string, unknown>) => ({ key: 'code_of_conduct', version: 1, title: 'Code of conduct and discipline', summary: 'Be honest and respectful.', appliesTo: ['call_agent', 'field_agent'], optionalFor: [], status: 'approved', approvedAt: '2026-12-10T05:00:00.000Z', approvedByName: 'Agastya Kancharla', ...over });
const policies = {
  policies: [
    { key: 'code_of_conduct', title: 'Code of conduct and discipline', latestApprovedVersion: 1, versions: [policyVersion({})] },
    { key: 'grievance', title: 'Grievance', latestApprovedVersion: null, versions: [policyVersion({ key: 'grievance', title: 'Grievance', summary: 'How to complain.', appliesTo: ['hr'], status: 'draft', approvedAt: null, approvedByName: null })] },
  ],
};
const people = { total: 1, rows: [{ id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'active', isIntern: false, joinedOn: '2026-08-01', joiningFile: { required: 3, done: 3 } }] };
const person = (over: Record<string, unknown> = {}) => ({
  staffId: 'p1',
  policies: [
    { key: 'code_of_conduct', title: 'Code of conduct and discipline', summary: 'x', version: 1, required: true, state: 'missing', signedVersion: null, acceptedAt: null, method: null, recordedByName: null, acceptanceId: null, hasScan: false },
    { key: 'confidentiality', title: 'Confidentiality', summary: 'x', version: 2, required: true, state: 'older_version', signedVersion: 1, acceptedAt: '2026-08-01T05:00:00.000Z', method: 'signed_paper', recordedByName: 'Meera Joshi', acceptanceId: 'a1', hasScan: true },
    { key: 'it_device_use', title: 'IT and device use', summary: 'x', version: 1, required: true, state: 'signed', signedVersion: 1, acceptedAt: '2026-08-01T05:00:00.000Z', method: 'on_screen', recordedByName: 'Meera Joshi', acceptanceId: 'a2', hasScan: false },
  ],
  requiredCount: 3,
  signedCount: 1,
  notApprovedYet: [{ key: 'grievance', title: 'Grievance' }],
  ...over,
});

function open() {
  signInAs('hr');
  renderScreen(<HrPolicies />, { portal: 'hr', path: '/hr/policies' });
}

describe('HR-Policies', () => {
  it('lists the policies with their approval and says how many signatures are still to give', async () => {
    mockApi({ 'GET /hr/policies': policies, 'GET /hr/policies/pending-count': { people: 2, missing: 5, approvedPolicies: 1, byRole: {} }, 'GET /hr/people': people });
    open();
    await screen.findAllByText('Approved · version 1');
    const table = screen.getByRole('table', { name: 'Policies' });
    expect(within(table).getAllByText('Approved · version 1')[0]).toBeInTheDocument();
    expect(within(table).getByText('Draft: waiting for the CEO')).toBeInTheDocument();
    expect(within(table).getAllByText('Call agent, Field agent')[0]).toBeInTheDocument();
    expect(await screen.findByText('2 people have 5 signatures still to give.')).toBeInTheDocument();
  });

  it('shows one person as signed, signed an older version, or missing, and records the missing ones', async () => {
    const api = mockApi({
      'GET /hr/policies': policies,
      'GET /hr/policies/pending-count': { people: 1, missing: 2, approvedPolicies: 3, byRole: {} },
      'GET /hr/people': people,
      'GET /hr/people/p1/policy-acceptances': person(),
      'POST /hr/people/p1/policy-acceptances': person({ signedCount: 3 }),
    });
    open();
    await screen.findByRole('option', { name: /Deepa Nair/ });
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'p1');
    expect(await screen.findByText('Policies · 1 of 3 required signed')).toBeInTheDocument();
    const table = screen.getAllByRole('table', { name: 'Policies' }).at(-1)!;
    expect(within(table).getByText('Missing')).toBeInTheDocument();
    expect(within(table).getByText('Signed an older version')).toBeInTheDocument();
    expect(within(table).getByText(/Signed · 2026-08-01/)).toBeInTheDocument();
    expect(within(table).getByRole('button', { name: 'Open the signed scan for Confidentiality' })).toBeInTheDocument();
    expect(screen.getByText(/Not approved yet, so it cannot be signed: Grievance/)).toBeInTheDocument();

    await userEvent.selectOptions(screen.getByLabelText('How it was signed'), 'on_screen');
    await userEvent.click(screen.getByRole('button', { name: 'Record' }));
    await waitFor(() => expect(api.calls('POST /hr/people/p1/policy-acceptances')).toHaveLength(1));
    expect(api.calls('POST /hr/people/p1/policy-acceptances')[0]?.body).toEqual({ policyKeys: ['code_of_conduct', 'confidentiality'], method: 'on_screen' });
  });
});
