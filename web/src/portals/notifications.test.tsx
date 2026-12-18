import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { TopBar } from '../components/TopBar';
import { sessionStore } from '../auth/session';
import { TEST_STAFF, fakeJwt, mockApi, renderScreen, signInAs } from '../test/utils';
import { needsYouBadge, toBellItems, toNeedsYouItems, type NotificationBellData } from './notifications';

const bell: NotificationBellData = {
  openCount: 2,
  unseenCount: 1,
  asOf: '2026-11-16T06:00:00.000Z',
  latest: [
    {
      id: 'n1',
      kind: 'leave_request',
      title: 'Deepa Nair (CA-0042) asks for 1 day of casual leave',
      body: 'Sent to the Team Lead',
      link: '/team-lead/requests?kind=leave&id=r1',
      subjectType: 'leave_request',
      subjectId: 'r1',
      status: 'open',
      seen: false,
      createdAt: '2026-11-16T05:00:00.000Z',
      seenAt: null,
      clearedAt: null,
      clearedReason: null,
      clearedBy: null,
    },
    {
      id: 'n2',
      kind: 'break_overrun',
      title: 'Kiran Kumar (CA-0043): short break over 15 minutes',
      body: null,
      link: '/team-lead/attendance/live',
      subjectType: 'attendance_segment',
      subjectId: 's1',
      status: 'open',
      seen: true,
      createdAt: '2026-11-16T04:00:00.000Z',
      seenAt: '2026-11-16T04:10:00.000Z',
      clearedAt: null,
      clearedReason: null,
      clearedBy: null,
    },
  ],
  doneToday: [
    {
      id: 'n3',
      kind: 'correction_request',
      title: 'Asha (CA-0044) asks for a correction on 2026-11-15',
      body: 'Sent to the Team Lead',
      link: '/team-lead/requests?kind=correction&id=r2',
      subjectType: 'attendance_correction',
      subjectId: 'r2',
      status: 'cleared',
      seen: true,
      createdAt: '2026-11-16T03:00:00.000Z',
      seenAt: null,
      clearedAt: '2026-11-16T03:30:00.000Z',
      clearedReason: 'request_approved',
      clearedBy: { id: 'staff-tl', code: 'TL-0003', name: 'Ravi Shankar', role: 'team_lead' },
    },
  ],
};

describe('toBellItems', () => {
  it('lists open items first, then today’s done ones with who did them', () => {
    const items = toBellItems(bell, (name) => `Done by ${name}`);
    expect(items.map((i) => [i.id, i.state])).toEqual([
      ['n1', 'open'],
      ['n2', 'open'],
      ['n3', 'cleared'],
    ]);
    expect(items[0].to).toBe('/team-lead/requests?kind=leave&id=r1');
    expect(items[2].detail).toBe('Done by Ravi Shankar');
  });

  it('is empty before the first answer', () => {
    expect(toBellItems(undefined, (n) => n ?? '')).toEqual([]);
  });
});

