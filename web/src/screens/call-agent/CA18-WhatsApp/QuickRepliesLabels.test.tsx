import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { NOW } from '../_lib/fixtures';
import WhatsAppTab from './index';
import { composerAfterPick, slashMatches, type QuickReply } from './QuickReplies';

// Quick replies and chat labels (owner, 18 Dec 2026). NOW is Wed 11 Nov 2026, 11:30 IST.

const row = (over: Record<string, unknown> = {}) => ({
  id: 'w1', name: 'Ravi Kumar', displayName: 'Ravi Kumar', initials: 'RK', subjectType: 'job_seeker', subjectId: 'js1', subjectCode: 'JS-00012',
  isNew: false, phone: '98765 43210', status: 'open', outcome: null, unreadCount: 0, lastMessageAt: '2026-11-11T05:35:00Z',
  lastMessage: { text: 'Any update on my job?', direction: 'in', at: '2026-11-11T05:35:00Z', status: 'received', kind: 'text', mediaType: null },
  ad: null, lastInboundAt: '2026-11-11T05:35:00Z', waitingSince: null, waitingWorkMinutes: 0, windowOpen: true, windowEndsAt: '2026-11-12T05:00:00Z',
  assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, autoReplied: false, labels: [],
  ...over,
});

const thread = (over: Record<string, unknown> = {}) => ({
  id: 'w1', name: 'Ravi Kumar', displayName: 'Ravi Kumar', initials: 'RK', profileName: 'Ravi', phone: '98765 43210',
  person: { type: 'job_seeker', id: 'js1', code: 'JS-00012', name: 'Ravi Kumar' }, status: 'open', outcome: null, outcomeNote: null,
  unreadCount: 0, ad: null, lastReadAt: null, hasMore: false, waitingSince: null, waitingWorkMinutes: 0, windowOpen: true,
  windowEndsAt: '2026-11-12T05:00:00Z', assignedTo: { id: 'staff-ca', code: 'CA-0042', name: 'Deepa Nair' }, canAct: true, canTake: false,
  links: { registration: true, agreement: false, referral_terms: false },
  templates: [{ name: 'whatsapp_follow_up', label: 'Continue the conversation (after 24 hours)', text: 'Hi Ravi, this is Laboura replying…' }],
  outcomes: ['registered', 'call_booked'], labels: [], canLabel: true,
  messages: [{ id: 'm1', direction: 'in', kind: 'text', text: 'Any update on my job?', templateName: null, status: 'received', at: '2026-11-11T05:35:00Z', by: null }],
  ...over,
});

const VIDEO = 'ದಯವಿಟ್ಟು ಒಂದು ಚಿಕ್ಕ ವೀಡಿಯೊ ಕಳುಹಿಸಿ.\nPlease send a short video.';
const VACANCY = 'ಯಾವ ಕೆಲಸ ಬೇಕು?\nWhat job do you want?';
const quick = (over: Partial<QuickReply> = {}): QuickReply => ({ id: 'q1', shortcut: 'video', title: 'Ask for a short video', text: VIDEO, sortOrder: 1, active: true, updatedAt: '2026-11-11T05:00:00Z', ...over });
const QUICK = {
  rows: [
    quick(),
    quick({ id: 'q2', shortcut: 'vacancy', title: 'Ask what job and area', text: VACANCY, sortOrder: 2 }),
    quick({ id: 'q3', shortcut: 'paid', title: 'Registration fee', text: 'Registration is ₹499.', sortOrder: 3 }),
  ],
};

const base = (over: Record<string, unknown> = {}) => ({
  'GET /whatsapp/conversations': { rows: [row()], nextCursor: null },
  'GET /whatsapp/conversations/w1': thread(),
  'GET /whatsapp/quick-replies': QUICK,
  'POST /whatsapp/conversations/w1/reply': { sent: true },
  'POST /whatsapp/conversations/w1/read': { unreadCount: 0 },
  'POST /whatsapp/conversations/w1/typing': { ok: true },
  ...over,
});

