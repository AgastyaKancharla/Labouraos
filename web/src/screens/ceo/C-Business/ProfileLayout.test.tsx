import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
// The page the Manager and Team Lead consoles keep; the CEO's one-page profile is tested in shared/profiles/business.
import BusinessDetail from './LegacyBusiness';
import { businessLinks, off } from '../../shared/PayLinks/testData';

/**
 * Profile layout (owner, 20 Dec 2026): the CEO, Manager and Team Lead business pages use one layout: facts at the
 * top, the business tracker with "Resend link", and one "Agreement and checks" section (no separate cards).
 */
const legal = { status: { documentKey: 'business_agreement', currentVersion: '1.3', acceptedVersion: null, needsReconsent: false, noticeVersion: null, currentNoticeVersion: null }, acceptances: [] };
const detail = {
  id: 'b9', code: 'BZ-00099', name: 'Shanti Sagar', legalName: 'Shanti Sagar Foods', phone: '******1111', gstNumber: null, gstVerified: null, type: 'restaurant', employeeCount: 12, employeeCountBand: null,
  address: '12 Main Road, JP Nagar', hasPin: true, minimumWageZone: 1, minimumWageZoneSource: 'auto',
  contact: { name: 'Murugan', role: 'owner', phone: '******1111', verified: true }, branches: [], accountAgent: { id: 'fa1', name: 'Kiran Kumar', since: null },
  heardFrom: null, leadChannel: null, status: 'verified', pauseReason: null, noDocuments: false, createdAt: '2026-11-01T05:00:00.000Z',
  tiles: { openVacancies: 1, openPositions: 2, candidatesShown: 3, noBypassMonths: 12, interviews: 1, placements: 1, replacementsUsed: 0, feesPaidPaise: 118000 },
  agreement: { signedAt: '2026-11-02T05:00:00.000Z', signedName: 'Murugan', signedRole: 'owner', version: '1.3', feePercent: 15, gstPercent: 18, noBypassMonths: 12, noBypassPenaltyPercent: 50 },
  callRecordingConsent: true,
  verification: { household: false, runsFromHome: false, autoCheck: { status: 'passed', checkedAt: '2026-11-02T06:00:00.000Z', verifiedAutomatically: true, distanceMeters: 40, reasons: [], failed: [] }, proofs: [], mapsPlaceName: null, ownerPhotos: { selfie: null, shop: null } },
  vacancies: [{ id: 'v1', code: 'VC-00001', role: 'Head chef', headcount: 2, salaryMinPaise: 1800000, salaryMaxPaise: 2200000, belowLegalMinimum: false, confirmed: true, confirmationMethod: null, openDays: 3, status: 'open', interviews: 1 }],
  introductions: [], visits: [], history: [],
};
const journey = {
  businessId: 'b9', active: true, done: false, current: 'sign', index: 1, total: 3, ownerIsOn: 'Read and sign', stepLabel: 'Sign', canResend: true, linkState: 'live',
  linkSentAt: '2026-12-20T05:00:00Z', coveredVacancyIds: [], hidesFirstHireLink: false, steps: [{ key: 'sign', done: false }],
};
const firstHire = { required: true, agreementSigned: true, agreementVersion: '1.3', plan: 'guarantee', planLocked: false, paid: false, paidAt: null, paidOutside: false, payment: null, refund: { days: 30, turnDowns: 0, after: null }, firstPlacement: null };
const common = { 'GET /businesses/b9/pay-links': businessLinks({ firstHire: off, atSelection: [], guaranteeUpgrade: null }), 'GET /legal/acceptances/business/b9': legal, 'GET /businesses/b9/journey': journey, 'GET /businesses/b9/first-hire': firstHire, 'GET /staff': [], 'POST /app-signups/labels': {} };

