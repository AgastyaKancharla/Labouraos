import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import WhatsAppTab from './index';
import { dayLabel, initialsOf, listTime, windowEndText } from './helpers';

// Inbox v2 (18 Dec 2026): the WhatsApp Web style screen. NOW is Wed 11 Nov 2026, 11:30 IST.

const row = (over: Record<string, unknown> = {}) => ({
  id: 'w1',
  name: 'Ravi Kumar',
  displayName: 'Ravi Kumar',
  initials: 'RK',
  subjectType: 'job_seeker',
  subjectId: 'js1',
  subjectCode: 'JS-00012',
  isNew: false,
  phone: '98765 43210',
  status: 'open',
  outcome: null,
  unreadCount: 0,
  lastMessageAt: '2026-11-11T05:35:00Z',
  lastMessage: { text: 'Any update on my job?', direction: 'in', at: '2026-11-11T05:35:00Z', status: 'received', kind: 'text', mediaType: null },
  ad: null,
  lastInboundAt: '2026-11-11T05:35:00Z',
  waitingSince: null,
  waitingWorkMinutes: 0,
  windowOpen: true,
  windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' },
  autoReplied: false,
  ...over,
});

const msg = (over: Record<string, unknown> = {}) => ({
  id: 'm1', direction: 'in', kind: 'text', text: 'Any update on my job?', templateName: null, status: 'received', at: '2026-11-11T05:35:00Z', by: null,
  replyTo: null, reaction: null, location: null, forwarded: false, errorText: null,
  ...over,
});

