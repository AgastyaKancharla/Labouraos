import { RealWhatsAppProvider, mediaMessagePayload } from './real-whatsapp.provider';
import { MockWhatsAppProvider } from './mock-whatsapp.provider';
import { SafeListWhatsAppProvider } from '../safe-recipients/safe-recipient-gates';
import { FREE_MEDIA_TEMPLATE, OutgoingWhatsAppMedia } from './whatsapp.interface';

/**
 * 18 Dec 2026 (agents send media): the Cloud API calls for a photo, voice note or file. First the upload
 * (POST /{phone-number-id}/media, multipart with messaging_product=whatsapp), then the message with the media id.
 */
describe('Real WhatsApp provider: media upload and message payload', () => {
  type Call = { url: string; init: { method?: string; headers?: Record<string, string>; body?: unknown } };

  function capture(answers: Array<{ ok: boolean; status: number; body: unknown }> = [
    { ok: true, status: 200, body: { id: 'MEDIA-1' } },
    { ok: true, status: 200, body: { messages: [{ id: 'wamid.M1' }] } },
  ]) {
    const calls: Call[] = [];
    const fetchFn = jest.fn(async (url: string, init: Call['init']) => {
      calls.push({ url, init });
      const answer = answers[calls.length - 1] ?? answers[answers.length - 1]!;
      return { ok: answer.ok, status: answer.status, json: async () => answer.body };
    });
    const provider = new RealWhatsAppProvider({ apiUrl: 'https://graph.example/v26.0', accessToken: 'tok', phoneNumberId: '123', fetchFn: fetchFn as unknown as typeof fetch });
    return { provider, calls };
  }

  const photo: OutgoingWhatsAppMedia = { kind: 'image', data: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]), contentType: 'image/jpeg', caption: '  Our office address  ' };

  it('uploads the file as multipart with messaging_product and its type, then sends an image with the media id and caption', async () => {
    const { provider, calls } = capture();
    const res = await provider.sendMediaMessage('98765 43210', photo);
    expect(res).toMatchObject({ status: 'sent', messageId: 'wamid.M1', mediaId: 'MEDIA-1', templateName: FREE_MEDIA_TEMPLATE });

    expect(calls[0]!.url).toBe('https://graph.example/v26.0/123/media');
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.headers).toEqual({ Authorization: 'Bearer tok' }); // fetch sets the multipart boundary itself
    const form = calls[0]!.init.body as FormData;
    expect(form).toBeInstanceOf(FormData);
    expect(form.get('messaging_product')).toBe('whatsapp');
    expect(form.get('type')).toBe('image/jpeg');
    const file = form.get('file') as File;
    expect(file.type).toBe('image/jpeg');
    expect(file.name).toBe('image.jpg');
    expect(Buffer.from(await file.arrayBuffer())).toEqual(photo.data);

    expect(calls[1]!.url).toBe('https://graph.example/v26.0/123/messages');
    expect(calls[1]!.init.headers).toMatchObject({ Authorization: 'Bearer tok', 'Content-Type': 'application/json' });
    expect(JSON.parse(String(calls[1]!.init.body))).toEqual({
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: '919876543210',
      type: 'image',
      image: { id: 'MEDIA-1', caption: 'Our office address' },
    });
  });

  it('a voice note goes as audio with voice: true and no caption; a document carries its file name', async () => {
    const voice = capture();
    await voice.provider.sendMediaMessage('+919876543210', { kind: 'audio', data: Buffer.from('OggS'), contentType: 'audio/ogg', voice: true, caption: 'never on audio' });
    expect((voice.calls[0]!.init.body as FormData).get('type')).toBe('audio/ogg');
    expect(((voice.calls[0]!.init.body as FormData).get('file') as File).name).toBe('audio.ogg');
    expect(JSON.parse(String(voice.calls[1]!.init.body))).toMatchObject({ type: 'audio', audio: { id: 'MEDIA-1', voice: true } });
    expect(JSON.parse(String(voice.calls[1]!.init.body)).audio).not.toHaveProperty('caption');

    const doc = capture();
    await doc.provider.sendMediaMessage('9876543210', { kind: 'document', data: Buffer.from('%PDF-1.4'), contentType: 'application/pdf', filename: 'Offer letter.pdf', caption: 'Your letter' });
    expect(((doc.calls[0]!.init.body as FormData).get('file') as File).name).toBe('Offer letter.pdf');
    expect(JSON.parse(String(doc.calls[1]!.init.body))).toMatchObject({ type: 'document', document: { id: 'MEDIA-1', filename: 'Offer letter.pdf', caption: 'Your letter' } });
  });

  it('builds each kind of message as Meta asks (an MP3 is never a voice note; video keeps its caption)', () => {
    expect(mediaMessagePayload('91x', 'M', { kind: 'audio', data: Buffer.alloc(0), contentType: 'audio/mpeg', voice: true })).toEqual({
      messaging_product: 'whatsapp', recipient_type: 'individual', to: '91x', type: 'audio', audio: { id: 'M' },
    });
    expect(mediaMessagePayload('91x', 'M', { kind: 'video', data: Buffer.alloc(0), contentType: 'video/mp4', caption: 'How to reach us' }).video).toEqual({ id: 'M', caption: 'How to reach us' });
    expect(mediaMessagePayload('91x', 'M', { kind: 'image', data: Buffer.alloc(0), contentType: 'image/png', caption: '   ' }).image).toEqual({ id: 'M' });
  });

  it('a refused upload sends no message and says why; a refused message keeps the media id', async () => {
    const upload = capture([{ ok: false, status: 400, body: { error: { message: 'Param file must be a file with one of the following types', code: 100 } } }]);
    const refused = await upload.provider.sendMediaMessage('9876543210', photo);
    expect(refused).toMatchObject({ status: 'failed', errorCode: '100', messageId: '' });
    expect(upload.calls).toHaveLength(1);

    const message = capture([
      { ok: true, status: 200, body: { id: 'MEDIA-2' } },
      { ok: false, status: 400, body: { error: { message: 'Re-engagement message', code: 131047 } } },
    ]);
    expect(await message.provider.sendMediaMessage('9876543210', photo)).toMatchObject({ status: 'failed', errorCode: '131047', mediaId: 'MEDIA-2' });
  });

  it('a network failure is a failed send, never a thrown error', async () => {
    const fetchFn = jest.fn(async () => {
      throw new Error('socket hang up');
    });
    const provider = new RealWhatsAppProvider({ apiUrl: 'https://graph.example/v26.0', accessToken: 't', phoneNumberId: '1', fetchFn: fetchFn as unknown as typeof fetch });
    expect(await provider.sendMediaMessage('9876543210', photo)).toMatchObject({ status: 'failed', error: 'socket hang up' });
  });
});

