import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { ROLE_HOME } from '../../../auth/roles';
import { portalByKey } from '../../../portals';
import HrHome from './index';

const overview = {
  headcount: { active: 12, notSignedInYet: 2, deactivated: 3 },
  byRole: { call_agent: 7, field_agent: 4, hr: 1 },
  joinedLast30Days: 5,
  due: { missingDocuments: null, esiTimers: null, probationEnding: null, confirmedPayWaiting: null, exitsInProgress: null },
};

describe('HR-Home', () => {
  it('shows counts from /hr/overview and no person or money', async () => {
    const api = mockApi({ 'GET /hr/overview': overview });
    signInAs('hr');
    renderScreen(<HrHome />, { portal: 'hr', path: '/hr' });
    expect(await screen.findByText('Working now')).toBeInTheDocument();
    expect(await screen.findByText('12')).toBeInTheDocument();
    expect(screen.getByText('Call agents: 7')).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).toBeNull();
    // Figures that do not exist yet are hidden, not shown as zero.
    expect(screen.queryByText('Needs HR today')).toBeNull();
    expect(api.calls('GET /hr/overview')).toHaveLength(1);
  });

  it('lists the due items once the server reports them', async () => {
    mockApi({ 'GET /hr/overview': { ...overview, due: { ...overview.due, missingDocuments: 3 } } });
    signInAs('hr');
    renderScreen(<HrHome />, { portal: 'hr', path: '/hr' });
    expect(await screen.findByText('Joining documents missing: 3')).toBeInTheDocument();
  });

  it('shows the insurance renewal days and who is not enrolled, as counts only', async () => {
    mockApi({ 'GET /hr/overview': { ...overview, due: { ...overview.due, insuranceRenewalDays: 12, insuranceNotEnrolled: 3 } } });
    signInAs('hr');
    renderScreen(<HrHome />, { portal: 'hr', path: '/hr' });
    expect(await screen.findByText('Insurance renews in 12 days')).toBeInTheDocument();
    expect(screen.getByText('Not enrolled: 3')).toBeInTheDocument();
    expect(screen.queryByText(/₹/)).toBeNull();
  });

  it('is its own portal that only the hr role opens', () => {
    const portal = portalByKey('hr');
    expect(portal.root).toBe('/hr');
    expect(portal.roles).toEqual(['hr']);
    expect(ROLE_HOME.hr).toBe('/hr');
  });
});
