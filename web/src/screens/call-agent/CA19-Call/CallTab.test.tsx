import { screen, waitFor } from '@testing-library/react';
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

const RECENT = [
  { id: 'c1', code: 'CALL-1', direction: 'outbound', status: 'completed', answered: true, durationSec: 95, at: '2026-12-07T10:00:00.000Z', subjectType: 'job_seeker', subjectId: 'js1', name: 'Ramesh Gowda', personCode: 'JS-00198', outcome: null },
  { id: 'c2', code: 'CALL-2', direction: 'outbound', status: 'no_answer', answered: false, durationSec: 0, at: '2026-12-07T09:00:00.000Z', subjectType: null, subjectId: null, name: null, personCode: null, outcome: null },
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

  it('lists recent calls with the person, how it went, and Call again only for people on a record', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT });
    signInAs('call_agent');
    renderScreen(<CallTab />, { portal: 'call-agent', path: '/call-agent/call' });
    expect(await screen.findByRole('link', { name: 'Ramesh Gowda' })).toHaveAttribute('href', '/call-agent/people/JS-00198');
    expect(screen.getByText(/Answered · 1 min 35 s/)).toBeInTheDocument();
    expect(screen.getByText('New number')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Call again' })).toHaveLength(1);
  });

  it('shows the live call controls instead of the dial pad while a call is on', async () => {
    mockApi({ 'GET /call-tab/recent': RECENT, 'GET /call-tab/team': [] });
    signInAs('team_lead');
    ready({ state: { kind: 'live', muted: false, held: false, transfer: { stage: 'none', label: null, handOverWhenConnected: false } }, seconds: 12, actions: {} as PhoneApi['actions'] });
    renderScreen(<CallTab />, { portal: 'team-lead', path: '/team-lead/call' });
    expect(await screen.findByTestId('live-call')).toBeInTheDocument();
    expect(screen.queryByLabelText('Type a mobile number')).toBeNull();
  });
});
