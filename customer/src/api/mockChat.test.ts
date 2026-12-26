import { ApiError } from './errors';
import { mockChatApi } from './mockChat';

/** The pretend chat (EXPO_PUBLIC_API_MODE=mock): its bot answers like the server's. */
function pretend() {
  const rename = jest.fn();
  const addCallback = jest.fn();
  const api = mockChatApi({
    wait: async <T,>(value: T | (() => T)) => (typeof value === 'function' ? (value as () => T)() : value),
    fail: (status, code, message) => new ApiError({ status, messages: [message], body: { statusCode: status, code, message } }),
    home: () => undefined,
    kind: () => 'job_seeker',
    firstName: () => 'Ravi',
    rename,
    addCallback,
    agentDelayMs: 60_000,
  });
  return { api, rename, addCallback };
}

describe('the pretend chat', () => {
  it('greets with the menu, changes a name after Confirm, and refuses an old button', async () => {
    const { api, rename } = pretend();
    const started = await api.chatStart('p-1', 'kn');
    expect(started.conversation).toMatchObject({ status: 'bot', language: 'kn' });
    expect(started.messages.map((m) => m.textKey)).toEqual(['appchat.bot.greeting', 'appchat.bot.menuPrompt']);
    expect(started.messages[1].buttons?.map((b) => b.id)).toContain('js_change_name');

    const asked = await api.chatTap('p-1', 'js_change_name');
    expect(asked.messages.map((m) => m.sender)).toEqual(['customer', 'bot']);
    expect(asked.messages[1].textKey).toBe('appchat.bot.askName');

    const confirm = await api.chatMessage('p-1', '  Ravi Kumar ');
    expect(confirm.messages[1]).toMatchObject({ textKey: 'appchat.bot.confirmName', params: { value: 'Ravi Kumar' } });
    expect(confirm.messages[1].buttons?.map((b) => b.kind)).toEqual(['confirm', 'cancel']);

    const done = await api.chatTap('p-1', 'confirm');
    expect(done.messages[1].textKey).toBe('appchat.bot.nameChanged');
    expect(rename).toHaveBeenCalledWith('p-1', 'Ravi Kumar');

    await expect(api.chatTap('p-1', 'js_hits')).rejects.toMatchObject({ code: 'CHAT_BUTTON_STALE' });
    const updates = await api.chatUpdates('p-1', done.messages[1].id);
    expect(updates.messages).toEqual([]);
  });

  it('a call-back books a request; closing ends the chat', async () => {
    const { api, addCallback } = pretend();
    await api.chatStart('p-1', 'en');
    const booked = await api.chatTap('p-1', 'call_me_back');
    expect(booked.messages.map((m) => m.textKey)).toEqual([null, 'appchat.sys.callbackBooked', 'appchat.bot.menuPrompt']);
    expect(addCallback).toHaveBeenCalledTimes(1);
    const closed = await api.chatClose('p-1');
    expect(closed.conversation?.status).toBe('closed');
    expect((await api.chat('p-1')).conversation).toBeNull();
  });
});
