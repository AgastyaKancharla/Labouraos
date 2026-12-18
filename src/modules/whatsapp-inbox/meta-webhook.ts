import { createHash, timingSafeEqual } from 'crypto';
import { validateWebhookHmac } from '../../common/webhook/webhook-signature';
import { parseIndianMobile } from '../../common/phone/indian-mobile';

/**
 * The WhatsApp Cloud API (Meta) webhook (21 Nov, rev 202).
 *
 * Meta posts `{ object: 'whatsapp_business_account', entry: [{ changes: [{ field:
 * 'messages', value: { metadata, contacts: [{ profile: { name }, wa_id }],
 * messages: [{ from, id, timestamp, type, text: { body } }], statuses: [{ id,
 * status, timestamp, recipient_id }] } }] }] }` and signs the raw body in
 * `X-Hub-Signature-256: sha256=<HMAC-SHA256 of the body with the app secret>`.
 * The endpoint is verified once with a GET carrying `hub.mode=subscribe`,
 * `hub.verify_token` and `hub.challenge` (answered with the challenge).
 */
export interface InboundWhatsAppMessage {
  providerMessageId: string;
  /** +91 and 10 digits for an Indian mobile, otherwise + and the digits Meta gave. */
  phone: string;
  /** The sender as Meta gave it (digits, country code first). */
  waId: string;
  profileName: string | null;
  receivedAt: Date;
  kind: 'text' | 'other';
  /** The text, a button's or list reply's title, or a short note for media ("[image]"). */
  body: string;
  /** Item 37 (3 Dec 2026): a voice note, photo, video, document or sticker: Meta's media id and its type. */
  media?: { id: string; type: 'audio' | 'image' | 'video' | 'document' | 'sticker' } | null;
  /** Inbox v2 (18 Dec 2026): the click-to-WhatsApp ad this message came from (only the first message of an ad chat carries it). */
  referral?: InboundReferral | null;
  /** Meta's id of the message this one replies to (`context.id`). */
  replyToProviderId?: string | null;
  /** Forwarded or frequently forwarded. */
  forwarded?: boolean;
  /** The id of the button or list row the person tapped (the title is the body). */
  interactiveId?: string | null;
  location?: { latitude: number; longitude: number; name: string | null; address: string | null } | null;
}

export interface InboundReferral {
  sourceId: string;
  /** `ad` for a click-to-WhatsApp ad, `post` for an organic post. */
  sourceType: string;
  headline: string | null;
  /** The ad's primary text. */
  body: string | null;
  ctwaClid: string | null;
}

/** A reaction to an earlier message: not a bubble, stored on the message it reacts to. */
export interface InboundReaction {
  /** Meta's id of the reaction message itself. */
  providerMessageId: string;
  /** The message reacted to. */
  targetProviderId: string;
  /** Null when the person took the reaction back. */
  emoji: string | null;
  phone: string;
  receivedAt: Date;
}

export interface WhatsAppStatusUpdate {
  providerMessageId: string;
  status: 'sent' | 'delivered' | 'read' | 'failed';
  /** A "failed" status's first error code (131026: the number cannot get WhatsApp). */
  errorCode?: string;
}

export interface ParsedWhatsAppWebhook {
  messages: InboundWhatsAppMessage[];
  reactions?: InboundReaction[];
  statuses: WhatsAppStatusUpdate[];
}

/** Longest text kept from one message (WhatsApp's own limit is 4096). */
export const MAX_INBOUND_TEXT = 4096;

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

const MEDIA_TYPES = ['audio', 'image', 'video', 'document', 'sticker'] as const;
type MediaType = (typeof MEDIA_TYPES)[number];

/** Meta's media id for a voice note, photo, video, document or sticker (ids are digits). */
function mediaOf(message: Obj): { id: string; type: MediaType } | null {
  const type = str(message.type) as MediaType;
  if (!(MEDIA_TYPES as readonly string[]).includes(type) || !isObj(message[type])) return null;
  const id = str((message[type] as Obj).id);
  return /^[A-Za-z0-9_-]{1,64}$/.test(id) ? { id, type } : null;
}

