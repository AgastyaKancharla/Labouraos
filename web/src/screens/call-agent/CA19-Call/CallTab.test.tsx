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

const OPTIONS = {
  groups: ['closed'],
  outcomes: [{ code: 'question_answered', label: 'Question answered', group: 'closed', needs: 'none' }],
  reasons: [],
  noteMin: 3,
  noteMax: 200,
};

/** The log opens on Today; the fixtures are older, so the tests look at the whole fortnight. */
async function fortnight() {
  await userEvent.click(await screen.findByRole('button', { name: 'Last 14 days' }));
}
const rowOf = (text: string) => screen.getByText(text, { selector: 'a, strong' }).closest('[data-testid="call-row"]') as HTMLElement;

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
    await user.type(await screen.findByLabelText('Type a mobile number, name or ID'), '9876543210');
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
    await user.type(await screen.findByLabelText('Type a mobile number, name or ID'), '9000000001');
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
    await user.type(await screen.findByLabelText('Type a mobile number, name or ID'), '9876543210');
    await user.click(screen.getByRole('button', { name: 'Call' }));
    expect(await screen.findByText(/The phone is not ready yet/)).toBeInTheDocument();
    expect(api.calls('POST /call-tab/dial')).toHaveLength(0);
  });

  it('shows the name for a record and the number for anyone else, with what kind they are; never "New number"', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await fortnight();
    expect(await screen.findByRole('link', { name: 'Ramesh Gowda' })).toHaveAttribute('href', '/call-agent/people/JS-00198');
    expect(screen.getByText(/Talked 1m 35s/)).toBeInTheDocument();
    expect(screen.getByText('••••0878')).toBeInTheDocument();
    expect(screen.queryByText(/New number/)).toBeNull();
    expect(screen.getAllByText('Not registered')).toHaveLength(2);
    expect(screen.getByText('Job seeker · JS-00198')).toBeInTheDocument();
    expect(screen.getByText('Business · BZ-00012')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /^(Call|Call back|Call again)$/ }).length).toBeGreaterThanOrEqual(RECENT.length);
    expect(screen.getAllByRole('button', { name: 'Register' }).length).toBeGreaterThanOrEqual(1);
  });

  it('an answered call with no outcome has Add outcome; it opens the outcome form and flips to "Outcome added"', async () => {
    let saved = false;
    const api = mockApi({
      'GET /call-tab/recent': () => RECENT.map((r) => (r.id === 'c3' ? { ...r, durationSec: 1, outcomeDue: !saved, outcomeLabel: saved ? 'Question answered' : null } : r)),
      'GET /contact-outcomes/options': OPTIONS,
      'POST /calls/c3/outcome': () => {
        saved = true;
        return { callRecordId: 'c3' };
      },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await fortnight();
    await user.click(await screen.findByRole('button', { name: 'Add outcome' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: /Question answered/ }));
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(api.calls('POST /calls/c3/outcome')).toHaveLength(1));
    expect(await screen.findByText('✓ Outcome added: Question answered')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add outcome' })).toBeNull();
  });

  it('409 OUTCOME_REQUIRED on a call opens that call\'s outcome form at once', async () => {
    mockApi({
      'GET /call-tab/recent': RECENT,
      'GET /contact-outcomes/options': OPTIONS,
      'POST /calls': { status: 409, body: { statusCode: 409, message: 'Save the outcome first', details: { code: 'OUTCOME_REQUIRED', callRecordId: 'c3' } } },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await fortnight();
    await screen.findByText('Ramesh Gowda', { selector: 'a' });
    await user.click(within(rowOf('Ramesh Gowda')).getByRole('button', { name: 'Call' }));
    expect(await within(await screen.findByRole('dialog')).findByRole('radio', { name: /Question answered/ })).toBeInTheDocument();
  });

  /** One person (Kiran) who rang three times over two days. */
  const kiran = RECENT[4]!;
  const RINGS = [
    { ...kiran, id: 'm2', at: '2026-12-07T12:00:00.000Z', calledBackAt: null },
    { ...kiran, id: 'm3', at: '2026-12-07T11:00:00.000Z', calledBackAt: null },
    { ...kiran, id: 'm4', at: '2026-12-06T06:00:00.000Z', calledBackAt: null },
  ];
  const callBack = { ...RECENT[0]!, id: 'cb', subjectId: 'js9', name: 'Kiran', personCode: 'JS-00999', at: '2026-12-07T13:00:00.000Z', durationSec: 70, hasRecording: false, outcomeLabel: 'Question answered' };

  it('the red (n) beside the name counts missed calls since we last talked, and the dropdown lists every call', async () => {
    mockApi({ 'GET /call-tab/recent': [], 'GET /call-tab/missed-log': RINGS });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await fortnight();
    await screen.findByText('Kiran');
    expect(screen.getAllByTestId('call-row')).toHaveLength(1);
    expect(screen.getByTestId('missed-count')).toHaveTextContent('(3)');
    expect(screen.queryByText(/Rang \d/)).toBeNull();
    expect(screen.queryByTestId('call-group-list')).toBeNull();
    await user.click(screen.getByRole('button', { name: /3 calls/ }));
    const items = within(screen.getByTestId('call-group-list')).getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('7 Dec, 5:30 PM');
    expect(items[2]).toHaveTextContent('6 Dec, 11:30 AM');
    expect(within(items[0]!).getByText('Missed')).toBeInTheDocument();
  });

  it('a call back that connects clears the bracket and shows "Called back"; the history keeps every call', async () => {
    const returned = RINGS.map((r) => ({ ...r, calledBackAt: callBack.at }));
    mockApi({ 'GET /call-tab/recent': [callBack], 'GET /call-tab/missed-log': returned });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await fortnight();
    await screen.findByText('Kiran', { selector: 'a' });
    expect(screen.queryByTestId('missed-count')).toBeNull();
    expect(screen.getByText(/^Called back .* talked 1m 10s$/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /4 calls/ }));
    expect(within(screen.getByTestId('call-group-list')).getAllByRole('listitem')).toHaveLength(4);
  });

  it('a person called back leaves Missed and its count; "Show called back" reveals them greyed (owner, 28 Dec 2026)', async () => {
    const returned = RINGS.map((r) => ({ ...r, calledBackAt: callBack.at }));
    mockApi({ 'GET /call-tab/recent': [callBack], 'GET /call-tab/missed-log': returned });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await fortnight();
    await screen.findByText('Kiran', { selector: 'a' });
    await user.click(screen.getByRole('button', { name: 'Missed (0)' }));
    expect(screen.queryByTestId('call-row')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show called back (1)' }));
    const list = screen.getByTestId('returned-list');
    expect(list).toHaveClass('ct-list--returned');
    expect(within(list).getByText(/^Called back .* talked 1m 10s$/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Hide called back (1)' }));
    expect(screen.queryByTestId('call-row')).toBeNull();
    // The other tabs have no such toggle.
    await user.click(screen.getByRole('button', { name: 'All (1)' }));
    expect(screen.queryByRole('button', { name: /called back \(/ })).toBeNull();
    expect(screen.getAllByTestId('call-row')).toHaveLength(1);
  });

  it('a person who rings again after being called back comes back into Missed', async () => {
    const again = { ...kiran, id: 'm5', at: '2026-12-07T14:00:00.000Z', calledBackAt: null };
    const rings = [again, ...RINGS.map((r) => ({ ...r, calledBackAt: callBack.at }))];
    mockApi({ 'GET /call-tab/recent': [callBack], 'GET /call-tab/missed-log': rings });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await fortnight();
    await user.click(await screen.findByRole('button', { name: 'Missed (1)' }));
    expect(screen.getAllByTestId('call-row')).toHaveLength(1);
    expect(screen.getByTestId('missed-count')).toHaveTextContent('(1)');
    expect(screen.queryByRole('button', { name: /Show called back/ })).toBeNull();
  });

  it('Needs action keeps only people who are waiting, owe an outcome or did not pick up', async () => {
    const fine = { ...RECENT[0]!, id: 'ok', subjectId: 'js8', name: 'All Done', personCode: 'JS-00888', outcomeLabel: 'Question answered', outcomeDue: false };
    mockApi({ 'GET /call-tab/recent': [...RECENT, fine] });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await fortnight();
    await screen.findByText('All Done', { selector: 'a' });
    // Two missed callers not returned and one unanswered dialled call.
    await user.click(screen.getByRole('button', { name: 'Needs action · 3' }));
    expect(screen.getAllByTestId('call-row')).toHaveLength(3);
    expect(screen.queryByText('All Done', { selector: 'a' })).toBeNull();
    expect(screen.getAllByText('Not called back yet')).toHaveLength(2);
    expect(screen.getByText('Try again now')).toBeInTheDocument();
  });

  it('a recorded call has ▶ Play my call; pressing it asks the server for the recording (owner, 16 Dec 2026)', async () => {
    const api = mockApi({ 'GET /call-tab/recent': RECENT, 'GET /calls/c1/recording': { url: 'https://files.example/rec.mp3', expiresInSeconds: 300 } });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await fortnight();
    await screen.findByRole('link', { name: 'Ramesh Gowda' });
    // Only the one call with a recording has the button.
    expect(screen.getAllByTestId('call-recording')).toHaveLength(1);
    expect(api.calls('GET /calls/c1/recording')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: '▶ Play my call' }));
    await waitFor(() => expect(api.calls('GET /calls/c1/recording')).toHaveLength(1));
    expect(await screen.findByLabelText('My call recording')).toHaveAttribute('src', 'https://files.example/rec.mp3');
  });

  it('filters like a phone: All, Dialled, Received, Missed, each with its count; a missed call shows in red as Missed', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await fortnight();
    expect(await screen.findByRole('button', { name: 'All (5)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Dialled (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Received (1)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Missed (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Missed (2)' }));
    expect(screen.getAllByTestId('call-row')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: 'Ramesh Gowda' })).toBeNull();
    expect(screen.getAllByText(/^Missed · /).length).toBe(2);
    expect(screen.getAllByTestId('missed-count')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Received (1)' }));
    expect(screen.getAllByTestId('call-row')).toHaveLength(1);
    expect(screen.getByText('Sunita Rao')).toBeInTheDocument();
  });

  it('shows a date header for a call that was not today', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await fortnight();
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
    await fortnight();
    const row = (await screen.findByText('••••0878')).closest('[data-testid="call-row"]') as HTMLElement;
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
    await fortnight();
    await user.click(await screen.findByRole('button', { name: 'Missed (2)' }));
    const row = screen.getAllByTestId('call-row').find((r) => r.textContent?.includes('••••5511')) as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Call back' }));
    await waitFor(() => expect(api.calls('POST /call-tab/missed/m1/call')).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'All (5)' }));
    const known = screen.getByRole('link', { name: 'Ramesh Gowda' }).closest('[data-testid="call-row"]') as HTMLElement;
    await user.click(within(known).getByRole('button', { name: 'Call' }));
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
    await fortnight();
    const row = (await screen.findByText('••••0878')).closest('[data-testid="call-row"]') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: 'Register' }));
    await waitFor(() => expect(api.calls('POST /call-tab/recent/c2/prefill')).toHaveLength(1));
  });

  it('shows the live call controls instead of the dial pad while a call is on', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT, 'GET /call-tab/team': [] });
    signInAs('team_lead');
    ready({ state: { kind: 'live', muted: false, held: false, transfer: { stage: 'none', label: null, handOverWhenConnected: false } }, seconds: 12, actions: {} as PhoneApi['actions'] });
    renderScreen(<CallTab />, { portal: 'team-lead', path: '/team-lead/call' });
    expect(await screen.findByTestId('live-call')).toBeInTheDocument();
    expect(screen.queryByLabelText('Type a mobile number, name or ID')).toBeNull();
  });

  it('one line per number across days; its dropdown lists each call with ▶ (owner, 28 Dec 2026)', async () => {
    const same = { subjectType: null, subjectId: null, name: null, personCode: null, outcome: null, last4: null, phone: '98450 14412', canRedial: true, canRegister: true };
    const rows = [
      { id: 'g4', kind: 'received', code: 'CALL-4', direction: 'inbound', status: 'completed', answered: true, durationSec: 130, at: '2026-12-08T12:00:00.000Z', hasRecording: true, ...same },
      { id: 'g3', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-08T11:00:00.000Z', ...same },
      { id: 'other', kind: 'dialled', code: 'CALL-9', direction: 'outbound', status: 'completed', answered: true, durationSec: 20, at: '2026-12-08T10:30:00.000Z', subjectType: 'job_seeker', subjectId: 'js1', name: 'Ramesh Gowda', personCode: 'JS-00198', outcome: null, last4: null, canRedial: true, canRegister: false },
      { id: 'g2', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-08T10:00:00.000Z', ...same },
      { id: 'g1', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-08T09:00:00.000Z', ...same },
      // The same number on another day is the same line.
      { id: 'g0', kind: 'missed', code: null, direction: 'inbound', status: 'missed', answered: false, durationSec: null, at: '2026-12-07T09:00:00.000Z', ...same },
    ];
    mockApi({ 'GET /call-tab/recent': rows, 'GET /calls/g4/recording': { url: 'https://example.test/r.mp3' } });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await fortnight();
    await screen.findByText('Ramesh Gowda', { selector: 'a' });
    expect(screen.getAllByTestId('call-row')).toHaveLength(2);
    const row = rowOf('98450 14412');
    // We talked after the missed calls: no bracket.
    expect(within(row).queryByTestId('missed-count')).toBeNull();
    // Closed: no list yet.
    expect(screen.queryByTestId('call-group-list')).toBeNull();
    await user.click(within(row).getByRole('button', { name: /5 calls/ }));
    const list = await screen.findByTestId('call-group-list');
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    expect(within(list).getAllByText('Missed')).toHaveLength(4);
    expect(within(list).getByText('Talked 2m 10s')).toBeInTheDocument();
    expect(within(list).getByTestId('call-recording')).toBeInTheDocument();
    await user.click(within(row).getByRole('button', { name: /5 calls/ }));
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
    await fortnight();
    expect(await screen.findByRole('button', { name: 'Missed (512)' })).toBeInTheDocument();
    // dialled/received are below the cap of 80: no "+"
    expect(screen.getByRole('button', { name: 'Dialled (2)' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Missed (512)' }));
    expect(await screen.findByText('Caller 0')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Show more missed calls \(462 more people\)/ }));
    expect(await screen.findByText('Caller 99')).toBeInTheDocument();
    expect(api.calls('GET /call-tab/missed').map((c) => c.query.get('offset'))).toContain('50');
  }, 30_000);

  it('the Dialled chip says 80+ only when the 80-call cap is reached', async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({ ...RECENT[0]!, id: `d${i}`, subjectId: `js${i}`, at: new Date(Date.UTC(2026, 11, 7, 10, 0) - i * 60_000).toISOString() }));
    mockApi({ 'GET /call-tab/recent': many });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await fortnight();
    expect(await screen.findByRole('button', { name: 'Dialled (80+)' })).toBeInTheDocument();
  }, 30_000);
});
