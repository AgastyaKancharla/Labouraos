import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserPhone, type PhoneEngine } from './BrowserPhone';
import { LiveCallPanel } from './LiveCallPanel';
import { NO_TRANSFER, nextTransfer, transferTarget, isDtmfKey } from './phone';
import { api, CALL_PLACED_EVENT } from '../lib/api/client';
import { I18nProvider } from '../i18n/I18nProvider';

vi.mock('../lib/api/client', async (orig) => {
  const real = await orig<typeof import('../lib/api/client')>();
  return { ...real, api: { ...real.api, get: vi.fn(), post: vi.fn() } };
});

class FakePhone implements PhoneEngine {
  handlers = new Map<string, (d: { code?: number; state?: string }) => void>();
  login = vi.fn();
  logout = vi.fn();
  answer = vi.fn();
  reject = vi.fn();
  terminate = vi.fn();
  mute = vi.fn();
  unMute = vi.fn();
  hold = vi.fn();
  unHold = vi.fn();
  sendDtmf = vi.fn();
  transfer = vi.fn();
  merge = vi.fn();
  cancel = vi.fn();
  on(event: string, handler: (d: { code?: number; state?: string }) => void) {
    this.handlers.set(event, handler);
  }
  fire(event: string, state?: string) {
    act(() => this.handlers.get(event)?.({ code: 200, state }));
  }
}

const TEAM = [
  { id: 's1', name: 'Priya Team Lead', role: 'team_lead', extension: '102', free: true },
  { id: 's2', name: 'Ravi Manager', role: 'manager', extension: '103', free: false },
];

async function liveCall() {
  const phone = new FakePhone();
  (api.get as ReturnType<typeof vi.fn>).mockImplementation(async (path: string) => {
    if (path === '/telephony/browser-phone') return { enabled: true, userId: 'u1', password: 'pw', sbc: 'sbc.example' };
    if (path === '/call-tab/team') return TEAM;
    if (path === '/search') {
      return {
        query: 'ravi', kind: 'name', counts: { all: 2, job_seeker: 1, business: 1, referral: 0, vacancy: 0, placement: 0 },
        results: [
          { type: 'job_seeker', id: 'js-1', code: 'JS-00012', name: 'Ravi Kumar', maskedPhone: null, status: 'active', trade: 'Cook', locality: 'JP Nagar', openRef: 'JS-00012', extra: {} },
          { type: 'business', id: 'bz-1', code: 'BZ-00003', name: 'Ravi Hotel', maskedPhone: null, status: 'verified', trade: null, locality: 'BTM', openRef: 'BZ-00003', extra: {} },
        ],
      };
    }
    return [];
  });
  render(
    <I18nProvider>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <BrowserPhone engineFactory={async () => phone}>
          <LiveCallPanel />
        </BrowserPhone>
      </QueryClientProvider>
    </I18nProvider>,
  );
  await waitFor(() => expect(phone.login).toHaveBeenCalled());
  phone.fire('login');
  phone.fire('answered');
  await screen.findByTestId('live-call');
  return phone;
}

describe('phone rules', () => {
  it('reads the transfer event words', () => {
    expect(nextTransfer(NO_TRANSFER, 'init').stage).toBe('calling');
    expect(nextTransfer({ ...NO_TRANSFER, stage: 'calling' }, 'bridged').stage).toBe('talking');
    expect(nextTransfer({ ...NO_TRANSFER, stage: 'talking' }, 'ended').stage).toBe('none');
    expect(nextTransfer({ stage: 'merged', label: 'x', handOverWhenConnected: false }, 'ended').stage).toBe('merged');
    expect(nextTransfer(NO_TRANSFER, 'weird')).toEqual(NO_TRANSFER);
  });
  it('turns what is typed into a phone target', () => {
    expect(transferTarget('102')).toBeNull();
    expect(transferTarget('98765 43210')).toBe('919876543210');
    expect(transferTarget('+91 98765 43210')).toBe('919876543210');
    expect(transferTarget('12345')).toBeNull();
    expect(transferTarget('')).toBeNull();
    expect(transferTarget('5876543210')).toBeNull();
  });
  it('only phone pad keys are tones', () => {
    for (const k of ['0', '9', '*', '#']) expect(isDtmfKey(k)).toBe(true);
    for (const k of ['a', '12', '', ' ']) expect(isDtmfKey(k)).toBe(false);
  });
});