const thread = (over: Record<string, unknown> = {}) => ({
  id: 'w1',
  name: 'Ravi Kumar',
  displayName: 'Ravi Kumar',
  initials: 'RK',
  profileName: 'Ravi',
  phone: '98765 43210',
  person: { type: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar' },
  status: 'open',
  outcome: null,
  outcomeNote: null,
  unreadCount: 0,
  ad: null,
  lastReadAt: null,
  hasMore: false,
  waitingSince: null,
  waitingWorkMinutes: 0,
  windowOpen: true,
  windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' },
  canAct: true,
  canTake: false,
  links: { registration: true, agreement: false, referral_terms: false },
  templates: [{ name: 'whatsapp_follow_up', label: 'Continue the conversation (after 24 hours)', text: 'Hi Ravi, this is Laboura replying…' }],
  outcomes: ['registered', 'call_booked'],
  messages: [msg()],
  ...over,
});

const render = (path = '/call-agent/whatsapp') => renderScreen(<WhatsAppTab />, { portal: 'call-agent', path, route: '/call-agent/whatsapp', now: NOW });
const rowsText = () => Array.from(document.querySelectorAll('.wa-row')).map((el) => el.textContent ?? '');

describe('WhatsApp inbox v2: the list', () => {
  it('keeps the server order, shows the unread badge, time, ticks, ad headline and auto-reply tag', async () => {
    mockApi({
      'GET /whatsapp/conversations': {
        rows: [
          row({ id: 'a', displayName: 'Zed Zacharia', initials: 'ZZ', name: null, unreadCount: 3 }),
          row({
            id: 'b', displayName: 'Amit Shah', initials: 'AS', name: null, unreadCount: 0, lastMessageAt: '2026-11-10T05:00:00Z',
            lastMessage: { text: 'Sure, call me', direction: 'out', at: '2026-11-10T05:00:00Z', status: 'read', kind: 'text', mediaType: null },
            ad: { sourceId: 'ad1', headline: 'Cook jobs in Bengaluru' }, waitingSince: '2026-11-11T05:00:00Z', waitingWorkMinutes: 20, autoReplied: true,
          }),
        ],
        nextCursor: null,
      },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText('Zed Zacharia')).toBeInTheDocument();
    const [first, second] = rowsText();
    expect(first).toContain('Zed Zacharia');
    expect(second).toContain('Amit Shah');
    const rows = document.querySelectorAll('.wa-row');
    expect(within(rows[0] as HTMLElement).getByRole('img', { name: '3 unread' })).toHaveTextContent('3');
    expect(within(rows[0] as HTMLElement).getByText('11:05 AM')).toBeInTheDocument();
    expect(within(rows[0] as HTMLElement).getByText('ZZ')).toBeInTheDocument();
    const second$ = within(rows[1] as HTMLElement);
    expect(second$.getByText('Yesterday')).toBeInTheDocument();
    expect(second$.getByRole('img', { name: 'Read' })).toHaveClass('read');
    expect(second$.getByText('Cook jobs in Bengaluru')).toBeInTheDocument();
    expect(second$.getByText('Waiting 25 min')).toHaveClass('tr');
    expect(second$.getByText('Auto-replied')).toBeInTheDocument();
    expect(second$.queryByRole('img', { name: /unread/ })).not.toBeInTheDocument();
  });

  it('chips and search go to the server as filter, status and q (after 300 ms); seniors get Mine and Unassigned', async () => {
    const api = mockApi({ 'GET /whatsapp/conversations': { rows: [row()], nextCursor: null } });
    signInAs('call_agent');
    const first = render();
    await screen.findByText('Ravi Kumar');
    expect(screen.queryByRole('tab', { name: 'Mine' })).not.toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'All' })).toHaveAttribute('aria-selected', 'true');
    await userEvent.click(screen.getByRole('tab', { name: 'Unread' }));
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('filter') === 'unread' && c.query.get('status') === 'open')).toBe(true));
    await userEvent.click(screen.getByRole('tab', { name: 'Waiting' }));
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('filter') === 'waiting')).toBe(true));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search name, ID or number' }), 'rav');
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('q') === 'rav')).toBe(true));
    expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('q') === 'r')).toBe(false);
    await userEvent.click(screen.getByRole('tab', { name: 'Closed' }));
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('status') === 'closed')).toBe(true));
    first.unmount();

    signInAs('team_lead');
    renderScreen(<WhatsAppTab />, { portal: 'team-lead', path: '/team-lead/whatsapp', now: NOW });
    await screen.findByText('Ravi Kumar');
    await userEvent.click(screen.getByRole('tab', { name: 'Unassigned' }));
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('filter') === 'unassigned')).toBe(true));
    expect(screen.getByRole('tab', { name: 'Mine' })).toBeInTheDocument();
  });

  it('loads the next page with nextCursor when the list is scrolled down', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': ({ url }: { url: URL }) =>
        url.searchParams.get('cursor') === 'cur1'
          ? { rows: [row({ id: 'p2', displayName: 'Second Page', initials: 'SP', name: null })], nextCursor: null }
          : { rows: [row()], nextCursor: 'cur1' },
    });
    signInAs('call_agent');
    render();
    await screen.findByText('Ravi Kumar');
    fireEvent.scroll(document.querySelector('.wa-rows-scroll')!);
    expect(await screen.findByText('Second Page')).toBeInTheDocument();
    expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('cursor') === 'cur1')).toBe(true);
  });

  it('still works with an older server: no new fields', async () => {
    mockApi({
      'GET /whatsapp/conversations': { rows: [{ ...row(), displayName: undefined, initials: undefined, unreadCount: undefined, lastMessageAt: undefined, lastMessage: { text: 'Hi', direction: 'out', at: '2026-11-11T05:35:00Z' } }] },
    });
    signInAs('call_agent');
    render();
    expect(await screen.findByText('Ravi Kumar')).toBeInTheDocument();
    expect(screen.getByText(/↩/)).toBeInTheDocument();
    expect(screen.getByText('11:05 AM')).toBeInTheDocument();
  });
});

