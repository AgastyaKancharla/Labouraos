import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../../test/utils';
import C from '../../../ceo/C-Business';
import { timelineFixture } from '../job-seeker/fixture';
import { BusinessProfile as Page } from './BusinessProfile';
import { businessFixture, vacancy } from './fixture';
import type { BusinessProfile } from './api';

const NOW = new Date('2026-12-28T02:00:00Z');
type Role = 'ceo' | 'call_agent';
const PORTAL = { ceo: 'ceo', call_agent: 'call-agent' } as const;
const firstHire = { required: true, agreementSigned: true, agreementVersion: '1.4', plan: 'starter', planLocked: false, paid: false, paidAt: null, paidOutside: false, payment: null, refund: { days: 15, turnDowns: 0, after: null }, firstPlacement: null };
const journey = {
  businessId: 'b22', active: true, done: false, current: 'sign', index: 1, total: 3, ownerIsOn: 'Read and sign', stepLabel: 'Sign', canResend: true, linkState: 'live',
  linkSentAt: '2026-12-22T12:06:00Z', coveredVacancyIds: [], hidesFirstHireLink: false, steps: [{ key: 'sign', done: false }],
};

function open(role: Role, over: Partial<BusinessProfile> = {}, routes: Record<string, unknown> = {}) {
  const api = mockApi({
    'GET /profiles/businesses/b22': businessFixture(role, over),
    'GET /person-timeline/businesses/b22': timelineFixture,
    'GET /businesses/b22/journey': journey,
    'GET /businesses/b22/first-hire': firstHire,
    ...routes,
  });
  signInAs(role);
  const base = PORTAL[role];
  renderScreen(<Page id="b22" />, { portal: base, path: `/${base}/businesses/b22`, route: `/${base}/businesses/:id`, now: NOW });
  return api;
}

