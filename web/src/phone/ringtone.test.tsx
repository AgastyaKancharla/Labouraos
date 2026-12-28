import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserPhone, type PhoneEngine } from './BrowserPhone';
import { RINGING_PREFIX } from './incomingAlert';
import { resetRingtoneForTests, startRingtone, stopRingtone, unlockRingtone } from './ringtone';
import { api, CALL_PLACED_EVENT } from '../lib/api/client';
import { I18nProvider } from '../i18n/I18nProvider';

vi.mock('../lib/api/client', async (orig) => {
  const real = await orig<typeof import('../lib/api/client')>();
  return { ...real, api: { ...real.api, get: vi.fn() } };
});

class FakePhone implements PhoneEngine {
  handlers = new Map<string, (d: object) => void>();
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
  on(event: string, handler: (d: object) => void) {
    this.handlers.set(event, handler);
  }
  fire(event: string) {
    act(() => this.handlers.get(event)?.({ code: 200 }));
  }
}

interface Osc {
  frequency: { value: number };
  start: ReturnType<typeof vi.fn>;
  stop: ReturnType<typeof vi.fn>;
}
let oscillators: Osc[] = [];
let audioState = 'running';
let resume: () => Promise<void>;

class FakeAudio {
  currentTime = 0;
  destination = {};
  get state() {
    return audioState;
  }
  resume = () => resume();
  createOscillator() {
    const osc = { type: '', frequency: { value: 0 }, connect: vi.fn(), disconnect: vi.fn(), start: vi.fn(), stop: vi.fn() };
    oscillators.push(osc);
    return osc;
  }
  createGain() {
    return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn(), disconnect: vi.fn() };
  }
}

const popups: { title: string; close: ReturnType<typeof vi.fn>; onclick: (() => void) | null }[] = [];
class FakeNotification {
  static permission = 'granted';
  static requestPermission = vi.fn();
  close = vi.fn();
  onclick: (() => void) | null = null;
  title: string;
  constructor(title: string) {
    this.title = title;
    popups.push(this);
  }
}

/** A stopped oscillator has had stop() called with no time (at once), not only the scheduled end. */
const silenced = () => oscillators.every((o) => o.stop.mock.calls.some((c) => c.length === 0));

async function setup() {
  const phone = new FakePhone();
  (api.get as ReturnType<typeof vi.fn>).mockResolvedValue({ enabled: true, userId: 'u1', password: 'pw', sbc: 's' });
  const view = render(
    <I18nProvider>
      <BrowserPhone engineFactory={async () => phone} />
    </I18nProvider>,
  );
  await waitFor(() => expect(phone.login).toHaveBeenCalled());
  phone.fire('login');
  return { phone, view };
}

beforeEach(() => {
  oscillators = [];
  popups.length = 0;
  audioState = 'running';
  resume = async () => {
    audioState = 'running';
  };
  FakeNotification.permission = 'granted';
  vi.stubGlobal('AudioContext', FakeAudio);
  vi.stubGlobal('Notification', FakeNotification);
  document.title = 'Calls · Laboura';
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
  });
});
afterEach(() => {
  resetRingtoneForTests();
  vi.clearAllMocks();
});

describe('incoming calls ring', () => {
  it('rings, marks the tab and notifies; stops when answered', async () => {
    const { phone } = await setup();
    phone.fire('inComingCall');
    expect(oscillators.map((o) => o.frequency.value)).toEqual([440, 480]);
    expect(document.title).toBe(`${RINGING_PREFIX}Calls · Laboura`);
    expect(popups.map((p) => p.title)).toEqual(['Incoming call']);
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    popups[0].onclick?.();
    expect(focus).toHaveBeenCalled();
    focus.mockRestore();
    phone.fire('answered');
    expect(silenced()).toBe(true);
    expect(document.title).toBe('Calls · Laboura');
    expect(popups[0].close).toHaveBeenCalled();
  });

  it.each(['ended', 'hangup'])('stops when the call is over unanswered (%s)', async (event) => {
    const { phone } = await setup();
    phone.fire('inComingCall');
    phone.fire(event);
    expect(silenced()).toBe(true);
    expect(document.title).toBe('Calls · Laboura');
  });

  it('stops at once on Hang up (refuse), and when the page goes away', async () => {
    const { phone, view } = await setup();
    phone.fire('inComingCall');
    await userEvent.click(screen.getByRole('button', { name: 'Hang up' }));
    expect(phone.reject).toHaveBeenCalled();
    expect(silenced()).toBe(true);
    phone.fire('hangup');
    phone.fire('inComingCall');
    view.unmount();
    expect(silenced()).toBe(true);
    expect(document.title).toBe('Calls · Laboura');
  });

  it('does not ring for the call this agent placed', async () => {
    const { phone } = await setup();
    act(() => {
      window.dispatchEvent(new CustomEvent(CALL_PLACED_EVENT));
    });
    phone.fire('inComingCall');
    expect(phone.answer).toHaveBeenCalled();
    expect(oscillators).toHaveLength(0);
    expect(popups).toHaveLength(0);
    expect(document.title).toBe('Calls · Laboura');
  });

  it('never asks for notification permission', async () => {
    FakeNotification.permission = 'default';
    const { phone } = await setup();
    phone.fire('inComingCall');
    expect(popups).toHaveLength(0);
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
  });

  it('still shows the call, without throwing, when there is no AudioContext', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const { phone } = await setup();
    phone.fire('inComingCall');
    expect(screen.getByRole('button', { name: 'Answer' })).toBeTruthy();
    expect(() => unlockRingtone()).not.toThrow();
  });

  it('Test ring on the Phone ready bar plays one ring', async () => {
    await setup();
    await userEvent.click(screen.getByRole('button', { name: 'Test ring' }));
    expect(oscillators).toHaveLength(2);
  });
});

describe('ringtone', () => {
  afterEach(() => vi.useRealTimers());

  it('repeats every 6 seconds, is safe to start twice and to stop twice', () => {
    vi.useFakeTimers();
    startRingtone();
    startRingtone();
    expect(oscillators).toHaveLength(2);
    vi.advanceTimersByTime(6000);
    expect(oscillators).toHaveLength(4);
    stopRingtone();
    stopRingtone();
    vi.advanceTimersByTime(12_000);
    expect(oscillators).toHaveLength(4);
  });

  it('a locked context that unlocks after the call is over stays silent', async () => {
    audioState = 'suspended';
    let open: () => void = () => undefined;
    resume = () => new Promise<void>((done) => (open = done));
    startRingtone();
    stopRingtone();
    open();
    await Promise.resolve();
    expect(oscillators).toHaveLength(0);
  });

  it('a browser that refuses resume() does not throw', async () => {
    audioState = 'suspended';
    resume = () => Promise.reject(new Error('not allowed'));
    expect(() => startRingtone()).not.toThrow();
    await Promise.resolve();
    expect(oscillators).toHaveLength(0);
  });
});
