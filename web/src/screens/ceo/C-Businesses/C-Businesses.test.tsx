import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import BusinessesList from './LegacyBusinesses';
import BusinessDetail from '../C-Business/LegacyBusiness';
import { businessStageView, vacancyCountText, vacancyWaitingText } from '../_kit/labels';

/**
 * Owner, live on app.laboura.in, 18 Dec 2026: "Open vacancies 0" for businesses whose vacancies
 * wait for the owner's yes, "Lead · visit needed" for a shop visited that day, and a Flags column
 * nobody needs. The list shows the server's stage and every live vacancy, with no Flags column.
 */
const row = (over: Record<string, unknown>) => ({
  id: 'b1', code: 'BZ-00003', name: 'Tumbledry', type: 'laundry', area: 'Chamrajpet', status: 'lead', noDocuments: true, accountAgent: 'Harshith Gururaj',
  openVacancies: 0, openPositions: 0, placements: 0, feesPaidPaise: 0, lastVisitAt: null, flags: ['geofence'], createdAt: '2026-12-18T05:00:00.000Z', ...over,
});
const summary = { active: 0, signedThisMonth: 0, noDocuments: 2, hiredMoreThanOnce: 0, flags: 0, revisitsDueThisWeek: 0, repeatPercent: 0, withPlacements: 0 };

describe('CEO Businesses list (18 Dec)', () => {
  it('shows the stage, live vacancies with what waits, keeps No documents and has no Flags column', async () => {
    signInAs('ceo');
    mockApi({
      'GET /ceo/businesses': {
        rows: [
          row({ stage: { code: 'lead_visit_needed', label: 'Saved by phone · agreement not signed' }, vacancies: { count: 3, positions: 4, open: 1, waitingForOwner: 2, waitingForCheck: 0 } }),
          row({ id: 'b11', code: 'BZ-00011', name: 'Vital dresses', lastVisitAt: '2026-12-18T06:00:00.000Z', stage: { code: 'visited_waiting_sign', label: 'Visited · waiting for owner to sign' }, vacancies: { count: 1, positions: 1, open: 0, waitingForOwner: 1, waitingForCheck: 0 } }),
          // An older answer (no stage, no vacancies) still reads.
          row({ id: 'b12', code: 'BZ-00012', name: 'Old answer', status: 'verified', noDocuments: false, openVacancies: 2, openPositions: 2 }),
        ],
        total: 3, page: 1, pageSize: 25, byType: [], byArea: [], facets: { agents: [], areas: [], types: [] }, summary,
      },
      'POST /app-signups/labels': {},
    });
    renderScreen(<BusinessesList />, { portal: 'ceo', path: '/ceo/businesses' });
    expect(await screen.findByText('Visited · waiting for owner to sign')).toBeInTheDocument();
    const table = screen.getByRole('table');
    expect(within(table).queryByRole('columnheader', { name: 'Flags' })).toBeNull();
    expect(within(table).queryByText('Geofence')).toBeNull();
    const tumbledry = within(table).getByText('Tumbledry').closest('tr')!;
    expect(within(tumbledry).getByText('Saved by phone · agreement not signed')).toBeInTheDocument();
    expect(within(tumbledry).getByText('No documents')).toBeInTheDocument();
    expect(within(tumbledry).getByText('3 · 4 people needed')).toBeInTheDocument();
    expect(within(tumbledry).getByText('2 waiting for owner')).toBeInTheDocument();
    const old = within(table).getByText('Old answer').closest('tr')!;
    expect(within(old).getByText('Verified')).toBeInTheDocument();
    expect(within(old).getByText('2')).toBeInTheDocument();
    // The Status filter's lead option still sends "lead".
    expect(screen.getByRole('option', { name: 'Saved by phone · agreement not signed' })).toHaveValue('lead');
  });

  it('the business page shows the stage and counts the waiting vacancies', async () => {
    signInAs('ceo');
    mockApi({
      'GET /ceo/businesses/b11': {
        id: 'b11', code: 'BZ-00011', name: 'Vital dresses', legalName: null, phone: '+919845012412', gstNumber: null, gstVerified: null, type: 'clothing_store',
        employeeCount: null, employeeCountBand: null, address: null, hasPin: true, contact: { name: 'Owner', role: 'owner', phone: '+919845012412', verified: true },
        branches: [], accountAgent: { id: 's1', name: 'Harshith Gururaj', since: null }, heardFrom: null, leadChannel: 'field_visit', status: 'lead',
        stage: { code: 'visited_waiting_sign', label: 'Visited · waiting for owner to sign' }, check: null, pauseReason: null, noDocuments: true, createdAt: '2026-12-18T05:00:00.000Z',
        tiles: { openVacancies: 0, openPositions: 0, vacancies: { count: 2, positions: 3, open: 0, waitingForOwner: 2, waitingForCheck: 0 }, candidatesShown: 0, noBypassMonths: 12, interviews: 0, placements: 0, feesPaidPaise: 0, replacementsUsed: 0 },
        agreement: null, callRecordingConsent: null, vacancies: [], introductions: [], visits: [], history: [],
      },
    });
    renderScreen(<BusinessDetail />, { portal: 'ceo', path: '/ceo/businesses/b11', route: '/ceo/businesses/:id' });
    expect(await screen.findByText(/^Visited · waiting for owner to sign · Harshith Gururaj's account/)).toBeInTheDocument();
    expect(screen.getByText('Open vacancies · 3 people needed')).toBeInTheDocument();
    expect(screen.getByText('2 waiting for owner')).toBeInTheDocument();
  });

  it('the words', () => {
    expect(vacancyCountText({ count: 2, positions: 2, open: 1, waitingForOwner: 1, waitingForCheck: 0 })).toBe('2');
    expect(vacancyWaitingText({ count: 2, positions: 2, open: 1, waitingForOwner: 1, waitingForCheck: 0 })).toBe('1 waiting for owner');
    expect(vacancyWaitingText({ count: 3, positions: 3, open: 0, waitingForOwner: 2, waitingForCheck: 1 })).toBe('2 waiting for owner · 1 waiting for a check');
    expect(vacancyWaitingText({ count: 1, positions: 1, open: 1, waitingForOwner: 0, waitingForCheck: 0 })).toBeNull();
    expect(businessStageView('pending_tl_check', null, 'Waiting for the CEO’s check')).toEqual({ label: 'Waiting for the CEO’s check', tone: 'warn' });
    expect(businessStageView('lead', { code: 'visited_waiting_sign', label: 'Visited · waiting for owner to sign' })).toEqual({ label: 'Visited · waiting for owner to sign', tone: 'info' });
  });
});