describe('TopBar bell', () => {
  it('shows the open count from GET /notifications/bell and marks them seen when opened', async () => {
    const api = mockApi({ 'GET /notifications/bell': bell, 'POST /notifications/seen': { seen: 1, cleared: 0 } });
    signInAs('team_lead');
    renderScreen(<TopBar title="Home" />, { portal: 'team-lead', path: '/team-lead' });

    const button = await screen.findByRole('button', { name: 'Notifications, 2 waiting' });
    await userEvent.click(button);
    // 1 Dec (owner): To do first; each item has its button and Done.
    expect(screen.getByRole('tab', { name: 'To do · 2' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/asks for 1 day of casual leave/)).toBeInTheDocument();
    const link = screen.getAllByRole('link', { name: 'Open' })[0];
    expect(link).toHaveAttribute('href', '/team-lead/requests?kind=leave&id=r1');
    expect(screen.getByText('Done today · 1')).toBeInTheDocument();
    // Opening marks them seen and clears nothing.
    await waitFor(() => expect(api.calls('POST /notifications/seen')[0]?.body).toEqual({ clear: false }));
  });

  it('does not ask for notifications when nobody is signed in', async () => {
    const api = mockApi({ 'GET /notifications/bell': bell });
    renderScreen(<TopBar title="Home" />, { portal: 'team-lead', path: '/team-lead' });
    expect(await screen.findByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    expect(api.calls('GET /notifications/bell')).toHaveLength(0);
  });

  it('reloads at once when the live channel says a notification changed', async () => {
    let bellCalls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = new URL(String(input), 'http://localhost');
        if (url.pathname === '/notifications/bell') {
          bellCalls += 1;
          const body = { ...bell, openCount: bellCalls === 1 ? 2 : 3 };
          return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
        }
        if (url.pathname === '/live/events') {
          // Sent once the first bell answer is in, so the reload is the event's doing.
          await waitFor(() => expect(bellCalls).toBe(1));
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(
                new TextEncoder().encode('event: notification\nid: 1\ndata: {"kind":"leave_request","change":"opened"}\n\n'),
              );
            },
          });
          return new Response(stream, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
        }
        return new Response(JSON.stringify({ statusCode: 501 }), { status: 501 });
      }),
    );
    // A token of its own: the live channel ignores a token an earlier test's 501 blocked.
    sessionStore.set({
      token: fakeJwt({ sub: TEST_STAFF.team_lead.id, role: 'team_lead', test: 'live-bell' }),
      staff: TEST_STAFF.team_lead,
      expiresAt: Date.now() + 15 * 60 * 1000,
      totpSetupOnly: false,
    });
    renderScreen(<TopBar title="Home" />, { portal: 'team-lead', path: '/team-lead' });
    expect(await screen.findByRole('button', { name: 'Notifications, 3 waiting' })).toBeInTheDocument();
    expect(bellCalls).toBe(2);
  });
});