describe('the live call panel', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
  });
  afterEach(() => vi.clearAllMocks());

  it('mutes, holds and resumes through the phone', async () => {
    const phone = await liveCall();
    const user = userEvent.setup();
    const panel = within(screen.getByTestId('live-call'));
    await user.click(panel.getByRole('button', { name: 'Mute' }));
    expect(phone.mute).toHaveBeenCalledTimes(1);
    expect(screen.getAllByText('Muted').length).toBeGreaterThan(0);
    await user.click(panel.getByRole('button', { name: 'Unmute' }));
    expect(phone.unMute).toHaveBeenCalledTimes(1);
    await user.click(panel.getByRole('button', { name: 'Hold' }));
    expect(phone.hold).toHaveBeenCalledTimes(1);
    await user.click(panel.getByRole('button', { name: 'Resume' }));
    expect(phone.unHold).toHaveBeenCalledTimes(1);
  });

  it('sends keypad tones and shows what was pressed', async () => {
    const phone = await liveCall();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Keypad' }));
    await user.click(screen.getByRole('button', { name: 'key 4' }));
    await user.click(screen.getByRole('button', { name: 'key #' }));
    expect(phone.sendDtmf.mock.calls).toEqual([['4'], ['#']]);
    expect(screen.getByText('Sent: 4#')).toBeInTheDocument();
  });

  it('warm hand-over: calls the colleague, talks first, then joins all three', async () => {
    const phone = await liveCall();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Add person' }));
    await screen.findByText('Priya Team Lead', { exact: false });
    const warm = screen.getAllByRole('button', { name: 'Talk to them first' })[0];
    await user.click(warm);
    expect(phone.transfer).toHaveBeenCalledWith('102');
    expect(screen.getByText('Calling Priya Team Lead… the caller is on hold.')).toBeInTheDocument();
    phone.fire('transfer', 'bridged');
    expect(await screen.findByText('You are talking to Priya Team Lead. The caller is on hold.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Join all three' }));
    expect(phone.merge).toHaveBeenCalledTimes(1);
    expect(screen.getByText('All three of you are on the call (Priya Team Lead).')).toBeInTheDocument();
  });

  it('cold hand-over to a typed number: our side hangs up once they answer; a bad number is refused', async () => {
    const phone = await liveCall();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Transfer' }));
    const input = await screen.findByLabelText('Or type a mobile number');
    await user.type(input, '12345');
    await user.click(screen.getAllByRole('button', { name: 'Hand over now' }).at(-1)!);
    expect(screen.getByRole('alert')).toHaveTextContent('Type a 10-digit mobile number.');
    expect(phone.transfer).not.toHaveBeenCalled();
    await user.clear(input);
    await user.type(input, '98765 43210');
    await user.click(screen.getAllByRole('button', { name: 'Hand over now' }).at(-1)!);
    expect(phone.transfer).toHaveBeenCalledWith('919876543210');
    phone.fire('transfer', 'bridged');
    await waitFor(() => expect(phone.terminate).toHaveBeenCalledTimes(1));
  });

  it('can go back to the caller while calling the other person', async () => {
    const phone = await liveCall();
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Transfer' }));
    await screen.findByText('Ravi Manager', { exact: false });
    await user.click(screen.getAllByRole('button', { name: 'Hand over now' })[1]);
    await user.click(screen.getByRole('button', { name: 'Back to the caller' }));
    expect(phone.cancel).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/the caller is on hold/)).toBeNull();
  });

  it('ends the call and the panel goes away', async () => {
    const phone = await liveCall();
    const user = userEvent.setup();
    await user.click(screen.getAllByRole('button', { name: 'Hang up' }).at(-1)!);
    expect(phone.terminate).toHaveBeenCalledTimes(1);
    phone.fire('ended');
    await waitFor(() => expect(screen.queryByTestId('live-call')).toBeNull());
  });

  it('reminds the agent to say the recording notice on a call he placed, never on a caller dialling in', async () => {
    const mount = async (placedByAgent: boolean) => {
      const phone = new FakePhone();
      (api.get as ReturnType<typeof vi.fn>).mockImplementation(async (path: string) => (path === '/telephony/browser-phone' ? { enabled: true, userId: 'u1', password: 'pw', sbc: 'sbc.example' } : []));
      const view = render(
        <I18nProvider>
          <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
            <BrowserPhone engineFactory={async () => phone}>
              <LiveCallPanel />
            </BrowserPhone>
          </QueryClientProvider>
        </I18nProvider>,
      );
      await waitFor(() => expect(phone.login).toHaveBeenCalled());
      phone.fire('login');
      if (placedByAgent) act(() => { window.dispatchEvent(new Event(CALL_PLACED_EVENT)); });
      phone.fire('inComingCall');
      return { phone, view };
    };
    const out = await mount(true);
    expect(await screen.findByText('Say first: This call is recorded for quality and service.')).toBeInTheDocument();
    out.phone.fire('answered');
    await screen.findByTestId('live-call');
    expect(screen.getByText('Say first: This call is recorded for quality and service.')).toBeInTheDocument();
    out.view.unmount();
    const inbound = await mount(false);
    inbound.phone.fire('answered');
    await screen.findByTestId('live-call');
    expect(screen.queryByText(/Say first/)).toBeNull();
  });

  it('owner, 19 Dec 2026: adds a job seeker found by name; the caller waits on hold, then "Join all three"', async () => {
    const user = userEvent.setup();
    (api.post as ReturnType<typeof vi.fn>).mockResolvedValue({ dialTarget: '919876543210', label: 'Ravi Kumar · JS-00012', shownNumber: '98765 43210' });
    const phone = await liveCall();
    await user.click(screen.getByRole('button', { name: 'Transfer' }));
    await user.type(screen.getByRole('searchbox', { name: 'Add a job seeker or business' }), 'ravi');
    const results = await screen.findByTestId('add-to-call-results');
    expect(within(results).getByText('Ravi Hotel')).toBeInTheDocument();
    const row = within(results).getByText('Ravi Kumar').closest('li')!;
    await user.click(within(row as HTMLElement).getByRole('button', { name: 'Add to call' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/call-tab/add-to-call', { subjectType: 'job_seeker', subjectId: 'js-1' }));
    await waitFor(() => expect(phone.transfer).toHaveBeenCalledWith('919876543210'));
    phone.fire('transfer', 'init');
    phone.fire('transfer', 'bridged');
    await user.click(await screen.findByRole('button', { name: 'Join all three' }));
    expect(phone.merge).toHaveBeenCalled();
  });
});
