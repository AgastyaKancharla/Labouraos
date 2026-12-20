import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useEffect } from 'react';
import { apiError, mockApi, renderScreen, signInAs } from '../test/utils';
import { resetAudioForTests } from './sound';

// The live channel is replaced by a tiny bus the tests push events into.
const bus = vi.hoisted(() => ({ handlers: new Map<string, Set<(data: unknown) => void>>() }));
vi.mock('../lib/live/liveChannel', async () => {
  const react = await import('react');
  return {
    liveChannel: { subscribe: () => () => undefined },
    useLiveEvent: (type: string, handler: (data: unknown) => void) => {
      const ref = react.useRef(handler);
      ref.current = handler;
      react.useEffect(() => {
        const wrapper = (data: unknown) => ref.current(data);
        if (!bus.handlers.has(type)) bus.handlers.set(type, new Set());
        bus.handlers.get(type)!.add(wrapper);
        return () => void bus.handlers.get(type)!.delete(wrapper);
      }, [type]);
    },
  };
});
function emit(type: string, data: Record<string, unknown>) {
  act(() => {
    for (const h of [...(bus.handlers.get(type) ?? [])]) h(data);
  });
}

const bell = { openCount: 0, unseenCount: 0, latest: [], doneToday: [], asOf: '2026-12-18T06:00:00.000Z' };
const message = { conversationId: 'c1', displayName: 'Asha', preview: 'Hello, I need a job', at: '2026-12-18T06:00:00.000Z', unreadCount: 1 };

let oscillators = 0;
class FakeAudioContext {
  state = 'running';
  currentTime = 0;
  destination = {};
  resume = vi.fn(async () => undefined);
  createOscillator() {
    oscillators += 1;
    return { type: 'sine', frequency: { value: 0 }, connect: vi.fn(), start: vi.fn(), stop: vi.fn() };
  }
  createGain() {
    return { gain: { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() }, connect: vi.fn() };
  }
}

const popups: FakeNotification[] = [];
class FakeNotification {
  static permission: NotificationPermission = 'granted';
  static requestPermission = vi.fn(async () => {
    FakeNotification.permission = 'granted';
    return 'granted' as NotificationPermission;
  });
  onclick: (() => void) | null = null;
  close = vi.fn();
  constructor(
    public title: string,
    public options: NotificationOptions,
  ) {
    popups.push(this);
  }
}

function Probe() {
  const { pathname, search } = useLocation();
  useEffect(() => undefined);
  return <p data-testid="where">{pathname + search}</p>;
}

let now = 1_000_000;
function setVisible(visible: boolean) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (visible ? 'visible' : 'hidden') });
}

function baseRoutes(extra: Record<string, unknown> = {}) {
  return mockApi({ 'GET /notifications/bell': bell, 'GET /whatsapp/unread': { conversations: 1, messages: 0 }, ...extra });
}

beforeEach(() => {
  oscillators = 0;
  popups.length = 0;
  now = 1_000_000;
  bus.handlers.clear();
  resetAudioForTests();
  FakeNotification.permission = 'granted';
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('Notification', FakeNotification);
  vi.spyOn(Date, 'now').mockImplementation(() => now);
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.title = 'Laboura';
  setVisible(true);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setVisible(true);
});

