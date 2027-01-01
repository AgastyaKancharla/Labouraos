import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { ChatPage } from '@/api/types';
import { ApiError } from '@/api/errors';
import { searchParams } from '@/test/expo-router-mock';
import { account, bizProfile } from '@/test/fixtures';
import { fakeApi, renderWithApp } from '@/test/render';
import { V2Provider } from '../store';
import LiveX5Chat from './LiveX5Chat';

jest.mock('expo-router', () => require('@/test/expo-router-mock'));

const line = (id: string, sender: 'customer' | 'assistant' | 'staff', text: string, over = {}) => ({ id, sender, text, at: '2026-12-28T05:30:00.000Z', reported: false, name: sender === 'staff' ? 'Asha' : null, ...over });
const page = (over: Partial<ChatPage> = {}): ChatPage => ({ assistant: { on: true, agreed: false, company: 'Anthropic' }, team: { open: true, nextOpensAt: null }, unread: 0, chat: null, ...over });
const show = (api: ReturnType<typeof fakeApi>) => renderWithApp(<V2Provider><LiveX5Chat /></V2Provider>, { api, account: account({ profiles: [bizProfile] }) });
const type = async (text: string) => {
  await fireEvent.changeText(await screen.findByTestId('x5-input'), text);
  await fireEvent.press(screen.getByTestId('x5-send'));
};

beforeEach(() => {
  jest.clearAllMocks();
  searchParams.current = {};
});

describe('chat with Laboura', () => {
  it('says first that a computer answers and who it belongs to; nothing can be typed before the choice', async () => {
    const answered = page({ assistant: { on: true, agreed: true, company: 'Anthropic' }, chat: { id: 'c', status: 'assistant', messages: [line('1', 'customer', 'When do I pay?'), line('2', 'assistant', 'After both of you are interested.')] } });
    const api = fakeApi({ chat: async () => page(), sendChat: async () => answered, reportAnswer: async () => page({ ...answered, chat: { ...answered.chat!, messages: [line('2', 'assistant', 'After both of you are interested.', { reported: true })] } }) });
    await show(api);
    expect(await screen.findByTestId('x5-ask-first')).toHaveTextContent(/computer.*Anthropic.*We never send it your number, address or ID/);
    expect(screen.queryByTestId('x5-input')).toBeNull();
    await fireEvent.press(screen.getByTestId('x5-agree'));
    await type('When do I pay?');
    await waitFor(() => expect(api.sendChat).toHaveBeenCalledWith({ text: 'When do I pay?', profileId: 'p-biz', language: 'en', assistantAgreed: true }));
    expect(await screen.findByText('After both of you are interested.')).toBeTruthy();
    expect(screen.getByText('Assistant (computer)')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('x5-report-2'));
    expect(await screen.findByTestId('x5-reported-2')).toBeTruthy();
  });

  it('straight to a person: the message goes to the team, never to the assistant, and it says when they are back', async () => {
    const away = { open: false, nextOpensAt: '2026-12-28T03:30:00.000Z' };
    const api = fakeApi({ chat: async () => page({ team: away }), sendChat: async () => page({ team: away, chat: { id: 'c', status: 'waiting', messages: [line('1', 'customer', 'Hello')] } }) });
    await show(api);
    await fireEvent.press(await screen.findByTestId('x5-person-first'));
    await type('Hello');
    await waitFor(() => expect(api.sendChat).toHaveBeenCalledWith({ text: 'Hello', profileId: 'p-biz', language: 'en', toTeam: true }));
    expect(await screen.findByTestId('x5-waiting')).toHaveTextContent(/away now\. A person answers from .*9:00 AM\. Your message is saved/);
  });

  it('with the assistant off there is no question about it, and a staff answer is marked read', async () => {
    const api = fakeApi({ chat: async () => page({ assistant: { on: false, agreed: false, company: 'Anthropic' }, unread: 1, chat: { id: 'c', status: 'with_staff', messages: [line('1', 'customer', 'Hello'), line('2', 'staff', 'Hello, this is Asha')] } }), chatRead: async () => undefined });
    await show(api);
    expect(await screen.findByText('Asha from Laboura')).toBeTruthy();
    expect(screen.queryByTestId('x5-ask-first')).toBeNull();
    await waitFor(() => expect(api.chatRead).toHaveBeenCalled());
  });

  it('a message that did not go stays in the box', async () => {
    const api = fakeApi({
      chat: async () => page({ assistant: { on: false, agreed: false, company: 'Anthropic' } }),
      sendChat: async () => {
        throw new ApiError({ status: 0, messages: [], body: {} });
      },
    });
    await show(api);
    await type('My long question');
    expect(await screen.findByTestId('x5-error')).toBeTruthy();
    expect(screen.getByTestId('x5-input').props.value).toBe('My long question');
  });
});