/** What a chat list shows for a file (inbox v2, 18 Dec 2026). */
export const MEDIA_LABELS: Record<MediaType, string> = {
  image: '📷 Photo',
  audio: '🎤 Voice message',
  document: '📄 Document',
  video: '🎥 Video',
  sticker: 'Sticker',
};

/** The text of one message, whatever its type. */
function textOf(message: Obj): { kind: 'text' | 'other'; body: string } {
  const type = str(message.type);
  if (type === 'text' && isObj(message.text)) return { kind: 'text', body: str(message.text.body) };
  if (type === 'button' && isObj(message.button)) return { kind: 'text', body: str(message.button.text) };
  if (type === 'interactive' && isObj(message.interactive)) {
    const reply = isObj(message.interactive.button_reply) ? message.interactive.button_reply : isObj(message.interactive.list_reply) ? message.interactive.list_reply : null;
    if (reply) return { kind: 'text', body: str(reply.title) };
  }
  if (type === 'location' && isObj(message.location)) {
    const name = str(message.location.name).trim();
    return { kind: 'other', body: `📍 Location${name ? ` ${name}` : ''}` };
  }
  if (type === 'contacts') {
    const first = arr(message.contacts).find(isObj);
    const name = first && isObj(first.name) ? str(first.name.formatted_name).trim() || str(first.name.first_name).trim() : '';
    return { kind: 'other', body: `👤 Contact${name ? `: ${name}` : ''}` };
  }
  if ((MEDIA_TYPES as readonly string[]).includes(type)) {
    const label = MEDIA_LABELS[type as MediaType];
    const cap = isObj(message[type]) ? str((message[type] as Obj).caption).trim() : '';
    return { kind: 'other', body: `${label}${cap ? ` ${cap}` : ''}` };
  }
  // Anything else: nothing is downloaded; the agent sees that something came.
  const caption = isObj(message[type]) ? str((message[type] as Obj).caption) : '';
  return { kind: 'other', body: `[${type || 'message'}]${caption ? ` ${caption}` : ''}` };
}

/** The id of the tapped button or list row. */
function interactiveIdOf(message: Obj): string | null {
  const type = str(message.type);
  let reply: Obj | null = null;
  if (type === 'button' && isObj(message.button)) {
    const id = str(message.button.payload);
    return id ? id.slice(0, 200) : null;
  }
  if (type === 'interactive' && isObj(message.interactive)) {
    reply = isObj(message.interactive.button_reply) ? message.interactive.button_reply : isObj(message.interactive.list_reply) ? message.interactive.list_reply : null;
  }
  const id = reply ? str(reply.id) : '';
  return id ? id.slice(0, 200) : null;
}

function referralOf(message: Obj): InboundReferral | null {
  if (!isObj(message.referral)) return null;
  const r = message.referral;
  const sourceId = str(r.source_id).slice(0, 100);
  if (!sourceId) return null;
  const clean = (v: unknown, max: number) => str(v).trim().slice(0, max) || null;
  return { sourceId, sourceType: str(r.source_type).slice(0, 20), headline: clean(r.headline, 300), body: clean(r.body, 1000), ctwaClid: clean(r.ctwa_clid, 500) };
}