describe('WhatsApp alerts: sound', () => {
  it('plays a two-tone beep and at most once every 2 seconds', async () => {
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    await waitFor(() => expect(bus.handlers.get('whatsapp_message')?.size).toBeGreaterThan(0));
    emit('whatsapp_message', message);
    expect(oscillators).toBe(2);
    now += 1500;
    emit('whatsapp_message', { ...message, conversationId: 'c2' });
    expect(oscillators).toBe(2);
    now += 600;
    emit('whatsapp_message', message);
    expect(oscillators).toBe(4);
  });

  it('stays silent when sound is switched off, and the switch is remembered', async () => {
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent/whatsapp', route: '/call-agent/*' });
    const toggle = await screen.findByRole('checkbox', { name: /sound on/i });
    fireEvent.click(toggle);
    expect(await screen.findByRole('checkbox', { name: /sound off/i })).not.toBeChecked();
    expect(window.localStorage.getItem('laboura.whatsapp.sound')).toBe('off');
    emit('whatsapp_message', message);
    expect(oscillators).toBe(0);
    // The pop-up still shows.
    expect(popups).toHaveLength(1);
  });

  it('respects a stored "off" from an earlier visit', async () => {
    window.localStorage.setItem('laboura.whatsapp.sound', 'off');
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    await waitFor(() => expect(bus.handlers.get('whatsapp_message')?.size).toBeGreaterThan(0));
    emit('whatsapp_message', message);
    expect(oscillators).toBe(0);
  });
});

describe('WhatsApp alerts: pop-up and toast', () => {
  it('shows a browser notification tagged with the chat, and its click opens that chat', async () => {
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    await waitFor(() => expect(bus.handlers.get('whatsapp_message')?.size).toBeGreaterThan(0));
    emit('whatsapp_message', message);
    expect(popups).toHaveLength(1);
    expect(popups[0].title).toBe('Asha');
    expect(popups[0].options).toMatchObject({ body: 'Hello, I need a job', tag: 'c1' });
    const focus = vi.spyOn(window, 'focus').mockImplementation(() => undefined);
    act(() => popups[0].onclick?.());
    expect(focus).toHaveBeenCalled();
    expect(popups[0].close).toHaveBeenCalled();
    expect(await screen.findByText('/call-agent/whatsapp?c=c1')).toBeInTheDocument();
  });

  it('shows the toast with an Open button when the agent is on another screen', async () => {
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    await waitFor(() => expect(bus.handlers.get('whatsapp_message')?.size).toBeGreaterThan(0));
    emit('whatsapp_message', message);
    expect(await screen.findByText(/New message from Asha/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Open' }));
    expect(await screen.findByText('/call-agent/whatsapp?c=c1')).toBeInTheDocument();
  });

  it('shows no pop-up and no toast while the agent is looking at that chat, but still beeps', async () => {
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent/whatsapp?c=c1', route: '/call-agent/*' });
    await waitFor(() => expect(bus.handlers.get('whatsapp_message')?.size).toBeGreaterThan(0));
    emit('whatsapp_message', message);
    expect(popups).toHaveLength(0);
    expect(screen.queryByText(/New message from/)).toBeNull();
    expect(oscillators).toBe(2);
    // Another chat on the same screen is still announced.
    now += 3000;
    emit('whatsapp_message', { ...message, conversationId: 'c2', displayName: 'Ravi' });
    expect(popups).toHaveLength(1);
    expect(popups[0].options.tag).toBe('c2');
  });

  it('pops up for the open chat when the tab is hidden, and shows no toast', async () => {
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent/whatsapp?c=c1', route: '/call-agent/*' });
    await waitFor(() => expect(bus.handlers.get('whatsapp_message')?.size).toBeGreaterThan(0));
    setVisible(false);
    emit('whatsapp_message', message);
    expect(popups).toHaveLength(1);
    expect(screen.queryByText(/New message from/)).toBeNull();
  });

  it('shows no pop-up unless the permission was granted', async () => {
    FakeNotification.permission = 'default';
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    await waitFor(() => expect(bus.handlers.get('whatsapp_message')?.size).toBeGreaterThan(0));
    emit('whatsapp_message', message);
    expect(popups).toHaveLength(0);
    expect(await screen.findByText(/New message from Asha/)).toBeInTheDocument();
  });
});

describe('WhatsApp alerts: permission banner', () => {
  it('asks to turn alerts on while the browser has not been asked, and can be dismissed', async () => {
    FakeNotification.permission = 'default';
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on alerts' }));
    await waitFor(() => expect(FakeNotification.requestPermission).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Turn on alerts' })).toBeNull());
  });

  it('can be dismissed with the x', async () => {
    FakeNotification.permission = 'default';
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    await screen.findByRole('button', { name: 'Turn on alerts' });
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('button', { name: 'Turn on alerts' })).toBeNull();
  });

  it('explains how to allow alerts when they were blocked', async () => {
    FakeNotification.permission = 'denied';
    baseRoutes();
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent/whatsapp', route: '/call-agent/*' });
    expect(await screen.findByText(/alerts are blocked/i)).toBeInTheDocument();
  });
});

describe('WhatsApp alerts: tab title', () => {
  it('puts the unread count in front of the title and restores it at 0', async () => {
    // The title counts people (chats with unread messages), not the 9 messages they sent.
    let conversations = 3;
    baseRoutes({ 'GET /whatsapp/unread': () => ({ conversations, messages: conversations === 0 ? 0 : 9 }) });
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    await waitFor(() => expect(document.title).toBe('(3) Laboura'));
    // A screen changing the title keeps the prefix.
    act(() => {
      document.title = 'Home · Laboura';
    });
    await waitFor(() => expect(document.title).toBe('(3) Home · Laboura'));
    conversations = 0;
    emit('whatsapp_update', { conversationId: 'c1' });
    await waitFor(() => expect(document.title).toBe('Home · Laboura'));
  });

  it('refetches the count on a new message', async () => {
    let conversations = 0;
    const api = baseRoutes({ 'GET /whatsapp/unread': () => ({ conversations, messages: conversations * 5 }) });
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    await waitFor(() => expect(api.calls('GET /whatsapp/unread').length).toBeGreaterThan(0));
    conversations = 4;
    emit('whatsapp_message', message);
    await waitFor(() => expect(document.title).toBe('(4) Laboura'));
  });

  it('does nothing when the server has no unread endpoint yet (404)', async () => {
    const api = baseRoutes({ 'GET /whatsapp/unread': apiError(404, 'Cannot GET /whatsapp/unread') });
    signInAs('call_agent');
    renderScreen(<Probe />, { portal: 'call-agent', path: '/call-agent', route: '/call-agent/*' });
    await waitFor(() => expect(api.calls('GET /whatsapp/unread').length).toBeGreaterThan(0));
    expect(document.title).toBe('Laboura');
  });
});

describe('WhatsApp alerts: who gets them', () => {
  it('does not run for Finance', async () => {
    const api = baseRoutes();
    signInAs('finance');
    renderScreen(<Probe />, { portal: 'finance', path: '/finance' });
    await screen.findByTestId('where');
    expect(api.calls('GET /whatsapp/unread')).toHaveLength(0);
    expect(bus.handlers.get('whatsapp_message')?.size ?? 0).toBe(0);
  });

  it.each(['team_lead', 'manager', 'ceo'] as const)('runs for %s', async (role) => {
    baseRoutes();
    signInAs(role);
    const portal = role === 'team_lead' ? 'team-lead' : role;
    renderScreen(<Probe />, { portal, path: `/${portal}` });
    await waitFor(() => expect(bus.handlers.get('whatsapp_message')?.size).toBeGreaterThan(0));
  });
});
