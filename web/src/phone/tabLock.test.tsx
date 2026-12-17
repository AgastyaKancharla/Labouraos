import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BrowserPhone, type PhoneEngine } from './BrowserPhone';
import { claimPhoneTab, onPhoneWanted, phoneLockName, type LockManagerLike } from './tabLock';
import { signInAs, signOutForTests } from '../test/utils';
import { I18nProvider } from '../i18n/I18nProvider';
import { api } from '../lib/api/client';
import { PortalContext } from '../portals/PortalContext';
import { portalByKey } from '../portals';

vi.mock('../lib/api/client', async (orig) => {
  const real = await orig<typeof import('../lib/api/client')>();
  return { ...real, api: { ...real.api, get: vi.fn() } };
});

/** A browser's lock manager for several tabs: one holder at a time, the others queue. */
function fakeLocks(): LockManagerLike {
  const locks = new Map<string, { held: boolean; queue: Array<() => void> }>();
  const of = (name: string) => {
    let lock = locks.get(name);
    if (!lock) locks.set(name, (lock = { held: false, queue: [] }));
    return lock;
  };
  const run = async (name: string, callback: (lock: unknown) => Promise<void>) => {
    const lock = of(name);
    lock.held = true;
    try {
      await callback({});
    } finally {
      lock.held = false;
      lock.queue.shift()?.();
    }
  };
  return {
    request(name: string, a: unknown, b?: unknown): Promise<unknown> {
      const lock = of(name);
      if (typeof a === 'function') {
        const callback = a as () => Promise<void>;
        if (!lock.held) return run(name, callback);
        return new Promise<void>((resolve) => lock.queue.push(() => resolve(run(name, callback))));
      }
      const callback = b as (lock: unknown) => Promise<void>;
      if (lock.held) return callback(null);
      return run(name, callback);
    },
  } as LockManagerLike;
}

afterEach(() => {
  Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined });
  vi.clearAllMocks();
});

describe('claimPhoneTab', () => {
  it('the first tab owns the phone, the second is told, and takes over when the first closes', async () => {
    const locks = fakeLocks();
    const first = { owner: vi.fn(), other: vi.fn() };
    const second = { owner: vi.fn(), other: vi.fn() };
    const releaseFirst = claimPhoneTab(first.owner, first.other, locks);
    await waitFor(() => expect(first.owner).toHaveBeenCalledTimes(1));
    const releaseSecond = claimPhoneTab(second.owner, second.other, locks);
    await waitFor(() => expect(second.other).toHaveBeenCalledTimes(1));
    expect(second.owner).not.toHaveBeenCalled();
    expect(first.other).not.toHaveBeenCalled();
    releaseFirst();
    await waitFor(() => expect(second.owner).toHaveBeenCalledTimes(1));
    releaseSecond();
  });

  it('a tab closed while it waits never takes the phone', async () => {
    const locks = fakeLocks();
    const first = { owner: vi.fn(), other: vi.fn() };
    const waiting = { owner: vi.fn(), other: vi.fn() };
    const releaseFirst = claimPhoneTab(first.owner, first.other, locks);
    await waitFor(() => expect(first.owner).toHaveBeenCalled());
    const releaseWaiting = claimPhoneTab(waiting.owner, waiting.other, locks);
    await waitFor(() => expect(waiting.other).toHaveBeenCalled());
    releaseWaiting();
    releaseFirst();
    await new Promise((r) => setTimeout(r, 20));
    expect(waiting.owner).not.toHaveBeenCalled();
  });

  it('a browser without locks owns the phone at once, and one that refuses the lock too', async () => {
    const owner = vi.fn();
    claimPhoneTab(owner, vi.fn(), undefined);
    expect(owner).toHaveBeenCalledTimes(1);
    const refused = vi.fn();
    claimPhoneTab(refused, vi.fn(), { request: () => Promise.reject(new Error('denied')) } as unknown as LockManagerLike);
    await waitFor(() => expect(refused).toHaveBeenCalledTimes(1));
  });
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
}

describe('the phone bar in a second tab', () => {
  it('says the console is open in another tab, does not log in, and logs in when that tab closes', async () => {
    const locks = fakeLocks();
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    (api.get as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) => {
      if (url === '/call-tab/recent') return [];
      return { enabled: true, userId: 'u1', password: 'pw', sbc: 'sbc.example' };
    });
    // The first tab holds the phone.
    const releaseFirst = claimPhoneTab(() => undefined, () => undefined, locks);
    await new Promise((r) => setTimeout(r, 10));

    const phone = new FakePhone();
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/call-agent']}>
          <PortalContext.Provider value={portalByKey('call-agent')}>
            <BrowserPhone engineFactory={async () => phone} />
          </PortalContext.Provider>
        </MemoryRouter>
      </I18nProvider>,
    );
    expect(await screen.findByText(/The console is open in another tab/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /try again/i })).toBeNull();
    expect(phone.login).not.toHaveBeenCalled();
    act(() => releaseFirst());
    await waitFor(() => expect(phone.login).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/The console is open in another tab/)).toBeNull();
  });

  it('"Use the phone here" takes the phone from the other tab', async () => {
    const locks = fakeLocks();
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    (api.get as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) => {
      if (url === '/call-tab/recent') return [];
      return { enabled: true, userId: 'u1', password: 'pw', sbc: 'sbc.example' };
    });
    // The first tab holds the phone and lets it go when asked.
    const releaseFirst = claimPhoneTab(() => undefined, () => undefined, locks);
    const stopFirst = onPhoneWanted(() => releaseFirst());
    await new Promise((r) => setTimeout(r, 10));

    const phone = new FakePhone();
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/call-agent']}>
          <PortalContext.Provider value={portalByKey('call-agent')}>
            <BrowserPhone engineFactory={async () => phone} />
          </PortalContext.Provider>
        </MemoryRouter>
      </I18nProvider>,
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Use the phone here' }));
    await waitFor(() => expect(phone.login).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/The console is open in another tab/)).toBeNull();
    stopFirst();
  });

  it('two different people signed in to two tabs each get their own phone', async () => {
    const locks = fakeLocks();
    Object.defineProperty(navigator, 'locks', { configurable: true, value: locks });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => [{ stop: vi.fn() }] }) },
    });
    (api.get as ReturnType<typeof vi.fn>).mockImplementation(async (url: string) => {
      if (url === '/call-tab/recent') return [];
      return { enabled: true, userId: 'u1', password: 'pw', sbc: 'sbc.example' };
    });
    // Another agent's tab holds their own phone.
    const releaseOther = claimPhoneTab(() => undefined, () => undefined, locks, phoneLockName('staff-someone-else'));
    await new Promise((r) => setTimeout(r, 10));
    signInAs('call_agent');

    const phone = new FakePhone();
    render(
      <I18nProvider>
        <MemoryRouter initialEntries={['/call-agent']}>
          <PortalContext.Provider value={portalByKey('call-agent')}>
            <BrowserPhone engineFactory={async () => phone} />
          </PortalContext.Provider>
        </MemoryRouter>
      </I18nProvider>,
    );
    await waitFor(() => expect(phone.login).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(/The console is open in another tab/)).toBeNull();
    releaseOther();
    signOutForTests();
  });
});
