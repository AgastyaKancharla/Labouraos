import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { mockApi, renderScreen, signInAs } from '../../../test/utils';
import { appChatUnreadFrom } from '../../../portals/badges';
import { NOW } from '../_lib/fixtures';
import AppChatScreen from './index';
import { normaliseDetail, normaliseList } from './api';
import { buttonLabel, languageChip, tappedLabel } from './helpers';

// App chats (owner, 21 Dec 2026; docs/plans/app-chat-2026-12-21.md). NOW is Wed 11 Nov 2026, 11:30 IST (06:00 UTC).

const row = (over: Record<string, unknown> = {}) => ({
  id: 'c1',
  profileKind: 'job_seeker',
  profileId: 'js1',
  profileCode: 'JS-00012',
  displayName: 'Ravi',
  language: 'kn',
  status: 'waiting',
  handoffTopic: 'talk_to_person',
  waitingSince: '2026-11-11T05:48:00Z',
  assignedTo: null,
  lastMessage: { text: 'I need help with my payment', at: '2026-11-11T05:47:00Z' },
  ...over,
});

const messages = [
  {
    id: 'm1', sender: 'bot', body: null, textKey: 'appchat.bot.greeting', params: { name: 'Ravi' }, englishText: 'Hello Ravi! How can we help?',
    buttons: [
      { id: 'js_signup_status', labelKey: 'appchat.btn.js_signup_status', kind: 'action' },
      { id: 'talk_to_person', labelKey: 'appchat.btn.talk_to_person', kind: 'action' },
    ],
    createdAt: '2026-11-11T05:40:00Z',
  },
  { id: 'm2', sender: 'customer', body: null, tappedButtonId: 'js_signup_status', createdAt: '2026-11-11T05:41:00Z' },
  { id: 'm3', sender: 'bot', body: null, textKey: 'appchat.bot.js.signupNext', params: { step: 'selfie' }, englishText: 'Your next step is the selfie.', buttons: null, createdAt: '2026-11-11T05:41:01Z' },
  { id: 'm4', sender: 'customer', body: 'I need help with my payment', createdAt: '2026-11-11T05:47:00Z' },
  { id: 'm5', sender: 'system', body: null, textKey: 'appchat.sys.handoffNow', englishText: 'An agent will reply soon.', createdAt: '2026-11-11T05:48:00Z' },
];

/** The server's answer for one chat. A phone field is included on purpose: the screen must never show it. */
const detail = (over: Record<string, unknown> = {}, extra: unknown[] = []) => ({
  conversation: { ...row(), phone: '98765 43210', ...over },
  messages: [...messages, ...extra],
});

const overview = {
  waiting: 1,
  agents: [
    { id: 'staff-off', code: 'CA-0050', name: 'Arun Gowda', onShift: false, open: 0, waiting: 0 },
    { id: 'staff-on', code: 'CA-0051', name: 'Kavya Rao', onShift: true, open: 2, waiting: 0 },
  ],
};

const renderAs = (portal: 'call-agent' | 'team-lead' | 'manager' | 'ceo', query = '') =>
  renderScreen(<AppChatScreen />, { portal, path: `/${portal}/app-chats${query}`, route: `/${portal}/app-chats`, now: NOW });

