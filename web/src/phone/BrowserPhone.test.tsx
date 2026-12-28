import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserPhone, type PhoneEngine } from './BrowserPhone';
import { AUTO_ANSWER_WINDOW_MS, clockText, shouldAutoAnswer } from './phone';
import { api, CALL_PLACED_EVENT } from '../lib/api/client';
import { I18nProvider } from '../i18n/I18nProvider';

vi.mock('../lib/api/client', async (orig) => {
  const real = await orig<typeof import('../lib/api/client')>();
  return { ...real, api: { ...real.api, get: vi.fn() } };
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

function setup(login: object | Error = { enabled: true, userId: 'u1', password: 'pw', sbc: 'sbc.example' }) {
  const phone = new FakePhone();
  (api.get as ReturnType<typeof vi.fn>).mockImplementation(async () => {
    if (login instanceof Error) throw login;
    return login;
  });
  render(
    <I18nProvider>
      <BrowserPhone engineFactory={async () => phone} />
    </I18nProvider>,
  );
  return phone;
}

describe('the browser phone', () => {
  beforeEach(() => {
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
  });
  afterEach(() => vi.clearAllMocks());

  it('shows nothing when this person takes calls on a mobile (not enabled)', async () => {
    setup({ enabled: false });
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/telephony/browser-phone'));
    expect(screen.queryByTestId('browser-phone')).toBeNull();
  });

  it('asks for the microphone, signs in with the person’s own login and shows Phone ready', async () => {
    const phone = setup();
    await waitFor(() => expect(phone.login).toHaveBeenCalledWith('u1', 'pw', 'sbc.example'));
    expect(navigator.mediaDevices.getUserMedia).toHaveBeenCalledWith({ audio: true });
    phone.fire('login');
    expect(await screen.findByText('Phone ready')).toBeTruthy();
  });

  it('answers by itself when the Call button was just pressed; the bar is one slim line with Hang up (owner, 18 Dec 2026)', async () => {
    const phone = setup();
    await waitFor(() => expect(phone.login).toHaveBeenCalled());
    phone.fire('login');
    act(() => {
      window.dispatchEvent(new CustomEvent(CALL_PLACED_EVENT));
    });
    phone.fire('inComingCall');
    expect(phone.answer).toHaveBeenCalledTimes(1);
    phone.fire('answered');
    await screen.findByRole('button', { name: 'Hang up' });
    // Mute and the call's other buttons are on the Call page, not on the bar.
    expect(screen.queryByRole('button', { name: 'Mute' })).toBeNull();
    expect(screen.queryByTestId('quick-actions')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Hang up' }));
    expect(phone.terminate).toHaveBeenCalled();
    phone.fire('ended');
    expect(await screen.findByText('Phone ready')).toBeTruthy();
  });

  it('does NOT answer a call from outside by itself: the person presses Answer', async () => {
    const phone = setup();
    await waitFor(() => expect(phone.login).toHaveBeenCalled());
    phone.fire('login');
    phone.fire('inComingCall');
    expect(phone.answer).not.toHaveBeenCalled();
    expect(await screen.findByText('Someone is calling you')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Answer' }));
    expect(phone.answer).toHaveBeenCalledTimes(1);
  });

  it('says what to do when the microphone is refused, and when the person has no phone login', async () => {
    (navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('denied'));
    const phone = setup();
    expect(await screen.findByText(/allow the microphone/i)).toBeTruthy();
    expect(phone.login).not.toHaveBeenCalled();
  });

  it('shows a short note when the server has no phone login for this person', async () => {
    setup(new Error('no calling phone'));
    expect(await screen.findByText(/not set up for you yet/i)).toBeTruthy();
  });

  it('signs out of the phone when the page closes', async () => {
    const phone = new FakePhone();
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValue({ enabled: true, userId: 'u1', password: 'pw', sbc: 's' });
    const view = render(
      <I18nProvider>
        <BrowserPhone engineFactory={async () => phone} />
      </I18nProvider>,
    );
    await waitFor(() => expect(phone.login).toHaveBeenCalled());
    view.unmount();
    expect(phone.logout).toHaveBeenCalled();
  });
});

describe('the call card (owner, 28 Dec 2026)', () => {
  beforeEach(() => {
    sessionStorage.clear();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
  });
  afterEach(() => vi.clearAllMocks());

  it('can be made a pill and opened again, and a new ring opens it by itself', async () => {
    const phone = setup();
    await waitFor(() => expect(phone.login).toHaveBeenCalled());
    phone.fire('login');
    phone.fire('inComingCall');
    await userEvent.click(await screen.findByRole('button', { name: 'Make small' }));
    expect(screen.getByTestId('browser-phone').className).toContain('lb-phone--pill');
    expect(screen.queryByRole('button', { name: 'Answer' })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Open the call card' }));
    expect(screen.getByRole('button', { name: 'Answer' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Make small' }));
    phone.fire('ended');
    phone.fire('inComingCall');
    expect(await screen.findByRole('button', { name: 'Answer' })).toBeTruthy();
  });
});

describe('phone rules', () => {
  it('18 Dec 2026: the bar can be moved anywhere (arrow keys on the grip here) and the spot is remembered', async () => {
    const phone = setup();
    await waitFor(() => expect(phone.login).toHaveBeenCalled());
    phone.fire('login');
    await screen.findByText('Phone ready');
    const bar = screen.getByTestId('browser-phone');
    expect(bar.style.top).toBe('');
    const grip = screen.getByRole('button', { name: 'Drag to move' });
    grip.focus();
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    expect(bar.style.top).not.toBe('');
    expect(bar.style.bottom).toBe('auto');
    expect(JSON.parse(sessionStorage.getItem('lb-phone-position') ?? 'null')).toMatchObject({ x: expect.any(Number), y: expect.any(Number) });
  });

  it('auto-answer only within a minute of pressing Call', () => {
    expect(shouldAutoAnswer(null, 1000)).toBe(false);
    expect(shouldAutoAnswer(1000, 1000 + AUTO_ANSWER_WINDOW_MS)).toBe(true);
    expect(shouldAutoAnswer(1000, 1001 + AUTO_ANSWER_WINDOW_MS)).toBe(false);
  });
  it('clock text', () => {
    expect(clockText(0)).toBe('0:00');
    expect(clockText(75)).toBe('1:15');
  });
});