const render = (path = '/call-agent/whatsapp?c=w1') => renderScreen(<WhatsAppTab />, { portal: 'call-agent', path, route: '/call-agent/whatsapp', now: NOW });

describe('quick replies in the composer', () => {
  it('a tap on a quick reply puts its words (Kannada first) into the reply box and sends nothing; Send then sends them', async () => {
    const api = mockApi(base());
    signInAs('call_agent');
    render();
    const bar = await screen.findByRole('group', { name: 'Quick replies' });
    expect(within(bar).getAllByRole('button').map((b) => b.textContent)).toEqual(['Ask for a short video', 'Ask what job and area', 'Registration fee']);
    await userEvent.click(within(bar).getByRole('button', { name: 'Ask for a short video' }));
    const box = screen.getByLabelText('Your reply') as HTMLTextAreaElement;
    expect(box.value).toBe(VIDEO);
    expect(box).toHaveFocus();
    expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(0);
    // The agent may change the words before sending.
    await userEvent.type(box, ' Thanks');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/conversations/w1/reply')[0]!.body).toEqual({ text: `${VIDEO} Thanks` });
  });

  it('22 Dec 2026: the details messages come first, filled in from the bot; "Confirm details" does not go out with blanks', async () => {
    const api = mockApi(base({ 'GET /whatsapp/conversations/w1': thread({ person: null, botDetails: { lookingFor: 'staff', name: 'Sunil', workOrBusiness: 'Sattvik cafe', staffNeeded: '1 cook', area: 'Hebbal', finished: true } }) }));
    signInAs('call_agent');
    render();
    const bar = await screen.findByRole('group', { name: 'Quick replies' });
    await waitFor(() => expect(within(bar).getAllByRole('button').slice(0, 3).map((b) => b.textContent)).toEqual(['Business details', 'Confirm details', 'Ask for a short video']));
    await userEvent.click(within(bar).getByRole('button', { name: 'Confirm details' }));
    const box = screen.getByLabelText('Your reply') as HTMLTextAreaElement;
    expect(box.value).toContain('Business: Sattvik cafe');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText(/Fill in the blanks/)).toBeInTheDocument();
    expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(0);
    await userEvent.clear(box);
    await userEvent.click(within(bar).getByRole('button', { name: 'Business details' }));
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(1));
  });

  it('a second pick goes under what is already typed', async () => {
    mockApi(base());
    signInAs('call_agent');
    render();
    const box = (await screen.findByLabelText('Your reply')) as HTMLTextAreaElement;
    await userEvent.type(box, 'Hello Ravi');
    await userEvent.click(within(await screen.findByRole('group', { name: 'Quick replies' })).getByRole('button', { name: 'Ask what job and area' }));
    expect(box.value).toBe(`Hello Ravi\n${VACANCY}`);
  });

  it('"/" and a shortcut offers the ones that match; Enter takes the first instead of sending, a click takes any', async () => {
    const api = mockApi(base());
    signInAs('call_agent');
    render();
    const box = (await screen.findByLabelText('Your reply')) as HTMLTextAreaElement;
    await screen.findByRole('group', { name: 'Quick replies' });
    await userEvent.type(box, '/v');
    const list = screen.getByRole('listbox', { name: 'Quick replies that match' });
    expect(within(list).getAllByRole('option').map((o) => o.querySelector('.wa-quick-short')?.textContent)).toEqual(['/video', '/vacancy']);
    // While it is open, the row of buttons gives way to the matches.
    expect(screen.queryByRole('group', { name: 'Quick replies' })).not.toBeInTheDocument();
    await userEvent.type(box, '{Enter}');
    expect(box.value).toBe(VIDEO);
    expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(0);
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

    await userEvent.clear(box);
    await userEvent.type(box, '/VAC');
    await userEvent.click(within(screen.getByRole('listbox')).getByRole('option', { name: /vacancy/ }));
    expect(box.value).toBe(VACANCY);

    await userEvent.clear(box);
    await userEvent.type(box, '/zzz');
    expect(within(screen.getByRole('listbox')).getByText(/No quick reply starts with that/)).toBeInTheDocument();
    // "/zzz" matches nothing: Enter sends it like any text.
    await userEvent.type(box, '{Enter}');
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/reply')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/conversations/w1/reply')[0]!.body).toEqual({ text: '/zzz' });
  });

  it('outside the 24-hour window: no quick replies, the template picker shows as before', async () => {
    const api = mockApi(base({ 'GET /whatsapp/conversations/w1': thread({ windowOpen: false, windowEndsAt: '2026-11-10T05:00:00Z' }) }));
    signInAs('call_agent');
    render();
    expect(await screen.findByText('24-hour window closed — send a template')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Quick replies' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
    expect(api.calls('GET /whatsapp/quick-replies')).toHaveLength(0);
  });

  it('a chat the agent cannot write in shows no quick replies; a failed load leaves the composer working', async () => {
    const api = mockApi(base({ 'GET /whatsapp/conversations/w1': thread({ canAct: false, canLabel: false }) }));
    signInAs('call_agent');
    const view = render();
    await screen.findByRole('list', { name: 'Ravi Kumar' });
    expect(api.calls('GET /whatsapp/quick-replies')).toHaveLength(0);
    view.unmount();

    mockApi(base({ 'GET /whatsapp/quick-replies': { status: 500, body: { message: 'x' } } }));
    signInAs('call_agent');
    render();
    const box = (await screen.findByLabelText('Your reply')) as HTMLTextAreaElement;
    await userEvent.type(box, '/v');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Quick replies' })).not.toBeInTheDocument();
  });

  it('slashMatches and composerAfterPick', () => {
    expect(slashMatches(QUICK.rows, 'hello')).toBeNull();
    expect(slashMatches(QUICK.rows, '/ v')).toBeNull();
    expect(slashMatches(QUICK.rows, '/')?.map((r) => r.shortcut)).toEqual(['video', 'vacancy', 'paid']);
    expect(slashMatches(QUICK.rows, '/Pa ')?.map((r) => r.shortcut)).toEqual(['paid']);
    expect(composerAfterPick('', QUICK.rows[0]!, 1000)).toBe(VIDEO);
    expect(composerAfterPick('/vid', QUICK.rows[0]!, 1000)).toBe(VIDEO);
    expect(composerAfterPick('Hi ', QUICK.rows[0]!, 1000)).toBe(`Hi\n${VIDEO}`);
    expect(composerAfterPick('x'.repeat(995), QUICK.rows[0]!, 1000)).toHaveLength(1000);
  });
});

