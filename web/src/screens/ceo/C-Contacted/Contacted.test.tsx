import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import CeoContacted from '.';

/** B09 (27 Dec 2026): the people a number of "Leads" (was "People who contacted us") opens, and the "Needs us now" list. */
const NOW = new Date('2026-12-23T08:30:00Z');
const row = (over: Record<string, unknown>) => ({
  id: '9000000001',
  phone: '+919000000001',
  name: null,
  firstAt: '2026-12-22T05:00:00.000Z',
  channel: 'whatsapp',
  isNew: true,
  answered: false,
  waitingFor: 'reply',
  firstReach: 'meta_ad',
  kind: null,
  record: null,
  told: 'no_record',
  paid: false,
  ...over,
});
const people = [
  row({}),
  row({ id: '9000000002', phone: '+919000000002', name: 'Ravi', channel: 'both', isNew: false, answered: true, waitingFor: null, firstReach: 'whatsapp', kind: 'job_seeker', record: { type: 'job_seeker', id: 'js1', code: 'JS-1' }, told: 'social_media', paid: true }),
  row({ id: 'call:abc', phone: null, channel: 'picked_up_only', firstReach: 'picked_up_call', answered: true, waitingFor: null }),
];

describe('Leads (the list behind a number)', () => {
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
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Leads');
    expect(screen.getByText('Leads: WhatsApp and call')).toBeInTheDocument();
  });

  it('says how each person first reached us, whether new, answered and paid; a record opens its page and an unread number has no link', async () => {
    mockApi({ 'GET /ceo/scoreboard/contacts': { from: '2026-12-01', to: '2026-12-23', count: 3, people } });
    signInAs('ceo');
    renderScreen(<CeoContacted />, { portal: 'ceo', path: '/ceo/contacted?from=2026-12-01&to=2026-12-23', route: '/ceo/contacted', now: NOW });
    const rows = await screen.findAllByTestId('contacted-row');
    expect(rows[0]).toHaveTextContent('Meta ad click on WhatsApp');
    expect(rows[0]).toHaveTextContent('No record yet');
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/ceo/caller?phone=%2B919000000001');
    expect(rows[1]).toHaveTextContent('Contacted us before');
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

  it('asks the server for a line of the Leads tile, names it in the heading, and says what each person waits for', async () => {
    const api = mockApi({ 'GET /ceo/scoreboard/contacts': { from: '2026-12-01', to: '2026-12-23', count: 3, people } });
    signInAs('ceo');
    renderScreen(<CeoContacted />, { portal: 'ceo', path: '/ceo/contacted?from=2026-12-01&to=2026-12-23&line=not_called_back', route: '/ceo/contacted', now: NOW });
    const rows = await screen.findAllByTestId('contacted-row');
    expect(api.calls('GET /ceo/scoreboard/contacts')[0].query.get('line')).toBe('not_called_back');
    expect(screen.getByText('Leads: Not called back')).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Waiting for' })).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent('A reply');
    expect(rows[1]).toHaveTextContent('Nothing');
  });

  it('Needs us now: the all-days list, oldest wait first, with what each person waits for and since when', async () => {
    const needs = [
      { id: '9000000001', phone: '+919000000001', name: 'Asha', since: '2026-12-14T04:30:00.000Z', waitingFor: 'both', kind: null, record: null },
      { id: '9000000002', phone: '+919000000002', name: null, since: '2026-12-22T05:00:00.000Z', waitingFor: 'call_back', kind: 'job_seeker', record: { type: 'job_seeker', id: 'js1', code: 'JS-1' } },
    ];
    const api = mockApi({ 'GET /ceo/scoreboard/contacts': { scope: 'needs', from: '2026-12-01', to: '2026-12-23', count: 2, people: needs } });
    signInAs('ceo');
    renderScreen(<CeoContacted />, { portal: 'ceo', path: '/ceo/contacted?from=2026-12-01&to=2026-12-23&needs=all', route: '/ceo/contacted', now: NOW });
    const rows = await screen.findAllByTestId('contacted-row');
    expect(api.calls('GET /ceo/scoreboard/contacts')[0].query.get('needs')).toBe('all');
    expect(screen.getByTestId('contacted-count')).toHaveAttribute('data-count', '2');
    expect(screen.getByTestId('contacted-count')).toHaveTextContent('2 people waiting on us · all days');
    expect(screen.getByText('Leads: Needs us now')).toBeInTheDocument();
    expect(rows[0]).toHaveTextContent('A reply and a call back');
    expect(rows[1]).toHaveTextContent('A call back');
    expect(within(rows[1]).getByRole('link')).toHaveAttribute('href', '/ceo/person/js1');
  });

  it('a section 1 number opens its own list: named by the tile line, one row each, a record opens its page', async () => {
    const records = [
      { id: 'js1', name: 'Ravi', phone: '+919000000001', at: '2026-12-22T05:00:00.000Z', what: 'consent', record: { type: 'job_seeker', id: 'js1', code: 'JS-1' } },
      { id: 'js2', name: null, phone: '+919000000002', at: '2026-12-22T06:00:00.000Z', what: 'consent', record: { type: 'job_seeker', id: 'js2', code: 'JS-2' } },
    ];
    const api = mockApi({ 'GET /ceo/scoreboard/contacts': { scope: 'records', box: 'job_seekers', from: '2026-12-01', to: '2026-12-23', count: 2, people: records } });
    signInAs('ceo');
    renderScreen(<CeoContacted />, { portal: 'ceo', path: '/ceo/contacted?from=2026-12-01&to=2026-12-23&box=job_seekers&line=consent', route: '/ceo/contacted', now: NOW });
    const rows = await screen.findAllByTestId('contacted-row');
    expect(rows).toHaveLength(2);
    expect(api.calls('GET /ceo/scoreboard/contacts')[0].query.get('box')).toBe('job_seekers');
    expect(api.calls('GET /ceo/scoreboard/contacts')[0].query.get('line')).toBe('consent');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Job seekers');
    // the heading's sub line and the table's caption for screen readers
    expect(screen.getAllByText('Job seekers · Consent link not done').length).toBeGreaterThan(0);
    expect(screen.getByTestId('contacted-count')).toHaveTextContent('2 in this list');
    expect(rows[0]).toHaveTextContent('JS-1');
    expect(within(rows[0]).getByRole('link')).toHaveAttribute('href', '/ceo/person/js1');
  });
});
