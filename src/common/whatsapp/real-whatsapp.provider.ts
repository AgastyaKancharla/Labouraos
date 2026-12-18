import { Injectable, Logger } from '@nestjs/common';
import { BUTTONS_TEMPLATE, FREE_MEDIA_TEMPLATE, FREE_TEXT_TEMPLATE, MAX_BUTTON_TITLE, MAX_BUTTONS_TEXT, MAX_REPLY_BUTTONS, OutgoingWhatsAppMedia, SendTextOptions, WhatsAppMessageResult, WhatsAppProvider } from './whatsapp.interface';
import { parseIndianMobile } from '../phone/indian-mobile';
import { metaParameterName, NEW_WHATSAPP_TEMPLATE_NAMES, whatsappTemplate } from '../../modules/message/whatsapp-templates';

/**
 * Every template with an approved text in src/modules/message/whatsapp-templates.ts
 * (rev 211: every message the software sends has one). Nothing else is sent.
 */
export const APPROVED_TEMPLATES: string[] = [...NEW_WHATSAPP_TEMPLATE_NAMES];

/** Meta's error code when a number cannot get WhatsApp messages (not on WhatsApp, or too old a version). */
export const NO_WHATSAPP_ERROR_CODES = ['131026'] as const;

export function isNoWhatsAppError(code: string | number | null | undefined): boolean {
  return code !== null && code !== undefined && (NO_WHATSAPP_ERROR_CODES as readonly string[]).includes(String(code));
}

/**
 * The Cloud API `template` object (rev 211). Utility templates carry named
 * parameters, lowercase with underscores (`first_name`), only those the
 * approved text declares, in its order. An Authentication template (a login or
 * confirmation code) carries the code positionally in the body and again for
 * its copy-code button, as Meta asks.
 */
/** Words used when a detail is missing: Meta refuses a template with an empty parameter. */
const MISSING_DETAIL_WORDS: Record<string, string> = {
  shift: 'any',
  trade: 'any',
  jobType: 'any',
  area: 'to be confirmed',
  address: 'to be confirmed',
  contactPerson: 'the owner',
};

/**
 * One template detail as Meta accepts it (WhatsApp deep check, 3 Dec 2026): no line breaks or tabs
 * (an address often has them), never more than 4 spaces in a row, and never empty, since Meta refuses
 * the whole message otherwise. A missing detail gets a plain word ("any", "to be confirmed").
 */
export function metaParameterText(key: string, value: unknown): string {
  const clean = String(value ?? '')
    .replace(/\s*[\r\n\t]+\s*/g, ', ')
    .replace(/ {2,}/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '');
  return clean || MISSING_DETAIL_WORDS[key] || 'not given';
}