describe('App chats: the list', () => {
  it('shows the Waiting / Mine / All tabs and rows with the ID code, first name, language, topic, waiting time and agent', async () => {
    const api = mockApi({
      'GET /app-chat/conversations': ({ url }: { url: URL }) =>
        url.searchParams.get('status') === 'mine'
          ? { rows: [row({ id: 'c2', profileCode: 'BZ-00007', profileKind: 'business', displayName: 'Suma', language: 'en', status: 'with_agent', handoffTopic: 'refund', waitingSince: null, assignedTo: { id: 'staff-ca', name: 'Deepa Nair', code: 'CA-0042' } })] }
          : [row(), row({ id: 'c3', profileCode: 'RF-00003', profileKind: 'referral', displayName: 'Manju', language: 'hi', handoffTopic: 'fraud', waitingSince: '2026-11-11T05:20:00Z', assignedTo: { id: 'staff-x', name: 'Kavya Rao' } })],
    });
    signInAs('call_agent');
    renderAs('call-agent');

    for (const name of ['Waiting', 'Mine', 'All']) expect(screen.getByRole('tab', { name })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Waiting' })).toHaveAttribute('aria-selected', 'true');

    const first = await screen.findByRole('button', { name: /JS-00012/ });
    expect(within(first).getByText('JS-00012')).toBeInTheDocument();
    expect(within(first).getByText(/Ravi/)).toBeInTheDocument();
    expect(within(first).getByText('KN')).toHaveAttribute('title', 'Language: Kannada');
    expect(within(first).getByText('Talk to a person')).toBeInTheDocument();
    expect(within(first).getByText('Waiting 12 min')).toHaveClass('ta');
    expect(within(first).getByText('Not assigned')).toBeInTheDocument();
    expect(within(first).getByText('I need help with my payment')).toBeInTheDocument();

    const second = screen.getByRole('button', { name: /RF-00003/ });
    expect(within(second).getByText('HI')).toBeInTheDocument();
    expect(within(second).getByText('Fraud report')).toHaveClass('tr');
    expect(within(second).getByText('Waiting 40 min')).toHaveClass('tr');
    expect(within(second).getByText('With Kavya Rao')).toBeInTheDocument();
    expect(api.calls('GET /app-chat/conversations')[0]!.query.get('status')).toBe('waiting');

    await userEvent.click(screen.getByRole('tab', { name: 'Mine' }));
    expect(await screen.findByRole('button', { name: /BZ-00007/ })).toBeInTheDocument();
    expect(screen.getByText('Refund')).toBeInTheDocument();
    expect(screen.getByText('With Deepa Nair')).toBeInTheDocument();
    expect(api.calls('GET /app-chat/conversations').some((c) => c.query.get('status') === 'mine')).toBe(true);
  });

  it('says when nobody is waiting', async () => {
    mockApi({ 'GET /app-chat/conversations': { rows: [] } });
    signInAs('call_agent');
    renderAs('call-agent');
    expect(await screen.findByText('Nobody is waiting right now.')).toBeInTheDocument();
  });
});

describe('App chats: one chat', () => {
  it('shows the whole history: bot messages from englishText, the button tapped, typed text and system lines; never the phone number', async () => {
    mockApi({
      'GET /app-chat/conversations': [row()],
      'GET /app-chat/conversations/c1': detail(),
    });
    signInAs('call_agent');
    renderAs('call-agent', '?c=c1');

    const chat = await screen.findByRole('list', { name: 'Ravi' });
    expect(within(chat).getByText('Hello Ravi! How can we help?')).toBeInTheDocument();
    expect(within(chat).getByText('Your next step is the selfie.')).toBeInTheDocument();
    expect(within(chat).queryByText('appchat.bot.greeting')).not.toBeInTheDocument();
    // The buttons the bot offered, and the one the customer tapped.
    expect(within(chat).getByRole('list', { name: 'Buttons offered' })).toHaveTextContent('Talk to a person');
    expect(within(chat).getByText('tapped: Where is my sign-up?')).toBeInTheDocument();
    expect(within(chat).getByText('I need help with my payment')).toBeInTheDocument();
    expect(within(chat).getByText('An agent will reply soon.')).toBeInTheDocument();
    expect(within(chat).getAllByText('Bot')).toHaveLength(2);
    expect(document.body.textContent).not.toMatch(/98765|43210/);
  });

  it('Take shows for a call agent on a waiting chat nobody has, and posts take', async () => {
    const api = mockApi({
      'GET /app-chat/conversations': [row()],
      'GET /app-chat/conversations/c1': detail(),
      'POST /app-chat/conversations/c1/take': { ok: true },
    });
    signInAs('call_agent');
    renderAs('call-agent', '?c=c1');
    const take = await screen.findByRole('button', { name: 'Take it' });
    // Not his yet: no reply box, no Assign.
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
    expect(screen.getByText('Take this chat to reply.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Give this chat to')).not.toBeInTheDocument();
    await userEvent.click(take);
    await waitFor(() => expect(api.calls('POST /app-chat/conversations/c1/take')).toHaveLength(1));
    expect(await screen.findByText('It is yours now')).toBeInTheDocument();
  });

  it('no Take on a chat that already has an agent', async () => {
    mockApi({
      'GET /app-chat/conversations': [row()],
      'GET /app-chat/conversations/c1': detail({ status: 'with_agent', assignedTo: { id: 'staff-x', name: 'Kavya Rao' } }),
    });
    signInAs('call_agent');
    renderAs('call-agent', '?c=c1');
    expect(await screen.findByText('This chat is with another agent.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take it' })).not.toBeInTheDocument();
  });

  it('the agent who has the chat replies: the text is posted and the box clears', async () => {
    const api = mockApi({
      'GET /app-chat/conversations': [row()],
      'GET /app-chat/conversations/c1': detail({ status: 'with_agent', waitingSince: null, assignedTo: { id: 'staff-ca', name: 'Deepa Nair' } }, [
        { id: 'm6', sender: 'agent', staffId: 'staff-ca', staffName: 'Deepa Nair', body: 'Hi Ravi, I am looking at it.', createdAt: '2026-11-11T05:50:00Z' },
      ]),
      'POST /app-chat/conversations/c1/reply': { ok: true },
    });
    signInAs('call_agent');
    renderAs('call-agent', '?c=c1');
    const box = await screen.findByLabelText('Your reply');
    expect(screen.getByText('Hi Ravi, I am looking at it.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Take it' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled();
    await userEvent.type(box, '  Your payment is confirmed  ');
    await userEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(api.calls('POST /app-chat/conversations/c1/reply')[0]!.body).toEqual({ text: 'Your payment is confirmed' }));
    await waitFor(() => expect(box).toHaveValue(''));
    expect(box).toHaveAttribute('maxlength', '1000');
  });

  it('Close asks first, then posts close', async () => {
    const api = mockApi({
      'GET /app-chat/conversations': [row()],
      'GET /app-chat/conversations/c1': detail({ status: 'with_agent', assignedTo: { id: 'staff-ca', name: 'Deepa Nair' } }),
      'POST /app-chat/conversations/c1/close': { ok: true },
    });
    signInAs('call_agent');
    renderAs('call-agent', '?c=c1');
    await userEvent.click(await screen.findByRole('button', { name: 'Close chat' }));
    const dialog = await screen.findByRole('dialog');
    expect(api.calls('POST /app-chat/conversations/c1/close')).toHaveLength(0);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close chat' }));
    await waitFor(() => expect(api.calls('POST /app-chat/conversations/c1/close')).toHaveLength(1));
  });

  it('Assign shows for a Team Lead (no Take), lists on-shift agents first and posts the staff id', async () => {
    const api = mockApi({
      'GET /app-chat/conversations': [row()],
      'GET /app-chat/conversations/c1': detail(),
      'GET /whatsapp/overview': overview,
      'POST /app-chat/conversations/c1/assign': { ok: true },
    });
    signInAs('team_lead');
    renderAs('team-lead', '?c=c1');
    const picker = await screen.findByLabelText('Give this chat to');
    expect(screen.queryByRole('button', { name: 'Take it' })).not.toBeInTheDocument();
    expect(await screen.findByRole('link', { name: 'Open JS-00012' })).toHaveAttribute('href', '/team-lead/job-seekers/js1');
    await waitFor(() => expect(picker.querySelectorAll('option').length).toBeGreaterThan(1));
    const options = Array.from(picker.querySelectorAll('option')).map((o) => o.textContent ?? '').filter((x) => /CA-/.test(x));
    expect(options).toEqual(['Kavya Rao (CA-0051) · on shift', 'Arun Gowda (CA-0050) · off shift']);
    await userEvent.selectOptions(picker, 'staff-on');
    await userEvent.click(screen.getByRole('button', { name: 'Assign' }));
    await waitFor(() => expect(api.calls('POST /app-chat/conversations/c1/assign')[0]!.body).toEqual({ staffId: 'staff-on' }));
    expect(await screen.findByText('Given to Kavya Rao')).toBeInTheDocument();
  });

  it('Assign shows for a Manager and the CEO, never for a call agent', async () => {
    for (const [role, portal] of [['manager', 'manager'], ['ceo', 'ceo']] as const) {
      mockApi({ 'GET /app-chat/conversations': [row()], 'GET /app-chat/conversations/c1': detail(), 'GET /whatsapp/overview': overview });
      signInAs(role);
      const { unmount } = renderAs(portal, '?c=c1');
      expect(await screen.findByLabelText('Give this chat to')).toBeInTheDocument();
      unmount();
    }
    const api = mockApi({ 'GET /app-chat/conversations': [row()], 'GET /app-chat/conversations/c1': detail({ assignedTo: { id: 'staff-ca', name: 'Deepa Nair' }, status: 'with_agent' }) });
    signInAs('call_agent');
    renderAs('call-agent', '?c=c1');
    expect(await screen.findByLabelText('Your reply')).toBeInTheDocument();
    expect(screen.queryByLabelText('Give this chat to')).not.toBeInTheDocument();
    expect(api.calls('GET /whatsapp/overview')).toHaveLength(0);
  });

  it('a closed chat has no reply box, Take, Close or Assign', async () => {
    mockApi({ 'GET /app-chat/conversations': [row()], 'GET /app-chat/conversations/c1': detail({ status: 'closed', assignedTo: { id: 'staff-tl', name: 'Ravi Shankar' } }), 'GET /whatsapp/overview': overview });
    signInAs('team_lead');
    renderAs('team-lead', '?c=c1');
    expect(await screen.findByText('This chat is closed.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Your reply')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Close chat' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Give this chat to')).not.toBeInTheDocument();
  });
});

