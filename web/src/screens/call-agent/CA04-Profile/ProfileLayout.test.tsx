import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { JobSeekerStatus } from '../_registration/api';
import { homeData, jobs, NOW, seekerProfile } from '../_lib/fixtures';
import Profile from './index';
import { businessLinks, off } from '../../shared/PayLinks/testData';

/**
 * Profile layout (owner, 20 Dec 2026): the facts at the top, one step tracker (no second registration card),
 * compact sections below, full width, and "My work today" in a drawer from the top bar.
 */
const seekerOpts = { portal: 'call-agent' as const, path: '/call-agent/people/JS-00198', route: '/call-agent/people/:id', now: NOW };
const bizOpts = { portal: 'call-agent' as const, path: '/call-agent/people/BZ-00013', route: '/call-agent/people/:id', now: NOW };
const step = (state: string, time: string | null = null) => ({ state, time, reason: null });
const status = {
  id: 'js1', code: 'JS-00198', name: 'Ramesh Gowda', age: 30, gender: 'male', phone: '******4412', phoneVerifiedAt: '2026-11-11T05:01:00Z', locality: 'HSR Layout', travelDistanceKm: 5,
  shiftPreference: null, salaryPeriod: 'monthly', trades: [], status: 'active', stage: 'active', nextStep: 'complete',
  steps: { phone: step('done'), consent: step('done'), selfie: step('done'), idCheck: step('done'), payment: step('done') },
  consent: { requiredGiven: 5, requiredTotal: 5, promotions: false }, registrationLinkExpiresAt: null, paymentOnlyLink: null, paymentConfirmedAt: null, paymentReceivedAt: null, guaranteeEndsAt: null,
} as unknown as JobSeekerStatus;

const business = {
  type: 'business', onList: null, history: [], canCallNow: true, attendanceAvailable: true,
  id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall', maskedPhone: '******0002',
  businessType: 'tea_coffee_stall', locality: 'JP Nagar', contactName: 'Murugan S', contactRole: 'owner', verificationStatus: 'lead',
  accountAgent: 'Kavya', openVacancies: [{ id: 'v1', code: 'VC-00031', tradeSkill: 'Tea master', headcount: 2, roleTitle: null, status: 'open' }],
};
const journey = {
  businessId: 'b13', active: true, done: false, current: 'sign', index: 1, total: 3, ownerIsOn: 'Read and sign', stepLabel: 'Sign', canResend: true, linkState: 'live',
  linkSentAt: '2026-12-20T05:00:00Z', coveredVacancyIds: [], hidesFirstHireLink: false, steps: [{ key: 'sign', done: false }],
};