describe('Mock WhatsApp provider and the test safety list: media', () => {
  it('the mock records what was sent (kind, type, size, name, caption, voice) and can be told to refuse', async () => {
    const mock = new MockWhatsAppProvider();
    const res = await mock.sendMediaMessage('+919876543210', { kind: 'audio', data: Buffer.from('OggS..'), contentType: 'audio/ogg', voice: true });
    expect(res).toMatchObject({ status: 'sent', templateName: FREE_MEDIA_TEMPLATE });
    expect(res.mediaId).toMatch(/^media_/);
    expect(mock.sentMedia[0]).toMatchObject({ kind: 'audio', contentType: 'audio/ogg', bytes: 6, voice: true, messageId: res.messageId });
    mock.refuseMedia('131053');
    expect(await mock.sendMediaMessage('+919876543210', { kind: 'image', data: Buffer.from([1]), contentType: 'image/png' })).toMatchObject({ status: 'failed', errorCode: '131053' });
    mock.clearRefused();
    expect((await mock.sendMediaMessage('+919876543210', { kind: 'image', data: Buffer.from([1]), contentType: 'image/png' })).status).toBe('sent');
  });

  it('a number off the safety list is held (nothing reaches Meta); a listed one goes through', async () => {
    const env: NodeJS.ProcessEnv = { LABOURA_SETUP: 'test', TEST_SAFE_RECIPIENTS: '+919999900001' };
    const inner = { sendTemplateMessage: jest.fn(), sendMediaMessage: jest.fn().mockResolvedValue({ messageId: 'wamid.real', status: 'sent', phone: '', templateName: FREE_MEDIA_TEMPLATE, timestamp: new Date() }) };
    const gate = new SafeListWhatsAppProvider(inner, null, env);
    const held = await gate.sendMediaMessage!('+919100000001', photo());
    expect(inner.sendMediaMessage).not.toHaveBeenCalled();
    expect(held).toMatchObject({ status: 'sent', heldBySafetyList: true, templateName: FREE_MEDIA_TEMPLATE });
    await gate.sendMediaMessage!('+919999900001', photo());
    expect(inner.sendMediaMessage).toHaveBeenCalledTimes(1);
    expect(new SafeListWhatsAppProvider({ sendTemplateMessage: jest.fn() }, null, env).sendMediaMessage).toBeUndefined();
  });

  function photo(): OutgoingWhatsAppMedia {
    return { kind: 'image', data: Buffer.from([0xff, 0xd8, 0xff]), contentType: 'image/jpeg' };
  }
});
