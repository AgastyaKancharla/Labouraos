import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CHrLetters from './index';

const v = (over: Record<string, unknown>) => ({ version: 1, title: 'x', status: 'draft', body: 'Dear {{employee_first_name}}, welcome.', reviewNotes: 'Flag 1: probation of 1 month.', approvedAt: null, approvedByName: null, createdAt: '2026-12-10T04:00:00.000Z', ...over });
const templates = {
  placeholders: [{ key: 'offer_valid_until', label: 'Offer valid until', kind: 'date', options: null }],
  templates: [
    { key: 'offer_letter', title: 'Offer letter', kind: 'offer', refPrefix: 'OFFER', needsMoney: true, issuableVersion: 1, versions: [v({ version: 1, status: 'approved', approvedByName: 'Agastya Kancharla', body: 'Open until {{offer_valid_until}}' })] },
    { key: 'relieving_letter', title: 'Relieving letter', kind: 'relieving', refPrefix: 'REL', needsMoney: false, issuableVersion: null, versions: [v({ version: 1 })] },
  ],
};
const policies = { policies: [{ key: 'grievance', title: 'Grievance', latestApprovedVersion: null, versions: [{ key: 'grievance', version: 1, title: 'Grievance', summary: 'How to complain and who answers.', appliesTo: ['call_agent'], optionalFor: [], status: 'draft', approvedAt: null, approvedByName: null }] }] };
const people = { total: 1, rows: [{ id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'active', isIntern: false, joinedOn: '2026-08-01', joiningFile: { required: 3, done: 3 } }] };

function open() {
  signInAs('ceo');
  renderScreen(<CHrLetters />, { portal: 'ceo', path: '/ceo/hr-letters' });
}

describe('C-HrLetters (CEO)', () => {
  it('shows draft and approved versions, the lawyer notes, and approves a draft by its version', async () => {
    const api = mockApi({
      'GET /hr/letter-templates': templates,
      'GET /hr/policies': policies,
      'GET /hr/people': people,
      'PUT /hr/letter-templates/relieving_letter/approve': templates,
      'PUT /hr/policies/grievance/approve': policies,
    });
    open();
    const newest = await screen.findByLabelText('Offer letter newest version');
    expect(within(newest).getByText('Approved by Agastya Kancharla')).toBeInTheDocument();
    expect(screen.getAllByText(/Flag 1: probation of 1 month\./).length).toBeGreaterThan(0);
    await userEvent.click(screen.getByRole('button', { name: 'Approve Relieving letter version 1' }));
    await waitFor(() => expect(api.calls('PUT /hr/letter-templates/relieving_letter/approve')).toHaveLength(1));
    expect(api.calls('PUT /hr/letter-templates/relieving_letter/approve')[0]?.body).toEqual({ version: 1 });
    await userEvent.click(screen.getByRole('button', { name: 'Approve policy Grievance version 1' }));
    await waitFor(() => expect(api.calls('PUT /hr/policies/grievance/approve')).toHaveLength(1));
    expect(api.calls('PUT /hr/policies/grievance/approve')[0]?.body).toEqual({ version: 1 });
  });

  it('shows only the newest version to approve; older ones stay listed under Past versions (owner, 16 Dec 2026)', async () => {
    const three = {
      templates: [
        {
          key: 'appointment_letter', title: 'Appointment letter', kind: 'appointment', refPrefix: 'APPT', needsMoney: true, issuableVersion: 2,
          versions: [v({ version: 3 }), v({ version: 2, status: 'approved', approvedByName: 'Agastya Kancharla' }), v({ version: 1 })],
        },
      ],
    };
    mockApi({ 'GET /hr/letter-templates': three, 'GET /hr/policies': { policies: [] }, 'GET /hr/people': people });
    open();
    const newest = await screen.findByLabelText('Appointment letter newest version');
    expect(within(newest).getByText('Waiting for your approval')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^Approve Appointment letter/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Approve Appointment letter version 3' })).toBeInTheDocument();
    expect(screen.getByText('Letters are made from version 2 until you approve version 3.')).toBeInTheDocument();
    expect(screen.getByText('Past versions (2)')).toBeInTheDocument();
    const past = screen.getByRole('list', { name: 'Appointment letter past versions', hidden: true });
    expect(within(past).getByText('Version 2 · was approved by Agastya Kancharla')).toBeInTheDocument();
    expect(within(past).getByText('Version 1 · not approved')).toBeInTheDocument();
  });

  it('saves new wording as a new draft version', async () => {
    const api = mockApi({ 'GET /hr/letter-templates': templates, 'GET /hr/policies': policies, 'GET /hr/people': people, 'POST /hr/letter-templates/relieving_letter/versions': templates });
    open();
    await screen.findByLabelText('Relieving letter newest version');
    const buttons = screen.getAllByRole('button', { name: 'Write a new version' });
    await userEvent.click(buttons[1]);
    const box = await screen.findByLabelText('New wording for Relieving letter');
    await userEvent.clear(box);
    await userEvent.type(box, 'Relieved on the last day.');
    await userEvent.click(screen.getByRole('button', { name: 'Save as a new draft' }));
    await waitFor(() => expect(api.calls('POST /hr/letter-templates/relieving_letter/versions')).toHaveLength(1));
    expect(api.calls('POST /hr/letter-templates/relieving_letter/versions')[0]?.body).toEqual({ body: 'Relieved on the last day.' });
  });

  it('makes a letter that carries pay, sending whole paise to the CEO-only route', async () => {
    const api = mockApi({
      'GET /hr/letter-templates': templates,
      'GET /hr/policies': policies,
      'GET /hr/people': people,
      'GET /hr/people/p1/letters': { letters: [] },
      'POST /hr/people/p1/money-letters': { id: 'l1', refNo: 'OFFER-2026-000001', templateKey: 'offer_letter', templateVersion: 1, title: 'Offer letter', kind: 'offer', needsMoney: true, sha256: 'a', issuedAt: '2026-12-10T05:00:00.000Z', issuedByName: 'Agastya Kancharla', acknowledgedAt: null, canDownload: true, text: 'x' },
    });
    open();
    await screen.findByRole('option', { name: /Deepa Nair/ });
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'p1');
    const choose = await screen.findByLabelText('Letter');
    expect(within(choose).getAllByRole('option').map((o) => o.textContent)).toEqual(['Choose a letter', 'Offer letter (wording v1)']);
    await userEvent.selectOptions(choose, 'offer_letter');
    const basics = screen.getAllByLabelText('Basic pay');
    await userEvent.type(basics[0], '12000');
    await userEvent.type(basics[1], '18000.50');
    await userEvent.click(screen.getByRole('button', { name: 'Make the letter' }));
    await waitFor(() => expect(api.calls('POST /hr/people/p1/money-letters')).toHaveLength(1));
    expect(api.calls('POST /hr/people/p1/money-letters')[0]?.body).toEqual({
      templateKey: 'offer_letter',
      inputs: {},
      pay: { probation: { basicPaise: 1200000, hraPaise: 0, otherPaise: 0 }, confirmed: { basicPaise: 1800050, hraPaise: 0, otherPaise: 0 } },
    });
  });
});