describe('App chats: the nav badge', () => {
  it('shows the count from GET /app-chat/unread next to WhatsApp', async () => {
    mockApi({ 'GET /app-chat/unread': { conversations: 3 }, 'GET /app-chat/conversations': [] });
    signInAs('call_agent');
    renderAs('call-agent');
    const link = await screen.findByRole('link', { name: /App chats/ });
    await waitFor(() => expect(link).toHaveTextContent('3'));
    expect(link).toHaveAttribute('href', '/call-agent/app-chats');
  });

  it('reads the count whatever the server names it', () => {
    expect(appChatUnreadFrom(4)).toBe(4);
    expect(appChatUnreadFrom({ count: 2 })).toBe(2);
    expect(appChatUnreadFrom({ unread: 5 })).toBe(5);
    expect(appChatUnreadFrom({ waiting: 1 })).toBe(1);
    expect(appChatUnreadFrom(null)).toBe(0);
  });
});

describe('App chats: reading the server leniently', () => {
  it('takes an array or { rows }, and { conversation, messages } or a flat conversation with messages', () => {
    expect(normaliseList([row()]).map((r) => r.id)).toEqual(['c1']);
    expect(normaliseList({ rows: [row(), { nope: true }] }).map((r) => r.id)).toEqual(['c1']);
    const flat = normaliseDetail({ ...row(), messages: [...messages].reverse() });
    expect(flat?.messages.map((m) => m.id)).toEqual(['m1', 'm2', 'm3', 'm4', 'm5']);
    expect(normaliseDetail(detail())?.profileCode).toBe('JS-00012');
    // The kind follows from the ID code when it is missing.
    expect(normaliseList([row({ profileKind: undefined, profileCode: 'BZ-00009' })])[0]!.profileKind).toBe('business');
  });

  it('labels buttons in English: the server label first, then ours, then the id in words', () => {
    expect(buttonLabel({ id: 'talk_to_person', label: null, labelKey: 'appchat.btn.talk_to_person' })).toBe('Talk to a person');
    expect(buttonLabel({ id: 'x', label: 'From the server', labelKey: null })).toBe('From the server');
    expect(buttonLabel({ id: 'brand_new_thing', label: null, labelKey: null })).toBe('Brand new thing');
    const parsed = normaliseDetail(detail())!;
    expect(tappedLabel(parsed.messages, 1)).toBe('Where is my sign-up?');
    expect(languageChip('ml')).toBe('ML');
  });
});
