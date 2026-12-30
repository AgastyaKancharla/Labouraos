import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import FieldOps, { type VisitRow } from '.';

const NOW = new Date('2026-12-18T06:30:00Z'); // 12:00 IST
const common = { 'GET /login-codes/pending': [], 'GET /password-resets/pending': [], 'GET /review-flags': [], 'GET /refunds/due': [], 'GET /payroll/corrections': { status: 'waiting', rows: [] }, 'GET /notifications/bell': { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: NOW.toISOString() } };
const agent = { id: 'fa1', name: 'Harshit Gupta' };
const biz = { id: 'b1', code: 'BZ-0101', name: 'Tumble Dry', locality: 'Chamrajpet' };

function visit(over: Partial<VisitRow>): VisitRow {
  return {
    id: 'v',
    at: '2026-12-18T05:00:00Z',
    business: null,
    shopName: 'Shop',
    area: null,
    agent,
    purpose: 'shop_visit',
    outcome: null,
    outcomeReason: null,
    durationSeconds: null,
    geofenceFlag: false,
    gpsSuspect: false,
    hasBoardPhoto: true,
    hasSelfie: true,
    revisitOn: null,
    revisitTime: null,
    flags: [],
    ...over,
  };
}

const visits = [
  visit({ id: 'v1', business: biz, shopName: 'Tumble Dry', area: 'Chamrajpet', outcome: 'onboarded', durationSeconds: 900 }),
  visit({ id: 'v2', shopName: 'Sri Ganesh Stores', outcome: 'not_interested', outcomeReason: 'fee_too_high', geofenceFlag: true, flags: ['visit_far_from_pin', 'visit_short'], durationSeconds: 60 }),
  visit({ id: 'v3', shopName: 'Art of Brass', outcome: 'owner_not_there', revisitOn: '2026-12-20', revisitTime: '16:30', gpsSuspect: true }),
];

const answer = {
  summary: { visits: 3, onboarded: 1, vacancies: 4, visitToOnboardPercent: 33, geofenceMismatches: 1, openFlags: 2 },
  fieldFlagKinds: ['visit_short', 'visit_far_from_pin', 'gps_mismatch'],
  visits,
  visitsTotal: 3,
  visitsCut: false,
  proofTotal: 1,
  agentsNow: [],
  // A visit to a shop that is not registered yet has no business: it must not break the card.
  proof: [{ id: 'v2', at: '2026-12-18T05:00:00Z', business: null, shopName: 'Sri Ganesh Stores', agent, hasSelfie: true, photoLive: true, geofenceFlag: true, flag: { id: 'f1', code: 'RFL-1', kind: 'visit_far_from_pin' } }],
  rows: [{ staff: { id: 'fa1', name: 'Harshit Gupta', team: null }, now: null, lastVisit: null, visits: 3, onboarded: 1, vacancies: 4, shown: 0, interviews: 0, geofenceMismatches: 1, openFlags: ['visit_far_from_pin', 'visit_short', 'visit_short'], avgVisitSeconds: 480 }],
  requests: [],
  revisitsDue: [
    { id: 'v3', on: '2026-12-20', business: null, shopName: 'Art of Brass', outcome: 'owner_not_there', agent },
    { id: 'v4', on: '2026-12-21', business: biz, shopName: 'Tumble Dry', outcome: 'interested_later', agent },
  ],
  revisits: [],
  agents: [agent],
};

const render = (path = '/ceo/field-ops') => {
  signInAs('ceo');
  return renderScreen(<FieldOps />, { portal: 'ceo', path, route: '/ceo/field-ops', now: NOW });
};

