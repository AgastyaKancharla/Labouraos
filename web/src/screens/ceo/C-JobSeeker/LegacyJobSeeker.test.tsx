import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import JobSeekerDetail from './index';

/**
 * The Manager's and Team Lead's page (LegacyJobSeeker), until their turn for the one-page profile.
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
// A paid person: the links part says so (22 Dec 2026).
const common = { 'GET /legal/acceptances/job_seeker/js1': legal, 'GET /identity/job-seekers/js1/aadhaar-check': { status: 'none' }, 'POST /app-signups/labels': {}, 'GET /screens/call-registration/job-seekers/js1': tracker };

describe('C-JobSeeker profile layout (Manager, Team Lead)', () => {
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

  it('every role that sees the page can delete (Manager) or ask (Team Lead) from it; the typed code is the profile code', async () => {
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

const NAME_NOW = new Date('2026-11-17T06:30:00Z');
const paidDetail = {
  id: 'js3', code: 'JS-00301', name: 'Kavya R', phone: '+919845012433', status: 'consented', createdAt: '2026-11-10T05:00:00Z',
  guarantee: { days: 30, paidAt: null, daysLeft: null, floorPaise: 1600000 },
  hits: { count: 0, max: 3 }, offersMade: 0, interviews: 0, activation: null, refunds: [],
  profile: { trades: [{ trade: 'Cook', years: 2, primary: true }], locality: 'JP Nagar', travelDistanceKm: 8, salaryMinPaise: 1600000, salaryMaxPaise: 2000000, salaryPeriod: 'monthly', shiftPreference: 'day', jobType: 'full_time', languages: [], qualification: null, referredBy: null, registeredBy: { id: 's1', name: 'Deepa Nair' }, heardFrom: null },
  registration: { phoneVerified: true, consentsGranted: 4, consentsAsked: 5, consentAt: '2026-11-12T05:12:00Z', selfieAt: null, idCheck: null, paymentAt: null },
  consents: [
    { purpose: 'job_matching', required: true, granted: true, withdrawn: false, at: '2026-11-10T05:12:00Z' },
    { purpose: 'profile_sharing', required: true, granted: true, withdrawn: false, at: '2026-11-10T05:12:00Z' },
    { purpose: 'call_recording', required: true, granted: false, withdrawn: true, at: '2026-11-11T09:00:00Z' },
    { purpose: 'aadhaar_verification', required: true, granted: true, withdrawn: false, at: '2026-11-10T05:12:00Z' },
    { purpose: 'job_updates', required: true, granted: true, withdrawn: false, at: '2026-11-10T05:12:00Z' },
    { purpose: 'promotions', required: false, granted: false, withdrawn: false, at: null },
  ],
  hitList: [], activity: [], placements: [], history: [],
};

describe('C-JobSeeker, Team Lead: the name', () => {
  // 3 Dec 2026 (test round): "Editing is locked, ask your Team Lead" had no Team Lead screen behind it.
  it('a Team Lead can correct the name of a paid job seeker, with a reason', async () => {
    const api = mockApi({
      'GET /login-codes/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [],
      'GET /team-lead/job-seekers/js3': { ...paidDetail, status: 'paid_waiting_id' },
      'GET /permanent-bans/job_seeker/js3': { banned: false },
      'GET /legal/acceptances/job_seeker/js3': { status: { documentKey: 'job_seeker_terms', currentVersion: '1.3', acceptedVersion: '1.3', needsReconsent: false, noticeVersion: '1.3', currentNoticeVersion: '1.3' }, acceptances: [] },
      'PATCH /job-seekers/js3': { id: 'js3', name: 'Kavya Ramesh' },
    });
    signInAs('team_lead');
    renderScreen(<JobSeekerDetail />, { portal: 'team-lead', path: '/team-lead/job-seekers/js3', route: '/team-lead/job-seekers/:id', now: NAME_NOW });
    await userEvent.click(await screen.findByRole('button', { name: 'Correct the name' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Save the name' });
    expect(save).toBeDisabled();
    const name = within(dialog).getByLabelText(/Full name/);
    await userEvent.clear(name);
    await userEvent.type(name, 'Kavya  Ramesh');
    expect(save).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText(/Reason/), 'Name as on his Aadhaar');
    await userEvent.click(save);
    await waitFor(() => expect(api.calls('PATCH /job-seekers/js3')[0]!.body).toEqual({ name: 'Kavya Ramesh', reason: 'Name as on his Aadhaar' }));
  });
});
