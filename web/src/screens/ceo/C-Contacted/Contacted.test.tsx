import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CeoContacted from '.';

/** B09 (27 Dec 2026): the people a number of "People who contacted us" opens. */
const NOW = new Date('2026-12-23T08:30:00Z');
const row = (over: Record<string, unknown>) => ({
  id: '9000000001',
  phone: '+919000000001',
  name: null,
  firstAt: '2026-12-22T05:00:00.000Z',
  channel: 'whatsapp',
  isNew: true,
  answered: false,
  firstReach: 'meta_ad',
  kind: null,
  record: null,
  told: 'no_record',
  paid: false,
  ...over,
});
const people = [
  row({}),
  row({ id: '9000000002', phone: '+919000000002', name: 'Ravi', channel: 'both', isNew: false, answered: true, firstReach: 'whatsapp', kind: 'job_seeker', record: { type: 'job_seeker', id: 'js1', code: 'JS-1' }, told: 'social_media', paid: true }),
  row({ id: 'call:abc', phone: null, channel: 'picked_up_only', firstReach: 'picked_up_call', answered: true }),
];

describe('People who contacted us (the list behind a number)', () => {
  it('asks the server with the days and the filter in the address, and lists one row per person', async () => {
    const api = mockApi({ 'GET /ceo/scoreboard/contacts': { from: '2026-12-01', to: '2026-12-23', count: 3, people } });
    signInAs('ceo');
    renderScreen(<CeoContacted />, { portal: 'ceo', path: '/ceo/contacted?from=2026-12-01&to=2026-12-23&channel=both', route: '/ceo/contacted', now: NOW });
    const count = await screen.findByTestId('contacted-count');
    expect(count).toHaveAttribute('data-count', '3');
    expect(count).toHaveTextContent('3 people · 1–23 Dec');
    const asked = api.calls('GET /ceo/scoreboard/contacts')[0];
    expect(asked.query.get('from')).toBe('2026-12-01');
    expect(asked.query.get('to')).toBe('2026-12-23');
    expect(asked.query.get('channel')).toBe('both');
    expect(screen.getAllByTestId('contacted-row')).toHaveLength(3);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('People who contacted us');
    expect(screen.getByText('People who contacted us: Wrote and rang')).toBeInTheDocument();
  });

  it('says how each person first reached us, whether new, answered and paid; a record opens its page and an unread number has no link', async () => {
    mockApi({ 'GET /ceo/scoreboard/contacts': { from: '2026-12-01', to: '2026-12-23', count: 3, people } });
    signInAs('ceo');
    renderScreen(<CeoContacted />, { portal: 'ceo', path: '/ceo/contacted?from=2026-12-01&to=2026-12-23', route: '/ceo/contacted', now: NOW });
    const rows = await screen.findAllByTestId('contacted-row');
    expect(rows[0]).toHaveTextContent('Meta ad click on WhatsApp');
    expect(rows[0]).toHaveTextContent('No record yet');
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/ceo/caller?phone=%2B919000000001');
    expect(rows[1]).toHaveTextContent('Came before');
    expect(rows[1]).toHaveTextContent('Social media');
    expect(within(rows[1]).getByRole('link')).toHaveAttribute('href', '/ceo/person/js1');
    expect(rows[2]).toHaveTextContent('Number could not be read');
    expect(within(rows[2]).queryByRole('link')).toBeNull();
  });

  it('says so when nobody is in the list', async () => {
    mockApi({ 'GET /ceo/scoreboard/contacts': { from: '2026-12-23', to: '2026-12-23', count: 0, people: [] } });
    signInAs('ceo');
    renderScreen(<CeoContacted />, { portal: 'ceo', path: '/ceo/contacted', route: '/ceo/contacted', now: NOW });
    expect(await screen.findByText('Nobody in these days.')).toBeInTheDocument();
  });
});
