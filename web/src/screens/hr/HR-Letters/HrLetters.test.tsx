import { describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrLetters from './index';

const placeholders = [
  { key: 'last_working_day', label: 'Last working day', kind: 'date', options: null },
  { key: 'notice_outcome', label: 'How the notice period ended', kind: 'enum', options: ['served', 'shortened', 'pay_in_lieu'] },
  { key: 'conduct_satisfactory', label: 'Add the line that conduct was satisfactory', kind: 'flag', options: null },
  { key: 'offer_valid_until', label: 'Offer valid until', kind: 'date', options: null },
];
const version = (over: Record<string, unknown>) => ({ version: 1, title: 'x', status: 'approved', body: '', reviewNotes: null, approvedAt: '2026-12-10T05:00:00.000Z', approvedByName: 'Agastya Kancharla', createdAt: '2026-12-10T04:00:00.000Z', ...over });
const templates = {
  placeholders,
  templates: [
    { key: 'relieving_letter', title: 'Relieving letter', kind: 'relieving', refPrefix: 'REL', needsMoney: false, issuableVersion: 1, versions: [version({ title: 'Relieving letter', body: 'Relieved on {{last_working_day}} after {{notice_outcome}}.{{#conduct_satisfactory}} Good.{{/conduct_satisfactory}}' })] },
    { key: 'service_certificate', title: 'Experience and service certificate', kind: 'certificate', refPrefix: 'CERT', needsMoney: false, issuableVersion: null, versions: [version({ status: 'draft', approvedAt: null, approvedByName: null, body: 'x {{last_working_day}}' })] },
    { key: 'offer_letter', title: 'Offer letter', kind: 'offer', refPrefix: 'OFFER', needsMoney: true, issuableVersion: 1, versions: [version({ title: 'Offer letter', body: 'Offer open until {{offer_valid_until}}' })] },
  ],
};
const people = { total: 1, rows: [{ id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'active', isIntern: false, joinedOn: '2026-08-01', joiningFile: { required: 3, done: 3 } }] };
const letter = (over: Record<string, unknown> = {}) => ({ id: 'l1', refNo: 'APPT-2026-000001', templateKey: 'appointment_letter', templateVersion: 1, title: 'Appointment letter', kind: 'appointment', needsMoney: true, sha256: 'abc', issuedAt: '2026-12-10T05:00:00.000Z', issuedByName: 'Agastya Kancharla', acknowledgedAt: null, canDownload: false, text: null, ...over });

function open() {
  signInAs('hr');
  renderScreen(<HrLetters />, { portal: 'hr', path: '/hr/letters' });
}

describe('HR-Letters', () => {
  it('shows each letter as draft or approved, and who makes it', async () => {
    mockApi({ 'GET /hr/letter-templates': templates, 'GET /hr/people': people });
    open();
    await screen.findAllByText('Approved · version 1');
    const table = screen.getByRole('table', { name: 'Letter wording' });
    expect(within(table).getAllByText('Approved · version 1')[0]).toBeInTheDocument();
    expect(within(table).getByText('Draft: waiting for the CEO')).toBeInTheDocument();
    expect(within(table).queryByText('The CEO (it carries pay)')).toBeNull();
  });

  it('offers HR the approved letters that carry no pay and the offer letter, and shows no amount on a letter HR cannot open', async () => {
    mockApi({
      'GET /hr/letter-templates': templates,
      'GET /hr/people': people,
      'GET /hr/people/p1/letters': { letters: [letter()] },
    });
    open();
    await screen.findByRole('option', { name: /Deepa Nair/ });
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'p1');
    const choose = await screen.findByLabelText('Letter');
    const labels = within(choose).getAllByRole('option').map((o) => o.textContent);
    expect(labels).toEqual(['Choose a letter', 'Relieving letter (wording v1)', 'Offer letter (wording v1)']);
    // The offer letter row is there, but HR gets no text and no file for it.
    expect(await screen.findByText('APPT-2026-000001')).toBeInTheDocument();
    expect(screen.getByText('Only the CEO can open this one')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Open PDF of APPT/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /Download PDF of APPT/ })).toBeNull();
    expect(screen.queryByText(/₹|Rs\s?\d|salary|basic pay/i)).toBeNull();
  });

  it('a letter HR may open also has "Download to print" (owner, 16 Dec 2026)', async () => {
    signInAs('hr');
    mockApi({
      'GET /hr/letter-templates': templates,
      'GET /hr/people': people,
      'GET /hr/people/p1/letters': { letters: [letter({ refNo: 'REL-2026-000002', title: 'Relieving letter', needsMoney: false, canDownload: true, text: 'Relieved' })] },
    });
    open();
    await screen.findByRole('option', { name: /Deepa Nair/ });
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'p1');
    expect(await screen.findByRole('button', { name: 'Open PDF of REL-2026-000002' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download PDF of REL-2026-000002 to print' })).toHaveTextContent('Download to print');
  });

  it('"Make offer letter" picks the offer letter, says the pay comes from the joiner, and sends no amount', async () => {
    const api = mockApi({
      'GET /hr/letter-templates': templates,
      'GET /hr/people': people,
      'GET /hr/people/p1/letters': { letters: [] },
      'POST /hr/people/p1/letters': letter({ refNo: 'OFFER-2026-000001', title: 'Offer letter', canDownload: true, text: 'Offer' }),
    });
    open();
    await screen.findByRole('option', { name: /Deepa Nair/ });
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'p1');
    expect(screen.queryByRole('button', { name: 'Make appointment letter' })).toBeNull();
    await userEvent.click(await screen.findByRole('button', { name: 'Make offer letter' }));
    expect(screen.getByText('The pay on this letter comes from the joiner. You cannot change it here.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Basic pay')).toBeNull();
    await userEvent.type(await screen.findByLabelText('Offer valid until'), '2026-12-31');
    await userEvent.click(screen.getByRole('button', { name: 'Make the letter' }));
    await waitFor(() => expect(api.calls('POST /hr/people/p1/letters')).toHaveLength(1));
    expect(api.calls('POST /hr/people/p1/letters')[0]?.body).toEqual({ templateKey: 'offer_letter', inputs: { offer_valid_until: '2026-12-31' } });
  });

  it('asks for the typed details of the chosen letter and sends them to make it', async () => {
    const api = mockApi({
      'GET /hr/letter-templates': templates,
      'GET /hr/people': people,
      'GET /hr/people/p1/letters': { letters: [] },
      'POST /hr/people/p1/letters': letter({ refNo: 'REL-2026-000001', title: 'Relieving letter', needsMoney: false, canDownload: true, text: 'Relieved' }),
    });
    open();
    await screen.findByRole('option', { name: /Deepa Nair/ });
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'p1');
    await userEvent.selectOptions(await screen.findByLabelText('Letter'), 'relieving_letter');
    await userEvent.type(await screen.findByLabelText('Last working day'), '2026-12-31');
    await userEvent.selectOptions(screen.getByLabelText('How the notice period ended'), 'served');
    await userEvent.click(screen.getByLabelText('Add the line that conduct was satisfactory'));
    await userEvent.click(screen.getByRole('button', { name: 'Make the letter' }));
    await waitFor(() => expect(api.calls('POST /hr/people/p1/letters')).toHaveLength(1));
    expect(api.calls('POST /hr/people/p1/letters')[0]?.body).toEqual({
      templateKey: 'relieving_letter',
      inputs: { last_working_day: '2026-12-31', notice_outcome: 'served', conduct_satisfactory: true },
    });
  });

  it('lists what is missing on a preview instead of making a half-filled letter', async () => {
    mockApi({
      'GET /hr/letter-templates': templates,
      'GET /hr/people': people,
      'GET /hr/people/p1/letters': { letters: [] },
      'POST /hr/people/p1/letters/preview': { ok: false, text: null, missing: [{ key: 'designation', label: 'Designation', hint: 'Fill in Designation in the HR profile' }] },
    });
    open();
    await screen.findByRole('option', { name: /Deepa Nair/ });
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'p1');
    await userEvent.selectOptions(await screen.findByLabelText('Letter'), 'relieving_letter');
    await userEvent.click(screen.getByRole('button', { name: 'Preview' }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText(/Designation \(Fill in Designation in the HR profile\)/)).toBeInTheDocument();
  });

  it('shows the server refusal when a draft is used', async () => {
    mockApi({
      'GET /hr/letter-templates': templates,
      'GET /hr/people': people,
      'GET /hr/people/p1/letters': { letters: [] },
      'POST /hr/people/p1/letters': apiError(409, 'This letter has not been approved yet.'),
    });
    open();
    await screen.findByRole('option', { name: /Deepa Nair/ });
    await userEvent.selectOptions(screen.getByLabelText('Person'), 'p1');
    await userEvent.selectOptions(await screen.findByLabelText('Letter'), 'relieving_letter');
    await userEvent.click(screen.getByRole('button', { name: 'Make the letter' }));
    expect(await screen.findByText('This letter has not been approved yet.')).toBeInTheDocument();
  });
});
