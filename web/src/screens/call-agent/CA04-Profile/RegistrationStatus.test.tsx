import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { apiError, mockApi, renderScreen, signInAs } from '../../../test/utils';
import { homeData, NOW, seekerProfile } from '../_lib/fixtures';
import Profile from './index';
import { personFixture, timelineFixture } from '../../shared/profiles/job-seeker/fixture';
import { businessFixture } from '../../shared/profiles/business/fixture';

/**
 * Owner, 18 Dec 2026: "like how the Registration status is shown in CEO, same in Agent console."
 * The agent's profile shows the CEO's step-by-step registration status (no amount).
 */
const seekerOpts = { portal: 'call-agent' as const, path: '/call-agent/people/JS-00198', route: '/call-agent/people/:id', now: NOW };
const bizOpts = { portal: 'call-agent' as const, path: '/call-agent/people/BZ-00013', route: '/call-agent/people/:id', now: NOW };

const seekerStatus = {
  type: 'job_seeker',
  id: 'js1',
  code: 'JS-00198',
  name: 'Ramesh Gowda',
  status: 'paid_waiting_id',
  guarantee: { days: 30, paidAt: '2026-12-01T05:00:00.000Z', startsAt: null, paidWaitingForId: true, daysLeft: null },
  consents: [
    { purpose: 'job_matching', required: true, granted: true, withdrawn: false, at: '2026-12-01T04:00:00.000Z' },
    { purpose: 'promotions', required: false, granted: false, withdrawn: false, at: null },
  ],
  registration: {
    phoneVerified: true,
    consentsGranted: 3,
    consentsAsked: 4,
    consentAt: '2026-12-01T04:00:00.000Z',
    selfieAt: '2026-12-01T04:10:00.000Z',
    hasSelfie: true,
    idCheck: { method: 'pan', status: 'pending', failureReason: null, partlyVerified: null },
    paymentAt: '2026-12-01T05:00:00.000Z',
  },
};

const business = {
  type: 'business', onList: null, history: [], canCallNow: true, attendanceAvailable: true,
  id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall', maskedPhone: '******0002',
  businessType: 'tea_coffee_stall', locality: 'JP Nagar', contactName: 'Murugan S', contactRole: 'owner', verificationStatus: 'pending_tl_check',
  accountAgent: 'Kavya', openVacancies: [],
};

const onePage = businessFixture('call_agent');
const businessPage = {
  'GET /profiles/businesses/b13': { ...onePage, header: { ...onePage.header, id: 'b13' }, contact: { ...onePage.contact, personName: 'Murugan S' } },
  'GET /person-timeline/businesses/b13': timelineFixture,
};

describe('Registration status on the call agent profile (CA04)', () => {
  it('job seeker: every step as on the CEO profile, the fee with no amount', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(),
      'GET /call-work/people/js1/registration-status': seekerStatus,
      'GET /profiles/job-seekers/js1': personFixture('call_agent', 'js1', 'JS-00198', 'Ramesh Gowda'),
      'GET /person-timeline/job-seekers/js1': timelineFixture,
      'GET /call-work/home': homeData(),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, seekerOpts);
    const panel = await screen.findByTestId('registration-status', {}, { timeout: 8000 });
    // The checks sit in the profile's "Consent and terms" column.
    expect(screen.getByRole('heading', { name: 'Consent and ID checks' })).toBeInTheDocument();
    expect(within(panel).getByText('Checked with a code')).toBeInTheDocument();
    expect(within(panel).getByText('Consent (3 of 4)')).toBeInTheDocument();
    expect(within(panel).getByText('ID check')).toBeInTheDocument();
    expect(within(panel).getByText('Pending')).toBeInTheDocument();
    expect(within(panel).getByText('Registration fee')).toBeInTheDocument();
    expect(within(panel).getByText(/^Confirmed /)).toBeInTheDocument();
    expect(within(panel).getByTestId('consent-items')).toHaveTextContent('Promotions (optional)');
    expect(panel.textContent).not.toMatch(/₹/);
  });

  it('business: status with whose check, agreement and the automatic check', async () => {
    mockApi({
      'GET /call-work/people/BZ-00013': business,
      'GET /call-work/people/b13/registration-status': {
        type: 'business',
        id: 'b13',
        code: 'BZ-00013',
        name: 'Sri Sai Tea Stall',
        status: 'pending_tl_check',
        check: { to: 'team_lead', name: 'Anil', label: "Waiting for the Team Lead's check (Anil)", onboardedBy: { name: 'Kavya', role: 'field_agent', ownerAccount: false } },
        suspension: null,
        noDocuments: false,
        accountAgent: { id: 's1', name: 'Kavya' },
        agreement: { signedAt: '2026-12-10T06:00:00.000Z', signedName: null, signedRole: null, version: '1.3', noBypassMonths: 12 },
        callRecordingConsent: true,
        verification: {
          household: false,
          runsFromHome: false,
          autoCheck: { status: 'failed', checkedAt: '2026-12-10T06:05:00.000Z', verifiedAutomatically: false, distanceMeters: null, reasons: [], failed: [] },
          proofs: [],
          mapsPlaceName: null,
          otherLicences: [],
        },
        detailsLimited: true,
        createdAt: '2026-12-10T05:00:00.000Z',
      },
      'GET /call-work/home': homeData(),
      ...businessPage,
    });
    signInAs('call_agent');
    renderScreen(<Profile />, bizOpts);
    const panel = await screen.findByTestId('registration-status');
    expect(within(panel).getAllByText("Waiting for the Team Lead's check (Anil)").length).toBeGreaterThan(0);
    expect(within(panel).getByText(/registered by Kavya/)).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/· by /);
    // The signing method is not claimed (an owner may sign by number proof instead of a code).
    expect(panel.textContent).not.toMatch(/, OTP/);
    expect(within(panel).getByText('1.3 · no-bypass 12 months')).toBeInTheDocument();
    expect(within(panel).getByText('Given')).toBeInTheDocument();
    expect(within(panel).getByText('Did not pass')).toBeInTheDocument();
    expect(within(panel).getByText(/show only to the business's own agent/)).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/fee \d+%|₹/);
  });

  it('a record the agent may not see (403): no panel, the rest of the page stays', async () => {
    mockApi({
      'GET /call-work/people/BZ-00013': business,
      'GET /call-work/people/b13/registration-status': apiError(403, 'Not yours'),
      'GET /call-work/home': homeData(),
      ...businessPage,
    });
    signInAs('call_agent');
    renderScreen(<Profile />, bizOpts);
    expect(await screen.findByRole('button', { name: '☎ Call Murugan' })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('registration-status')).toBeNull();
    expect(screen.getByTestId('checks')).toBeInTheDocument();
  });
});
