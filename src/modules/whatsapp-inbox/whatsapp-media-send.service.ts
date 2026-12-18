import { BadRequestException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma, WhatsAppConversation, WhatsAppMessage } from '@prisma/client';
import { PrismaService } from '../../common/prisma/prisma.service';
import { AuditService } from '../../common/audit/audit.service';
import { codedError } from '../../common/http/coded-error';
import { runWithOutboxSubject } from '../../common/safe-recipients/safe-recipients';
import { FREE_MEDIA_TEMPLATE, OutgoingWhatsAppMedia, WHATSAPP_PROVIDER, WhatsAppProvider } from '../../common/whatsapp/whatsapp.interface';
import { MEDIA_LABELS } from './meta-webhook';
import { InboxActor, WhatsAppInboxService, outboxSubjectOf } from './whatsapp-inbox.service';
import { WhatsAppInboxClock } from './whatsapp-inbox.clock';
import {
  MAX_CAPTION_LENGTH,
  OUTGOING_MEDIA_LIMITS,
  SniffedMedia,
  UNSUPPORTED_FILE_TEXT,
  cleanFileName,
  sniffOutgoingMedia,
  tooBigText,
} from './whatsapp-media-type';
import { WHATSAPP_MEDIA_STORAGE, WhatsAppMediaStorage, isWhatsAppMediaPath, whatsappMediaPath } from './whatsapp-media.storage';
import { WebmRemuxError, webmOpusToOgg } from './webm-to-ogg';

/** The uploaded file as multer hands it over. */
export interface UploadedMedia {
  buffer: Buffer;
  mimetype?: string;
  size?: number;
  originalname?: string;
}

/** What is kept and sent: the bytes after any remux, their real type and the document's name. */
interface PreparedMedia extends SniffedMedia {
  data: Buffer;
  fileName: string | null;
}

/**
 * Agents send photos, voice notes and files from the WhatsApp inbox (owner, 18 Dec 2026). The same people
 * and the same 24-hour rule as the free-text reply (WhatsAppInboxService.reply): the chat's agent, or a Team
 * Lead / Manager / CEO who sees it, and only while the window is open (else 409 WINDOW_CLOSED: send a
 * template). The type is read from the file's bytes; Chrome's WebM voice note is remuxed into Ogg/Opus.
 * The file is kept privately (whatsapp-media.storage.ts) so it opens again in the chat, the row shows like
 * incoming media, and a failed send can be retried from the kept file. Audited with ids and kinds only.
 */
@Injectable()
export class WhatsAppMediaSendService {
  private readonly logger = new Logger(WhatsAppMediaSendService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inbox: WhatsAppInboxService,
    private readonly clock: WhatsAppInboxClock,
    @Inject(WHATSAPP_PROVIDER) private readonly provider: WhatsAppProvider,
    @Inject(WHATSAPP_MEDIA_STORAGE) private readonly storage: WhatsAppMediaStorage,
  ) {}

  /** POST /whatsapp/conversations/:id/media: one file and an optional caption. */
  async send(actor: InboxActor, conversationId: string, file: UploadedMedia | undefined, captionInput: unknown): Promise<{ sent: true; id: string }> {
    const conversation = await this.inbox.writableConversation(actor, conversationId);
    if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
      throw codedError(HttpStatus.BAD_REQUEST, 'NO_FILE', 'Pick a photo, voice note or file to send.');
    }
    if (captionInput !== undefined && captionInput !== null && typeof captionInput !== 'string') throw new BadRequestException('caption must be text');
    const caption = typeof captionInput === 'string' ? captionInput.trim() : '';
    if (caption.length > MAX_CAPTION_LENGTH) throw new BadRequestException(`A caption is at most ${MAX_CAPTION_LENGTH} characters`);
    const now = this.clock.now();
    this.assertCanSendNow(conversation, now);
    const media = this.prepare(file);
    if (media.kind === 'audio' && caption) {
      throw codedError(HttpStatus.BAD_REQUEST, 'NO_CAPTION_ON_AUDIO', 'WhatsApp shows no caption on a voice note or audio file: send the words as a message.');
    }

