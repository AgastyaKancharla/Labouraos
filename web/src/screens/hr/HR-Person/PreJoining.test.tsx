import { describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import HrPerson from './index';

const base = {
  legalName: 'Deepa Nair', dateOfBirth: '1999-05-14', designation: 'Call agent', employmentType: 'full_time', probationEndsOn: null, confirmedOn: null, noticeDays: 30, uan: null, uanKycDone: false, esiNumber: null, esiRegisteredOn: null, dlExpiry: null,
  pan: { set: false, last4: null }, address: { set: true }, emergencyContact: { set: false, phoneLast4: null },
};
const person = (profile: Record<string, unknown> = {}, items: unknown[] = []) => ({
  staff: { id: 'p1', code: 'CA-0007', name: 'Deepa Nair', role: 'call_agent', status: 'pending_invite', email: null, city: 'Bengaluru', isIntern: false, joinedOn: '2026-12-21', reportsToName: 'Ravi Shankar', teamLeadName: 'Ravi Shankar' },
  profile: { ...base, ...profile },
  joiningFile: { items, requiredCount: items.length, requiredDone: 0 },
});
const paper = (over: Record<string, unknown>) => ({ group: 'statutory', source: 'document', required: true, hasExpiry: false, hint: null, state: 'missing', status: null, note: null, expiresOn: null, checkedAt: null, ...over });

function open(step: number, role: 'hr' | 'ceo' = 'hr') {
  signInAs(role);
  renderScreen(<HrPerson />, { portal: 'hr', path: `/hr/people/p1?step=${step}`, route: '/hr/people/:id' });
}

describe('HR-Person: before-joining details', () => {
  it('step 2 saves the education as typed and sends nothing for the private boxes; step 3 saves the tax regime', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/profile': person() });
    open(2);
    await userEvent.selectOptions(await screen.findByLabelText('Highest education'), 'graduate');
    await userEvent.type(screen.getByLabelText('Year passed'), '2019');
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    const body = api.calls('PUT /hr/people/p1/profile')[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ educationLevel: 'graduate', educationYear: 2019 });
    for (const key of ['fatherSpouseName', 'personalEmail', 'permanentAddress', 'pan', 'address']) expect(body).not.toHaveProperty(key);
    await userEvent.selectOptions(await screen.findByLabelText('Tax regime'), 'new');
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect(api.calls('PUT /hr/people/p1/profile')[1]?.body).toMatchObject({ taxRegime: 'new', previousUan: null });
  });

  it('private details show only "saved" and the masked email until Show, which opens one value through the audited call', async () => {
    const api = mockApi({
      'GET /hr/people/p1': person({ fatherSpouseName: { set: true }, personalEmail: { set: true, masked: 'a***@example.com' }, permanentAddress: { set: false, sameAsCurrent: false } }),
      'POST /hr/people/p1/reveal': { field: 'fatherSpouse', fatherSpouseName: 'Mohan Das', remainingThisHour: 19 },
    });
    open(2);
    const list = await screen.findByRole('list', { name: 'Saved private details' });
    expect(within(list).getByText(/Personal email: a\*\*\*@example.com/)).toBeInTheDocument();
    expect(screen.queryByText(/Mohan Das/)).toBeNull();
    await userEvent.click(within(list).getByRole('button', { name: "Show Father's or spouse's name" }));
    expect(await screen.findByText(/Mohan Das/)).toBeInTheDocument();
    expect(api.calls('POST /hr/people/p1/reveal')[0]?.body).toEqual({ field: 'fatherSpouse' });
  });

  it('"same as current address" sends the tick, not an address', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/profile': person() });
    open(2);
    await userEvent.click(await screen.findByLabelText('Permanent address is the same as the current address'));
    expect(screen.queryByLabelText('Permanent address')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    const body = api.calls('PUT /hr/people/p1/profile')[0]?.body as Record<string, unknown>;
    expect(body.permanentSameAsCurrent).toBe(true);
    expect(body).not.toHaveProperty('permanentAddress');
  });

  it('nominees: shows the running total of the shares and sends whole numbers', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person(), 'PUT /hr/people/p1/profile': person() });
    open(3);
    await userEvent.click(await screen.findByRole('button', { name: 'Add to PF and pension nominee' }));
    await userEvent.type(screen.getByLabelText('PF and pension nominee 1: name'), 'Lakshmi Devi');
    await userEvent.selectOptions(screen.getByLabelText('PF and pension nominee 1: relation'), 'mother');
    await userEvent.type(screen.getByLabelText('PF and pension nominee 1: share %'), '60');
    expect(screen.getByText('Shares add up to 60 of 100.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    const sent = api.calls('PUT /hr/people/p1/profile')[0]?.body as { pfNominees: Array<{ sharePercent: number; relation: string }> };
    expect(sent.pfNominees[0]).toMatchObject({ name: 'Lakshmi Devi', relation: 'mother', sharePercent: 60 });
  });

  it('last monthly pay of an earlier job is typed by the CEO only', async () => {
    const jobs = [{ company: 'Acme', role: 'Telecaller', from: '2022-01-10', to: '2024-03-31' }];
    mockApi({ 'GET /hr/people/p1': person({ previousJobs: jobs }) });
    open(2, 'hr');
    expect(await screen.findByLabelText('Earlier job 1: company')).toHaveValue('Acme');
    expect(screen.queryByLabelText(/last monthly pay/)).toBeNull();
  });

  it('the CEO sees the last monthly pay box and sends it in paise', async () => {
    const jobs = [{ company: 'Acme', role: 'Telecaller', from: '2022-01-10', to: '2024-03-31', lastMonthlyPayPaise: 2200000 }];
    const api = mockApi({ 'GET /hr/people/p1': person({ previousJobs: jobs }), 'PUT /hr/people/p1/profile': person({ previousJobs: jobs }) });
    open(2, 'ceo');
    expect(await screen.findByLabelText('Earlier job 1: last monthly pay (rupees)')).toHaveValue('22000');
    await userEvent.type(screen.getByLabelText('Earlier job 1: role'), ' lead');
    await userEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    expect((api.calls('PUT /hr/people/p1/profile')[0]?.body as { previousJobs: Array<{ lastMonthlyPayPaise: number }> }).previousJobs[0].lastMonthlyPayPaise).toBe(2200000);
  });
});

