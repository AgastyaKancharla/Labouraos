export const WHATSAPP_PROVIDER = 'WHATSAPP_PROVIDER';

export interface SendTemplateMessageParams {
  phone: string;
  templateName: string;
  params: Record<string, string>;
}

export interface WhatsAppMessageResult {
  messageId: string;
  status: 'sent' | 'failed';
  phone: string;
  templateName: string;
  error?: string;
  /** Meta's error code when it refused the message (131026: the number cannot get WhatsApp). */
  errorCode?: string;
  timestamp: Date;
  /** The safety list (TEST_SAFE_RECIPIENTS) held it: nothing went to the vendor (src/common/safe-recipients). */
  heldBySafetyList?: boolean;
  /** sendMediaMessage: Meta's id for the uploaded file. */
  mediaId?: string;
}

export interface WhatsAppProvider {
  sendTemplateMessage(
    phone: string,
    templateName: string,
    params: Record<string, string>,
  ): Promise<WhatsAppMessageResult>;
  /**
   * A free-form text reply (21 Nov, inbound WhatsApp). WhatsApp allows it only
   * inside the 24-hour window after the person's last message; after that a
   * template is needed. Optional so test doubles that only send templates still
   * fit; a provider without it cannot reply in free text.
   */
  sendTextMessage?(phone: string, text: string): Promise<WhatsAppMessageResult>;
  /**
   * Item 37 (3 Dec 2026): an incoming voice note, photo, video or document, fetched from Meta by its
   * media id (Meta keeps media for 30 days). Null when Meta no longer has it. Optional: a provider
   * without it cannot open media.
   */
  /**
   * Inbox v2 (18 Dec 2026): tells Meta the person's message was read (blue ticks), and with
   * `typing` also shows "typing…" to the person for up to 25 seconds. Optional; a mock does nothing.
   * Never throws: a refusal by Meta is only logged (it must never fail an agent's request).
   */
  markRead?(providerMessageId: string, options?: { typing?: boolean }): Promise<void>;
  downloadMedia?(mediaId: string): Promise<{ contentType: string; data: Buffer } | null>;
  /**
   * 18 Dec 2026 (agents send media): a photo, voice note, audio file, video or document, inside the 24-hour
   * window like free text. The real provider uploads the file to Meta first and sends the message with the
   * media id it gets back (`mediaId` on the result). Optional: a provider without it cannot send media.
   */
  sendMediaMessage?(phone: string, media: OutgoingWhatsAppMedia): Promise<WhatsAppMessageResult>;
}

/** What an agent sends (the type is the one read from the file's bytes, never the name). */
export interface OutgoingWhatsAppMedia {
  kind: 'image' | 'audio' | 'document' | 'video';
  data: Buffer;
  contentType: string;
  /** A document's name as the person sees it. */
  filename?: string;
  /** Photos, videos and documents only (Meta takes no caption on audio). */
  caption?: string;
  /** An Ogg/Opus recording sent as a voice note (the play button with the waveform), not as an audio file. */
  voice?: boolean;
}

/** templateName recorded for a photo, voice note or file an agent sent. */
export const FREE_MEDIA_TEMPLATE = 'free_media';

/** templateName recorded for a free-form text reply. */
export const FREE_TEXT_TEMPLATE = 'free_text';