describe('WhatsApp inbox v2: the chat', () => {
  it('shows day separators, ticks, "by" names, reactions, quotes, forwarded, a maps link, and Retry for a failed message', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread({
        messages: [
          msg({ id: 'm1', text: 'Old hello', at: '2026-10-12T05:00:00Z' }),
          msg({ id: 'm2', direction: 'out', text: 'Yesterday reply', status: 'delivered', by: 'Ravi', at: '2026-11-10T05:00:00Z' }),
          msg({ id: 'm3', text: 'Here is my place', at: '2026-11-11T05:00:00Z', location: { latitude: 12.97, longitude: 77.59, name: 'Indiranagar', address: null } }),
          msg({ id: 'm4', direction: 'out', text: 'Read by them', status: 'read', by: 'Deepa', at: '2026-11-11T05:01:00Z', reaction: '👍' }),
          msg({ id: 'm5', text: 'Passing it on', forwarded: true, replyTo: { id: 'm4', text: 'Quoted words' }, at: '2026-11-11T05:02:00Z' }),
          msg({ id: 'm6', direction: 'out', text: 'Did not go', status: 'failed', errorText: 'More than 24 hours since their last message', by: 'Deepa', at: '2026-11-11T05:03:00Z' }),
        ],
      }),
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
      'POST /whatsapp/messages/m6/retry': { id: 'm7' },
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w1');
    const list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    const days = Array.from(list.querySelectorAll('.wa-day')).map((el) => el.textContent);
    expect(days).toEqual(['12 Oct 2026', 'Yesterday', 'Today']);
    expect(within(list).getByText('by Ravi')).toBeInTheDocument();
    expect(within(list).getByRole('img', { name: 'Delivered' })).toBeInTheDocument();
    expect(within(list).getByRole('img', { name: 'Read' })).toHaveClass('read');
    expect(within(list).getByText('👍')).toBeInTheDocument();
    expect(list.querySelector('blockquote.wa-quote')).toHaveTextContent('Quoted words');
    expect(within(list).getByText(/Forwarded/)).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: /Indiranagar/ })).toHaveAttribute('href', 'https://www.google.com/maps?q=12.97,77.59');
    expect(within(list).getByText('More than 24 hours since their last message', { exact: false })).toBeInTheDocument();
    await userEvent.click(within(list).getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/messages/m6/retry')).toHaveLength(1));
  });

  it('Enter sends, Shift+Enter adds a line, and typing is told to the server once inside 20 seconds', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread(),
      'POST /whatsapp/conversations/w1/reply': { sent: true },
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
      'POST /whatsapp/conversations/w1/typing': { ok: true },
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w1');
    const box = (await screen.findByLabelText('Your reply')) as HTMLTextAreaElement;
    expect(box.tagName).toBe('TEXTAREA');
    expect(box).toHaveAttribute('maxlength', '1000');
    expect(box).toHaveAttribute('placeholder', 'Type a message (Kannada or English)');
    await userEvent.type(box, 'line one{Shift>}{Enter}{/Shift}line two');
    expect(box.value).toBe('line one\nline two');
    expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(0);
    expect(api.calls('POST /whatsapp/conversations/w1/typing')).toHaveLength(1);
    await userEvent.type(box, '{Enter}');
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/conversations/w1/reply')[0]!.body).toEqual({ text: 'line one\nline two' });
    await waitFor(() => expect(box.value).toBe(''));
  });

  it('Kannada: a customer message renders as it is, and an agent reply in Kannada goes to the server unchanged', async () => {
    const customer = 'ನಮಸ್ಕಾರ, ನನಗೆ ಕಾರ್ ವಾಶ್ ಕೆಲಸ ಬೇಕು';
    const replyText = 'ನಮಸ್ಕಾರ! ನಾವು ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇವೆ';
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row({ lastMessage: { text: customer, direction: 'in', at: '2026-11-11T05:35:00Z', status: 'received' } })] },
      'GET /whatsapp/conversations/w1': thread({ messages: [msg({ text: customer })] }),
      'POST /whatsapp/conversations/w1/reply': { sent: true },
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
      'POST /whatsapp/conversations/w1/typing': { ok: true },
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w1');
    const list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    expect(within(list).getByText(customer)).toBeInTheDocument();
    expect(document.querySelector('.wa-preview')).toHaveTextContent(customer);
    const box = screen.getByLabelText('Your reply') as HTMLTextAreaElement;
    await userEvent.type(box, `${replyText}{Enter}`);
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/conversations/w1/reply')[0]!.body).toEqual({ text: replyText });
  });

  it('marks the chat read for the assigned agent and for a senior who opens it (22 Dec 2026), and the list badge goes at once; never for another agent', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row({ unreadCount: 2 })] },
      'GET /whatsapp/conversations/w1': thread({ unreadCount: 2 }),
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
    });
    signInAs('call_agent');
    const first = render('/call-agent/whatsapp?c=w1');
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/read')).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole('img', { name: '2 unread' })).not.toBeInTheDocument());
    first.unmount();

    const other = mockApi({
      'GET /whatsapp/conversations': { rows: [row({ unreadCount: 2 })] },
      'GET /whatsapp/conversations/w1': thread({ canAct: false }),
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
    });
    signInAs('call_agent');
    const second = render('/call-agent/whatsapp?c=w1');
    await screen.findByRole('list', { name: 'Ravi Kumar' });
    expect(other.calls('POST /whatsapp/conversations/w1/read')).toHaveLength(0);
    second.unmount();

    const senior = mockApi({
      'GET /whatsapp/conversations': { rows: [row({ unreadCount: 2 })] },
      'GET /whatsapp/conversations/w1': thread({ canAct: true }),
      'GET /whatsapp/overview': { waiting: 0, agents: [] },
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
      'POST /whatsapp/conversations/w1/typing': { ok: true },
    });
    signInAs('team_lead');
    renderScreen(<WhatsAppTab />, { portal: 'team-lead', path: '/team-lead/whatsapp?c=w1', route: '/team-lead/whatsapp', now: NOW });
    await screen.findByRole('list', { name: 'Ravi Kumar' });
    await userEvent.type(await screen.findByLabelText('Your reply'), 'hi');
    expect(senior.calls('POST /whatsapp/conversations/w1/read')).toHaveLength(1);
    expect(senior.calls('POST /whatsapp/conversations/w1/typing')).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole('img', { name: '2 unread' })).not.toBeInTheDocument());
  });

  it('a closed window shows the bar and the template picker, not the text box', async () => {
    mockApi({
      'GET /whatsapp/conversations': { rows: [row({ windowOpen: false })] },
      'GET /whatsapp/conversations/w1': thread({ windowOpen: false, windowEndsAt: null }),
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w1');
    expect(await screen.findByText('24-hour window closed — send a template')).toBeInTheDocument();
    expect(screen.getByLabelText('Send a template')).toBeInTheDocument();
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
  });

  it('an open window says until when replies are free, and turns amber in the last 2 hours', async () => {
    mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread({ windowEndsAt: '2026-11-11T07:30:00Z' }),
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
    });
    signInAs('call_agent');
    const first = render('/call-agent/whatsapp?c=w1');
    const bar = await screen.findByText('Free replies until 1:00 PM today');
    expect(bar).toHaveClass('warn');
    first.unmount();
    mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread({ windowEndsAt: '2026-11-12T05:00:00Z' }),
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
    });
    render('/call-agent/whatsapp?c=w1');
    expect(await screen.findByText('Free replies until 10:30 AM tomorrow')).not.toHaveClass('warn');
  });

  it('opens an older page when scrolled to the top, and shows "↓ N new" instead of jumping when new messages come while reading above', async () => {
    let newest = [msg({ id: 'm5', text: 'Fifth', at: '2026-11-11T05:00:00Z' })];
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': ({ url }: { url: URL }) =>
        url.searchParams.get('before') === 'm5'
          ? thread({ messages: [msg({ id: 'm4', text: 'Fourth, older', at: '2026-11-10T05:00:00Z' })], hasMore: false })
          : thread({ messages: newest, hasMore: true }),
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
    });
    signInAs('call_agent');
    const view = render('/call-agent/whatsapp?c=w1');
    const list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    fireEvent.scroll(list);
    expect(await screen.findByText('Fourth, older')).toBeInTheDocument();
    expect(api.calls('GET /whatsapp/conversations/w1').some((c) => c.query.get('before') === 'm5')).toBe(true);

    let top = 100;
    Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => 400 });
    Object.defineProperty(list, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => { top = v; } });
    fireEvent.scroll(list);
    newest = [...newest, msg({ id: 'm6', text: 'Sixth, new', at: '2026-11-11T05:10:00Z' })];
    await view.queryClient.invalidateQueries({ queryKey: ['whatsapp'] });
    const button = await screen.findByRole('button', { name: '↓ 1 new' });
    expect(top).toBe(100);
    await userEvent.click(button);
    expect(top).toBe(1000);
    expect(screen.queryByRole('button', { name: '↓ 1 new' })).not.toBeInTheDocument();
  });

  it('the actions drawer opens from the header and its actions call the same endpoints (send link, close with outcome)', async () => {
    const api = mockApi({
      'GET /whatsapp/conversations': { rows: [row()] },
      'GET /whatsapp/conversations/w1': thread(),
      'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
      'POST /whatsapp/conversations/w1/send-link': { sentBy: 'whatsapp' },
      'POST /whatsapp/conversations/w1/outcome': { closed: true },
    });
    signInAs('call_agent');
    render('/call-agent/whatsapp?c=w1');
    await screen.findByRole('list', { name: 'Ravi Kumar' });
    expect(screen.queryByRole('dialog', { name: 'Actions' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Actions' }));
    const drawer = screen.getByRole('dialog', { name: 'Actions' });
    await userEvent.click(within(drawer).getByRole('button', { name: 'Send consent link' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/send-link')[0]!.body).toEqual({ kind: 'registration' }));
    await userEvent.selectOptions(within(drawer).getByLabelText('Close with an outcome'), 'registered');
    await userEvent.click(within(drawer).getByRole('button', { name: 'Save and close' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/outcome')[0]!.body).toEqual({ outcome: 'registered', note: '' }));
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close panel' }));
    expect(screen.queryByRole('dialog', { name: 'Actions' })).not.toBeInTheDocument();
  });
});

describe('WhatsApp inbox v2: date helpers', () => {
  it('list times: today, yesterday, weekday this week, else day and month', () => {
    expect(listTime('2026-11-11T08:35:00Z', NOW, 'Yesterday')).toBe('2:05 PM');
    expect(listTime('2026-11-10T08:35:00Z', NOW, 'Yesterday')).toBe('Yesterday');
    expect(listTime('2026-11-07T08:35:00Z', NOW, 'Yesterday')).toBe('Saturday');
    expect(listTime('2026-10-12T08:35:00Z', NOW, 'Yesterday')).toBe('12 Oct');
  });

  it('day separators, window end and initials', () => {
    const labels = { today: 'Today', yesterday: 'Yesterday' };
    expect(dayLabel('2026-11-11T01:00:00Z', NOW, labels)).toBe('Today');
    expect(dayLabel('2026-11-10T01:00:00Z', NOW, labels)).toBe('Yesterday');
    expect(dayLabel('2026-12-12T01:00:00Z', NOW, labels)).toBe('12 Dec 2026');
    expect(windowEndText('2026-11-12T08:35:00Z', NOW, { today: 'today', tomorrow: 'tomorrow' })).toBe('2:05 PM tomorrow');
    expect(initialsOf('Ravi Kumar Singh')).toBe('RK');
    expect(initialsOf('ravi')).toBe('R');
    expect(initialsOf('+91 98765 43210')).toBe('#');
  });
});
