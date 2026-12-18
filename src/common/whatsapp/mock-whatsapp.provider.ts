import { Injectable, Logger } from '@nestjs/common';
import { BUTTONS_TEMPLATE, FREE_MEDIA_TEMPLATE, FREE_TEXT_TEMPLATE, OutgoingWhatsAppMedia, SendTextOptions, WhatsAppMessageResult, WhatsAppProvider } from './whatsapp.interface';

/** `******3210`: the last 4 digits only. */
export function maskForLog(phone: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.length >= 4 ? `******${digits.slice(-4)}` : '******';
}

@Injectable()
export class MockWhatsAppProvider implements WhatsAppProvider {
  private readonly logger = new Logger(MockWhatsAppProvider.name);
  public readonly sentMessages: WhatsAppMessageResult[] = [];
  /** Tests only: numbers Meta would refuse, with Meta's error code (131026: not on WhatsApp). */
  private readonly refused = new Map<string, string>();

  /** Tests only: the next template messages to this number are refused with this Meta error code. */
  refuseNumber(phone: string, errorCode = '131026'): void {
    this.refused.set(String(phone ?? '').replace(/\D/g, '').slice(-10), errorCode);
  }

  /** Tests only: forget every refused number. */
  clearRefused(): void {
    this.refused.clear();
    this.refuseMediaCode = null;
  }

  async sendTemplateMessage(
    phone: string,
    templateName: string,
    params: Record<string, string>,
  ): Promise<WhatsAppMessageResult> {
    const refusedCode = this.refused.get(String(phone ?? '').replace(/\D/g, '').slice(-10));
    if (refusedCode) {
      this.logger.log(`[MOCK WHATSAPP] Refused template '${templateName}' to ${maskForLog(phone)} (error ${refusedCode})`);
      return { messageId: '', status: 'failed', phone, templateName, error: 'Message undeliverable', errorCode: refusedCode, timestamp: new Date() };
    }
    const messageId = `wamid_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    // M5: the log never carries the full number or any variable's value:
    // variables hold live link tokens (registration, payment, consent links)
    // that would let anyone with log access open that person's page.
    this.logger.log(
      `[MOCK WHATSAPP] Sent template '${templateName}' to ${maskForLog(phone)} with params [${Object.keys(params ?? {}).join(', ')}] (ID: ${messageId})`,
    );

    const result: WhatsAppMessageResult = {
      messageId,
      status: 'sent',
      phone,
      templateName,
      timestamp: new Date(),
    };

    this.sentMessages.push(result);
    return result;
  }

  /** Tests only: the read marks and typing indicators asked for (the mock sends nothing to Meta). */
  public readonly readMarks: Array<{ providerMessageId: string; typing: boolean }> = [];

  async markRead(providerMessageId: string, options?: { typing?: boolean }): Promise<void> {
    this.readMarks.push({ providerMessageId, typing: Boolean(options?.typing) });
  }

  /** Tests only: the buttons messages asked for (details bot v2, owner, 18 Dec 2026): number, text and buttons. */
  public readonly sentButtons: Array<{ phone: string; text: string; buttons: Array<{ id: string; title: string }> }> = [];

  async sendButtonsMessage(phone: string, text: string, buttons: Array<{ id: string; title: string }>): Promise<WhatsAppMessageResult> {
    const messageId = `wamid_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    // Never the text, never the full number.
    this.logger.log(`[MOCK WHATSAPP] Sent a message with ${buttons.length} buttons to ${maskForLog(phone)} (ID: ${messageId})`);
    const result: WhatsAppMessageResult = { messageId, status: 'sent', phone, templateName: BUTTONS_TEMPLATE, timestamp: new Date() };
    this.sentButtons.push({ phone, text, buttons: buttons.map((b) => ({ ...b })) });
    this.sentMessages.push(result);
    return result;
  }

  /** Tests only: each text reply sent, with the Meta id of the message it quotes (null: no quote). */
  public readonly textReplies: Array<{ messageId: string; replyToProviderMessageId: string | null }> = [];

  async sendTextMessage(phone: string, text: string, options?: SendTextOptions): Promise<WhatsAppMessageResult> {
    const messageId = `wamid_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    // Never the text (it may carry personal details or a link token), never the full number.
    this.logger.log(`[MOCK WHATSAPP] Sent a text reply (${String(text ?? '').length} characters) to ${maskForLog(phone)} (ID: ${messageId})`);
    const result: WhatsAppMessageResult = {
      messageId,
      status: 'sent',
      phone,
      templateName: FREE_TEXT_TEMPLATE,
      timestamp: new Date(),
    };
    this.sentMessages.push(result);
    this.textReplies.push({ messageId, replyToProviderMessageId: options?.replyToProviderMessageId ?? null });
    return result;
  }

  /** Tests only: the photos, voice notes and files sent (18 Dec 2026), with what each carried. */
  public readonly sentMedia: Array<{ phone: string; messageId: string; mediaId: string; kind: OutgoingWhatsAppMedia['kind']; contentType: string; bytes: number; data: Buffer; filename?: string; caption?: string; voice: boolean }> = [];
  /** Tests only: the next media sends fail with this Meta error code (cleared by clearRefused). */
  private refuseMediaCode: string | null = null;

  refuseMedia(errorCode = '131053'): void {
    this.refuseMediaCode = errorCode;
  }

  async sendMediaMessage(phone: string, media: OutgoingWhatsAppMedia): Promise<WhatsAppMessageResult> {
    if (this.refuseMediaCode) {
      const errorCode = this.refuseMediaCode;
      this.logger.log(`[MOCK WHATSAPP] Refused a ${media.kind} to ${maskForLog(phone)} (error ${errorCode})`);
      return { messageId: '', status: 'failed', phone, templateName: FREE_MEDIA_TEMPLATE, error: 'Media upload error', errorCode, timestamp: new Date() };
    }
    const messageId = `wamid_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
    const mediaId = `media_${Math.random().toString(36).substring(2, 10)}`;
    // Never the file, the caption or the full number.
    this.logger.log(`[MOCK WHATSAPP] Sent a ${media.voice ? 'voice note' : media.kind} (${media.data.length} bytes) to ${maskForLog(phone)} (ID: ${messageId})`);
    this.sentMedia.push({
      phone, messageId, mediaId, kind: media.kind, contentType: media.contentType, bytes: media.data.length, data: Buffer.from(media.data),
      ...(media.filename ? { filename: media.filename } : {}), ...(media.caption ? { caption: media.caption } : {}), voice: Boolean(media.voice),
    });
    const result: WhatsAppMessageResult = { messageId, status: 'sent', phone, templateName: FREE_MEDIA_TEMPLATE, timestamp: new Date(), mediaId };
    this.sentMessages.push(result);
    return result;
  }
}