describe('One bell, no home card (decided 16 Nov)', () => {
  function stubPhone(matches: boolean) {
    const listeners = new Set<() => void>();
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches,
        media: query,
        addEventListener: (_: string, fn: () => void) => listeners.add(fn),
        removeEventListener: (_: string, fn: () => void) => listeners.delete(fn),
      })),
    );
  }

  it('on a phone the bell is in the blue LABOURA bar, opens the short list and See all', async () => {
    stubPhone(true);
    try {
      mockApi({ 'GET /notifications/bell': bell });
      signInAs('ceo');
      renderScreen(<TopBar title="Command Center" />, { portal: 'ceo', path: '/ceo' });
      const buttons = await screen.findAllByRole('button', { name: /^Notifications/ });
      expect(buttons).toHaveLength(1);
      expect(buttons[0].closest('.lb-mobilebar')).not.toBeNull();
      await userEvent.click(buttons[0]);
      const panel = await screen.findByRole('dialog', { name: 'Notifications' });
      expect(within(panel).getByText('Done today · 1')).toBeInTheDocument();
      expect(within(panel).getByRole('link', { name: 'See all notifications →' })).toHaveAttribute('href', '/ceo/notifications');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('on a computer the bell stays in the page heading, and only once', async () => {
    stubPhone(false);
    try {
      mockApi({ 'GET /notifications/bell': bell });
      signInAs('manager');
      renderScreen(<TopBar title="Home" />, { portal: 'manager', path: '/manager' });
      const buttons = await screen.findAllByRole('button', { name: /^Notifications/ });
      expect(buttons).toHaveLength(1);
      expect(buttons[0].closest('.lb-topbar')).not.toBeNull();
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('Bell redesign (1 Dec, owner)', () => {
  it('To do has the action and Done with a reason; For your info has Got it; three of a kind fold into one row', async () => {
    const item = (id: string, kind: string, category: 'todo' | 'info', title: string, action: string | null = null) => ({
      ...bell.latest[0], id, kind, category, action, title, link: '/team-lead/flags', seen: false,
    });
    const data: NotificationBellData = {
      ...bell,
      // The tabs show the server's totals (older info items beyond the latest ones still count).
      openCount: 7, todoCount: 4, infoCount: 3, badgeCount: 5,
      latest: [
        item('f1', 'review_flag', 'todo', 'Login at an odd hour — Kiran', 'Check it'),
        item('f2', 'review_flag', 'todo', 'Login at an odd hour — Asha', 'Check it'),
        item('f3', 'review_flag', 'todo', 'Login at an odd hour — Ravi', 'Check it'),
        item('w1', 'whatsapp_waiting', 'todo', 'WhatsApp unanswered 15 min', 'Reply on WhatsApp'),
        item('i1', 'weekly_report', 'info', 'Weekly report · 23–29 Nov'),
      ],
      doneToday: [],
    };
    const api = mockApi({ 'GET /notifications/bell': data, 'POST /notifications/seen': { seen: 5, cleared: 0 }, 'POST /notifications/w1/done': {}, 'POST /notifications/i1/done': {} });
    signInAs('team_lead');
    renderScreen(<TopBar title="Home" />, { portal: 'team-lead', path: '/team-lead' });
    await userEvent.click(await screen.findByRole('button', { name: 'Notifications, 5 waiting' }));
    // Three flags of one kind: one row and "and 2 more like it".
    expect(screen.getByText('Login at an odd hour — Kiran')).toBeInTheDocument();
    expect(screen.queryByText('Login at an odd hour — Asha')).toBeNull();
    await userEvent.click(screen.getByTestId('bell-group-more'));
    expect(screen.getByText('Login at an odd hour — Asha')).toBeInTheDocument();
    // Done asks why, then saves it.
    const whatsapp = screen.getByTestId('bell-item-w1');
    expect(within(whatsapp).getByRole('link', { name: 'Reply on WhatsApp' })).toBeInTheDocument();
    await userEvent.click(within(whatsapp).getByRole('button', { name: 'Done' }));
    await userEvent.click(within(whatsapp).getByRole('button', { name: 'Someone else did it' }));
    await waitFor(() => expect(api.calls('POST /notifications/w1/done')[0]?.body).toEqual({ reason: 'someone_else' }));
    // For your info: Got it.
    expect(screen.getByRole('tab', { name: 'To do · 4' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'For your info · 3' }));
    await userEvent.click(within(screen.getByTestId('bell-item-i1')).getByRole('button', { name: 'Got it' }));
    await waitFor(() => expect(api.calls('POST /notifications/i1/done')).toHaveLength(1));
  });
});

describe('"Needs you" in the CEO bell (owner, 18 Dec 2026)', () => {
  const row = (key: string, covers: string[], screen = 'C-Refunds') => ({ key, level: 'red' as const, text: `${key} row`, screen, covers });

  it('makes each row a pinned To-do with its own kind and the CEO link', () => {
    const items = toNeedsYouItems([row('refunds', ['refund_needs_ceo']), row('payouts-failed', [], 'C-Payments-Out')]);
    expect(items.map((i) => [i.id, i.kind, i.to, i.category, i.pinned])).toEqual([
      ['needs-you-refunds', 'needs-you-refunds', '/ceo/refunds', 'todo', true],
      ['needs-you-payouts-failed', 'needs-you-payouts-failed', '/ceo/payments/out', 'todo', true],
    ]);
  });

  it('counts one per row in the badge, except a row whose work the bell already holds one by one', () => {
    const rows = [row('refunds', ['refund_needs_ceo']), row('complaints', ['complaint']), row('payouts-failed', [])];
    expect(needsYouBadge(rows, undefined)).toBe(3);
    expect(needsYouBadge(rows, bell)).toBe(3);
    const withRefund: NotificationBellData = { ...bell, latest: [{ ...bell.latest[0], kind: 'refund_needs_ceo', category: 'todo' }] };
    expect(needsYouBadge(rows, withRefund)).toBe(2);
    // An info item of the same kind is not the work itself.
    expect(needsYouBadge(rows, { ...bell, latest: [{ ...bell.latest[0], kind: 'complaint', category: 'info' }] })).toBe(3);
  });

  it('asks for nothing extra outside the CEO portal', async () => {
    const api = mockApi({ 'GET /notifications/bell': bell });
    signInAs('team_lead');
    renderScreen(<TopBar title="Home" />, { portal: 'team-lead', path: '/team-lead' });
    await screen.findByRole('button', { name: 'Notifications, 2 waiting' });
    expect(api.calls('GET /ceo/command-center/verticals')).toHaveLength(0);
    expect(api.calls('GET /hr/today')).toHaveLength(0);
    expect(api.calls('GET /complaints/summary')).toHaveLength(0);
  });
});