describe('Profile layout (CA04)', () => {
  it('a job seeker: facts at the top, the step tracker once, and no second registration card', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
      'GET /screens/call-registration/job-seekers/js1': status,
      'GET /call-work/people/js1/registration-status': { type: 'job_seeker', id: 'js1', code: 'JS-00198', name: 'Ramesh Gowda', status: 'active', guarantee: { daysLeft: 3 }, registration: { phoneVerified: true, consentsGranted: 5, consentsAsked: 5, consentAt: '2026-12-01T04:00:00Z', selfieAt: null, idCheck: null, paymentAt: null } },
    });
    signInAs('call_agent');
    renderScreen(<Profile />, seekerOpts);
    const facts = await screen.findByTestId('profile-facts');
    expect(within(facts).getByText('Phone')).toBeInTheDocument();
    expect(within(facts).getByText('Salary wanted')).toBeInTheDocument();
    expect(within(facts).getByText('Hits')).toBeInTheDocument();
    // No empty cell: every term has a value.
    for (const dd of facts.querySelectorAll('dd')) expect(dd.textContent?.trim()).not.toBe('');
    expect(await screen.findByTestId('job-seeker-steps')).toBeInTheDocument();
    expect(screen.getAllByTestId('job-seeker-steps')).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Registration status' })).toBeNull();
    // The permanent "My work today" column is gone from the page.
    expect(document.querySelector('.lb-ca-aside')).toBeNull();
    // Still there: Call, WhatsApp, details, history.
    expect(screen.getByRole('button', { name: '☎ Call Ramesh' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '💬 Message on WhatsApp' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Profile details' })).toBeInTheDocument();
  });

  it('a business: the business tracker with Resend link replaces the "Owner\'s one link" card, and the facts show fee plan and hiring', async () => {
    mockApi({
      'GET /call-work/people/BZ-00013': business,
      'GET /call-work/home': homeData(),
      'GET /businesses/b13/journey': journey,
      'GET /businesses/b13/pay-links': businessLinks({ firstHire: off, atSelection: [], guaranteeUpgrade: null }),
      'GET /businesses/b13/first-hire': { required: true, agreementSigned: false, agreementVersion: null, plan: 'full_at_selection', planLocked: false, paid: false, paidAt: null, paidOutside: false, payment: null, refund: { days: 30, turnDowns: 0, after: null }, firstPlacement: null },
    });
    signInAs('call_agent');
    renderScreen(<Profile />, bizOpts);
    expect(await screen.findByTestId('business-steps')).toBeInTheDocument();
    expect(screen.getAllByTestId('business-steps')).toHaveLength(1);
    expect(screen.queryByText("Owner's one link")).toBeNull();
    expect(await screen.findByTestId('pay-link-agreement')).toBeInTheDocument();
    const facts = screen.getByTestId('profile-facts');
    expect(await within(facts).findByText('15% at selection')).toBeInTheDocument();
    expect(within(facts).getByText('Tea master × 2')).toBeInTheDocument();
    expect(within(facts).getByText('Murugan S · owner')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '☎ Call Murugan' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '+ Add a vacancy' })).toBeInTheDocument();
  });

  it('"My work today" opens from the top bar in a side drawer and lists the same items', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
    });
    signInAs('call_agent');
    renderScreen(<Profile />, seekerOpts);
    const open = await screen.findByTestId('my-work-today');
    await waitFor(() => expect(open).toHaveTextContent(/My work today \(\d+\)/));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(open);
    const drawer = await screen.findByRole('dialog');
    expect(await within(drawer).findByText('Suresh Patil')).toBeInTheDocument();
    expect(within(drawer).getByText('Lakshmi Bai')).toBeInTheDocument();
  });

  it('a job seeker and a business both have "Ask to delete" (a call agent only asks; the CEO decides)', async () => {
    mockApi({
      'GET /call-work/people/JS-00198': seekerProfile(),
      'GET /call-work/people/JS-00198/jobs': jobs,
      'GET /call-work/home': homeData(),
      'GET /screens/call-registration/job-seekers/js1': status,
      'GET /call-work/people/js1/registration-status': { type: 'job_seeker', id: 'js1', code: 'JS-00198', name: 'Ramesh Gowda', status: 'active', guarantee: { daysLeft: 3 }, registration: { phoneVerified: true, consentsGranted: 5, consentsAsked: 5, consentAt: '2026-12-01T04:00:00Z', selfieAt: null, idCheck: null, paymentAt: null } },
    });
    signInAs('call_agent');
    const seeker = renderScreen(<Profile />, seekerOpts);
    expect(await screen.findByRole('button', { name: 'Ask to delete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete profile' })).toBeNull();
    seeker.unmount();

    mockApi({
      'GET /call-work/people/BZ-00013': business,
      'GET /call-work/home': homeData(),
      'GET /businesses/b13/journey': journey,
      'GET /businesses/b13/pay-links': businessLinks({ firstHire: off, atSelection: [], guaranteeUpgrade: null }),
      'GET /businesses/b13/first-hire': { required: true, agreementSigned: false, agreementVersion: null, plan: 'full_at_selection', planLocked: false, paid: false, paidAt: null, paidOutside: false, payment: null, refund: { days: 30, turnDowns: 0, after: null }, firstPlacement: null },
    });
    renderScreen(<Profile />, bizOpts);
    expect(await screen.findByRole('button', { name: 'Ask to delete' })).toBeInTheDocument();
  });
});
