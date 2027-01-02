import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderScreen, signInAs } from '../../../test/utils';

function sseResponse(text: string): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
    },
  });
  return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
}

/** jsdom has no PointerEvent: a MouseEvent with the pointer type name carries the same coordinates. */
function pointer(target: EventTarget, type: string, clientX = 0, clientY = 0) {
  act(() => {
    target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }));
  });
}

function ringing() {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) =>
      new URL(String(input), 'http://localhost').pathname === '/live/events'
        ? sseResponse(
            'event: ready\ndata: {"staffId":"staff-ca"}\n\n' +
              'event: incoming_call\nid: 1\ndata: {"callbackTaskId":"t1","known":true,"name":"Ramesh Gowda","code":"JS-00198","maskedPhone":"******4412"}\n\n',
          )
        : new Response(JSON.stringify({ statusCode: 501 }), { status: 501 }),
    ),
  );
  signInAs('call_agent');
}

describe('Incoming call pop-up (live channel)', () => {
  beforeEach(() => sessionStorage.clear());

  it('can be dragged anywhere, stays inside the window (also when it shrinks), and remembers the spot', async () => {
    ringing();
    renderScreen(<div>Some screen</div>, { portal: 'call-agent', path: '/call-agent' });
    const popup = await screen.findByTestId('incoming-popup');
    expect(popup.style.left).toBe('');
    pointer(popup, 'pointerdown', 0, 0);
    pointer(window, 'pointermove', 200, 150);
    expect(popup.style.left).toBe('200px');
    expect(popup.style.top).toBe('150px');
    pointer(window, 'pointermove', -500, 90_000);
    expect(popup.style.left).toBe('8px');
    expect(parseInt(popup.style.top, 10)).toBeLessThan(window.innerHeight);
    pointer(window, 'pointermove', 600, 400);
    pointer(window, 'pointerup');
    pointer(window, 'pointermove', 10, 10);
    expect(popup.style.left).toBe('600px');
    expect(JSON.parse(sessionStorage.getItem('lb-incoming-position') ?? 'null')).toEqual({ x: 600, y: 400 });
    const width = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(parseInt(popup.style.left, 10)).toBeLessThanOrEqual(320);
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: width });
  });

  it('can be made a pill and opened again, and the page behind stays clickable', async () => {
    ringing();
    const behind = vi.fn();
    renderScreen(<button type="button" onClick={behind}>Behind</button>, { portal: 'call-agent', path: '/call-agent' });
    await screen.findByTestId('incoming-popup');
    await userEvent.click(screen.getByRole('button', { name: 'Behind' }));
    expect(behind).toHaveBeenCalledTimes(1);
    await userEvent.click(screen.getByRole('button', { name: 'Make small' }));
    expect(screen.queryByRole('button', { name: 'Open' })).toBeNull();
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Ramesh Gowda');
    await userEvent.click(screen.getByRole('button', { name: 'Open the call card' }));
    expect(screen.getByRole('button', { name: 'Open' })).toBeInTheDocument();
  });

  it('pops up on any console screen when the server says a call is ringing, and opens the incoming-call card', async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
        const url = new URL(String(input), 'http://localhost');
        seen.push(`${url.pathname} ${(init.headers as Record<string, string>)?.Authorization ? 'auth' : 'none'}`);
        if (url.pathname === '/live/events') {
          return sseResponse(
            'event: ready\ndata: {"staffId":"staff-ca"}\n\n' +
              'event: incoming_call\nid: 1\ndata: {"callbackTaskId":"t1","known":true,"name":"Ramesh Gowda","code":"JS-00198","maskedPhone":"******4412"}\n\n',
          );
        }
        return new Response(JSON.stringify({ statusCode: 501 }), { status: 501 });
      }),
    );
    signInAs('call_agent');
    renderScreen(<div>Some screen</div>, { portal: 'call-agent', path: '/call-agent' });
    const popup = await screen.findByRole('alertdialog');
    expect(popup).toHaveTextContent('Incoming call · Ramesh Gowda');
    expect(popup).toHaveTextContent('JS-00198 · ******4412');
    expect(seen).toContain('/live/events auth');
    await userEvent.click(screen.getByRole('button', { name: 'Open' }));
    await waitFor(() => expect(screen.getByTestId('navigated-away')).toBeInTheDocument());
  });

  it('a ring with no callback task (TeleCMI live event) opens no pop-up: only the phone bar says who it is', async () => {
    const seen: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://localhost');
        seen.push(url.pathname);
        if (url.pathname === '/live/events') {
          return sseResponse(
            'event: ready\ndata: {"staffId":"staff-ca"}\n\n' +
              'event: incoming_call\nid: 1\ndata: {"callbackTaskId":null,"ringing":true,"known":false,"name":null,"code":null,"maskedPhone":"98765 43210"}\n\n',
          );
        }
        return new Response(JSON.stringify({ statusCode: 501 }), { status: 501 });
      }),
    );
    signInAs('call_agent');
    renderScreen(<div>Some screen</div>, { portal: 'call-agent', path: '/call-agent' });
    await waitFor(() => expect(seen).toContain('/live/events'));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });
});