describe('chat labels Paid / Vacancy / Future', () => {
  it('the list shows each label as a small coloured tag next to the other tags', async () => {
    mockApi(base({ 'GET /whatsapp/conversations': { rows: [row({ labels: ['future', 'paid'] }), row({ id: 'w2', displayName: 'Amit Shah', labels: [] })], nextCursor: null } }));
    signInAs('call_agent');
    render('/call-agent/whatsapp');
    await screen.findByText('Amit Shah');
    const rows = document.querySelectorAll('.wa-row');
    const tags = within(rows[0] as HTMLElement);
    // The fixed order, whatever order the server sent.
    expect(Array.from((rows[0] as HTMLElement).querySelectorAll('.wa-label')).map((el) => el.textContent)).toEqual(['Paid', 'Future']);
    expect(tags.getByText('Paid')).toHaveClass('tag', 'wa-label', 'paid');
    expect(tags.getByText('Future')).toHaveClass('future');
    expect((rows[1] as HTMLElement).querySelectorAll('.wa-label')).toHaveLength(0);
  });

  it('the label chips filter the list on the server (label=), together with the other chips; a second tap clears', async () => {
    const api = mockApi(base());
    signInAs('call_agent');
    render('/call-agent/whatsapp');
    await screen.findByText('Ravi Kumar');
    const chips = screen.getByRole('group', { name: 'Show chats with this label' });
    expect(within(chips).getAllByRole('button').map((b) => b.textContent)).toEqual(['Paid', 'Vacancy', 'Future']);
    await userEvent.click(within(chips).getByRole('button', { name: 'Vacancy' }));
    expect(within(chips).getByRole('button', { name: 'Vacancy' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('label') === 'vacancy' && !c.query.get('filter'))).toBe(true));
    await userEvent.click(screen.getByRole('tab', { name: 'Unread' }));
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('label') === 'vacancy' && c.query.get('filter') === 'unread')).toBe(true));
    await userEvent.click(screen.getByRole('tab', { name: 'Closed' }));
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations').some((c) => c.query.get('label') === 'vacancy' && c.query.get('status') === 'closed')).toBe(true));
    const before = api.calls('GET /whatsapp/conversations').length;
    await userEvent.click(within(chips).getByRole('button', { name: 'Vacancy' }));
    await waitFor(() => expect(api.calls('GET /whatsapp/conversations').length).toBeGreaterThan(before));
    expect(api.calls('GET /whatsapp/conversations').at(-1)!.query.get('label')).toBeNull();
  });

  it('the chat header toggles a label (POST labels with on true / false)', async () => {
    const api = mockApi(base({
      'GET /whatsapp/conversations/w1': thread({ labels: ['paid'] }),
      'POST /whatsapp/conversations/w1/labels': { labels: ['paid', 'future'] },
    }));
    signInAs('call_agent');
    render();
    const group = await screen.findByRole('group', { name: 'Labels' });
    expect(within(group).getByRole('button', { name: /Paid/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(group).getByRole('button', { name: /Future/ })).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(within(group).getByRole('button', { name: /Future/ }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/labels')).toHaveLength(1));
    expect(api.calls('POST /whatsapp/conversations/w1/labels')[0]!.body).toEqual({ label: 'future', on: true });
    await userEvent.click(within(group).getByRole('button', { name: /Paid/ }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/labels')).toHaveLength(2));
    expect(api.calls('POST /whatsapp/conversations/w1/labels')[1]!.body).toEqual({ label: 'paid', on: false });
  });

  it('without canLabel the labels show as tags only; a refusal shows its message', async () => {
    mockApi(base({ 'GET /whatsapp/conversations/w1': thread({ labels: ['vacancy'], canLabel: false, canAct: false }) }));
    signInAs('call_agent');
    const view = render();
    await screen.findByRole('list', { name: 'Ravi Kumar' });
    expect(screen.queryByRole('group', { name: 'Labels' })).not.toBeInTheDocument();
    expect(document.querySelector('.wa-chat-head .wa-label.vacancy')).toHaveTextContent('Vacancy');
    view.unmount();

    mockApi(base({ 'POST /whatsapp/conversations/w1/labels': { status: 403, body: { statusCode: 403, message: 'This conversation is with another agent.' } } }));
    signInAs('call_agent');
    render();
    await userEvent.click(within(await screen.findByRole('group', { name: 'Labels' })).getByRole('button', { name: /Paid/ }));
    expect(await screen.findByText('This conversation is with another agent.')).toBeInTheDocument();
  });

  it('a closed chat keeps its labels and a senior can still change them', async () => {
    const api = mockApi(base({
      'GET /whatsapp/conversations/w1': thread({ status: 'closed', outcome: 'registered', canAct: false, labels: ['paid'], canLabel: true }),
      'POST /whatsapp/conversations/w1/labels': { labels: [] },
    }));
    signInAs('team_lead');
    renderScreen(<WhatsAppTab />, { portal: 'team-lead', path: '/team-lead/whatsapp?c=w1', route: '/team-lead/whatsapp', now: NOW });
    const group = await screen.findByRole('group', { name: 'Labels' });
    await userEvent.click(within(group).getByRole('button', { name: /Paid/ }));
    await waitFor(() => expect(api.calls('POST /whatsapp/conversations/w1/labels')[0]!.body).toEqual({ label: 'paid', on: false }));
  });
});
