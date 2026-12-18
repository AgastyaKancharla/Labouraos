import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import WhatsAppTab from './index';
import { highlightParts, quoteBarText } from './replySearch';

// WhatsApp inbox phase 2 (owner, 18 Dec 2026): reply to a message (quote) and search inside a chat.
// NOW is Wed 11 Nov 2026, 11:30 IST.

const row = (over: Record<string, unknown> = {}) => ({
  id: 'w1', name: 'Ravi Kumar', displayName: 'Ravi Kumar', initials: 'RK', subjectType: 'job_seeker', subjectId: 'js1', subjectCode: 'JS-00012',
  isNew: false, phone: '98765 43210', status: 'open', outcome: null, unreadCount: 0, lastMessageAt: '2026-11-11T05:35:00Z',
  lastMessage: { text: 'Any update on my job?', direction: 'in', at: '2026-11-11T05:35:00Z', status: 'received', kind: 'text', mediaType: null },
  ad: null, lastInboundAt: '2026-11-11T05:35:00Z', waitingSince: null, waitingWorkMinutes: 0, windowOpen: true, windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, autoReplied: false,
  ...over,
});

const msg = (over: Record<string, unknown> = {}) => ({
  id: 'm1', direction: 'in', kind: 'text', text: 'Any update on my job?', templateName: null, status: 'received', at: '2026-11-11T05:35:00Z', by: null,
  replyTo: null, reaction: null, location: null, forwarded: false, errorText: null, canQuote: true,
  ...over,
});

