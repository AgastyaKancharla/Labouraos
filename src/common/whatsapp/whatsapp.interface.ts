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
  downloadMedia?(mediaId: string): Promise<{ contentType: string; data: Buffer } | null>;
}

/** templateName recorded for a free-form text reply. */
export const FREE_TEXT_TEMPLATE = 'free_text';