describe('C-FieldOps: every shop visit of the period (18 Dec)', () => {
  it('lists every visit with the shop, plain-word result, time in shop, GPS, photos and revisit; the code opens the business', async () => {
    mockApi({ ...common, 'GET /ceo/field-ops': answer });
    render();
    await screen.findByText('Not interested (fee too high)');
    const table = screen.getByRole('table', { name: 'Shop visits' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    expect(within(rows[0]).getByRole('link', { name: 'BZ-0101' })).toHaveAttribute('href', '/ceo/businesses/b1');
    expect(within(rows[0]).getByText('Registered on the visit')).toBeInTheDocument();
    expect(within(rows[0]).getByText('15 min')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Sri Ganesh Stores')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Not registered')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Not interested (fee too high)')).toBeInTheDocument();
    expect(within(rows[1]).getByText('GPS away from the pin')).toBeInTheDocument();
    expect(within(rows[1]).getByText('2 flags')).toBeInTheDocument();
    expect(within(rows[2]).getByText('Owner not there')).toBeInTheDocument();
    expect(within(rows[2]).getByText("20 Dec 2026, 4:30 PM")).toBeInTheDocument();
    expect(screen.getByText(/3 in this period/)).toBeInTheDocument();
  });

  it('the Geofence mismatch tile filters the table to GPS away from the pin (as it counts; not a GPS that only looks faked), and Show every visit clears it', async () => {
    mockApi({ ...common, 'GET /ceo/field-ops': answer });
    render();
    await screen.findByText('Not interested (fee too high)');
    const table = screen.getByRole('table', { name: 'Shop visits' });
    await userEvent.click(screen.getByRole('button', { name: /GPS far from the shop/ }));
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(1);
    expect(within(table).getByText('Sri Ganesh Stores')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Show every visit' }));
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(3);
  });

  it('Shop visits and Onboarded are buttons that filter the table (27 Dec 2026: Onboarded counts the visits that ended onboarded, and lists them); Vacancies follows the chosen period', async () => {
    mockApi({ ...common, 'GET /ceo/field-ops': answer });
    render();
    expect(await screen.findByRole('button', { name: /Shop visits today/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Registered on a visit today/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Vacancies today/ })).toBeInTheDocument();
    expect(screen.queryByText('Vacancies this week')).toBeNull();
  });

  it('27 Dec 2026: the Onboarded tile equals the visits that ended onboarded, whoever the agent; clicking it lists exactly those; a deactivated agent still has a row', async () => {
    const gone = { id: 'fa9', name: 'Left Agent' };
    const withGone = {
      ...answer,
      summary: { ...answer.summary, visits: 4, onboarded: 2, visitToOnboardPercent: 50 },
      visits: [...visits, visit({ id: 'v9', agent: gone, shopName: 'Old Bakery', outcome: 'onboarded', business: { id: 'b9', code: 'BZ-0109', name: 'Old Bakery', locality: null } })],
      visitsTotal: 4,
      rows: [
        ...answer.rows,
        { staff: { id: 'fa9', name: 'Left Agent', team: null, ended: true }, now: null, lastVisit: null, visits: 1, onboarded: 1, vacancies: 0, shown: 0, interviews: 0, geofenceMismatches: 0, openFlags: [], avgVisitSeconds: 600 },
      ],
    };
    mockApi({ ...common, 'GET /ceo/field-ops': withGone });
    render();
    await screen.findByText('Old Bakery');
    const tile = screen.getByRole('button', { name: /Registered on a visit today/ });
    expect(tile).toHaveTextContent('2');
    // The agents table counts the same two, one of them for the agent who has left.
    const agents = screen.getByRole('table', { name: 'Field agents' });
    expect(within(agents).getByText(/Left Agent/)).toBeInTheDocument();
    await userEvent.click(tile);
    const table = screen.getByRole('table', { name: 'Shop visits' });
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(2);
    expect(within(table).getByText('Old Bakery')).toBeInTheDocument();
    expect(within(table).queryByText('Sri Ganesh Stores')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show every visit' }));
    expect(within(table).getAllByRole('row').slice(1)).toHaveLength(4);
  });

  it('visit proof shows an unregistered shop by its board name; revisits link the business and say the outcome in words', async () => {
    mockApi({ ...common, 'GET /ceo/field-ops': answer });
    render();
    expect(await screen.findByText(/Shop photo far from the pin/)).toBeInTheDocument();
    const revisits = screen.getByRole('table', { name: 'Revisits due this week' });
    expect(within(revisits).getByText('Art of Brass')).toBeInTheDocument();
    expect(within(revisits).getByRole('link', { name: 'Tumble Dry' })).toHaveAttribute('href', '/ceo/businesses/b1');
    expect(within(revisits).getByText('Interested later')).toBeInTheDocument();
    expect(within(revisits).queryByText('Owner_not_there')).toBeNull();
  });

  it("the agents table's Flags cell is a count with the kinds in its tooltip", async () => {
    mockApi({ ...common, 'GET /ceo/field-ops': answer });
    render();
    await screen.findByText('Not interested (fee too high)');
    const agents = screen.getByRole('table', { name: 'Field agents' });
    const cell = within(agents).getByText('3 flags');
    expect(cell.closest('[title]')).toHaveAttribute('title', 'Shop photo far from the pin, Very short visit');
  });

  it('opens a visit’s photos by the visit alone', async () => {
    const api = mockApi({
      ...common,
      'GET /ceo/field-ops': answer,
      'GET /ceo/field-ops/visits/v2/photos': { boardPhoto: { kept: true, url: 'https://x/board.jpg', expiresInSeconds: 300 }, selfie: { kept: false, url: null, expiresInSeconds: 0 }, expiresInSeconds: 300 },
    });
    render();
    await userEvent.click(await screen.findByRole('button', { name: 'See the photos of the visit to Sri Ganesh Stores' }));
    await waitFor(() => expect(api.calls('GET /ceo/field-ops/visits/v2/photos')).toHaveLength(1));
    expect(await screen.findByRole('img', { name: /Shop name board of Sri Ganesh Stores/ })).toBeInTheDocument();
  });
});
