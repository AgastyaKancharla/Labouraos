import { NUMBER_LIMIT_CODES } from '../../common/whatsapp/limit-hold';
import { shownNumber } from '../../common/phone/shown-number';
import { MEDIA_LABELS } from './meta-webhook';

/**
 * Small pure helpers of the WhatsApp inbox screens (inbox v2, 18 Dec 2026): previews, initials,
 * plain-words errors, list cursors and the IST day.
 */

/** Longest preview kept on the conversation. */
export const PREVIEW_MAX = 120;
/** Longest preview sent in a live event. */
export const LIVE_PREVIEW_MAX = 80;

/** Text for a chat list: media rows written before v2 ("[image] caption") get the same label as new ones. */
export function previewOf(body: string | null | undefined, mediaType?: string | null): string {
  const text = (body ?? '').trim();
  if (mediaType && mediaType in MEDIA_LABELS) {
    const caption = text.replace(/^\[[a-z]+\]\s*/, '');
    const label = MEDIA_LABELS[mediaType as keyof typeof MEDIA_LABELS];
    // New rows already start with the label.
    if (text.startsWith(label)) return text.slice(0, PREVIEW_MAX);
    return `${label}${caption ? ` ${caption}` : ''}`.slice(0, PREVIEW_MAX);
  }
  return text.slice(0, PREVIEW_MAX);
}

/** 1 to 2 letters of a name; "#" for a number or nothing. */
export function initialsOf(displayName: string): string {
  const name = displayName.trim();
  if (!name || /^[+\d]/.test(name)) return '#';
  const words = name.split(/\s+/).map((w) => Array.from(w.replace(/^[^\p{L}\p{N}]+/u, ''))[0]).filter((c): c is string => Boolean(c));
  if (words.length === 0) return '#';
  return words.slice(0, 2).join('').toUpperCase();
}

/** "+91 98765 43210" for an Indian mobile, else the number as stored. */
export function numberLabel(phone: string): string {
  const n = shownNumber(phone);
  return /^\d{5} \d{5}$/.test(n) ? `+91 ${n}` : n;
}

/** The name a chat is shown by: record name, then what the person told the bot, then the WhatsApp name, then the number. */
export function displayNameOf(input: { recordName?: string | null; botName?: string | null; profileName?: string | null; phone: string }): string {
  const pick = (v: string | null | undefined) => (typeof v === 'string' && v.trim() ? v.trim() : null);
  return pick(input.recordName) ?? pick(input.botName) ?? pick(input.profileName) ?? numberLabel(input.phone);
}

/** A failed message in plain words for an agent (Meta's code is kept on the row). */
export function errorTextOf(code: string | null | undefined): string {
  if (code === '131047') return 'More than 24 hours since their last message';
  if (code === '131026') return 'This number cannot get WhatsApp';
  if (code && (NUMBER_LIMIT_CODES as readonly string[]).includes(code)) return 'Not sent: WhatsApp has paused our sending (too many messages). Call them, or try later';
  return 'WhatsApp did not deliver it';
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const IST_OFFSET_MS = (5 * 60 + 30) * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** 00:00 IST of the day this instant falls in. */
export function istDayStart(at: Date): Date {
  return new Date(Math.floor((at.getTime() + IST_OFFSET_MS) / DAY_MS) * DAY_MS - IST_OFFSET_MS);
}

/** The opaque list cursor: the sort key and the id of the last row. */
export function encodeCursor(row: { lastMessageAt: Date | null; waitingSince?: Date | null; id: string }, byWaiting = false): string {
  // The Waiting filter pages oldest-waiting first (21 Dec 2026), so its cursor carries `w`, the last row's waitingSince.
  if (byWaiting) return Buffer.from(JSON.stringify({ w: row.waitingSince?.toISOString() ?? null, id: row.id })).toString('base64url');
  return Buffer.from(JSON.stringify({ t: row.lastMessageAt?.toISOString() ?? null, id: row.id })).toString('base64url');
}

/** The cursor of a Waiting-filter page: the waitingSince and id of its last row (null for any other cursor). */
export function decodeWaitingCursor(cursor: string): { w: Date; id: string } | null {
  try {
    const raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { w?: unknown; id?: unknown };
    if (typeof raw.id !== 'string' || raw.id.length > 64 || typeof raw.w !== 'string') return null;
    const w = new Date(raw.w);
    return Number.isNaN(w.getTime()) ? null : { w, id: raw.id };
  } catch {
    return null;
  }
}

export function decodeCursor(cursor: string): { t: Date | null; id: string } | null {
  try {
    const raw = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as { t?: unknown; id?: unknown };
    if (typeof raw.id !== 'string' || raw.id.length > 64) return null;
    if (raw.t === null) return { t: null, id: raw.id };
    if (typeof raw.t !== 'string') return null;
    const t = new Date(raw.t);
    return Number.isNaN(t.getTime()) ? null : { t, id: raw.id };
  } catch {
    return null;
  }
}
