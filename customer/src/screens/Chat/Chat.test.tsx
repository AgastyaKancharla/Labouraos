import { fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import type { CustomerApi } from '@/api/customerApi';
import { apiErrorFromBody } from '@/api/errors';
import type { ChatButton, ChatConversation, ChatMessage, ChatStep } from '@/api/types';
import { translate } from '@/i18n/translate';
import { account, jsProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import Chat from '.';
import { buttonLabel, hourLabel, mergeMessages, messageText, nextConversation } from './chatText';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

beforeEach(() => jest.clearAllMocks());

const msg = (over: Partial<ChatMessage> & Pick<ChatMessage, 'id' | 'sender'>): ChatMessage => ({
  body: null,
  textKey: null,
  params: null,
  buttons: null,
  createdAt: '2026-12-21T05:00:00.000Z',
  tappedButtonId: null,
  ...over,
});
const conv = (status: ChatConversation['status'] = 'bot', agentFirstName: string | null = null): ChatConversation => ({ id: 'c1', status, agentFirstName, language: 'en' });
const btn = (id: string, kind: ChatButton['kind'] = 'action', route?: string): ChatButton => ({ id, labelKey: `appchat.btn.${id}`, kind, ...(route ? { route } : {}) });

const greeting: ChatStep = {
  conversation: conv(),
  messages: [
    msg({ id: 'm1', sender: 'bot', textKey: 'appchat.bot.greeting', params: { name: 'Ravi' } }),
    msg({ id: 'm2', sender: 'bot', textKey: 'appchat.bot.menuPrompt', buttons: [btn('js_signup_status'), btn('js_change_name'), btn('call_me_back'), btn('report_fraud'), btn('talk_to_person')] }),
  ],
};

function chatApi(overrides: Partial<CustomerApi> = {}) {
  return fakeApi({
    chat: async () => ({ conversation: null, messages: [], hours: { from: '10:00', to: '18:00', openNow: true } }),
    chatStart: async () => greeting,
    chatUpdates: async () => ({ conversation: null, messages: [] }),
    ...overrides,
  });
}

const open = (api: ReturnType<typeof fakeApi>, pollMs?: number) =>
  renderWithApp(<Chat pollMs={pollMs} />, { api, account: account({ profiles: [jsProfile] }), activeProfileId: jsProfile.id });

describe('Chat with us (in-app chat, 21 Dec 2026)', () => {
  it('starts the chat in the app language and shows the greeting, the menu and the hours', async () => {
    const api = chatApi();
    await open(api);
    expect(await screen.findByTestId('chat-msg-m1')).toHaveTextContent(/Laboura assistant.*Hello Ravi! I am the Laboura assistant\./);
    expect(api.chatStart).toHaveBeenCalledWith(jsProfile.id, 'en');
    expect(screen.getByTestId('chat-btn-js_signup_status')).toHaveTextContent(/Where is my sign-up\?/);
    expect(screen.getByTestId('chat-btn-report_fraud')).toHaveTextContent(/Report fraud/);
    // Talk to a person is the button that is always there, not a chip too.
    expect(screen.queryByTestId('chat-btn-talk_to_person')).toBeNull();
    expect(await screen.findByTestId('chat-talk')).toHaveTextContent(/Talk to a person/);
    expect(await screen.findByTestId('chat-hours')).toHaveTextContent(/Our team is online 10 AM to 6 PM/);
  });

  it('a button posts the tap and shows the reply; a screen button opens that screen without asking the server', async () => {
    const api = chatApi({
      chatTap: async () => ({
        conversation: conv(),
        messages: [
          msg({ id: 'm3', sender: 'customer', tappedButtonId: 'js_signup_status', createdAt: '2026-12-21T05:01:00.000Z' }),
          msg({
            id: 'm4',
            sender: 'bot',
            textKey: 'appchat.bot.js.signupNext',
            params: { step: 'selfie' },
            buttons: [btn('open_screen', 'route', `/verify/registration?profileId=${jsProfile.id}`), btn('menu'), btn('talk_to_person')],
            createdAt: '2026-12-21T05:01:00.000Z',
          }),
        ],
      }),
    });
    await open(api);
    await fireEvent.press(await screen.findByTestId('chat-btn-js_signup_status'));
    expect(api.chatTap).toHaveBeenCalledWith(jsProfile.id, 'js_signup_status');
    expect(await screen.findByTestId('chat-msg-m4')).toHaveTextContent(/Your next step: take a selfie\. Tap below to do it now\./);
    expect(screen.getByTestId('chat-msg-m3')).toHaveTextContent(/Where is my sign-up\?/);
    // Only the latest bot message has buttons.
    expect(screen.queryByTestId('chat-btn-js_change_name')).toBeNull();
    expect(screen.getByTestId('chat-btn-menu')).toHaveTextContent(/Main menu/);

    await fireEvent.press(screen.getByTestId('chat-btn-open_screen'));
    expect(router.push).toHaveBeenCalledWith(`/verify/registration?profileId=${jsProfile.id}`);
    expect(api.chatTap).toHaveBeenCalledTimes(1);
  });

  it('Talk to a person hands the chat over and shows the waiting line', async () => {
    const api = chatApi({
      chatTap: async () => ({
        conversation: conv('waiting'),
        messages: [
          msg({ id: 'm3', sender: 'customer', tappedButtonId: 'talk_to_person', createdAt: '2026-12-21T05:01:00.000Z' }),
          msg({ id: 'm4', sender: 'system', textKey: 'appchat.sys.handoffNow', createdAt: '2026-12-21T05:01:00.000Z' }),
        ],
      }),
    });
    await open(api);
    await fireEvent.press(await screen.findByTestId('chat-talk'));
    expect(api.chatTap).toHaveBeenCalledWith(jsProfile.id, 'talk_to_person');
    expect(await screen.findByTestId('chat-status')).toHaveTextContent(/Waiting for our team/);
    expect(screen.getByTestId('chat-msg-m4')).toHaveTextContent(/An agent will reply soon\./);
    expect(screen.queryByTestId('chat-talk')).toBeNull();
    expect(screen.queryByTestId('chat-btn-js_signup_status')).toBeNull();
    expect(screen.getByTestId('chat-end')).toBeTruthy();
  });

  it('in the middle of a name change, Talk to a person hands over at once', async () => {
    const api = chatApi({
      chatStart: async () => ({ conversation: conv(), messages: [msg({ id: 'm1', sender: 'bot', textKey: 'appchat.bot.askName', buttons: [btn('cancel', 'cancel')] })] }),
      chatTap: jest.fn(async (_profileId: string, buttonId: string) =>
        buttonId === 'cancel'
          ? { conversation: conv(), messages: [msg({ id: 'm2', sender: 'bot', textKey: 'appchat.bot.cancelled', buttons: [btn('menu'), btn('talk_to_person')], createdAt: '2026-12-21T05:01:00.000Z' })] }
          : { conversation: conv('waiting'), messages: [msg({ id: 'm3', sender: 'system', textKey: 'appchat.sys.handoffNow', createdAt: '2026-12-21T05:02:00.000Z' })] },
      ),
    });
    await open(api);
    expect(await screen.findByTestId('chat-btn-cancel')).toHaveTextContent(/Cancel/);
    await fireEvent.press(screen.getByTestId('chat-talk'));
    expect(await screen.findByTestId('chat-status')).toHaveTextContent(/Waiting for our team/);
    expect(api.chatTap.mock.calls.map((c) => c[1])).toEqual(['talk_to_person']);
  });

  it('typed text is sent (trimmed) and the box empties', async () => {
    const api = chatApi({
      chatMessage: async (_profileId, text) => ({
        conversation: conv(),
        messages: [
          msg({ id: 'm3', sender: 'customer', body: text, createdAt: '2026-12-21T05:01:00.000Z' }),
          msg({ id: 'm4', sender: 'bot', textKey: 'appchat.bot.notUnderstood', buttons: [btn('menu'), btn('talk_to_person')], createdAt: '2026-12-21T05:01:00.000Z' }),
        ],
      }),
    });
    await open(api);
    await screen.findByTestId('chat-msg-m2');
    await fireEvent.changeText(screen.getByTestId('chat-input'), '  Where is my payment?  ');
    await fireEvent.press(screen.getByTestId('chat-send'));
    expect(api.chatMessage).toHaveBeenCalledWith(jsProfile.id, 'Where is my payment?');
    expect(await screen.findByTestId('chat-msg-m3')).toHaveTextContent(/Where is my payment\?/);
    expect(screen.getByTestId('chat-msg-m4')).toHaveTextContent(/for now I understand only the buttons/);
    expect(screen.getByTestId('chat-input').props.value).toBe('');
  });

  it('an old button says so in plain words', async () => {
    const api = chatApi({
      chatTap: async () => {
        throw apiErrorFromBody(409, { statusCode: 409, message: 'stale', details: { code: 'CHAT_BUTTON_STALE' } });
      },
    });
    await open(api);
    await fireEvent.press(await screen.findByTestId('chat-btn-js_signup_status'));
    expect(await screen.findByTestId('chat-error')).toHaveTextContent(/That button is old/);
  });

  it("an agent's reply arrives by asking for updates after the last message", async () => {
    const api = chatApi({
      chatStart: async () => ({ conversation: conv('waiting'), messages: [...greeting.messages, msg({ id: 'm3', sender: 'system', textKey: 'appchat.sys.handoffNow' })] }),
      chatUpdates: jest.fn(async (_profileId: string, after: string | null) =>
        after === 'm3'
          ? {
              conversation: conv('with_agent', 'Asha'),
              messages: [
                msg({ id: 'm4', sender: 'system', textKey: 'appchat.sys.agentJoined', params: { name: 'Asha' }, createdAt: '2026-12-21T05:03:00.000Z' }),
                msg({ id: 'm5', sender: 'agent', body: 'Hello, how can I help?', createdAt: '2026-12-21T05:03:00.000Z' }),
              ],
            }
          : { conversation: conv('with_agent', 'Asha'), messages: [] },
      ),
    });
    await open(api, 50);
    expect(await screen.findByTestId('chat-msg-m5')).toHaveTextContent(/Agent Asha.*Hello, how can I help\?/);
    expect(api.chatUpdates).toHaveBeenCalledWith(jsProfile.id, 'm3');
    expect(screen.getByTestId('chat-msg-m4')).toHaveTextContent(/Asha from Laboura joined the chat\./);
    expect(screen.getByTestId('chat-status')).toHaveTextContent(/You are chatting with Asha from Laboura/);
  });
});

describe('chat words (the plan\'s param conventions)', () => {
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string | number>) => translate('en', key, params);

  it('time, money, step and refund params; an unknown key never shows raw', () => {
    expect(messageText(t, msg({ id: 'a', sender: 'bot', textKey: 'appchat.bot.js.interview', params: { business: 'Test Bakery', at: '2026-12-22T05:30:00.000Z' } }))).toBe(
      'Your interview is at Test Bakery on Tue 22 Dec at 11:00 AM.',
    );
    expect(messageText(t, msg({ id: 'b', sender: 'bot', textKey: 'appchat.bot.ref.earnings', params: { duePaise: 15_000, approvedPaise: 0, paidPaise: 30_000 } }))).toBe('Due: ₹150. Approved: ₹0. Paid: ₹300.');
    expect(messageText(t, msg({ id: 'b2', sender: 'bot', textKey: 'appchat.bot.ref.payoutFailed', params: { amountPaise: 15_000 } }))).toBe(
      'Payment failed: ₹150 could not be paid to your UPI. Check your UPI details in Earnings. We pay it again once they are right.',
    );
    expect(messageText(t, msg({ id: 'c', sender: 'bot', textKey: 'appchat.bot.js.refundStatus', params: { refund: 'paid' } }))).toBe('Your refund: Paid.');
    expect(messageText(t, msg({ id: 'd', sender: 'bot', textKey: 'appchat.bot.somethingNew' }))).toBe(t('appchat.ui.unknown'));
    expect(messageText(t, msg({ id: 'e', sender: 'bot', textKey: 'appchat.bot.greeting', params: { name: '' } }))).toBe('Hello! I am the Laboura assistant.');
    expect(messageText(t, msg({ id: 'f', sender: 'customer', tappedButtonId: 'menu' }))).toBe('Main menu');
    expect(messageText(t, msg({ id: 'g', sender: 'customer', tappedButtonId: 'made_up' }))).toBeNull();
    expect(translate('kn', 'appchat.bot.js.signupNext', { step: translate('kn', 'appchat.step.payment') })).toMatch(/₹499/);
  });

  it('button labels, hours, merging and the status from new messages', () => {
    expect(buttonLabel(t, { id: 'new_thing', labelKey: 'appchat.btn.new_thing', kind: 'action' })).toBeNull();
    expect(buttonLabel(t, { id: 'new_screen', labelKey: 'appchat.btn.new_screen', kind: 'route', route: '/home' })).toBe('Open');
    expect([hourLabel('10:00'), hourLabel('18:00'), hourLabel('09:30')]).toEqual(['10 AM', '6 PM', '9:30 AM']);
    const a = msg({ id: 'a', sender: 'bot', createdAt: '2026-12-21T05:00:00.000Z' });
    const b = msg({ id: 'b', sender: 'customer', createdAt: '2026-12-21T05:01:00.000Z' });
    expect(mergeMessages([a, b], [b, msg({ id: 'c', sender: 'agent', createdAt: '2026-12-21T05:02:00.000Z' })]).map((m) => m.id)).toEqual(['a', 'b', 'c']);
    expect(nextConversation(conv('waiting'), null, [msg({ id: 'j', sender: 'system', textKey: 'appchat.sys.agentJoined', params: { name: 'Asha' } })])).toEqual(conv('with_agent', 'Asha'));
    expect(nextConversation(conv('with_agent', 'Asha'), null, [msg({ id: 'k', sender: 'system', textKey: 'appchat.sys.closedByAgent' })])?.status).toBe('closed');
  });
});