describe('HR-Person: PF, ESI and tax papers', () => {
  const papers = [
    paper({ key: 'pf_form_11', label: 'PF Form 11 (Aadhaar masked; once PF applies, from 20 staff)', hint: 'Cover the Aadhaar number before scanning' }),
    paper({ key: 'esi_declaration', label: 'ESI declaration (if ESI applies)', required: false }),
  ];

  it('shows the group, the "cover the Aadhaar number" line on the PF form, and no duplicate "if it applies"', async () => {
    mockApi({ 'GET /hr/people/p1': person({}, papers) });
    open(4);
    const table = await screen.findByRole('table', { name: 'Joining file' });
    expect(within(table).getByText('Cover the Aadhaar number before scanning')).toBeInTheDocument();
    expect(within(table).getAllByText('PF, ESI, gratuity and tax papers').length).toBe(2);
    expect(within(table).getByText('ESI declaration (if ESI applies)')).toBeInTheDocument();
  });

  it('HR can reject a PF copy with one tap on "Aadhaar not masked"', async () => {
    const api = mockApi({ 'GET /hr/people/p1': person({}, papers), 'PUT /hr/people/p1/documents/pf_form_11': person({}, papers) });
    open(4);
    await userEvent.selectOptions(await screen.findByLabelText('Mark PF Form 11 (Aadhaar masked; once PF applies, from 20 staff)'), 'rejected');
    await userEvent.click(await screen.findByRole('button', { name: 'Aadhaar not masked' }));
    await userEvent.click(screen.getByRole('button', { name: 'Reject paper' }));
    expect(api.calls('PUT /hr/people/p1/documents/pf_form_11')[0]?.body).toMatchObject({ status: 'rejected', note: 'Aadhaar not masked' });
  });
});