    // The row first (queued), so the file is kept under its id and a second screen sees it at once.
    const row = await this.prisma.whatsAppMessage.create({
      data: {
        conversationId: conversation.id,
        direction: 'out',
        kind: 'other',
        body: labelled(media.kind, caption),
        templateName: FREE_MEDIA_TEMPLATE,
        status: 'queued',
        sentByStaffId: actor.id,
        mediaType: media.kind,
        mediaContentType: media.contentType,
        mediaFileName: media.fileName,
        createdAt: now,
      },
    });
    const path = whatsappMediaPath(conversation.id, row.id, media.extension);
    try {
      await this.storage.put(path, media.data, media.contentType);
    } catch (error) {
      this.logger.error(`WhatsApp media for ${row.id} was not kept: ${error instanceof Error ? error.message : String(error)}`);
      await this.prisma.whatsAppMessage.delete({ where: { id: row.id } });
      throw codedError(HttpStatus.SERVICE_UNAVAILABLE, 'MEDIA_NOT_KEPT', 'The file could not be saved, so it was not sent. Try again.');
    }
    const kept = await this.prisma.whatsAppMessage.update({ where: { id: row.id }, data: { mediaStoragePath: path } });
    return this.deliver(actor, conversation, kept, media.data, now, null);
  }

  /**
   * POST /whatsapp/messages/:id/retry: a failed photo, voice note or file goes again from the kept file, as a NEW
   * row (the old one stays failed), once, inside the window, by someone who may write in the chat. Any other
   * message is the text reply's retry (WhatsAppInboxService.retry).
   */
  async retry(actor: InboxActor, messageId: string): Promise<{ sent: boolean; id: string }> {
    const message = typeof messageId === 'string' && messageId.length <= 64
      ? await this.prisma.whatsAppMessage.findUnique({ where: { id: messageId } })
      : null;
    if (!message || !isSentMedia(message)) return this.inbox.retry(actor, messageId);
    const conversation = await this.inbox.writableConversation(actor, message.conversationId);
    if (message.status !== 'failed' || !isWhatsAppMediaPath(message.mediaStoragePath)) {
      throw codedError(HttpStatus.CONFLICT, 'NOT_RETRYABLE', 'Only a photo, voice note or file that failed to send can be sent again.');
    }
    const now = this.clock.now();
    this.assertCanSendNow(conversation, now);
    const path = message.mediaStoragePath;
    // Claim the retry before sending: under a lock, one request makes the new (queued) row, any other is refused.
    const claimed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`whatsapp-retry:${message.id}`}))`);
      const later = await tx.whatsAppMessage.count({
        where: { conversationId: conversation.id, id: { not: message.id }, direction: 'out', mediaStoragePath: path, createdAt: { gte: message.createdAt }, status: { not: 'failed' } },
      });
      if (later > 0) return null;
      return tx.whatsAppMessage.create({
        data: {
          conversationId: conversation.id,
          direction: 'out',
          kind: 'other',
          body: message.body,
          templateName: FREE_MEDIA_TEMPLATE,
          status: 'queued',
          sentByStaffId: actor.id,
          mediaType: message.mediaType,
          mediaContentType: message.mediaContentType,
          mediaFileName: message.mediaFileName,
          // The same kept file: the retention removal of either row removes it once.
          mediaStoragePath: path,
          createdAt: now,
        },
      });
    });
    if (!claimed) throw codedError(HttpStatus.CONFLICT, 'ALREADY_SENT', 'This file was already sent again.');
    try {
      const data = await this.storage.get(path);
      if (!data) throw codedError(HttpStatus.GONE, 'MEDIA_GONE', 'This file is no longer kept: attach it again.');
      return await this.deliver(actor, conversation, claimed, data, now, message.id);
    } catch (error) {
      // Nothing went (a failure before the send): the claim must not block a later retry.
      await this.prisma.whatsAppMessage.updateMany({ where: { id: claimed.id, status: 'queued' }, data: { status: 'failed' } });
      throw error;
    }
  }

  /**
   * GET /whatsapp/messages/:id/media: a file an agent sent opens from where Laboura keeps it, for anyone who may
   * see the chat (the thread's rule, 404 otherwise); anything else is incoming media (WhatsAppInboxService.media).
   */
  async open(actor: InboxActor, messageId: string): Promise<{ contentType: string; data: Buffer }> {
    const message = typeof messageId === 'string' && messageId.length <= 64
      ? await this.prisma.whatsAppMessage.findUnique({ where: { id: messageId }, select: { conversationId: true, direction: true, mediaStoragePath: true, mediaContentType: true, templateName: true, kind: true } })
      : null;
    if (!message || message.direction !== 'out' || message.templateName !== FREE_MEDIA_TEMPLATE) return this.inbox.media(actor, messageId);
    await this.inbox.visibleConversation(actor, message.conversationId);
    if (!isWhatsAppMediaPath(message.mediaStoragePath)) throw codedError(HttpStatus.GONE, 'MEDIA_GONE', 'This file is no longer kept.');
    const data = await this.storage.get(message.mediaStoragePath);
    if (!data) throw codedError(HttpStatus.GONE, 'MEDIA_GONE', 'This file is no longer kept.');
    return { contentType: message.mediaContentType ?? 'application/octet-stream', data };
  }

  /** WhatsApp lets free messages go only for 24 hours after the person's last one, and only if this server can send media. */
  private assertCanSendNow(conversation: WhatsAppConversation, now: Date) {
    if (!this.inbox.freeWindowOpen(conversation, now)) {
      throw codedError(HttpStatus.CONFLICT, 'WINDOW_CLOSED', 'More than 24 hours since their last message: send a template instead.');
    }
    if (!this.provider.sendMediaMessage) {
      throw codedError(HttpStatus.SERVICE_UNAVAILABLE, 'MEDIA_NOT_SUPPORTED', 'Sending photos and files on WhatsApp is not set up on this server.');
    }
  }

  /** Reads the type from the bytes, remuxes Chrome's voice note and checks Meta's size limit for that kind. */
  private prepare(file: UploadedMedia): PreparedMedia {
    const sniffed = sniffOutgoingMedia(file.buffer, { mimetype: file.mimetype, originalname: file.originalname });
    if (!sniffed) throw codedError(HttpStatus.UNSUPPORTED_MEDIA_TYPE, 'UNSUPPORTED_FILE', UNSUPPORTED_FILE_TEXT);
    let data = file.buffer;
    let media: SniffedMedia = sniffed;
    if (sniffed.needsRemux) {
      try {
        data = webmOpusToOgg(file.buffer);
      } catch (error) {
        if (!(error instanceof WebmRemuxError)) throw error;
        this.logger.warn(`A voice note could not be remuxed: ${error.message}`);
        throw codedError(HttpStatus.UNPROCESSABLE_ENTITY, 'VOICE_NOT_READY', 'This voice note could not be made ready for WhatsApp. Record it again.');
      }
      media = { kind: 'audio', contentType: 'audio/ogg', extension: 'ogg' };
    }
    if (data.length > OUTGOING_MEDIA_LIMITS[media.kind]) throw codedError(HttpStatus.PAYLOAD_TOO_LARGE, 'FILE_TOO_BIG', tooBigText(media.kind));
    return { ...media, data, fileName: media.kind === 'document' ? cleanFileName(file.originalname, media.extension) : null };
  }

  /** Sends a kept file (first send or retry), records what WhatsApp answered and stops the wait like a text reply. */
  private async deliver(actor: InboxActor, conversation: WhatsAppConversation, row: WhatsAppMessage, data: Buffer, now: Date, retryOf: string | null): Promise<{ sent: true; id: string }> {
    const kind = row.mediaType as OutgoingWhatsAppMedia['kind'];
    const contentType = row.mediaContentType ?? 'application/octet-stream';
    const caption = captionOf(row.body, kind);
    const media: OutgoingWhatsAppMedia = {
      kind,
      data,
      contentType,
      ...(row.mediaFileName ? { filename: row.mediaFileName } : {}),
      ...(caption ? { caption } : {}),
      // An Ogg/Opus recording always goes as a voice note (the play button), as WhatsApp's own app sends it.
      ...(kind === 'audio' && contentType === 'audio/ogg' ? { voice: true } : {}),
    };
    const send = this.provider.sendMediaMessage!.bind(this.provider);
    let status: 'sent' | 'failed' = 'failed';
    let providerMessageId: string | null = null;
    let mediaId: string | null = null;
    let errorCode: string | null = null;
    try {
      const result = await runWithOutboxSubject(outboxSubjectOf(conversation), () => send(conversation.phone, media));
      status = result.status;
      providerMessageId = result.status === 'sent' && result.messageId ? result.messageId : null;
      mediaId = result.mediaId ?? null;
      errorCode = result.status === 'failed' ? result.errorCode ?? null : null;
    } catch (error) {
      this.logger.error(`WhatsApp media send threw: ${error instanceof Error ? error.message : String(error)}`);
    }
    await this.prisma.whatsAppMessage.update({ where: { id: row.id }, data: { status, providerMessageId, mediaId, errorCode } });
    await this.inbox.afterFreeMessage(conversation, actor, row.body ?? labelled(kind, ''), now, status === 'sent');
    // Ids and kinds only: never the file, the caption or the file name.
    await this.audit.log({
      actorId: actor.id,
      action: 'whatsapp.media_sent',
      entityType: 'whatsapp_conversation',
      entityCode: conversation.id,
      after: { messageId: row.id, kind, contentType, voice: Boolean(media.voice), status, ...(retryOf ? { retryOf } : {}) },
    });
    if (status !== 'sent') throw codedError(HttpStatus.BAD_GATEWAY, 'SEND_FAILED', 'WhatsApp did not take the file. Try again, or call them.');
    return { sent: true, id: row.id };
  }
}

/** A photo, voice note or file an agent sent (the rows this service writes). */
export function isSentMedia(m: Pick<WhatsAppMessage, 'direction' | 'kind' | 'templateName'>): boolean {
  return m.direction === 'out' && m.kind === 'other' && m.templateName === FREE_MEDIA_TEMPLATE;
}

/** "📷 Photo caption": the same label incoming media gets, so the chat list and the bubble read alike. */
function labelled(kind: OutgoingWhatsAppMedia['kind'], caption: string): string {
  const label = MEDIA_LABELS[kind];
  return caption ? `${label} ${caption}` : label;
}

/** The caption back from the stored text (for a retry). */
function captionOf(body: string | null, kind: OutgoingWhatsAppMedia['kind']): string {
  const label = MEDIA_LABELS[kind];
  const text = (body ?? '').trim();
  return text.startsWith(label) ? text.slice(label.length).trim() : '';
}
