import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../test/utils';
import { BusinessSteps } from './BusinessSteps';

const journey = (over: Record<string, unknown> = {}) => ({
  businessId: 'biz-1', active: true, done: false, current: 'sign', index: 1, total: 2, ownerIsOn: 'Owner is on: Sign', stepLabel: 'Sign',
  canResend: true, linkState: 'live', linkSentAt: '2026-12-20T05:12:00Z', coveredVacancyIds: [], hidesFirstHireLink: false, onboardingOnly: true,
  linkOpenedAt: null, linkLastSeenAt: null, steps: [{ key: 'sign', done: false }, { key: 'proofs', done: false }, { key: 'vacancies', done: false }], ...over,
});
const firstHire = (over: Record<string, unknown> = {}) => ({
  plan: 'starter', required: true, agreementSigned: false, paid: false, planLocked: false, firstHireFeePaise: 49900, laterHireFeePercent: 15, ...over,
});
const dots = () => Array.from(document.querySelectorAll('li.st .ic')).map((e) => e.className.replace('ic ', ''));

function setup(j: unknown, f: unknown, showMoney = true, now = new Date('2026-12-20T05:30:00Z')) {
  mockApi({ 'GET /businesses/biz-1/journey': j, 'GET /businesses/biz-1/first-hire': f });
  signInAs('call_agent');
  renderScreen(<BusinessSteps businessId="biz-1" showMoney={showMoney} footer={<p>the footer</p>} />, { now });
}

describe('BusinessSteps', () => {
  it('link sent, not opened: every dot empty; rows only for the steps the link has', async () => {
    setup(journey(), firstHire());
    expect(await screen.findByText(/Link made 10:42 AM · Not opened yet/)).toBeInTheDocument();
    expect(screen.getByText('1 · Sign the agreement')).toBeInTheDocument();
    expect(screen.getByText('2 · Owner ID and proofs')).toBeInTheDocument();
    expect(screen.getByText('3 · Confirm vacancies')).toBeInTheDocument();
    expect(await screen.findByText('Not paid · the owner signs first')).toBeInTheDocument();
    expect(dots().every((d) => d === 'n')).toBe(true);
    expect(screen.getByText('the footer')).toBeInTheDocument();
  });

  it('opened: link done, the step he is on is half green, on the page now when seen in the last 3 minutes', async () => {
    setup(journey({ current: 'proofs', linkOpenedAt: '2026-12-20T05:15:00Z', linkLastSeenAt: '2026-12-20T05:29:00Z', steps: [{ key: 'sign', done: true }, { key: 'proofs', done: false }] }), firstHire({ agreementSigned: true }));
    expect(await screen.findByText(/Opened 10:45 AM · On the page now/)).toBeInTheDocument();
    expect(dots().slice(0, 3)).toEqual(['g', 'g', 'h']);
    expect(screen.getByText('Signed')).toBeInTheDocument();
    expect(screen.queryByText(/Confirm vacancies/)).not.toBeInTheDocument();
    expect(await screen.findByText('Not paid · send the payment link after signing')).toBeInTheDocument();
  });

  it('expired link shows Expired', async () => {
    setup(journey({ linkState: 'expired' }), firstHire());
    expect(await screen.findByText(/Expired/)).toBeInTheDocument();
  });

  it('starter: ₹499 paid is done; the third plan shows nothing to pay now', async () => {
    setup(journey({ steps: [{ key: 'sign', done: true }] }), firstHire({ paid: true, agreementSigned: true }));
    expect(await screen.findByText('₹499 paid')).toBeInTheDocument();
  });

  it('full_at_selection: neutral done row', async () => {
    setup(journey({ steps: [{ key: 'sign', done: false }] }), firstHire({ plan: 'full_at_selection' }));
    expect(await screen.findByText('Nothing to pay now · 15% at selection')).toBeInTheDocument();
  });

  it('a Manager sees no rupees', async () => {
    setup(journey({ steps: [{ key: 'sign', done: true }] }), firstHire({ paid: true, agreementSigned: true }), false);
    expect(await screen.findByText('First-hire payment received')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/₹/);
  });
});