function locationOf(message: Obj): InboundWhatsAppMessage['location'] {
  if (str(message.type) !== 'location' || !isObj(message.location)) return null;
  const lat = Number(message.location.latitude);
  const lng = Number(message.location.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { latitude: lat, longitude: lng, name: str(message.location.name).trim().slice(0, 200) || null, address: str(message.location.address).trim().slice(0, 400) || null };
}

/** Reads a Cloud API webhook body. Anything unexpected is skipped, never thrown. */
export function parseWhatsAppWebhook(payload: unknown): ParsedWhatsAppWebhook {
  const out: ParsedWhatsAppWebhook & { reactions: InboundReaction[] } = { messages: [], reactions: [], statuses: [] };
  if (!isObj(payload) || payload.object !== 'whatsapp_business_account') return out;
  for (const entry of arr(payload.entry)) {
    if (!isObj(entry)) continue;
    for (const change of arr(entry.changes)) {
      if (!isObj(change) || change.field !== 'messages' || !isObj(change.value)) continue;
      const value = change.value;
      const names = new Map<string, string>();
      for (const c of arr(value.contacts)) {
        if (isObj(c) && isObj(c.profile)) names.set(str(c.wa_id), str(c.profile.name));
      }
      for (const m of arr(value.messages)) {
        if (!isObj(m)) continue;
        const id = str(m.id);
        const from = str(m.from);
        if (!id || !from) continue;
        const seconds = Number(str(m.timestamp));
        const receivedAt = Number.isFinite(seconds) && seconds > 0 ? new Date(seconds * 1000) : new Date();
        if (str(m.type) === 'reaction') {
          const reaction = isObj(m.reaction) ? m.reaction : null;
          const target = reaction ? str(reaction.message_id) : '';
          if (target) {
            out.reactions.push({
              providerMessageId: id,
              targetProviderId: target,
              emoji: reaction ? str(reaction.emoji).trim().slice(0, 16) || null : null,
              phone: parseIndianMobile(from) ?? `+${from.replace(/\D/g, '')}`,
              receivedAt,
            });
          }
          continue;
        }
        const { kind, body } = textOf(m);
        const context = isObj(m.context) ? m.context : null;
        out.messages.push({
          providerMessageId: id,
          waId: from,
          phone: parseIndianMobile(from) ?? `+${from.replace(/\D/g, '')}`,
          profileName: names.get(from)?.slice(0, 100) || null,
          receivedAt,
          kind,
          body: body.slice(0, MAX_INBOUND_TEXT),
          media: mediaOf(m),
          referral: referralOf(m) ?? undefined,
          replyToProviderId: context && str(context.id) ? str(context.id).slice(0, 200) : undefined,
          forwarded: context && (context.forwarded === true || context.frequently_forwarded === true) ? true : undefined,
          interactiveId: interactiveIdOf(m) ?? undefined,
          location: locationOf(m) ?? undefined,
        });
      }
      for (const s of arr(value.statuses)) {
        if (!isObj(s)) continue;
        const id = str(s.id);
        const status = str(s.status);
        if (id && (status === 'sent' || status === 'delivered' || status === 'read' || status === 'failed')) {
          const first = arr(s.errors).find(isObj);
          const code = first && (typeof first.code === 'number' || typeof first.code === 'string') ? String(first.code) : '';
          out.statuses.push({ providerMessageId: id, status, ...(status === 'failed' && code ? { errorCode: code } : {}) });
        }
      }
    }
  }
  return out;
}

/** The app secret Meta signs with (WHATSAPP_APP_SECRET). Fails closed when unset. */
export function whatsappSignatureMatches(rawBody: Buffer | undefined, signature: string | undefined, secret = process.env.WHATSAPP_APP_SECRET ?? ''): boolean {
  if (!signature || !/^sha256=/i.test(signature.trim())) return false;
  return validateWebhookHmac(rawBody, signature, secret).isValid;
}

/** The GET Meta sends once to check the endpoint: the challenge back when the token matches, else null. */
export function verifyChallenge(query: Record<string, unknown>, token = process.env.WHATSAPP_VERIFY_TOKEN ?? ''): string | null {
  const mode = str(query['hub.mode']);
  const given = str(query['hub.verify_token']);
  const challenge = str(query['hub.challenge']);
  if (mode !== 'subscribe' || !token || token.length < 16 || !challenge) return null;
  // Compared in constant time (the token is a secret shared with Meta).
  const a = createHash('sha256').update(given).digest();
  const b = createHash('sha256').update(token).digest();
  if (!timingSafeEqual(a, b)) return null;
  return challenge;
}
