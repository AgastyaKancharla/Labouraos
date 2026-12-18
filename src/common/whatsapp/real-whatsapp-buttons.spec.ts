import { RealWhatsAppProvider, buttonsPayload } from './real-whatsapp.provider';
import { MockWhatsAppProvider } from './mock-whatsapp.provider';
import { BUTTONS_TEMPLATE } from './whatsapp.interface';
import { SafeListWhatsAppProvider } from '../safe-recipients/safe-recipient-gates';

/** Details bot v2 (owner, 18 Dec 2026): a message with reply buttons (Cloud API interactive "button"). */
describe('Real WhatsApp provider: reply buttons payload', () => {
  function capture(response: { ok: boolean; status: number; body: unknown } = { ok: true, status: 200, body: { messages: [{ id: 'wamid.B' }] } }) {
    const calls: Array<{ url: string; body: Record<string, unknown> }> = [];
    const fetchFn = jest.fn(async (url: string, init: { body: string }) => {
      calls.push({ url, body: JSON.parse(init.body) as Record<string, unknown> });
      return { ok: response.ok, status: response.status, json: async () => response.body };
    });
    const provider = new RealWhatsAppProvider({ apiUrl: 'https://graph.example/v26.0', accessToken: 't', phoneNumberId: '123', fetchFn: fetchFn as unknown as typeof fetch });
    return { provider, calls, fetchFn };
  }
  const BUTTONS = [
    { id: 'kind_job', title: 'ಕೆಲಸ ಬೇಕು (Job)' },
    { id: 'kind_staff', title: 'ಸ್ಟಾಫ್ ಬೇಕು (Staff)' },
  ];

  it('sends type interactive with interactive type "button", the text and each reply button (id and title)', async () => {
    const { provider, calls } = capture();
    const res = await provider.sendButtonsMessage('9876543210', 'ನಮಸ್ಕಾರ!\n\nWelcome to Laboura!', BUTTONS);
    expect(res).toMatchObject({ status: 'sent', messageId: 'wamid.B', templateName: BUTTONS_TEMPLATE });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://graph.example/v26.0/123/messages');
    expect(calls[0].body).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919876543210',
      type: 'interactive',
      interactive: {
        type: 'button',
        body: { text: 'ನಮಸ್ಕಾರ!\n\nWelcome to Laboura!' },
        action: {
          buttons: [
            { type: 'reply', reply: { id: 'kind_job', title: 'ಕೆಲಸ ಬೇಕು (Job)' } },
            { type: 'reply', reply: { id: 'kind_staff', title: 'ಸ್ಟಾಫ್ ಬೇಕು (Staff)' } },
          ],
        },
      },
    });
  });

  it('takes up to 3 buttons; refuses without calling Meta: none, 4, a title over 20 characters, the same id twice, no text', async () => {
    const three = [{ id: 'a', title: 'One' }, { id: 'b', title: 'Two' }, { id: 'c', title: 'Three' }];
    expect(buttonsPayload('Pick', three)?.action.buttons).toHaveLength(3);
    expect(buttonsPayload('Pick', [])).toBeNull();
    expect(buttonsPayload('Pick', [...three, { id: 'd', title: 'Four' }])).toBeNull();
    expect(buttonsPayload('Pick', [{ id: 'a', title: 'x'.repeat(21) }])).toBeNull();
    expect(buttonsPayload('Pick', [{ id: 'a', title: 'ಇಂದು/ನಾಳೆ (1-2 days)' }])).not.toBeNull();
    expect(buttonsPayload('Pick', [{ id: 'a', title: 'One' }, { id: 'a', title: 'Two' }])).toBeNull();
    expect(buttonsPayload('  ', three)).toBeNull();
    expect(buttonsPayload('x'.repeat(1025), three)).toBeNull();
    const { provider, fetchFn } = capture();
    const res = await provider.sendButtonsMessage('+919876543210', 'Pick', [...three, { id: 'd', title: 'Four' }]);
    expect(res).toMatchObject({ status: 'failed', templateName: BUTTONS_TEMPLATE });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('a refusal by Meta carries its error code (131047: outside the 24-hour window)', async () => {
    const { provider } = capture({ ok: false, status: 400, body: { error: { message: 'Re-engagement message', code: 131047 } } });
    const res = await provider.sendButtonsMessage('+919876543210', 'Pick', BUTTONS);
    expect(res).toMatchObject({ status: 'failed', errorCode: '131047', error: 'Re-engagement message' });
  });

  it('the mock records the buttons it was asked to send (never sends anything)', async () => {
    const mock = new MockWhatsAppProvider();
    const res = await mock.sendButtonsMessage('+919876543210', 'Pick', BUTTONS);
    expect(res).toMatchObject({ status: 'sent', templateName: BUTTONS_TEMPLATE });
    expect(mock.sentButtons).toEqual([{ phone: '+919876543210', text: 'Pick', buttons: BUTTONS }]);
    expect(mock.sentMessages).toHaveLength(1);
  });

  it('the test site\'s safety list holds a buttons message to an unlisted number like free text', async () => {
    const inner = {
      sendTemplateMessage: jest.fn(),
      sendButtonsMessage: jest.fn().mockResolvedValue({ messageId: 'wamid.X', status: 'sent', phone: '', templateName: BUTTONS_TEMPLATE, timestamp: new Date() }),
    };
    const env = { TEST_SAFE_RECIPIENTS: '9000000001', LABOURA_SETUP: 'test' } as NodeJS.ProcessEnv;
    const gate = new SafeListWhatsAppProvider(inner, null, env);
    const held = await gate.sendButtonsMessage!('+919876543210', 'Pick', BUTTONS);
    expect(inner.sendButtonsMessage).not.toHaveBeenCalled();
    expect(held).toMatchObject({ status: 'sent', heldBySafetyList: true });
    await gate.sendButtonsMessage!('+919000000001', 'Pick', BUTTONS);
    expect(inner.sendButtonsMessage).toHaveBeenCalledWith('+919000000001', 'Pick', BUTTONS);
    // Optional stays optional.
    expect(new SafeListWhatsAppProvider({ sendTemplateMessage: jest.fn() }, null, env).sendButtonsMessage).toBeUndefined();
  });
});
