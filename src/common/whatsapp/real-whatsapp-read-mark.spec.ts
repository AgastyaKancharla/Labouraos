import { RealWhatsAppProvider } from './real-whatsapp.provider';

describe('RealWhatsAppProvider.markRead (inbox v2)', () => {
  const make = (fetchFn: typeof fetch) => new RealWhatsAppProvider({ apiUrl: 'https://graph.example/v26.0', accessToken: 't', phoneNumberId: '555', fetchFn });

  it('posts a read status for the message, with the typing indicator when asked', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fetchFn = (async (url: string, init: { body: string }) => {
      calls.push({ url, body: JSON.parse(init.body) });
      return { ok: true, status: 200 };
    }) as unknown as typeof fetch;
    const provider = make(fetchFn);
    await provider.markRead('wamid.X');
    await provider.markRead('wamid.Y', { typing: true });
    expect(calls[0]).toEqual({ url: 'https://graph.example/v26.0/555/messages', body: { messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.X' } });
    expect(calls[1]!.body).toEqual({ messaging_product: 'whatsapp', status: 'read', message_id: 'wamid.Y', typing_indicator: { type: 'text' } });
  });

  it('never throws when Meta refuses or the network fails', async () => {
    await expect(make((async () => ({ ok: false, status: 400 })) as unknown as typeof fetch).markRead('wamid.X')).resolves.toBeUndefined();
    await expect(make((async () => { throw new Error('down'); }) as unknown as typeof fetch).markRead('wamid.X')).resolves.toBeUndefined();
    await expect(make((async () => ({ ok: true })) as unknown as typeof fetch).markRead('')).resolves.toBeUndefined();
  });
});
