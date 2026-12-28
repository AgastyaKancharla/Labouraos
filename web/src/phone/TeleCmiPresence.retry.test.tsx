import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrowserPhone, type PhoneEngine } from './BrowserPhone';
import { PRESENCE_RETRY_MS, TeleCmiPresence } from './TeleCmiPresence';
import { api } from '../lib/api/client';
import { I18nProvider } from '../i18n/I18nProvider';

vi.mock('../lib/api/client', async (orig) => {
  const real = await orig<typeof import('../lib/api/client')>();
  return { ...real, api: { ...real.api, get: vi.fn(), post: vi.fn() } };
});
vi.mock('../attendance/AttendanceProvider', () => ({ useAttendance: () => ({ status: 'available' }) }));
vi.mock('../lib/live/liveChannel', () => ({ useLiveEvent: () => undefined }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: vi.fn() }) }));

const post = api.post as ReturnType<typeof vi.fn>;
const handlers = new Map<string, (d: object) => void>();
const engine = new Proxy({} as Record<string, unknown>, {
  get: (_, key) => {
    if (key === 'then') return undefined;
    if (key === 'on') return (event: string, handler: (d: object) => void) => handlers.set(event, handler);
    return () => undefined;
  },
}) as unknown as PhoneEngine;
const fire = (event: string) => act(async () => handlers.get(event)?.({ code: 200 }));
const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const warning = () => screen.queryByText(/calls can’t reach you/i);

async function signedIn() {
  render(
    <I18nProvider>
      <BrowserPhone engineFactory={async () => engine}>
        <TeleCmiPresence />
      </BrowserPhone>
    </I18nProvider>,
  );
  await pass(0);
  await fire('login');
}

describe('telling TeleCMI the agent is online', () => {
  beforeEach(() => {
    vi.useFakeTimers();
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
