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

/** Tap a line, as on a phone: its calls and what can be done open under it. */
async function tap(text: string) {
  await screen.findByText(text, { selector: '.ct-tap strong' });
  await userEvent.click(within(rowOf(text)).getByRole('button', { expanded: false }));
  return screen.findByTestId('call-details');
}
const rowOf = (text: string) => screen.getByText(text, { selector: '.ct-tap strong' }).closest('[data-testid="call-row"]') as HTMLElement;

function ready(extra: Partial<PhoneApi> = {}) {
  phoneNow.value = { state: { kind: 'ready' }, seconds: 0, callRecordId: null, keysSent: '', actions: {} as PhoneApi['actions'], ...extra };
}

describe('Call tab', () => {
  beforeEach(() => {
    ready();
    localStorage.clear();
    sessionStorage.clear();
  });

  it('the subtitle says where the parts are: side by side on a wide screen, one above the other on a phone', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    const wide = renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByText(/^Dial on the left\. Your calls are on the right\./)).toBeInTheDocument();
    wide.unmount();
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(max-width: 900px)', addEventListener: () => {}, removeEventListener: () => {} }));
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByText('Dial at the top. Your calls are below. A red name = missed, call them back.')).toBeInTheDocument();
    vi.unstubAllGlobals();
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

  it('a line has the call icon, the name or number, the time and small round buttons (owner, 28 Dec 2026)', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await screen.findByText('Ramesh Gowda', { selector: '.ct-tap strong' });
    const names = (text: string) => within(rowOf(text)).getAllByRole('button').slice(1).map((b) => b.getAttribute('aria-label'));
    expect(names('Ramesh Gowda')).toEqual(['Open profile', '▶ Play my call', 'WhatsApp', 'Call Ramesh Gowda']);
    expect(names('••••5511')).toEqual(['Register', 'WhatsApp', 'Call ••••5511']);
    expect(within(rowOf('Ramesh Gowda')).getByRole('img', { name: 'Dialled' })).toHaveClass('ct-dir--dialled');
    expect(within(rowOf('Sunita Rao')).getByRole('img', { name: 'Received' })).toHaveClass('ct-dir--received');
    expect(within(rowOf('••••5511')).getByRole('img', { name: 'Missed' })).toHaveClass('ct-dir--missed');
    expect(await tap('Ramesh Gowda')).toHaveTextContent('Dialled · 1m 35s');
  });

  it('WhatsApp opens their chat; with no chat the first message waits for a second press', async () => {
    const api = mockApi({ 'GET /call-tab/recent': RECENT, 'GET /contact-summary': { chat: null, calls: {}, missedCalls: {}, owner: null } });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await screen.findByText('Ramesh Gowda', { selector: '.ct-tap strong' });
    await userEvent.click(within(rowOf('Ramesh Gowda')).getByRole('button', { name: 'WhatsApp' }));
    expect(await screen.findByRole('button', { name: 'No chat yet: send the first WhatsApp message' })).toBeInTheDocument();
    expect(api.calls('POST /whatsapp/start')).toHaveLength(0);
    await userEvent.click(within(rowOf('••••5511')).getByRole('button', { name: 'WhatsApp' }));
    expect(await screen.findByText('No WhatsApp chat with this number yet.')).toBeInTheDocument();
  });

  it('an answered call with no outcome has Add outcome on its line; saving it takes the button away', async () => {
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
    await user.click(await screen.findByRole('button', { name: 'Add outcome' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: /Question answered/ }));
    await user.click(within(dialog).getByRole('button', { name: /Save/ }));
    await waitFor(() => expect(api.calls('POST /calls/c3/outcome')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Add outcome' })).toBeNull());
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
    await screen.findByText('Ramesh Gowda', { selector: '.ct-tap strong' });
    await user.click(within(rowOf('Ramesh Gowda')).getByRole('button', { name: /^Call / }));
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

  it('missed calls right after each other are one red line with (n)', async () => {
    mockApi({ 'GET /call-tab/recent': [], 'GET /call-tab/missed-log': RINGS });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    // Two on 7 Dec, one on 6 Dec.
    expect(await screen.findByText('Kiran (2)', { selector: '.ct-tap strong' })).toHaveClass('ct-missed');
    expect(screen.getByText('Kiran')).toBeInTheDocument();
    expect(within(await tap('Kiran (2)')).getAllByRole('listitem')).toHaveLength(2);
  });

  it('calling back, picked up or not, takes the red away; the calls stay in the list', async () => {
    const noAnswer = { ...callBack, answered: false, status: 'no_answer', durationSec: 0 };
    mockApi({ 'GET /call-tab/recent': [noAnswer], 'GET /call-tab/missed-log': RINGS });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByText('Kiran (2)', { selector: '.ct-tap strong' })).toBeInTheDocument();
    expect(screen.getAllByTestId('call-row')).toHaveLength(3);
    expect(document.querySelectorAll('strong.ct-missed')).toHaveLength(0);
  });

  it('a person who rings again after the call back is red again', async () => {
    const again = { ...kiran, id: 'm5', at: '2026-12-07T14:00:00.000Z', calledBackAt: null };
    mockApi({ 'GET /call-tab/recent': [callBack], 'GET /call-tab/missed-log': [again, ...RINGS] });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await screen.findByText('Kiran (2)', { selector: '.ct-tap strong' });
    expect(document.querySelectorAll('strong.ct-missed')).toHaveLength(1);
    expect(rowOf('Kiran (2)').querySelector('.ct-missed')).toBeNull();
  });

  it('a recorded call has ▶ Play my call; pressing it asks the server for the recording (owner, 16 Dec 2026)', async () => {
    const api = mockApi({ 'GET /call-tab/recent': RECENT, 'GET /calls/c1/recording': { url: 'https://files.example/rec.mp3', expiresInSeconds: 300 } });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await screen.findByText('Ramesh Gowda', { selector: '.ct-tap strong' });
    expect(screen.queryByTestId('call-recording')).toBeNull();
    expect(api.calls('GET /calls/c1/recording')).toHaveLength(0);
    await userEvent.click(screen.getByRole('button', { name: '▶ Play my call' }));
    await waitFor(() => expect(api.calls('GET /calls/c1/recording')).toHaveLength(1));
    expect(await screen.findByLabelText('My call recording')).toHaveAttribute('src', 'https://files.example/rec.mp3');
  });

  it('is one list, with one small tab beside it (owner, 28 and 29 Dec 2026)', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await screen.findByText('Ramesh Gowda', { selector: '.ct-tap strong' });
    expect(screen.getAllByTestId('call-row')).toHaveLength(5);
    expect(screen.getAllByRole('tab').map((x) => x.textContent)).toEqual(['Calls', 'Assigned calls (2)']);
  });

  it('Assigned calls: only the people handed to this agent who still wait, one line each with all their rings', async () => {
    const missed = RECENT[3]!;
    const ring = (id: string, phone: string, at: string, calledBackAt: string | null = null) => ({ ...missed, id, phone, last4: null, at, calledBackAt });
    const people = [ring('a1', '+919900010001', '2026-12-06T09:00:00.000Z'), ring('a2', '+919900010002', '2026-12-06T08:00:00.000Z'), ring('a3', '+919900010003', '2026-12-06T07:00:00.000Z')];
    const api = mockApi({
      // The second one was called back and did not pick up: off the list.
      'GET /call-tab/recent': [{ ...RECENT[1]!, id: 'd1', phone: '+919900010002', at: '2026-12-06T10:00:00.000Z' }],
      'GET /call-tab/missed': { rows: people, total: 3, hasMore: false },
      'GET /call-tab/missed-log': [...people, ring('a0', '+919900010001', '2026-12-05T09:00:00.000Z')],
      'POST /call-tab/missed/a1/call': { known: false, callRecordId: 'c8', callCode: 'CALL-8', prefill: 'ref' },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    await user.click(await screen.findByRole('tab', { name: 'Assigned calls (2)' }));
    expect(screen.getAllByTestId('call-row').map((r) => r.querySelector('strong')!.textContent)).toEqual(['+919900010001 (2)', '+919900010003']);
    await user.click(within(screen.getAllByTestId('call-row')[0]!).getByRole('button', { name: 'Call +919900010001' }));
    await waitFor(() => expect(api.calls('POST /call-tab/missed/a1/call')).toHaveLength(1));
  });

  it('Assigned calls says so when nobody is left, and counts people on pages not loaded yet', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT.filter((r) => r.kind !== 'missed'), 'GET /call-tab/missed': { rows: [], total: 0, hasMore: false } });
    signInAs('call_agent');
    const first = renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    await userEvent.click(await screen.findByRole('tab', { name: 'Assigned calls (0)' }));
    expect(screen.getByText('No assigned calls left to return.')).toBeInTheDocument();
    first.unmount();
    mockApi({ 'GET /call-tab/recent': [], 'GET /call-tab/missed': { rows: [RECENT[3]!], total: 60, hasMore: true } });
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByRole('tab', { name: 'Assigned calls (60)' })).toBeInTheDocument();
  });

  it('puts the calls under Today, Yesterday and the date', async () => {
    const at = (days: number) => new Date(Date.now() - days * 24 * 60 * 60_000).toISOString();
    mockApi({ 'GET /call-tab/recent': [{ ...RECENT[0]!, id: 't', at: at(0) }, { ...RECENT[0]!, id: 'y', at: at(1) }, RECENT[2]!] });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByText('Today')).toBeInTheDocument();
    expect(screen.getByText('Yesterday')).toBeInTheDocument();
    expect(screen.getByText('7 Dec')).toBeInTheDocument();
  });

  it('Call again on a new number asks the server to redial the row (the browser never holds the number)', async () => {
    const api = mockApi({
      'GET /call-tab/recent': RECENT,
      'POST /call-tab/recent/c2/redial': { known: false, callRecordId: 'c10', callCode: 'CALL-10', prefill: 'ref' },
    });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    const user = userEvent.setup();
    const row = (await screen.findByText('••••0878', { selector: '.ct-tap strong' })).closest('[data-testid="call-row"]') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: /^Call / }));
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
    await screen.findByText('••••5511', { selector: '.ct-tap strong' });
    const row = rowOf('••••5511');
    await user.click(within(row).getByRole('button', { name: /^Call / }));
    await waitFor(() => expect(api.calls('POST /call-tab/missed/m1/call')).toHaveLength(1));
    const known = screen.getByText('Ramesh Gowda', { selector: '.ct-tap strong' }).closest('[data-testid="call-row"]') as HTMLElement;
    await user.click(within(known).getByRole('button', { name: /^Call / }));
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
    await user.click(within((await screen.findByText('••••0878', { selector: '.ct-tap strong' })).closest('[data-testid="call-row"]') as HTMLElement).getByRole('button', { name: 'Register' }));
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

  it('23 Dec: "Show older calls" loads the next page', async () => {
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
    expect(await screen.findByText('Caller 0')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show older calls' }));
    expect(await screen.findByText('Caller 99')).toBeInTheDocument();
    expect(api.calls('GET /call-tab/missed').map((c) => c.query.get('offset'))).toContain('50');
  }, 30_000);
});