describe('One-page business profile', () => {
  it('draws the boxes in order with the header, the dots, the owner’s steps and what to do now', async () => {
    open('ceo');
    await screen.findByTestId('business-profile');
    const headings = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);
    for (const name of ['Vedanth Veg Restaurant', 'Links and payments · step by step', 'Vacancies · people · interviews · joining', 'Staff we placed here', 'Agreement, ID and visits', 'Everything that happened']) {
      expect(headings).toContain(name);
    }
    expect(headings.indexOf('Links and payments · step by step')).toBeLessThan(headings.indexOf('Vacancies · people · interviews · joining'));
    expect(screen.getByTestId('header-line')).toHaveTextContent('Udupi · 576101 · Owner not saved');
    expect(screen.getByTestId('dots')).toHaveTextContent('✓ Agreement');
    expect(await screen.findByTestId('business-steps')).toBeInTheDocument();
    expect(within(screen.getByTestId('do-now')).getByText(/Ask 4 people for Waiter to pay/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '☎ Call Murugan' })).toBeInTheDocument();
    expect(within(screen.getByTestId('vacancy-VC-00016')).getByTestId('step-fits')).toHaveTextContent('4 of ours · 0 paid');
    expect(screen.getByText('Day 6 of 15 · 9 days left')).toBeInTheDocument();
  });

  // Owner, 31 Dec 2026: "it should show what vacancies and what is the salary".
  it('Hiring lists each vacancy with its people and salary', async () => {
    open('ceo', { vacancies: [vacancy(), vacancy({ id: 'v2', code: 'VC-00017', trade: 'Cook', headcount: 1, salaryMinPaise: null, salaryMaxPaise: null }), vacancy({ id: 'v3', code: 'VC-00018', trade: 'Cleaner', state: 'filled' })] });
    const box = await screen.findByTestId('hiring-vacancies');
    expect(box).toHaveTextContent('Waiter · 7 people · ₹13,000–16,000 a month');
    expect(box).toHaveTextContent('Cook · 1 person · pay not saved');
    expect(box).not.toHaveTextContent('Cleaner');
  });

  it('Hiring with no vacancy saved says so, and shows what they asked for on WhatsApp', async () => {
    const plan = { ...businessFixture('ceo').plan, vacancies: 0, people: 0 };
    open('ceo', { vacancies: [], plan: { ...plan, askedOnChat: { work: 'Machine operator', people: 15, salaryPaise: null, salaryPeriod: null } } });
    const box = within(await screen.findByTestId('profile-columns')).getByRole('group', { name: 'Hiring' });
    expect(box).toHaveTextContent('None saved yet');
    expect(box).toHaveTextContent('Machine operator · 15 people · salary not told');
  });

  it('the CEO reads amounts and the total received', async () => {
    open('ceo');
    const payments = await screen.findByTestId('payments');
    expect(payments).toHaveTextContent('₹499 Paid');
    expect(payments).toHaveTextContent('Received in all');
  });

  it('a call agent reads paid or not paid and one link’s price, never a total', async () => {
    // Even if an amount slipped through, the agent's payments list shows none.
    const leaked = businessFixture('ceo').payments;
    open('call_agent', { payments: leaked });
    const payments = await screen.findByTestId('payments');
    expect(payments).toHaveTextContent('Paid');
    expect(payments.textContent).not.toContain('₹');
    expect(document.body.textContent).not.toContain('Received in all');
    expect(screen.getByTestId('link-first_fee')).toHaveTextContent('₹499 first payment link');
  });

  it('every Send has a Copy beside it, and each uses the existing route', async () => {
    const api = open('call_agent', {}, {
      'POST /businesses/b22/journey/resend': { sentBy: 'whatsapp' },
      'POST /businesses/b22/first-hire/payment-request/copy': { text: 'https://x/p/pay' },
      'POST /placements/p1/resend-payment': { sentBy: 'whatsapp' },
    });
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    const tracker = await screen.findByTestId('link-tracker');
    const rows = within(tracker).getAllByRole('group');
    expect(rows).toHaveLength(3);
    for (const row of rows) {
      expect(within(row).getByRole('button', { name: /Send link|Resend link/ })).toBeInTheDocument();
      expect(within(row).getByRole('button', { name: /^Copy / })).toBeInTheDocument();
    }
    await user.click(within(rows[0]).getByRole('button', { name: 'Resend link' }));
    await waitFor(() => expect(api.calls('POST /businesses/b22/journey/resend')[0]?.body).toEqual({ channel: 'whatsapp' }));
    await user.click(within(rows[1]).getByRole('button', { name: /^Copy / }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('https://x/p/pay'));
    await user.click(within(rows[2]).getByRole('button', { name: 'Send link' }));
    await waitFor(() => expect(api.calls('POST /placements/p1/resend-payment')).toHaveLength(1));
  });

  it('⋯ for the CEO: assign, field visit, wage zone, agreement, pause, ban, delete', async () => {
    const api = open('ceo', {}, { 'POST /businesses/b22/pause': {}, 'POST /businesses/b22/visit-assignments': {}, 'PATCH /businesses/b22/minimum-wage-zone': {} });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'More actions' }));
    for (const name of ['Assign Vedanth Veg Restaurant', 'Ask field team to visit', 'Change wage zone', 'Signed agreement (PDF)', 'Pause business', 'Delete profile']) {
      expect(screen.getByRole('button', { name })).toBeInTheDocument();
    }
    await user.click(screen.getByRole('button', { name: 'Pause business' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByRole('textbox'), 'Check the GST');
    await user.click(within(dialog).getByRole('button', { name: 'Pause the business' }));
    await waitFor(() => expect(api.calls('POST /businesses/b22/pause')[0]?.body).toEqual({ reason: 'Check the GST' }));
  });

  it('⋯ for a call agent: only asking to delete; no edit on a business that is not theirs', async () => {
    open('call_agent');
    await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('button', { name: 'Ask to delete' })).toBeInTheDocument();
    for (const name of [/Assign/, /field team/, /wage zone/, /Pause/, /Suspend/, /Ban/, /agreement \(PDF\)/]) {
      expect(screen.queryByRole('button', { name })).toBeNull();
    }
    expect(screen.queryByRole('button', { name: '✎ Edit details' })).toBeNull();
  });

  it('Edit details sends only what changed, with a reason', async () => {
    const api = open('ceo', {}, { 'PATCH /businesses/b22': {} });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: '✎ Edit details' }));
    await user.type(screen.getByLabelText('Owner name'), 'Ganesh');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(api.calls('PATCH /businesses/b22')[0]?.body).toEqual({ ownerName: 'Ganesh', reason: 'Changed on the business profile' }));
  });

  it('a vacancy that cannot book says why', async () => {
    open('ceo', { vacancies: [vacancy({ accessBlocker: 'first_hire_unpaid' })] });
    expect(await screen.findByText('No interviews: the first payment is not received')).toBeInTheDocument();
  });

  it('the CEO console draws it at C-Business', async () => {
    mockApi({ 'GET /profiles/businesses/b22': businessFixture('ceo'), 'GET /person-timeline/businesses/b22': timelineFixture });
    signInAs('ceo');
    renderScreen(<C />, { portal: 'ceo', path: '/ceo/businesses/b22', route: '/ceo/businesses/:id', now: NOW });
    expect(await screen.findByTestId('business-profile')).toBeInTheDocument();
  });
});
