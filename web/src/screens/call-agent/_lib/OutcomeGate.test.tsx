import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import type { PhoneApi } from '../../../phone/PhoneProvider';
import { followCallResult } from '../../../phone/callResult';
import { outcomeGateStore } from '../../../phone/outcomeOwed';
import { EndedCallNotice } from '../../../phone/QuickActions';
import { outcomeOptionsFixture } from '../../shared/ContactOutcome/fixtures';
import { NOW } from './fixtures';
import { callQuestions, cooks } from '../../shared/matchmaker-desk/fixtures';

const phoneNow: { value: Partial<PhoneApi> } = { value: {} };
vi.mock('../../../phone/PhoneProvider', async (orig) => {
  const real = await orig<typeof import('../../../phone/PhoneProvider')>();
  return { ...real, usePhone: () => phoneNow.value as PhoneApi };
});

const pendingCall = {
  callRecordId: 'c1',
  code: 'CR-00001',
  endedAt: '2026-11-11T05:58:00Z',
  hasRecord: true,
  name: 'Ravi Kumar',
  subjectType: 'job_seeker',
  subjectCode: 'JS-00198',
  channel: 'call',
};
const opts = { portal: 'call-agent' as const, path: '/call-agent/home', route: '/call-agent/home', now: NOW };

let owed: typeof pendingCall | null;
function routes(extra: Record<string, unknown> = {}, gate = true) {
  return mockApi({
    'GET /contact-outcomes/pending': () => ({ pending: owed, gate }),
    'GET /contact-outcomes/options': outcomeOptionsFixture,
    'POST /calls/c1/outcome': () => {
      owed = null;
      return { callRecordId: 'c1' };
    },
    ...extra,
  } as never);
}

beforeEach(() => {
  owed = pendingCall;
  outcomeGateStore.reset();
  phoneNow.value = { state: { kind: 'ready' }, seconds: 0, callRecordId: null, keysSent: '', callContext: null, endedCall: null, actions: {} as PhoneApi['actions'] };
});
afterEach(() => outcomeGateStore.reset());

