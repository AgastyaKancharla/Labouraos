import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { PhoneApi } from '../../../phone/PhoneProvider';
import CallTab from './index';

const phoneNow: { value: Partial<PhoneApi> } = { value: {} };
vi.mock('../../../phone/PhoneProvider', async (orig) => {
  const real = await orig<typeof import('../../../phone/PhoneProvider')>();
  return { ...real, usePhone: () => phoneNow.value as PhoneApi };
});

// Dates are fixed in the past, so every row that is not "today" gets its date header; c1 and c2 are on 7 Dec.
const RECENT = [
  { id: 'c1', kind: 'dialled', code: 'CALL-1', direction: 'outbound', status: 'completed', answered: true, durationSec: 95, at: '2026-12-07T10:00:00.000Z', subjectType: 'job_seeker', subjectId: 'js1', name: 'Ramesh Gowda', personCode: 'JS-00198', outcome: null, last4: null, canRedial: true, canRegister: false, hasRecording: true },
  { id: 'c2', kind: 'dialled', code: 'CALL-2', direction: 'outbound', status: 'no_answer', answered: false, durationSec: 0, at: '2026-12-07T09:00:00.000Z', subjectType: null, subjectId: null, name: null, personCode: null, outcome: null, last4: '0878', canRedial: true, canRegister: true },
  { id: 'c3', kind: 'received', code: 'CALL-3', direction: 'inbound', status: 'completed', answered: true, durationSec: 15, at: '2026-12-07T08:00:00.000Z', subjectType: 'business', subjectId: 'b1', name: 'Sunita Rao', personCode: 'BZ-00012', outcome: null, last4: null, canRedial: true, canRegister: false },
  { id: 'm1', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-06T07:00:00.000Z', subjectType: null, subjectId: null, name: null, personCode: null, outcome: null, last4: '5511', canRedial: true, canRegister: true },
  { id: 'm2', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-06T06:00:00.000Z', subjectType: 'job_seeker', subjectId: 'js9', name: 'Kiran', personCode: 'JS-00999', outcome: null, last4: null, canRedial: true, canRegister: false },
];

function ready(extra: Partial<PhoneApi> = {}) {
  phoneNow.value = { state: { kind: 'ready' }, seconds: 0, callRecordId: null, keysSent: '', actions: {} as PhoneApi['actions'], ...extra };
}

describe('Call tab', () => {
  beforeEach(() => {
    ready();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('dials a number that is on a record through the record (POST /calls)', async () => {
    const api = mockApi({
      'GET /call-tab/recent': RECENT,
      'POST /call-tab/dial': { known: true, subjectType: 'job_seeker', subjectId: 'js1', matches: 1 },
      'POST /calls': { callRecordId: 'c9' },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Type a mobile number'), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Call' }));
    await waitFor(() => expect(api.calls('POST /calls')).toHaveLength(1));
    expect(api.calls('POST /call-tab/dial')[0]!.body).toEqual({ phone: '9876543210' });
    expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' });
  });

  it('a number we do not have is called as a new number and the agent is asked to add the details after', async () => {
    mockApi({
      'GET /call-tab/recent': RECENT,
      'POST /call-tab/dial': { known: false, callRecordId: 'c8', callCode: 'CALL-8', prefill: 'ref' },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Type a mobile number'), '9000000001');
    await user.click(screen.getByRole('button', { name: 'Call' }));
    expect(await screen.findByText('A number we do not have yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add their details' })).toBeInTheDocument();
  });

  it('does not dial while the phone is not ready, and refuses a short number', async () => {
    const api = mockApi({ 'GET /call-tab/recent': RECENT, 'POST /call-tab/dial': { known: false, callRecordId: 'x', callCode: 'x', prefill: 'x' } });
    signInAs('call_agent');
    ready({ state: { kind: 'connecting' } });
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Type a mobile number'), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Call' }));
    expect(await screen.findByText(/The phone is not ready yet/)).toBeInTheDocument();
    expect(api.calls('POST /call-tab/dial')).toHaveLength(0);
  });

  it('lists recent calls with the person, how it went, the last 4 digits of a new number, and Call again on every row', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByRole('link', { name: 'Ramesh Gowda' })).toHaveAttribute('href', '/call-agent/people/JS-00198');
    expect(screen.getByText(/Answered · 1 min 35 s/)).toBeInTheDocument();
    expect(screen.getByText('New number ••••0878')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Call again' })).toHaveLength(RECENT.length);
    // Register only on a number we do not have.
    expect(screen.getAllByRole('button', { name: 'Register' }).length).toBeGreaterThanOrEqual(1);
  });

  it('an answered call with no outcome yet has Add outcome beside Call again, opening that call (owner, 21 Dec 2026)', async () => {
    const rows = RECENT.map((r) => (r.id === 'c3' ? { ...r, needsOutcome: true } : r));
    mockApi({ 'GET /call-tab/recent': rows });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await screen.findByRole('link', { name: 'Ramesh Gowda' });
    const links = screen.getAllByRole('link', { name: 'Add outcome' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/call-agent/calls/c3');
  });

  it('a recorded call has ▶ Play my call; pressing it asks the server for the recording (owner, 16 Dec 2026)', async () => {
    const api = mockApi({ 'GET /call-tab/recent': RECENT, 'GET /calls/c1/recording': { url: 'https://files.example/rec.mp3', expiresInSeconds: 300 } });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await screen.findByRole('link', { name: 'Ramesh Gowda' });
    // Only the one call with a recording has the button.
    expect(screen.getAllByTestId('call-recording')).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: '▶ Play my call' }));
    await waitFor(() => expect(api.calls('GET /calls/c1/recording')).toHaveLength(1));
    expect(await screen.findByLabelText('My call recording')).toHaveAttribute('src', 'https://files.example/rec.mp3');
  });

  it('filters like a phone: All, Dialled, Received, Missed, each with its count; a missed call shows in red as Missed', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    expect(await screen.findByRole('button', { name: 'All (5)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dialled (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Received (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Missed (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Missed (2)' }));
    expect(screen.getAllByTestId('call-row')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: 'Ramesh Gowda' })).toBeNull();
    expect(screen.getAllByText(/^Missed · /).length).toBe(2);
    await user.click(screen.getByRole('button', { name: 'Received (1)' }));
    expect(screen.getAllByTestId('call-row')).toHaveLength(1);
    expect(screen.getByText('Sunita Rao')).toBeInTheDocument();
  });

  it('shows a date header for a call that was not today', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByText('7 Dec')).toBeInTheDocument();
  });

  it('Call again on a new number asks the server to redial the row (the browser never holds the number)', async () => {
    const api = mockApi({
      'GET /call-tab/recent': RECENT,
      'POST /call-tab/recent/c2/redial': { known: false, callRecordId: 'c10', callCode: 'CALL-10', prefill: 'ref' },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    const row = (await screen.findByText('New number ••••0878')).closest('[data-testid="call-row"]') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Call again' }));
    await waitFor(() => expect(api.calls('POST /call-tab/recent/c2/redial')).toHaveLength(1));
    expect(JSON.stringify(api.calls('POST /call-tab/recent/c2/redial')[0]!.body)).not.toMatch(/\d{10}/);
    expect(await screen.findByText('A number we do not have yet')).toBeInTheDocument();
  });

  it('Call again on a missed call uses the missed-call route, and on a known person calls through the record', async () => {
    const api = mockApi({
      'GET /call-tab/recent': RECENT,
      'POST /call-tab/missed/m1/call': { known: false, callRecordId: 'c11', callCode: 'CALL-11', prefill: 'ref' },
      'POST /calls': { callRecordId: 'c12' },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Missed (2)' }));
    const row = screen.getAllByTestId('call-row').find((r) => r.textContent?.includes('••••5511')) as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Call again' }));
    await waitFor(() => expect(api.calls('POST /call-tab/missed/m1/call')).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'All (5)' }));
    const known = screen.getByRole('link', { name: 'Ramesh Gowda' }).closest('[data-testid="call-row"]') as HTMLElement;
    await user.click(within(known).getByRole('button', { name: 'Call again' }));
    await waitFor(() => expect(api.calls('POST /calls')).toHaveLength(1));
    expect(api.calls('POST /calls')[0]!.body).toEqual({ subjectType: 'job_seeker', subjectId: 'js1', purpose: 'general' });
  });

  it('Register on a new number gets a prefill from the server and opens the registration', async () => {
    const api = mockApi({
      'GET /call-tab/recent': RECENT,
      'POST /call-tab/recent/c2/prefill': { prefill: 'ref-token' },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    const row = (await screen.findByText('New number ••••0878')).closest('[data-testid="call-row"]') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Register' }));
    await waitFor(() => expect(api.calls('POST /call-tab/recent/c2/prefill')).toHaveLength(1));
  });

  it('shows the live call controls instead of the dial pad while a call is on', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT, 'GET /call-tab/team': [] });
    signInAs('team_lead');
    ready({ state: { kind: 'live', muted: false, held: false, transfer: { stage: 'none', label: null, handOverWhenConnected: false } }, seconds: 12, actions: {} as PhoneApi['actions'] });
    renderScreen(<CallTab />, { portal: 'team-lead', path: '/team-lead/call' });
    expect(await screen.findByTestId('live-call')).toBeInTheDocument();
    expect(screen.queryByLabelText('Type a mobile number')).toBeNull();
  });

  it('groups every call with the same person on the same day into one row with a count; pressing it lists each call with ▶ (owner, 20 Dec 2026)', async () => {
    const same = { subjectType: null, subjectId: null, name: null, personCode: null, outcome: null, last4: null, phone: '98450 14412', canRedial: true, canRegister: true };
    const rows = [
      { id: 'g4', kind: 'received', code: 'CALL-4', direction: 'inbound', status: 'completed', answered: true, durationSec: 130, at: '2026-12-08T12:00:00.000Z', hasRecording: true, ...same },
      { id: 'g3', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-08T11:00:00.000Z', ...same },
      { id: 'other', kind: 'dialled', code: 'CALL-9', direction: 'outbound', status: 'completed', answered: true, durationSec: 20, at: '2026-12-08T10:30:00.000Z', subjectType: 'job_seeker', subjectId: 'js1', name: 'Ramesh Gowda', personCode: 'JS-00198', outcome: null, last4: null, canRedial: true, canRegister: false },
      { id: 'g2', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-08T10:00:00.000Z', ...same },
      { id: 'g1', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-08T09:00:00.000Z', ...same },
      // The same number on another day is its own row.
      { id: 'g0', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-07T09:00:00.000Z', ...same },
    ];
    mockApi({ 'GET /call-tab/recent': rows, 'GET /calls/g4/recording': { url: 'https://example.test/r.mp3' } });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await screen.findByText('Ramesh Gowda');
    expect(screen.getAllByTestId('call-row')).toHaveLength(3);
    const row = screen.getAllByText('New number 98450 14412')[0]!.closest('[data-testid="call-row"]') as HTMLElement;
    expect(within(row).getByText('(4)')).toBeInTheDocument();
    expect(within(row).getByText(/3 missed/)).toBeInTheDocument();
    // Closed: no list and no player for the group yet.
    expect(screen.queryByTestId('call-group-list')).toBeNull();
    await user.click(within(row).getByRole('button', { name: 'Show all 4 calls' }));
    const list = await screen.findByTestId('call-group-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(4);
    expect(within(list).getAllByText('Missed')).toHaveLength(3);
    expect(within(list).getByText(/Answered · 2 min 10 s/)).toBeInTheDocument();
    expect(within(list).getByTestId('call-recording')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: 'Hide the 4 calls' }));
    expect(screen.queryByTestId('call-group-list')).toBeNull();
  });

  it('23 Dec: the Missed chip shows the TRUE number of people and "Show more" loads the next page', async () => {
    const mk = (from: number, n: number) =>
      Array.from({ length: n }, (_, i) => ({ id: `mm${from + i}`, kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: new Date(Date.UTC(2026, 11, 6, 5, 0) - (from + i) * 60_000).toISOString(), subjectType: null, subjectId: null, name: `Caller ${from + i}`, personCode: null, outcome: null, last4: String(1000 + from + i), phone: `+9199000${String(10000 + from + i)}`, canRedial: true, canRegister: true }));
    const api = mockApi({
      'GET /call-tab/recent': RECENT.filter((r) => r.kind !== 'missed'),
      'GET /call-tab/missed': ({ url }: { url: URL }) => {
        const offset = Number(url.searchParams.get('offset'));
        return { rows: mk(offset, offset === 0 ? 50 : 50), total: 512, hasMore: offset + 50 < 512 };
      },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    expect(await screen.findByRole('button', { name: 'Missed (512)' })).toBeInTheDocument();
    // dialled/received are below the cap of 80: no "+"
    expect(screen.getByRole('button', { name: 'Dialled (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Missed (512)' }));
    expect(await screen.findByText('Caller 0')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Show more missed calls \(462 more people\)/ }));
    expect(await screen.findByText('Caller 99')).toBeInTheDocument();
    expect(api.calls('GET /call-tab/missed').map((c) => c.query.get('offset'))).toContain('50');
  });

  it('the Dialled chip says 80+ only when the 80-call cap is reached', async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ ...RECENT[0]!, id: `d${i}`, subjectId: `js${i}`, at: new Date(Date.UTC(2026, 11, 7, 10, 0) - i * 60_000).toISOString() }));
    mockApi({ 'GET /call-tab/recent': many });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByRole('button', { name: 'Dialled (80+)' })).toBeInTheDocument();
  });
});