export function templatePayload(templateName: string, params: Record<string, string>) {
  const def = whatsappTemplate(templateName);
  if (def?.category === 'authentication') {
    const code = String(params?.code ?? '');
    return {
      name: templateName,
      language: { code: 'en' },
      components: [
        { type: 'body', parameters: [{ type: 'text', text: code }] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
      ],
    };
  }
  // Only the variables the approved template declares, in its order (21 Nov): Meta refuses a
  // wrong parameter count, and nothing else (a raw link token, for one) ever leaves for Meta.
  const declared = def?.variables;
  const sent: Array<[string, string]> = declared
    ? declared.map((key) => [key, String(params?.[key] ?? '')])
    : Object.entries(params ?? {});
  return {
    name: templateName,
    language: { code: 'en' },
    // A template without variables sends no body component (Meta refuses an empty parameter list).
    components: sent.length === 0 ? [] : [
      {
        type: 'body',
        parameters: sent.map(([key, value]) => ({
          type: 'text',
          text: metaParameterText(key, value),
          parameter_name: metaParameterName(key),
        })),
      },
    ],
  };
}

/**
 * Details bot v2 (owner, 18 Dec 2026): the Cloud API `interactive` object for a message with reply
 * buttons. Null when Meta would refuse it: no button or more than 3, an empty or too long title
 * (20 characters), the same id twice, or an empty or too long text (1024 characters).
 */
export function buttonsPayload(text: string, buttons: Array<{ id: string; title: string }>) {
  const body = String(text ?? '').trim();
  if (!body || [...body].length > MAX_BUTTONS_TEXT) return null;
  if (!buttons.length || buttons.length > MAX_REPLY_BUTTONS) return null;
  const titles = buttons.map((b) => String(b.title ?? '').trim());
  if (titles.some((t) => !t || [...t].length > MAX_BUTTON_TITLE)) return null;
  const ids = buttons.map((b) => String(b.id ?? '').trim());
  if (ids.some((id) => !id || id.length > 256) || new Set(ids).size !== ids.length) return null;
  return {
    type: 'button',
    body: { text: body },
    action: { buttons: buttons.map((_, i) => ({ type: 'reply', reply: { id: ids[i], title: titles[i] } })) },
  };
}

export interface RealWhatsAppProviderOptions {
  apiUrl?: string;
  accessToken?: string;
  phoneNumberId?: string;
  /** The WhatsApp Business Account that owns the templates (WHATSAPP_BUSINESS_ACCOUNT_ID). */
  businessAccountId?: string;
  fetchFn?: typeof fetch;
}

/** One template as Meta has it (name, review status, category). */
export interface MetaTemplateStatus {
  name: string;
  status: string;
  category: string | null;
}

@Injectable()
export class RealWhatsAppProvider implements WhatsAppProvider {
  private readonly logger = new Logger(RealWhatsAppProvider.name);
  private readonly apiUrl: string;
  private readonly accessToken: string;
  private readonly phoneNumberId: string;
  private readonly businessAccountId: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: RealWhatsAppProviderOptions) {
    this.apiUrl =
      options?.apiUrl ??
      process.env.WHATSAPP_API_URL ??
      'https://graph.facebook.com/v26.0';
    this.accessToken =
      options?.accessToken ?? process.env.WHATSAPP_ACCESS_TOKEN ?? 'test-token';
    this.phoneNumberId =
      options?.phoneNumberId ??
      process.env.WHATSAPP_PHONE_NUMBER_ID ??
      '100000000000001';
    this.businessAccountId = options?.businessAccountId ?? process.env.WHATSAPP_BUSINESS_ACCOUNT_ID ?? '';
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
  }

  /**
   * Rev 211 (C9): the templates' review state at Meta, read from the WhatsApp Business Account,
   * so the submission sheet can be checked against what Meta approved. Needs
   * WHATSAPP_BUSINESS_ACCOUNT_ID; never sends anything.
   */
  async templateStatuses(): Promise<MetaTemplateStatus[]> {
    if (!this.businessAccountId) throw new Error('WHATSAPP_BUSINESS_ACCOUNT_ID is not set');
    const rows: MetaTemplateStatus[] = [];
    let url: string | null = `${this.apiUrl}/${encodeURIComponent(this.businessAccountId)}/message_templates?fields=name,status,category&limit=200`;
    for (let page = 0; url && page < 20; page += 1) {
      const response = await this.fetchFn(url, { headers: { Authorization: `Bearer ${this.accessToken}` } });
      const body = (await response.json()) as { data?: Array<{ name?: string; status?: string; category?: string }>; paging?: { next?: string }; error?: { message?: string } };
      if (!response.ok) throw new Error(`Meta template list failed (${response.status}): ${body.error?.message ?? 'unknown error'}`);
      for (const row of body.data ?? []) {
        if (row.name) rows.push({ name: row.name, status: row.status ?? 'UNKNOWN', category: row.category ?? null });
      }
      url = body.paging?.next ?? null;
    }
    return rows;
  }

  async sendTemplateMessage(
    phone: string,
    templateName: string,
    params: Record<string, string>,
  ): Promise<WhatsAppMessageResult> {
    const timestamp = new Date();

    // 1. WhatsApp Business API Policy: Only pre-approved templates allowed
    if (!APPROVED_TEMPLATES.includes(templateName)) {
      this.logger.error(
        `[REAL WHATSAPP] Template '${templateName}' is not an approved template`,
      );
      return {
        messageId: '',
        status: 'failed',
        phone,
        templateName,
        error: `Template '${templateName}' is not approved. Allowed: ${APPROVED_TEMPLATES.join(', ')}`,
        timestamp,
      };
    }

    // 2. Format phone to E.164 (without leading + for Meta API)
    // An Indian mobile in any spelling goes out as 91 and the 10 digits.
    const indian = parseIndianMobile(phone);
    const cleanPhone = indian ? indian.slice(1) : phone.replace(/\D/g, '');

    const bodyPayload = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      to: cleanPhone,
      type: 'template',
      template: templatePayload(templateName, params),
    };

    try {
      const response = await this.fetchFn(
        `${this.apiUrl}/${this.phoneNumberId}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(bodyPayload),
        },
      );

      const data = (await response.json()) as Record<string, unknown>;

      if (!response.ok) {
        const errorMsg =
          (data.error as { message?: string })?.message ||
          `WhatsApp API returned status ${response.status}`;
        const errorCode = (data.error as { code?: number | string } | undefined)?.code;
        this.logger.error(`[REAL WHATSAPP] API send failed: ${errorMsg}`);
        return {
          messageId: '',
          status: 'failed',
          phone,
          templateName,
          error: errorMsg,
          ...(errorCode !== undefined && errorCode !== null ? { errorCode: String(errorCode) } : {}),
          timestamp,
        };
      }

      const messages = (data.messages as Array<{ id: string }>) || [];
      const messageId = messages[0]?.id || `wamid_${Date.now()}`;

      this.logger.log(
        `[REAL WHATSAPP] Message sent successfully via Meta Cloud API. Message ID: ${messageId}`,
      );

      return {
        messageId,
        status: 'sent',
        phone,
        templateName,
        timestamp,
      };
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      this.logger.error(`[REAL WHATSAPP] Request failed: ${errorMsg}`);
      return {
        messageId: '',
        status: 'failed',
        phone,
        templateName,
        error: errorMsg,
        timestamp,
      };
    }
  }

  /**
   * A free-form text reply inside the 24-hour window (Cloud API `type: text`).
   * Outside the window Meta refuses it (error 131047); the caller then offers a template.
   * With `replyToProviderMessageId` the person sees it as a reply to that message (`context`, 18 Dec 2026).
   */
  async sendTextMessage(phone: string, text: string, options?: SendTextOptions): Promise<WhatsAppMessageResult> {
    const timestamp = new Date();
    const indian = parseIndianMobile(phone);
    const to = indian ? indian.slice(1) : phone.replace(/\D/g, '');
    try {
      const response = await this.fetchFn(`${this.apiUrl}/${this.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          recipient_type: 'individual',
          to,
          ...(options?.replyToProviderMessageId ? { context: { message_id: options.replyToProviderMessageId } } : {}),
          type: 'text',
          text: { preview_url: false, body: text },
        }),
      });
      const data = (await response.json()) as Record<string, unknown>;
      if (!response.ok) {
        const error = (data.error as { message?: string })?.message || `WhatsApp API returned status ${response.status}`;
        const errorCode = (data.error as { code?: number | string } | undefined)?.code;
        this.logger.error(`[REAL WHATSAPP] Text reply failed: ${error}`);
        return { messageId: '', status: 'failed', phone, templateName: FREE_TEXT_TEMPLATE, error, ...(errorCode !== undefined && errorCode !== null ? { errorCode: String(errorCode) } : {}), timestamp };
      }
      const messageId = ((data.messages as Array<{ id: string }>) || [])[0]?.id || `wamid_${Date.now()}`;
      return { messageId, status: 'sent', phone, templateName: FREE_TEXT_TEMPLATE, timestamp };
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.error(`[REAL WHATSAPP] Text reply request failed: ${error}`);
      return { messageId: '', status: 'failed', phone, templateName: FREE_TEXT_TEMPLATE, error, timestamp };
    }
  }

  /**
   * Details bot v2 (owner, 18 Dec 2026): a message with up to 3 reply buttons inside the 24-hour
   * window (Cloud API `type: interactive`, interactive type `button`). A message Meta would refuse
   * (see buttonsPayload) is not sent and comes back failed.
   */
  async sendButtonsMessage(phone: string, text: string, buttons: Array<{ id: string; title: string }>): Promise<WhatsAppMessageResult> {
    const timestamp = new Date();
    const interactive = buttonsPayload(text, buttons);
    if (!interactive) {
      this.logger.error('[REAL WHATSAPP] Buttons message not sent: Meta would refuse it (1 to 3 buttons, titles up to 20 characters)');
      return { messageId: '', status: 'failed', phone, templateName: BUTTONS_TEMPLATE, error: 'Invalid buttons message', timestamp };
    }
    const indian = parseIndianMobile(phone);
    const to = indian ? indian.slice(1) : phone.replace(/\D/g, '');
    try {
      const response = await this.fetchFn(`${this.apiUrl}/${this.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', to, type: 'interactive', interactive }),
      });
      const data = (await response.json()) as Record<string, unknown>;
      if (!response.ok) {
        const error = (data.error as { message?: string })?.message || `WhatsApp API returned status ${response.status}`;
        const errorCode = (data.error as { code?: number | string } | undefined)?.code;
        this.logger.error(`[REAL WHATSAPP] Buttons message failed: ${error}`);
        return { messageId: '', status: 'failed', phone, templateName: BUTTONS_TEMPLATE, error, ...(errorCode !== undefined && errorCode !== null ? { errorCode: String(errorCode) } : {}), timestamp };
      }
      const messageId = ((data.messages as Array<{ id: string }>) || [])[0]?.id || `wamid_${Date.now()}`;
      return { messageId, status: 'sent', phone, templateName: BUTTONS_TEMPLATE, timestamp };
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.error(`[REAL WHATSAPP] Buttons message request failed: ${error}`);
      return { messageId: '', status: 'failed', phone, templateName: BUTTONS_TEMPLATE, error, timestamp };
    }
  }

  /**
   * Inbox v2 (18 Dec 2026): the person's message is read (blue ticks), optionally with the typing
   * indicator. Cloud API: POST /{phone-number-id}/messages with `status: read`. Never throws.
   */
  async markRead(providerMessageId: string, options?: { typing?: boolean }): Promise<void> {
    if (!providerMessageId) return;
    try {
      const response = await this.fetchFn(`${this.apiUrl}/${this.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          status: 'read',
          message_id: providerMessageId,
          ...(options?.typing ? { typing_indicator: { type: 'text' } } : {}),
        }),
      });
      if (!response.ok) this.logger.warn(`[REAL WHATSAPP] Mark as read refused (${response.status})`);
    } catch (err: unknown) {
      this.logger.warn(`[REAL WHATSAPP] Mark as read failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  /**
   * Item 37 (3 Dec 2026): an incoming file, by its media id. Meta answers a short-lived download
   * address on its own servers, fetched with the same token. Only Meta's hosts are fetched, and a
   * file over MAX_MEDIA_BYTES is refused (WhatsApp voice notes and photos are far smaller).
   */
  async downloadMedia(mediaId: string): Promise<{ contentType: string; data: Buffer } | null> {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(mediaId)) return null;
    try {
      const meta = await this.fetchFn(`${this.apiUrl}/${encodeURIComponent(mediaId)}`, { headers: { Authorization: `Bearer ${this.accessToken}` } });
      if (!meta.ok) return null;
      const info = (await meta.json()) as { url?: unknown; mime_type?: unknown; file_size?: unknown };
      const url = typeof info.url === 'string' ? info.url : '';
      if (!isMetaMediaUrl(url)) return null;
      if (typeof info.file_size === 'number' && info.file_size > MAX_MEDIA_BYTES) return null;
      const file = await this.fetchFn(url, { headers: { Authorization: `Bearer ${this.accessToken}` } });
      if (!file.ok) return null;
      const data = Buffer.from(await file.arrayBuffer());
      if (data.length > MAX_MEDIA_BYTES) return null;
      const contentType = typeof info.mime_type === 'string' && info.mime_type ? info.mime_type : file.headers.get('content-type') ?? 'application/octet-stream';
      return { contentType, data };
    } catch (err: unknown) {
      this.logger.warn(`[REAL WHATSAPP] Media download failed: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  /**
   * 18 Dec 2026 (agents send media): a photo, voice note, audio file, video or document. Two Cloud API calls:
   * the file is uploaded (POST /{phone-number-id}/media, multipart, messaging_product=whatsapp) and the message
   * is sent with the media id Meta answers. A voice note goes as `audio` with `voice: true` (Ogg/Opus only);
   * a document carries its file name; photos, videos and documents carry the caption (Meta takes none on audio).
   * Never logs the file, the caption or the number.
   */
  async sendMediaMessage(phone: string, media: OutgoingWhatsAppMedia): Promise<WhatsAppMessageResult> {
    const timestamp = new Date();
    const indian = parseIndianMobile(phone);
    const to = indian ? indian.slice(1) : phone.replace(/\D/g, '');
    const failed = (error: string, errorCode?: unknown): WhatsAppMessageResult => ({
      messageId: '',
      status: 'failed',
      phone,
      templateName: FREE_MEDIA_TEMPLATE,
      error,
      ...(errorCode !== undefined && errorCode !== null ? { errorCode: String(errorCode) } : {}),
      timestamp,
    });
    try {
      const form = new FormData();
      form.append('messaging_product', 'whatsapp');
      form.append('type', media.contentType);
      form.append('file', new Blob([new Uint8Array(media.data)], { type: media.contentType }), uploadName(media));
      const upload = await this.fetchFn(`${this.apiUrl}/${this.phoneNumberId}/media`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.accessToken}` },
        body: form,
      });
      const uploaded = (await upload.json()) as { id?: unknown; error?: { message?: string; code?: number | string } };
      if (!upload.ok || typeof uploaded.id !== 'string' || !uploaded.id) {
        const error = uploaded.error?.message || `WhatsApp media upload returned status ${upload.status}`;
        this.logger.error(`[REAL WHATSAPP] Media upload failed: ${error}`);
        return failed(error, uploaded.error?.code);
      }
      const mediaId = uploaded.id;
      const response = await this.fetchFn(`${this.apiUrl}/${this.phoneNumberId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(mediaMessagePayload(to, mediaId, media)),
      });
      const data = (await response.json()) as Record<string, unknown>;
      if (!response.ok) {
        const error = (data.error as { message?: string })?.message || `WhatsApp API returned status ${response.status}`;
        this.logger.error(`[REAL WHATSAPP] Media message failed: ${error}`);
        return { ...failed(error, (data.error as { code?: number | string } | undefined)?.code), mediaId };
      }
      const messageId = ((data.messages as Array<{ id: string }>) || [])[0]?.id || `wamid_${Date.now()}`;
      return { messageId, status: 'sent', phone, templateName: FREE_MEDIA_TEMPLATE, timestamp, mediaId };
    } catch (err: unknown) {
      const error = err instanceof Error ? err.message : String(err);
      this.logger.error(`[REAL WHATSAPP] Media message request failed: ${error}`);
      return failed(error);
    }
  }
}

