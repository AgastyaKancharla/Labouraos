import { NotFoundException } from '@nestjs/common';
import { parseWhatsAppWebhook } from './meta-webhook';
import { WhatsAppInboxService } from './whatsapp-inbox.service';

/** 3 Dec 2026 (deep check item 37): voice notes and photos in the WhatsApp tab. */
describe('WhatsApp inbound media', () => {
  it('a voice note keeps its Meta media id and reads as "[Voice note]"', () => {
    const parsed = parseWhatsAppWebhook({
      object: 'whatsapp_business_account',
      entry: [{ changes: [{ field: 'messages', value: { messages: [{ id: 'wamid.1', from: '919876543210', timestamp: '1764742200', type: 'audio', audio: { id: 'media-1', mime_type: 'audio/ogg; codecs=opus' } }] } }] }],
    });
    expect(parsed.messages[0]).toMatchObject({ kind: 'other', body: '[Voice note]', media: { id: 'media-1', type: 'audio', mimeType: 'audio/ogg; codecs=opus' } });
  });

  const make = (conversation: unknown, message: unknown) => {
    const prisma = {
      whatsAppConversation: { findFirst: jest.fn().mockResolvedValue(conversation) },
      whatsAppMessage: { findFirst: jest.fn().mockResolvedValue(message) },
    };
    const provider = { downloadMedia: jest.fn().mockResolvedValue({ body: Buffer.from('ogg'), mimeType: 'audio/ogg' }) };
    const service = new WhatsAppInboxService(prisma as never, {} as never, {} as never, {} as never, {} as never, {} as never, {} as never, provider as never, {} as never, {} as never, {} as never);
    return { service, provider };
  };

  it('the agent of the conversation opens it, fetched from Meta', async () => {
    const { service, provider } = make({ id: 'c1' }, { mediaId: 'media-1', mimeType: 'audio/ogg' });
    const file = await service.media({ id: 'agent-a', role: 'call_agent' }, 'c1', 'm1');
    expect(provider.downloadMedia).toHaveBeenCalledWith('media-1');
    expect(file).toEqual({ body: Buffer.from('ogg'), mimeType: 'audio/ogg' });
  });

  // WhatsApp media: another agent's conversation is 404
  it("another agent's conversation is 404", async () => {
    const { service, provider } = make(null, { mediaId: 'media-1' });
    await expect(service.media({ id: 'agent-b', role: 'call_agent' }, 'c1', 'm1')).rejects.toBeInstanceOf(NotFoundException);
    expect(provider.downloadMedia).not.toHaveBeenCalled();
  });
});
