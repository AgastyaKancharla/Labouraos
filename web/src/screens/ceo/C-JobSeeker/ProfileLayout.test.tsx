import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import JobSeekerDetail from './index';

/**
 * Profile layout (owner, 20 Dec 2026): the CEO, Manager and Team Lead job seeker pages use one layout:
 * facts at the top, one step tracker, a compact "Payment and ID" section instead of the old Registration card.
 */
const legal = { status: { documentKey: 'job_seeker_terms', currentVersion: '1.1', acceptedVersion: null, needsReconsent: false, noticeVersion: null, currentNoticeVersion: null }, acceptances: [] };
const step = (state: string, time: string | null = null) => ({ state, time, reason: null });
const tracker = {
  id: 'js1', code: 'JS-00011', name: 'Ravi Kumar', age: 28, gender: 'male', phone: '******3210', phoneVerifiedAt: '2026-11-01T05:01:00Z', locality: 'Jayanagar', travelDistanceKm: 5,
  shiftPreference: null, salaryPeriod: 'monthly', trades: [], status: 'active', stage: 'active', nextStep: 'complete',
  steps: { phone: step('done'), consent: step('done'), selfie: step('done'), idCheck: step('done'), payment: step('done') },
  consent: { requiredGiven: 3, requiredTotal: 3, promotions: false }, registrationLinkExpiresAt: null, paymentOnlyLink: null, paymentConfirmedAt: null, paymentReceivedAt: null, guaranteeEndsAt: null,
};
const detail = {
  id: 'js1', code: 'JS-00011', name: 'Ravi Kumar', phone: '******3210', status: 'active', createdAt: '2026-11-01T05:00:00.000Z',
  guarantee: { days: 30, paidAt: '2026-11-02T05:00:00.000Z', startsAt: '2026-11-02T05:00:00.000Z', daysLeft: 10, floorPaise: null },
  hits: { count: 1, max: 3 }, offersMade: 2, interviews: 1,
  profile: { trades: [{ trade: 'Cook', years: 2, primary: true }], locality: 'Jayanagar', pincode: '560041', travelDistanceKm: 5, salaryMinPaise: 1500000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly', shiftPreference: 'day', jobType: 'full_time', languages: ['Kannada'], qualification: null, referredBy: null, registeredBy: { id: 's1', name: 'Asha' }, heardFrom: null, dateOfBirth: '1998-04-01', bestTime: { start: '10:00', end: '13:00' } },
  registration: { phoneVerified: true, consentsGranted: 3, consentsAsked: 3, consentAt: '2026-11-01T05:10:00.000Z', selfieAt: '2026-11-01T05:12:00.000Z', hasSelfie: true, idCheck: { method: 'aadhaar_qr', last4: '6612', adult: true }, paymentAt: '2026-11-02T05:00:00.000Z' },
  consents: [{ purpose: 'call_recording', granted: true, withdrawn: false, at: '2026-11-01T05:10:00.000Z' }],
  hitList: [], activity: [], placements: [], history: [],
};
const ceoDetail = { ...detail, activation: { amountPaise: 49900, at: '2026-11-02T05:00:00.000Z', utr: '123456789012', confirmedBy: 'bank_feed' }, refunds: [] };
// A paid person: the links part says so (22 Dec 2026).
const common = { 'GET /legal/acceptances/job_seeker/js1': legal, 'GET /identity/job-seekers/js1/aadhaar-check': { status: 'none' }, 'POST /app-signups/labels': {}, 'GET /screens/call-registration/job-seekers/js1': tracker };

describe('C-JobSeeker profile layout (CEO, Manager, Team Lead)', () => {
  it('the CEO sees the facts and the tracker at the top, and the payment amount, UTR and who confirmed it in "Payment and ID"', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/job-seekers/js1': ceoDetail, ...common });
    renderScreen(<JobSeekerDetail />, { portal: 'ceo', path: '/ceo/job-seekers/js1', route: '/ceo/job-seekers/:id' });
    const facts = await screen.findByTestId('profile-facts');
    expect(within(facts).getByText('Day 20 of 30')).toBeInTheDocument();
    expect(within(facts).getByText('1 of 3')).toBeInTheDocument();
    expect(within(facts).getByText('₹499')).toBeInTheDocument();
    expect(within(facts).getByText(/UTR 1234…/)).toBeInTheDocument();
    for (const dd of facts.querySelectorAll('dd')) expect(dd.textContent?.trim()).not.toBe('');
    expect(await screen.findByTestId('job-seeker-steps')).toBeInTheDocument();
    // One registration view: the old "Registration" card is gone, its facts are in "Payment and ID".
    expect(screen.queryByRole('heading', { name: 'Registration' })).toBeNull();
    const section = screen.getByRole('heading', { name: 'Payment and ID' }).closest('section')!;
    expect(within(section).getByText('₹499 payment')).toBeInTheDocument();
    expect(within(section).getByText(/bank matched/)).toBeInTheDocument();
    expect(within(section).getByText(/Aadhaar QR · last 4: 6612 · 18\+/)).toBeInTheDocument();
    expect(within(section).getByText('Checked with a code')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reverse a hit' })).toBeInTheDocument();
    expect(await screen.findByTestId('manual-hit-button')).toBeInTheDocument(); // 26 Dec 2026: the manual Add hit button
  });

  it('a Manager sees the same layout with no rupee figure, no refund and no payment row', async () => {
    signInAs('manager');
    mockApi({ 'GET /manager/job-seekers/js1': detail, ...common });
    renderScreen(<JobSeekerDetail />, { portal: 'manager', path: '/manager/job-seekers/js1', route: '/manager/job-seekers/:id' });
    expect(await screen.findByTestId('profile-top')).toBeInTheDocument();
    expect(await screen.findByTestId('job-seeker-steps')).toBeInTheDocument();
    expect(screen.queryByText(/Refunds/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve refund early' })).toBeNull();
    expect(screen.queryByText(/UTR/)).toBeNull();
    const rupees = (document.body.textContent ?? '').match(/₹[\d,]+/g) ?? [];
    expect(rupees).toEqual(expect.arrayContaining([]));
    expect(rupees.filter((r) => !['₹15,000', '₹20,000', '₹99'].includes(r))).toEqual([]);
  });

  it('a Team Lead has the tracker and no CEO-only buttons (no export, refund or ban)', async () => {
    signInAs('team_lead');
    mockApi({ 'GET /team-lead/job-seekers/js1': { ...detail, assignment: { section: 'team', assignedTo: null, canAssign: true } }, ...common });
    renderScreen(<JobSeekerDetail />, { portal: 'team-lead', path: '/team-lead/job-seekers/js1', route: '/team-lead/job-seekers/:id' });
    expect(await screen.findByTestId('job-seeker-steps')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reverse a hit' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Export record' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Approve refund early' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Ban/ })).toBeNull();
  });

  it('every role that sees the page can delete (CEO, Manager) or ask (Team Lead) from it; the typed code is the profile code', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/job-seekers/js1': ceoDetail, ...common });
    const ceoView = renderScreen(<JobSeekerDetail />, { portal: 'ceo', path: '/ceo/job-seekers/js1', route: '/ceo/job-seekers/:id' });
    expect(await screen.findByRole('button', { name: 'Delete profile' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ask to delete' })).toBeNull();
    ceoView.unmount();

    signInAs('manager');
    mockApi({ 'GET /manager/job-seekers/js1': detail, ...common });
    const mgrView = renderScreen(<JobSeekerDetail />, { portal: 'manager', path: '/manager/job-seekers/js1', route: '/manager/job-seekers/:id' });
    expect(await screen.findByRole('button', { name: 'Delete profile' })).toBeInTheDocument();
    mgrView.unmount();

    signInAs('team_lead');
    mockApi({ 'GET /team-lead/job-seekers/js1': { ...detail, assignment: { section: 'team', assignedTo: null, canAssign: true } }, ...common });
    renderScreen(<JobSeekerDetail />, { portal: 'team-lead', path: '/team-lead/job-seekers/js1', route: '/team-lead/job-seekers/:id' });
    expect(await screen.findByRole('button', { name: 'Ask to delete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete profile' })).toBeNull();
  });
});
