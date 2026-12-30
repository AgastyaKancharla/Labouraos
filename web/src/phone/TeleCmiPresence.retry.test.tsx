import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserPhone, type PhoneEngine } from './BrowserPhone';
import { BREAK_AGAIN_MS, PRESENCE_RETRY_MS, PRESENCE_WAIT_MS, TeleCmiPresence } from './TeleCmiPresence';
import { api, CALL_PLACED_EVENT } from '../lib/api/client';
import { I18nProvider } from '../i18n/I18nProvider';

vi.mock('../lib/api/client', async (orig) => {
  const real = await orig<typeof import('../lib/api/client')>();
  return { ...real, api: { ...real.api, get: vi.fn(), post: vi.fn() } };
});
vi.mock('../attendance/AttendanceProvider', () => ({ useAttendance: () => ({ status: his.status }) }));
const his = vi.hoisted(() => ({ status: 'available' }));
vi.mock('../lib/live/liveChannel', () => ({ useLiveEvent: () => undefined }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));

const post = api.post as ReturnType<typeof vi.fn>;
const handlers = new Map<string, (d: object) => void>();
const reject = vi.fn();
const engine = new Proxy({} as Record<string, unknown>, {
  get: (_, key) => {
    if (key === 'then') return undefined;
    if (key === 'reject') return reject;
    if (key === 'on') return (event: string, handler: (d: object) => void) => handlers.set(event, handler);
    return () => undefined;
  },
}) as unknown as PhoneEngine;
const fire = (event: string) => act(async () => handlers.get(event)?.({ code: 200 }));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const warning = () => screen.queryByText(/calls can’t reach you/i);

const makeEngine = async () => engine;
async function signedIn() {
  const page = () => (
    <I18nProvider>
      <BrowserPhone engineFactory={makeEngine}>
        <TeleCmiPresence />
      </BrowserPhone>
    </I18nProvider>
  );
  const { rerender } = render(page());
  await pass(0);
  await fire('login');
  return async (status: string) => {
    his.status = status;
    await act(async () => rerender(page()));
  };
}

describe('telling TeleCMI the agent is online', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    his.status = 'available';
    handlers.clear();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    (api.get as ReturnType<typeof vi.fn>).mockResolvedValue({ enabled: true, userId: 'u1', password: 'pw', sbc: 's' });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('owner, 30 Dec 2026: only Active rings; in any other status the phone refuses the call without a sound', async () => {
    post.mockResolvedValue({ ok: true });
    const become = await signedIn();
    for (const status of ['short_break', 'lunch', 'team_meeting', 'training', 'after_call_notes', 'start_of_day', 'idle']) {
      reject.mockClear();
      await become(status);
      await fire('inComingCall');
      expect(reject).toHaveBeenCalledTimes(1);
      expect(screen.queryByText('Someone is calling you')).toBeNull();
      await fire('ended');
    }
    reject.mockClear();
    await become('available');
    await fire('inComingCall');
    expect(reject).not.toHaveBeenCalled();
    expect(screen.getByText('Someone is calling you')).toBeTruthy();
    // She goes to lunch while it rings: the next agent gets it.
    await become('lunch');
    expect(reject).toHaveBeenCalledTimes(1);
    await fire('ended');
    expect(screen.queryByText('Someone is calling you')).toBeNull();
  });

  it('a call she places herself during after-call work still connects', async () => {
    post.mockResolvedValue({ ok: true });
    const become = await signedIn();
    await become('after_call_notes');
    reject.mockClear();
    await act(async () => void window.dispatchEvent(new CustomEvent(CALL_PLACED_EVENT)));
    await fire('inComingCall');
    expect(reject).not.toHaveBeenCalled();
  });

  it('after ok:false warns, tries again in 15 seconds, and clears the warning on ok:true', async () => {
    post.mockResolvedValue({ ok: false });
    await signedIn();
    expect(post).toHaveBeenCalledTimes(1);
    expect(warning()).toBeTruthy();
    expect(screen.queryByText('Phone ready')).toBeNull();
    await pass(PRESENCE_RETRY_MS - 1);
    expect(post).toHaveBeenCalledTimes(1);
    post.mockResolvedValue({ ok: true });
    await pass(1);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenLastCalledWith('/telephony/browser-phone/status', { status: 'online' });
    expect(warning()).toBeNull();
    expect(screen.getByText('Phone ready')).toBeTruthy();
    await pass(PRESENCE_RETRY_MS * 2);
    expect(post).toHaveBeenCalledTimes(2);
  });

  it('treats a failed request the same way, and the button tries at once', async () => {
    post.mockRejectedValue(new Error('offline'));
    await signedIn();
    expect(warning()).toBeTruthy();
    post.mockResolvedValue({ ok: true });
    await act(async () => screen.getByText('Try again now').click());
    expect(post).toHaveBeenCalledTimes(2);
    expect(warning()).toBeNull();
    await pass(PRESENCE_RETRY_MS * 2);
    expect(post).toHaveBeenCalledTimes(2);
  });

  const said = () => post.mock.calls.map((c) => (c[1] as { status: string }).status);

  it('a meeting picked seconds after Active waits for the first answer, so it is the last word; then it is said every minute (owner, 29 Dec)', async () => {
    let answer: (v: { ok: boolean }) => void = () => undefined;
    post.mockImplementationOnce(() => new Promise((done) => (answer = done))).mockResolvedValue({ ok: true });
    const become = await signedIn();
    await become('team_meeting');
    expect(said()).toEqual(['online']);
    await act(async () => answer({ ok: true }));
    expect(said()).toEqual(['online', 'break']);
    await pass(BREAK_AGAIN_MS);
    expect(said()).toEqual(['online', 'break', 'break']);
  });

  it('a report that is never answered holds the next one back 10 seconds at most', async () => {
    post.mockImplementationOnce(() => new Promise(() => undefined)).mockResolvedValue({ ok: true });
    const become = await signedIn();
    await become('team_meeting');
    await pass(PRESENCE_WAIT_MS);
    expect(said()).toEqual(['online', 'break']);
  });

  it('does not look ready once the browser phone has lost its sign-in', async () => {
    post.mockResolvedValue({ ok: true });
    await signedIn();
    await fire('disconnected');
    expect(screen.queryByText('Phone ready')).toBeNull();
    expect(warning()).toBeTruthy();
    expect(post).toHaveBeenLastCalledWith('/telephony/browser-phone/status', { status: 'offline' });
    await fire('login');
    expect(screen.getByText('Phone ready')).toBeTruthy();
    expect(warning()).toBeNull();
  });
});