const thread = (over: Record<string, unknown> = {}) => ({
  id: 'w1', name: 'Ravi Kumar', displayName: 'Ravi Kumar', initials: 'RK', profileName: 'Ravi', phone: '98765 43210',
  person: { type: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar' }, status: 'open', outcome: null, outcomeNote: null,
  unreadCount: 0, ad: null, lastReadAt: null, hasMore: false, hasMoreAfter: false, waitingSince: null, waitingWorkMinutes: 0,
  windowOpen: true, windowEndsAt: '2026-11-12T05:00:00Z', assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' },
  canAct: true, canTake: false, links: { registration: true, agreement: false, referral_terms: false },
  templates: [{ name: 'whatsapp_follow_up', label: 'Continue the conversation (after 24 hours)', text: 'Hi Ravi…' }],
  outcomes: ['registered'], messages: [msg()],
  ...over,
});

const render = (path = '/call-agent/whatsapp?c=w1') => renderScreen(<WhatsAppTab />, { portal: 'call-agent', path, route: '/call-agent/whatsapp', now: NOW });
const bubble = (list: HTMLElement, id: string) => list.querySelector(`[data-message-id="${id}"]`) as HTMLElement;

const scrolled: string[] = [];
beforeEach(() => {
  scrolled.length = 0;
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
    scrolled.push((this as HTMLElement).dataset.messageId ?? '');
  };
});
afterEach(() => {
  delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

const base = {
  'GET /whatsapp/conversations': { rows: [row()] },
  'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
  'POST /whatsapp/conversations/w1/typing': { ok: true },
  'POST /whatsapp/conversations/w1/reply': { sent: true },
};

describe('reply to a message', () => {
  it('the Reply button on a bubble shows the quote bar; the reply goes with the quoted message id and the bar goes', async () => {
    const api = mockApi({
      ...base,
      'GET /whatsapp/conversations/w1': thread({ messages: [msg(), msg({ id: 'm2', direction: 'out', text: 'We are checking', status: 'read', by: 'Deepa', at: '2026-11-11T05:40:00Z' })] }),
    });
    signInAs('call_agent');
    render();
    const list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    await userEvent.click(within(bubble(list, 'm1')).getByRole('button', { name: 'Reply to this message' }));
    const bar = screen.getByText('Replying to Ravi Kumar:').closest('.wa-quote-bar') as HTMLElement;
    expect(bar).toHaveTextContent('Replying to Ravi Kumar: Any update on my job?');
    const box = screen.getByLabelText('Your reply');
    expect(box).toHaveFocus();
    await userEvent.type(box, 'Yes, tomorrow{Enter}');
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/conversations/w1/reply')[0]!.body).toEqual({ text: 'Yes, tomorrow', replyToMessageId: 'm1' });
    await waitFor(() => expect(document.querySelector('.wa-quote-bar')).toBeNull());

    // Quoting our own message says "You"; the next reply carries no quote.
    await userEvent.click(within(bubble(list, 'm2')).getByRole('button', { name: 'Reply to this message' }));
    expect(document.querySelector('.wa-quote-bar')).toHaveTextContent('Replying to You: We are checking');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel reply' }));
    expect(document.querySelector('.wa-quote-bar')).toBeNull();
    await userEvent.type(box, 'Plain{Enter}');
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(2));
    expect(api.calls('POST /whatsapp/conversations/w1/reply')[1]!.body).toEqual({ text: 'Plain' });
  });

  it('Esc cancels the reply, in the text box or anywhere in the chat', async () => {
    mockApi({ ...base, 'GET /whatsapp/conversations/w1': thread() });
    signInAs('call_agent');
    render();
    const list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    await userEvent.click(within(bubble(list, 'm1')).getByRole('button', { name: 'Reply to this message' }));
    expect(document.querySelector('.wa-quote-bar')).not.toBeNull();
    await userEvent.type(screen.getByLabelText('Your reply'), 'half typed{Escape}');
    expect(document.querySelector('.wa-quote-bar')).toBeNull();
    expect(screen.getByLabelText('Your reply')).toHaveValue('half typed');

    await userEvent.click(within(bubble(list, 'm1')).getByRole('button', { name: 'Reply to this message' }));
    fireEvent.keyDown(screen.getByRole('button', { name: 'Cancel reply' }), { key: 'Escape' });
    expect(document.querySelector('.wa-quote-bar')).toBeNull();
  });

  it('a long press on a phone starts a reply; a mouse press does not', async () => {
    mockApi({ ...base, 'GET /whatsapp/conversations/w1': thread() });
    signInAs('call_agent');
    render();
    const list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    const b = bubble(list, 'm1').querySelector('.wa-bubble')!;
    fireEvent.pointerDown(b, { pointerType: 'mouse' });
    await act(() => new Promise((r) => setTimeout(r, 600)));
    expect(document.querySelector('.wa-quote-bar')).toBeNull();
    fireEvent.pointerDown(b, { pointerType: 'touch', clientX: 10, clientY: 10 });
    fireEvent.pointerUp(b, { pointerType: 'touch' });
    await act(() => new Promise((r) => setTimeout(r, 600)));
    expect(document.querySelector('.wa-quote-bar')).toBeNull();
    fireEvent.pointerDown(b, { pointerType: 'touch', clientX: 10, clientY: 10 });
    await act(() => new Promise((r) => setTimeout(r, 600)));
    expect(document.querySelector('.wa-quote-bar')).toHaveTextContent('Replying to Ravi Kumar: Any update on my job?');
  });

  it('no Reply where a reply cannot quote: a message that never reached WhatsApp, a closed window, or a chat the agent cannot act in', async () => {
    mockApi({ ...base, 'GET /whatsapp/conversations/w1': thread({ messages: [msg(), msg({ id: 'm9', direction: 'out', status: 'failed', canQuote: false, text: 'Not sent' })] }) });
    signInAs('call_agent');
    const first = render();
    let list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    expect(within(bubble(list, 'm1')).getByRole('button', { name: 'Reply to this message' })).toBeInTheDocument();
    expect(within(bubble(list, 'm9')).queryByRole('button', { name: 'Reply to this message' })).not.toBeInTheDocument();
    first.unmount();

    for (const over of [{ windowOpen: false, windowEndsAt: null }, { canAct: false }]) {
      mockApi({ ...base, 'GET /whatsapp/conversations/w1': thread(over) });
      const view = render();
      list = await screen.findByRole('list', { name: 'Ravi Kumar' });
      expect(within(list).queryByRole('button', { name: 'Reply to this message' })).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('a quote in a bubble opens the quoted message: in place when loaded, else the page around it, with "Go to latest" back', async () => {
    const api = mockApi({
      ...base,
      'GET /whatsapp/conversations/w1': ({ url }: { url: URL }) =>
        url.searchParams.get('around') === 'old1'
          ? thread({ messages: [msg({ id: 'old0', text: 'Way back', at: '2026-10-01T05:00:00Z' }), msg({ id: 'old1', text: 'The old question', at: '2026-10-01T05:01:00Z' })], hasMore: true, hasMoreAfter: true })
          : thread({
              hasMore: true,
              messages: [
                msg({ id: 'm1', text: 'First here', at: '2026-11-11T05:00:00Z' }),
                msg({ id: 'm2', direction: 'out', text: 'Answer to first', by: 'Deepa', status: 'read', at: '2026-11-11T05:01:00Z', replyTo: { id: 'm1', text: 'First here', direction: 'in' } }),
                msg({ id: 'm3', text: 'About that old thing', at: '2026-11-11T05:02:00Z', replyTo: { id: 'old1', text: 'The old question', direction: 'out' } }),
                msg({ id: 'm4', text: 'And this', at: '2026-11-11T05:03:00Z', replyTo: { id: null, text: 'Earlier message', direction: null } }),
              ],
            }),
    });
    signInAs('call_agent');
    render();
    const list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    // Who wrote the quoted message is shown on the quote.
    expect(bubble(list, 'm2').querySelector('.wa-quote')).toHaveTextContent('Ravi Kumar');
    expect(bubble(list, 'm3').querySelector('.wa-quote')).toHaveTextContent('You');
    // A quote that is not in the chat any more is not a button.
    const gone = bubble(list, 'm4').querySelector('.wa-quote')!;
    expect(gone).toHaveTextContent('Older message');
    expect(gone).not.toHaveAttribute('role', 'button');

    await userEvent.click(within(bubble(list, 'm2')).getByRole('button', { name: /Go to the quoted message/ }));
    expect(scrolled).toContain('m1');
    expect(bubble(list, 'm1')).toHaveClass('flash');
    expect(api.calls('GET /whatsapp/conversations/w1').some((c) => c.query.get('around'))).toBe(false);

    await userEvent.click(within(bubble(list, 'm3')).getByRole('button', { name: /Go to the quoted message/ }));
    await waitFor(() => expect(bubble(list, 'old1')).not.toBeNull());
    expect(api.calls('GET /whatsapp/conversations/w1').some((c) => c.query.get('around') === 'old1')).toBe(true);
    await waitFor(() => expect(scrolled).toContain('old1'));
    expect(bubble(list, 'old1')).toHaveClass('flash');
    expect(screen.queryByText('And this')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Go to latest/ }));
    expect(await screen.findByText('And this')).toBeInTheDocument();
    expect(bubble(list, 'old1')).toBeNull();
    expect(screen.queryByRole('button', { name: /Go to latest/ })).not.toBeInTheDocument();
  });
});

describe('search inside a chat', () => {
  const results = {
    rows: [
      { id: 'm3', direction: 'in', kind: 'text', at: '2026-11-11T05:02:00Z', snippet: 'Is the COOK job open?' },
      { id: 'old1', direction: 'out', kind: 'text', at: '2026-10-01T05:01:00Z', snippet: 'Which cook job do you want?' },
    ],
    more: false,
  };

  it('opens from the header, waits for 2 letters, lists matches with time and the words highlighted', async () => {
    const api = mockApi({
      ...base,
      'GET /whatsapp/conversations/w1': thread(),
      'GET /whatsapp/conversations/w1/search': ({ url }: { url: URL }) => (url.searchParams.get('q') === 'zzz' ? { rows: [], more: false } : results),
    });
    signInAs('call_agent');
    render();
    await screen.findByRole('list', { name: 'Ravi Kumar' });
    await userEvent.click(screen.getByRole('button', { name: 'Search in this chat' }));
    const box = screen.getByRole('searchbox', { name: 'Search messages' });
    expect(box).toHaveFocus();
    await userEvent.type(box, 'c');
    expect(screen.getByText('Type at least 2 letters.')).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 400));
    expect(api.calls('GET /whatsapp/conversations/w1/search')).toHaveLength(0);
    await userEvent.type(box, 'ook');
    const listbox = await screen.findByRole('listbox', { name: 'Messages found' });
    expect(api.calls('GET /whatsapp/conversations/w1/search').map((c) => c.query.get('q'))).toEqual(['cook']);
    const options = within(listbox).getAllByRole('option');
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveTextContent('Today 10:32');
    expect(options[1]).toHaveTextContent('1 Oct 2026 10:31');
    expect(options[1]).toHaveTextContent('You: Which cook job do you want?');
    expect(Array.from(options[0]!.querySelectorAll('mark')).map((m) => m.textContent)).toEqual(['COOK']);
    expect(screen.getByText('2 found')).toBeInTheDocument();

    await userEvent.clear(box);
    await userEvent.type(box, 'zzz');
    expect(await screen.findByText('No messages match.')).toBeInTheDocument();
  });

  it('up and down move, Enter opens the message (the page around it when not loaded) and highlights it; Esc closes the search', async () => {
    const api = mockApi({
      ...base,
      'GET /whatsapp/conversations/w1': ({ url }: { url: URL }) =>
        url.searchParams.get('around') === 'old1'
          ? thread({ messages: [msg({ id: 'old1', direction: 'out', text: 'Which cook job do you want?', at: '2026-10-01T05:01:00Z' })], hasMore: true, hasMoreAfter: true })
          : thread({ hasMore: true, messages: [msg({ id: 'm3', text: 'Is the COOK job open?', at: '2026-11-11T05:02:00Z' })] }),
      'GET /whatsapp/conversations/w1/search': results,
    });
    signInAs('call_agent');
    render();
    const list = await screen.findByRole('list', { name: 'Ravi Kumar' });
    await userEvent.click(screen.getByRole('button', { name: 'Search in this chat' }));
    const box = screen.getByRole('searchbox', { name: 'Search messages' });
    await userEvent.type(box, 'cook');
    const listbox = await screen.findByRole('listbox');
    const options = () => within(listbox).getAllByRole('option');
    expect(options()[0]).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}');
    expect(options()[1]).toHaveAttribute('aria-selected', 'true');
    expect(box).toHaveAttribute('aria-activedescendant', options()[1]!.id);
    await userEvent.keyboard('{ArrowDown}');
    expect(options()[1]).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowUp}');
    expect(options()[0]).toHaveAttribute('aria-selected', 'true');

    // The first result is already in the thread: no request, it is shown and highlighted.
    await userEvent.keyboard('{Enter}');
    expect(scrolled).toContain('m3');
    expect(bubble(list, 'm3')).toHaveClass('flash');
    expect(api.calls('GET /whatsapp/conversations/w1').some((c) => c.query.get('around'))).toBe(false);

    // The second is further up: the page around it comes from the server.
    await userEvent.click(options()[1]!);
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations/w1').some((c) => c.query.get('around') === 'old1')).toBe(true));
    await waitFor(() => expect(bubble(list, 'old1')).toHaveClass('flash'));
    expect(scrolled).toContain('old1');
    expect(screen.getByRole('button', { name: /Go to latest/ })).toBeInTheDocument();

    fireEvent.keyDown(box, { key: 'Escape' });
    expect(screen.queryByRole('searchbox', { name: 'Search messages' })).not.toBeInTheDocument();
  });

  it('says when only the newest 50 are shown, and a message that cannot be opened is said plainly', async () => {
    mockApi({
      ...base,
      'GET /whatsapp/conversations/w1': ({ url }: { url: URL }) => (url.searchParams.get('around') ? { status: 400, body: { statusCode: 400, message: 'around is not a message of this conversation' } } : thread()),
      'GET /whatsapp/conversations/w1/search': { rows: [{ id: 'gone', direction: 'in', kind: 'text', at: '2026-11-01T05:00:00Z', snippet: 'match' }], more: true },
    });
    signInAs('call_agent');
    render();
    await screen.findByRole('list', { name: 'Ravi Kumar' });
    await userEvent.click(screen.getByRole('button', { name: 'Search in this chat' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search messages' }), 'match');
    expect(await screen.findByText(/Showing the newest 50/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('option'));
    expect(await screen.findByText('That message could not be opened.')).toBeInTheDocument();
  });

  it('seniors can search too (the server decides what they may see)', async () => {
    const api = mockApi({
      ...base,
      'GET /whatsapp/conversations/w1': thread({ canAct: false }),
      'GET /whatsapp/overview': { waiting: 0, agents: [] },
      'GET /whatsapp/conversations/w1/search': results,
    });
    signInAs('team_lead');
    renderScreen(<WhatsAppTab />, { portal: 'team-lead', path: '/team-lead/whatsapp?c=w1', route: '/team-lead/whatsapp', now: NOW });
    await screen.findByRole('list', { name: 'Ravi Kumar' });
    await userEvent.click(screen.getByRole('button', { name: 'Search in this chat' }));
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search messages' }), 'cook');
    expect(await screen.findByRole('listbox')).toBeInTheDocument();
    expect(api.calls('GET /whatsapp/conversations/w1/search')).toHaveLength(1);
  });
});

describe('reply and search helpers', () => {
  it('highlights every match, case-insensitive', () => {
    expect(highlightParts('Cook or cook', 'COOK')).toEqual([
      { text: 'Cook', match: true },
      { text: ' or ', match: false },
      { text: 'cook', match: true },
    ]);
    expect(highlightParts('nothing', 'zz')).toEqual([{ text: 'nothing', match: false }]);
    expect(highlightParts('ನಮಸ್ಕಾರ ಕೆಲಸ', 'ಕೆಲಸ')).toEqual([{ text: 'ನಮಸ್ಕಾರ ', match: false }, { text: 'ಕೆಲಸ', match: true }]);
  });

  it('the quote bar shows one line of at most 80 characters, or words for a file', () => {
    expect(quoteBarText({ text: 'Two\nlines', media: null, location: null }, 'File')).toBe('Two lines');
    expect(quoteBarText({ text: 'x'.repeat(100), media: null, location: null }, 'File')).toBe(`${'x'.repeat(80)}…`);
    expect(quoteBarText({ text: '', media: { type: 'image' }, location: null }, 'Photo, voice note or file')).toBe('Photo, voice note or file');
  });
});
