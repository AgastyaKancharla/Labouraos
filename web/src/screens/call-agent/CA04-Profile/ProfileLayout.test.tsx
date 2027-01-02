import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { homeData, NOW, seekerProfile } from '../_lib/fixtures';
import Profile from './index';
import { personFixture, timelineFixture } from '../../shared/profiles/job-seeker/fixture';
import { businessFixture, vacancy } from '../../shared/profiles/business/fixture';

/**
 * Profile layout (owner, 20 Dec 2026): the facts at the top, one step tracker (no second registration card),
 * compact sections below, full width, and "My work today" in a drawer from the top bar.
 */
const seekerOpts = { portal: 'call-agent' as const, path: '/call-agent/people/JS-00198', route: '/call-agent/people/:id', now: NOW };
const bizOpts = { portal: 'call-agent' as const, path: '/call-agent/people/BZ-00013', route: '/call-agent/people/:id', now: NOW };
const business = {
  type: 'business', onList: null, history: [], canCallNow: true, attendanceAvailable: true,
  id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall', maskedPhone: '******0002',
  businessType: 'tea_coffee_stall', locality: 'JP Nagar', contactName: 'Murugan S', contactRole: 'owner', verificationStatus: 'lead',
  accountAgent: 'Kavya', openVacancies: [{ id: 'v1', code: 'VC-00031', tradeSkill: 'Tea master', headcount: 2, roleTitle: null, status: 'open' }],
};
const fixture = businessFixture('call_agent', { plan: { plan: 'full_at_selection', vacancies: 1, people: 2, noBypassMonths: 12 }, vacancies: [vacancy({ trade: 'Tea master', headcount: 2 })] });
const onePage = { ...fixture, header: { ...fixture.header, id: 'b13', code: 'BZ-00013', name: 'Sri Sai Tea Stall' }, contact: { ...fixture.contact, personName: 'Murugan S', personRole: 'owner' } };
const bizRoutes = {
  'GET /call-work/people/BZ-00013': business,
  'GET /call-work/home': undefined as unknown,
  'GET /profiles/businesses/b13': onePage,
  'GET /person-timeline/businesses/b13': timelineFixture,
};
const journey = {
  businessId: 'b13', active: true, done: false, current: 'sign', index: 1, total: 3, ownerIsOn: 'Read and sign', stepLabel: 'Sign', canResend: true, linkState: 'live',
  linkSentAt: '2026-12-20T05:00:00Z', coveredVacancyIds: [], hidesFirstHireLink: false, steps: [{ key: 'sign', done: false }],
};

describe('Profile layout (CA04)', () => {
  const seekerRoutes = {
    'GET /call-work/people/JS-00198': seekerProfile(),
    'GET /call-work/home': homeData(),
    'GET /profiles/job-seekers/js1': personFixture('call_agent', 'js1', 'JS-00198', 'Ramesh Gowda'),
    'GET /person-timeline/job-seekers/js1': timelineFixture,
    'GET /call-work/people/js1/registration-status': { type: 'job_seeker', id: 'js1', code: 'JS-00198', name: 'Ramesh Gowda', status: 'active', guarantee: { daysLeft: 3 }, registration: { phoneVerified: true, consentsGranted: 5, consentsAsked: 5, consentAt: '2026-12-01T04:00:00Z', selfieAt: null, idCheck: null, paymentAt: null } },
  };

  it('a job seeker: the one-page profile, its step tracker once, and none of the old sections', async () => {
    mockApi(seekerRoutes);
    signInAs('call_agent');
    renderScreen(<Profile />, seekerOpts);
    expect(await screen.findByTestId('profile-columns')).toBeInTheDocument();
    expect(screen.getAllByTestId('money')).toHaveLength(1);
    expect(screen.queryByRole('heading', { name: 'Registration status' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Profile details' })).toBeNull();
    // The permanent "My work today" column is gone from the page.
    expect(document.querySelector('.lb-ca-aside')).toBeNull();
    expect(screen.getByRole('button', { name: '☎ Call' })).toBeInTheDocument();
  });

  it('a business: the one-page profile with the owner’s steps once, one Resend link, the fee plan and hiring', async () => {
    mockApi({
      ...bizRoutes,
      'GET /call-work/home': homeData(),
      'GET /businesses/b13/journey': journey,
      'GET /businesses/b13/first-hire': { required: true, agreementSigned: false, agreementVersion: null, plan: 'full_at_selection', planLocked: false, paid: false, paidAt: null, paidOutside: false, payment: null, refund: { days: 30, turnDowns: 0, after: null }, firstPlacement: null },
    });
    signInAs('call_agent');
    renderScreen(<Profile />, bizOpts);
    expect(await screen.findByTestId('business-steps')).toBeInTheDocument();
    expect(screen.getAllByTestId('business-steps')).toHaveLength(1);
    expect(screen.queryByText("Owner's one link")).toBeNull();
    expect(within(screen.getByTestId('link-agreement')).getByRole('button', { name: 'Resend link' })).toBeInTheDocument();
    expect(within(screen.getByTestId('profile-columns')).getByText('Percentage at selection')).toBeInTheDocument();
    expect(screen.getByTestId('vacancies')).toHaveTextContent(/Tea master.*needs 2/);
    expect(screen.getByTestId('profile-columns')).toHaveTextContent('Murugan S · Owner');
    expect(screen.getByRole('button', { name: '☎ Call Murugan' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '+ Add vacancy' })).toBeInTheDocument();
  });

  it('"My work today" opens from the top bar in a side drawer and lists the same items', async () => {
    mockApi(seekerRoutes);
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
    mockApi(seekerRoutes);
    signInAs('call_agent');
    const seeker = renderScreen(<Profile />, seekerOpts);
    await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('button', { name: 'Ask to delete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete profile' })).toBeNull();
    seeker.unmount();

    mockApi({ ...bizRoutes, 'GET /call-work/home': homeData() });
    renderScreen(<Profile />, bizOpts);
    await userEvent.click(await screen.findByRole('button', { name: 'More actions' }));
    expect(screen.getByRole('button', { name: 'Ask to delete' })).toBeInTheDocument();
  });
});