describe('C-Business profile layout (CEO, Manager, Team Lead)', () => {
  it('the CEO sees the facts, the tracker with Resend link, and agreement + verification in one section; the old journey card and tiles are gone', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/businesses/b9': detail, ...common });
    renderScreen(<BusinessDetail />, { portal: 'ceo', path: '/ceo/businesses/b9', route: '/ceo/businesses/:id' });
    const facts = await screen.findByTestId('profile-facts');
    expect(await within(facts).findByText('15% with the guarantee')).toBeInTheDocument();
    expect(within(facts).getByText('Head chef × 2')).toBeInTheDocument();
    expect(within(facts).getByText(/Murugan · owner/)).toBeInTheDocument();
    expect(within(facts).getByText('₹1,180')).toBeInTheDocument();
    for (const dd of facts.querySelectorAll('dd')) expect(dd.textContent?.trim()).not.toBe('');
    expect(await screen.findByTestId('business-steps')).toBeInTheDocument();
    expect(await screen.findByTestId('pay-link-agreement')).toBeInTheDocument();
    expect(screen.queryByText("Owner's one link")).toBeNull();
    const checks = screen.getByRole('heading', { name: 'Agreement and checks' }).closest('section')!;
    expect(within(checks).getByText('Signed')).toBeInTheDocument();
    expect(within(checks).getByText(/fee 15% \+ GST/)).toBeInTheDocument();
    expect(within(checks).getByText('Automatic check')).toBeInTheDocument();
    expect(within(checks).getByRole('button', { name: 'Download PDF' })).toBeInTheDocument();
    expect(screen.getByTestId('verification-card')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause business' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Call contact' })).toBeInTheDocument();
  });

  it('a Manager sees the same layout with no fee terms, no PDF copy and no fee figure', async () => {
    signInAs('manager');
    const { feePercent: _f, gstPercent: _g, noBypassPenaltyPercent: _p, ...agreement } = detail.agreement;
    const { feesPaidPaise: _x, ...tiles } = detail.tiles;
    mockApi({ 'GET /manager/businesses/b9': { ...detail, agreement, tiles }, ...common });
    renderScreen(<BusinessDetail />, { portal: 'manager', path: '/manager/businesses/b9', route: '/manager/businesses/:id' });
    expect(await screen.findByTestId('profile-top')).toBeInTheDocument();
    expect(await screen.findByTestId('business-steps')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Download PDF' })).toBeNull();
    expect(screen.queryByText(/Fees paid/)).toBeNull();
    expect(screen.queryByText(/fee \d+%/)).toBeNull();
    const rupees = (document.body.textContent ?? '').match(/₹[\d,]+/g) ?? [];
    expect(rupees.filter((r) => !['₹18,000', '₹22,000'].includes(r))).toEqual([]);
  });

  it('a Team Lead has the tracker and Resend link but no pause, move or ban buttons', async () => {
    signInAs('team_lead');
    mockApi({ 'GET /team-lead/businesses/b9': { ...detail, assignment: { section: 'team', assignedTo: null, canAssign: true } }, ...common });
    renderScreen(<BusinessDetail />, { portal: 'team-lead', path: '/team-lead/businesses/b9', route: '/team-lead/businesses/:id' });
    expect(await screen.findByTestId('business-steps')).toBeInTheDocument();
    expect(await screen.findByTestId('pay-link-agreement')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pause business' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move to another agent' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Ban/ })).toBeNull();
  });

  it('the CEO and Manager can delete, the Team Lead can ask, from the business page', async () => {
    signInAs('ceo');
    mockApi({ 'GET /ceo/businesses/b9': detail, ...common });
    const ceoView = renderScreen(<BusinessDetail />, { portal: 'ceo', path: '/ceo/businesses/b9', route: '/ceo/businesses/:id' });
    expect(await screen.findByRole('button', { name: 'Delete profile' })).toBeInTheDocument();
    ceoView.unmount();

    signInAs('manager');
    const { feePercent: _f, gstPercent: _g, noBypassPenaltyPercent: _p, ...agreement } = detail.agreement;
    const { feesPaidPaise: _x, ...tiles } = detail.tiles;
    mockApi({ 'GET /manager/businesses/b9': { ...detail, agreement, tiles }, ...common });
    const mgrView = renderScreen(<BusinessDetail />, { portal: 'manager', path: '/manager/businesses/b9', route: '/manager/businesses/:id' });
    expect(await screen.findByRole('button', { name: 'Delete profile' })).toBeInTheDocument();
    mgrView.unmount();

    signInAs('team_lead');
    mockApi({ 'GET /team-lead/businesses/b9': { ...detail, assignment: { section: 'team', assignedTo: null, canAssign: true } }, ...common });
    renderScreen(<BusinessDetail />, { portal: 'team-lead', path: '/team-lead/businesses/b9', route: '/team-lead/businesses/:id' });
    expect(await screen.findByRole('button', { name: 'Ask to delete' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete profile' })).toBeNull();
  });
});
