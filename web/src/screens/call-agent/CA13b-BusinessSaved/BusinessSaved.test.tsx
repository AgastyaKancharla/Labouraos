import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetSentLinks } from '../../../components/SendLinkButtons';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import BusinessSaved from './index';
import { businessLinks, off } from '../../shared/PayLinks/testData';

const status = {
  id: 'biz-1', code: 'BZ-00318', name: 'Annapoorna Mess', contactName: 'Shankar Rao', contactRole: 'owner', contactLanguage: 'kn', phone: '******4321',
  verificationStatus: 'lead', paused: false,
  steps: {
    phone: { state: 'done', time: '2026-11-11T05:35:00Z' },
    agreement: { state: 'in_progress', time: '2026-11-11T05:38:00Z' },
    visit: { state: 'in_progress', suggestedStaffName: 'Kiran Kumar', assignedStaffName: null },
    teamLeadApproval: { state: 'not_started' },
    verified: { state: 'not_started' },
  },
  draftVacancies: [
    { id: 'v1', code: 'VC-00001', trade: 'Cook', headcount: 2, salaryMinPaise: 1600000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly', startDate: '2026-11-16T00:00:00.000Z', status: 'draft' },
  ],
};
const journey = (over: Record<string, unknown> = {}) => ({
  businessId: 'biz-1', active: true, done: false, current: 'sign', index: 1, total: 2, ownerIsOn: 'Owner is on: Sign', stepLabel: 'Sign', canResend: true,
  linkState: 'live', linkSentAt: '2026-11-11T05:38:00Z', linkOpenedAt: null, linkLastSeenAt: null, coveredVacancyIds: [], hidesFirstHireLink: false, onboardingOnly: true,
  steps: [{ key: 'sign', done: false }, { key: 'vacancies', done: false }], ...over,
});
const firstHire = (over: Record<string, unknown> = {}) => ({
  plan: 'starter', required: false, agreementSigned: false, paid: false, planLocked: false, firstHireFeePaise: 49900, laterHireFeePercent: 15, ...over,
});
const terms = { activationFeePaise: 49900, placementFeePercent: 15, gstPercent: 0, jobSeekerGuaranteeDays: 30, replacementWindowDays: 60, maxFreeReplacements: 2, noBypassMonths: 12, noBypassPenaltyPercent: 50, firstHireFeePaise: 49900, firstHireRefundDays: 15, firstHireRefundTurnDowns: 2 };
// Before the owner signs only the agreement can go; no selection fee here.
const links = (over: Parameters<typeof businessLinks>[0] = {}) => businessLinks({ firstHire: off, atSelection: [], guaranteeUpgrade: null, ...over });
const signedLinks = links({ firstHire: businessLinks().firstHire });
const routes = (extra: Record<string, unknown> = {}) => ({
  'GET /businesses/biz-1/pay-links': links(),
  'GET /screens/call-registration/businesses/biz-1': status,
  'GET /screens/call-registration/options': { city: 'Bengaluru', areas: [], scriptTerms: terms },
  'GET /health': { status: 'ok' },
  'GET /businesses/biz-1/journey': journey(),
  'GET /businesses/biz-1/first-hire': firstHire(),
  'POST /businesses/biz-1/journey/resend': { success: true, sentBy: 'whatsapp' },
  'POST /businesses/biz-1/first-hire/payment-request': { sentBy: 'whatsapp' },
  'POST /businesses/biz-1/first-hire/plan': firstHire(),
  ...extra,
});
const open = (path = '/call-agent/register/business/saved?id=biz-1&sent=1') => {
  signInAs('call_agent');
  renderScreen(<BusinessSaved />, { portal: 'call-agent', path });
};

describe('Business saved (CA13b)', () => {
  beforeEach(() => forgetSentLinks());

  it('shows the owner\'s steps in one list; the old step list and the duplicate cards are gone; the drafts stay', async () => {
    mockApi(routes());
    open();
    expect(await screen.findByText(/Business saved · Annapoorna Mess · BZ-00318 · agreement link sent to Shankar Rao/)).toBeInTheDocument();
    expect(screen.getByTestId('saved-contact')).toHaveTextContent('Shankar Rao (owner) · ******4321');
    const steps = await screen.findByTestId('business-steps');
    expect(within(steps).getByText('1 · Sign the agreement')).toBeInTheDocument();
    expect(within(steps).getByText('2 · Confirm vacancies')).toBeInTheDocument();
    // Gone since 18 Dec: the visit, the Team Lead approval, "verified", and the two duplicate cards.
    for (const gone of [/Team Lead approval/i, /Automatic check/i, /Verification visit/i, /Verified/, /Owner's one link/, /Where he is/]) expect(screen.queryByText(gone)).toBeNull();
    expect(screen.queryByTestId('business-journey-card')).toBeNull();
    expect(screen.getByRole('link', { name: /Cook × 2 · ₹16,000–20,000 · from 16 Nov/ })).toHaveAttribute('href', '/call-agent/vacancies/new?draft=v1');
    expect(screen.getByRole('link', { name: '+ Add a vacancy' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to Home' })).toBeInTheDocument();
    expect(screen.getByText(/No candidate is shown until the business is verified/)).toBeInTheDocument();
  });

  it('business check off (27 Dec 2026): candidates wait only for the signature; a missing Google listing is a warning', async () => {
    mockApi(routes({
      'GET /health': { status: 'ok', businessCheckRequired: false },
      'GET /screens/call-registration/businesses/biz-1': { ...status, googleListing: 'not_picked' },
    }));
    open();
    expect(await screen.findByText('Candidates are shown once the owner signs the agreement.')).toBeInTheDocument();
    expect(screen.queryByText(/until the business is verified/)).toBeNull();
    expect(screen.getByTestId('google-listing')).toHaveTextContent('Not matched to a Google listing');
  });

  it('"Send agreement link" goes to the journey route', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'GET /businesses/biz-1/journey': journey({ linkState: 'not_sent', linkSentAt: null }) }));
    open();
    const row = await screen.findByTestId('pay-link-agreement');
    expect(row).toHaveTextContent('Send agreement link');
    await user.click(within(row).getByRole('button', { name: 'Send on WhatsApp' }));
    await waitFor(() => expect(api.calls('POST /businesses/biz-1/journey/resend')[0]?.body).toEqual({ channel: 'whatsapp' }));
    expect(api.calls('POST /businesses/biz-1/agreement-links')).toHaveLength(0);
    expect(within(row).getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
  });

  it('owner, 28 Dec 2026: the agreement link can go to a saved extra number, picked under its button', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({ 'POST /businesses/biz-1/send-to-other-number': { sentBy: 'whatsapp' } }));
    open();
    const row = await screen.findByTestId('pay-link-agreement');
    await user.selectOptions(within(row).getByRole('combobox'), 'x1');
    await user.click(within(row).getByRole('button', { name: 'Send on WhatsApp' }));
    await waitFor(() => expect(api.calls('POST /businesses/biz-1/send-to-other-number')[0]?.body).toEqual({ purpose: 'agreement', extraNumberId: 'x1', channel: 'whatsapp' }));
    expect(api.calls('POST /businesses/biz-1/journey/resend')).toHaveLength(0);
  });

  it('the payment button is not there before the owner signs', async () => {
    const api = mockApi(routes());
    open();
    await screen.findByTestId('pay-link-agreement');
    expect(screen.queryByTestId('pay-link-firstHire')).toBeNull();
    expect(screen.getByText('The first-hire payment button appears after the owner signs.')).toBeInTheDocument();
    expect(api.calls('POST /businesses/biz-1/first-hire/payment-request')).toHaveLength(0);
  });

  it('after signing, "Send ₹499 first-hire payment" posts the channel', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes({
      'GET /businesses/biz-1/pay-links': signedLinks,
      'GET /businesses/biz-1/first-hire': firstHire({ required: true, agreementSigned: true, upfrontDue: true }),
      'GET /businesses/biz-1/journey': journey({ steps: [{ key: 'sign', done: true }] }),
    }));
    open();
    const row = await screen.findByTestId('pay-link-firstHire');
    expect(row).toHaveTextContent('Send ₹499 first-hire payment');
    expect(screen.queryByText('The first-hire payment button appears after the owner signs.')).toBeNull();
    await user.click(within(row).getByRole('button', { name: 'Send on WhatsApp' }));
    await waitFor(() => expect(api.calls('POST /businesses/biz-1/first-hire/payment-request')[0]?.body).toEqual({ channel: 'whatsapp' }));
  });

  it('the three plan buttons: the current plan is highlighted, the others post the plan', async () => {
    const user = userEvent.setup();
    const api = mockApi(routes());
    open();
    const plans = within(await screen.findByTestId('plan-buttons'));
    const starter = plans.getByRole('button', { name: '₹499 first hire (no guarantee)' });
    expect(starter).toHaveAttribute('aria-pressed', 'true');
    expect(starter).toBeDisabled();
    await user.click(plans.getByRole('button', { name: '15% — ₹499 now, rest at selection' }));
    await waitFor(() => expect(api.calls('POST /businesses/biz-1/first-hire/plan')[0]?.body).toEqual({ plan: 'guarantee' }));
    await user.click(plans.getByRole('button', { name: '15% at selection (nothing now)' }));
    await waitFor(() => expect(api.calls('POST /businesses/biz-1/first-hire/plan')[1]?.body).toEqual({ plan: 'full_at_selection' }));
  });

  it('plan buttons are disabled once the plan is fixed; the third is hidden while the server has it off', async () => {
    mockApi(routes({ 'GET /businesses/biz-1/first-hire': firstHire({ planLocked: true }), 'GET /health': { status: 'ok', feePlanAtSelection: false } }));
    open();
    const plans = within(await screen.findByTestId('plan-buttons'));
    await waitFor(() => expect(plans.queryByRole('button', { name: '15% at selection (nothing now)' })).toBeNull());
    for (const b of plans.getAllByRole('button')) expect(b).toBeDisabled();
    expect(screen.getByText('Fixed: the first person is selected.')).toBeInTheDocument();
  });

  it('plan 3: nothing to pay now, and no payment link', async () => {
    mockApi(routes({
      'GET /businesses/biz-1/first-hire': firstHire({ plan: 'full_at_selection', required: true, agreementSigned: true, upfrontDue: false }),
      'GET /businesses/biz-1/journey': journey({ steps: [{ key: 'sign', done: true }] }),
    }));
    open();
    expect(await screen.findByText('Nothing to pay now · 15% at selection')).toBeInTheDocument();
    expect(screen.queryByTestId('pay-link-firstHire')).toBeNull();
    expect(screen.getByText(/Nothing to pay now\. When you select a person, you pay 15%/)).toBeInTheDocument();
  });

  it('"What to tell them" carries the business, its ID and the plan; the agreement preview still opens', async () => {
    const user = userEvent.setup();
    mockApi(routes());
    open();
    const box = await screen.findByTestId('agent-script-box');
    await within(box).findByText('Annapoorna Mess is saved with Laboura. Your business ID is BZ-00318.');
    expect(box).toHaveTextContent('Your first hire is ₹499, paid after you sign.');
    await user.click(screen.getByRole('button', { name: 'Preview agreement' }));
    expect(await screen.findByText(/This call is recorded\. Laboura sends you verified/)).toBeInTheDocument();
  });
});