describe('Outcome gate (owner, 21 Dec 2026)', () => {
  it('opens by itself when a call has no outcome, names the person, and has no close button', async () => {
    routes();
    signInAs('call_agent');
    renderScreen(<p>Some page</p>, opts);
    const dialog = await screen.findByRole('dialog', { name: /Ravi Kumar/ });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByText('Save what happened on your call with Ravi Kumar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /close|dismiss/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /call next/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Book interview')).not.toBeInTheDocument();
  });

  it('Esc and a click outside do nothing; the page behind is inert', async () => {
    routes();
    signInAs('call_agent');
    renderScreen(<p>Some page</p>, opts);
    await screen.findByTestId('outcome-gate');
    await userEvent.keyboard('{Escape}');
    await userEvent.click(screen.getByTestId('outcome-gate'));
    expect(screen.getByTestId('outcome-gate')).toBeInTheDocument();
    const behind = document.querySelector('.lb-console__body');
    expect(behind).toHaveAttribute('inert');
  });

  it('is not shown during a live call', async () => {
    phoneNow.value = { ...phoneNow.value, state: { kind: 'live', muted: false, held: false, transfer: { kind: 'none' } } as never };
    const api = routes();
    signInAs('call_agent');
    renderScreen(<p>Some page</p>, opts);
    await waitFor(() => expect(api.calls('GET /contact-outcomes/pending').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('outcome-gate')).not.toBeInTheDocument();
  });

  it('is not shown on the call page of that same call (its own outcome form is there)', async () => {
    const api = routes();
    signInAs('call_agent');
    renderScreen(<p>Call page</p>, { ...opts, path: '/call-agent/calls/c1', route: '/call-agent/calls/:id' });
    await waitFor(() => expect(api.calls('GET /contact-outcomes/pending').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('outcome-gate')).not.toBeInTheDocument();
  });

  it('is not mounted for the team lead portal (no request at all)', async () => {
    const api = routes();
    signInAs('team_lead');
    renderScreen(<p>Some page</p>, { portal: 'team-lead', path: '/team-lead', route: '/team-lead', now: NOW });
    await screen.findByText('Some page');
    expect(screen.queryByTestId('outcome-gate')).not.toBeInTheDocument();
    expect(api.calls('GET /contact-outcomes/pending')).toHaveLength(0);
  });

  it('switch off (gate:false) shows nothing even with an outcome owed', async () => {
    const api = routes({}, false);
    signInAs('call_agent');
    renderScreen(<p>Some page</p>, opts);
    await waitFor(() => expect(api.calls('GET /contact-outcomes/pending').length).toBeGreaterThan(0));
    expect(screen.queryByTestId('outcome-gate')).not.toBeInTheDocument();
    expect(outcomeGateStore.get().owed).toBe(false);
  });

  it('after Save it closes, the agent stays on the page, and nothing dials', async () => {
    const api = routes({ 'POST /calls': { callRecordId: 'c9' }, 'POST /call-work/call-next': { placed: false } });
    signInAs('call_agent');
    renderScreen(<p>Some page</p>, opts);
    await userEvent.click(await screen.findByLabelText('Question answered'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls('POST /calls/c1/outcome')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByTestId('outcome-gate')).not.toBeInTheDocument());
    expect(screen.getByText('Some page')).toBeInTheDocument();
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
    expect(api.calls('POST /calls')).toHaveLength(0);
    expect(api.calls('POST /call-work/call-next')).toHaveLength(0);
  });

  it('"Now call" appears only when the agent had tried to call someone, and dials only on a press', async () => {
    const api = routes({
      'POST /calls': { callRecordId: 'c9' },
      'GET /call-work/people/js2': { type: 'job_seeker', id: 'js2', code: 'JS-00200', name: 'Sunita Devi', history: [], onList: null, canCallNow: true, attendanceAvailable: true },
    });
    signInAs('call_agent');
    outcomeGateStore.rememberIntent({ subjectType: 'job_seeker', subjectId: 'js2', purpose: 'general' });
    renderScreen(<p>Some page</p>, opts);
    await userEvent.click(await screen.findByLabelText('Question answered'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    const now = await screen.findByRole('button', { name: 'Now call Sunita Devi' });
    expect(api.calls('POST /calls')).toHaveLength(0);
    await userEvent.click(now);
    await waitFor(() => expect(api.calls('POST /calls')).toHaveLength(1));
    expect(api.calls('POST /calls')[0]!.body).toMatchObject({ subjectType: 'job_seeker', subjectId: 'js2', purpose: 'general' });
  });

  it('while an outcome is owed the phone bar has no Dismiss; with none owed it does', async () => {
    routes();
    signInAs('call_agent');
    const ended = { callRecordId: 'c1', endedAt: Date.now(), seconds: 60 } as never;
    const first = renderScreen(<EndedCallNotice ended={ended} time="1:00" onDismiss={() => undefined} />, { now: NOW });
    expect(screen.getByRole('button', { name: /dismiss/i })).toBeInTheDocument();
    first.unmount();
    outcomeGateStore.setActive(true);
    outcomeGateStore.setOwed(true);
    renderScreen(<EndedCallNotice ended={ended} time="1:00" onDismiss={() => undefined} />, { now: NOW });
    expect(screen.queryByRole('button', { name: /dismiss/i })).not.toBeInTheDocument();
  });
});

describe('Outcome gate for a match call (owner, 28 Dec 2026)', () => {
  it('asks the same job questions as the call page, and saves them once', async () => {
    const api = routes({
      'GET /call-work/calls/c1': { id: 'c1', subjectType: 'job_seeker', subjectId: 'js79', direction: 'outbound', purpose: 'match_call', relatedType: 'vacancy-match', final: true, agentOutcome: null },
      'GET /matchmaking/call-questions/c1': callQuestions,
      'GET /matches/desk/by-work/cook/people': cooks,
      'POST /matchmaking/seeker-answers': () => {
        owed = null;
        return { ok: true };
      },
    });
    signInAs('call_agent');
    renderScreen(<p>Some page</p>, opts);
    const cart = await screen.findByRole('group', { name: 'The Food Cart · Cook' });
    await userEvent.click(within(cart).getByLabelText('Yes'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByTestId('outcome-gate')).not.toBeInTheDocument());
    expect(api.calls('POST /matchmaking/seeker-answers')).toHaveLength(1);
    expect(api.calls('POST /calls/c1/outcome')).toHaveLength(0);
  });
});

describe('The box opens where the agent is (owner, 28 Dec 2026)', () => {
  const answered = { id: 'c1', subjectType: 'job_seeker', subjectId: 'js1', direction: 'outbound', purpose: 'general', relatedType: null, final: true, answered: true, agentOutcome: null };
  const endedPhone = () => {
    phoneNow.value = { ...phoneNow.value, endedCall: { callRecordId: 'c1', direction: 'outbound', subject: null, endedAt: Date.now(), seconds: 30, callbackTaskId: null }, actions: { dismissEnded: vi.fn() } as unknown as PhoneApi['actions'] };
  };

  it('switch off: an answered call still opens the box on the page, and it can be closed', async () => {
    endedPhone();
    routes({ 'GET /call-work/calls/c1': answered }, false);
    signInAs('call_agent');
    followCallResult('c1');
    renderScreen(<p>Some page</p>, opts);
    expect(await screen.findByTestId('outcome-gate')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByTestId('outcome-gate')).not.toBeInTheDocument();
    expect(screen.getByText('Some page')).toBeInTheDocument();
  });

  it('asked for from the phone bar or a 409: the box opens, saves and stays on the page', async () => {
    const api = routes({ 'GET /call-work/calls/c1': answered }, false);
    signInAs('call_agent');
    renderScreen(<p>Some page</p>, opts);
    act(() => outcomeGateStore.openBox('c1'));
    await userEvent.click(await screen.findByLabelText('Question answered'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByTestId('outcome-gate')).not.toBeInTheDocument());
    expect(api.calls('POST /calls/c1/outcome')).toHaveLength(1);
    expect(screen.queryByTestId('navigated-away')).not.toBeInTheDocument();
  });
});