/** The name the uploaded file goes to Meta with (a document keeps its own; others a plain one). */
function uploadName(media: OutgoingWhatsAppMedia): string {
  if (media.kind === 'document' && media.filename) return media.filename;
  const ext: Record<string, string> = {
    'image/jpeg': 'jpg', 'image/png': 'png', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/aac': 'aac', 'audio/mp4': 'm4a',
    'audio/amr': 'amr', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'application/pdf': 'pdf',
  };
  return `${media.kind}.${ext[media.contentType] ?? 'bin'}`;
}

/** The Cloud API message for an uploaded file (exported for the payload spec). */
export function mediaMessagePayload(to: string, mediaId: string, media: OutgoingWhatsAppMedia) {
  const caption = media.caption?.trim();
  const object: Record<string, unknown> = { id: mediaId };
  if (media.kind === 'audio') {
    if (media.voice && media.contentType === 'audio/ogg') object.voice = true;
  } else if (caption) {
    object.caption = caption;
  }
  if (media.kind === 'document' && media.filename) object.filename = media.filename;
  return { messaging_product: 'whatsapp', recipient_type: 'individual', to, type: media.kind, [media.kind]: object };
}

/** Largest incoming file passed through to the inbox (bytes). */
export const MAX_MEDIA_BYTES = 20 * 1024 * 1024;

/** Only Meta's own file hosts are fetched with the token. */
export function isMetaMediaUrl(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && (/(^|\.)fbsbx\.com$/.test(u.hostname) || /(^|\.)facebook\.com$/.test(u.hostname) || /(^|\.)whatsapp\.net$/.test(u.hostname));
  } catch {
    return false;
  }
}
