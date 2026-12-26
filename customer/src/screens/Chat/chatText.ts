import type { ChatButton, ChatConversation, ChatMessage } from '@/api/types';
import { en } from '@/i18n/en';
import type { MessageKey } from '@/i18n';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

/** A key the app has words for (the server's keys are checked: an unknown one is never shown raw). */
export function knownKey(key: string | null | undefined): MessageKey | null {
  return key && Object.prototype.hasOwnProperty.call(en, key) ? (key as MessageKey) : null;
}

/**
 * The plan's param conventions (docs/plans/app-chat-2026-12-21.md, "Message keys"):
 * `at` (ISO time) → {day} and {time} in IST; `…Paise` → the same name without "Paise" in rupees;
 * `step` → appchat.step.<step>; `refund` → appchat.refund.<refund>. Other params are shown as sent.
 */
export function chatParams(t: T, params: Record<string, string | number> | null): Record<string, string | number> {
  const out: Record<string, string | number> = { ...(params ?? {}) };
  const at = params?.at;
  if (typeof at === 'string' && !Number.isNaN(new Date(at).getTime())) {
    out.day = formatDayIst(at);
    out.time = formatTimeIst(at);
  }
  for (const [key, value] of Object.entries(params ?? {})) {
    if (key.endsWith('Paise') && key.length > 5 && typeof value === 'number') out[key.slice(0, -5)] = rupees(value);
  }
  if (params && typeof params.step === 'string') {
    const step = knownKey(`appchat.step.${params.step}`);
    out.step = step ? t(step) : '';
  }
  if (params && typeof params.refund === 'string') {
    const refund = knownKey(`appchat.refund.${params.refund}`);
    out.refund = refund ? t(refund) : '';
  }
  return out;
}

/** Fills the key; a {slot} the server left out shows as nothing rather than as "{slot}". */
function fill(t: T, key: MessageKey, params: Record<string, string | number> | null): string {
  return t(key, chatParams(t, params))
    .replace(/\{\w+\}/g, '')
    .replace(/ {2,}/g, ' ')
    .replace(/ ([!?.,:।])/g, '$1')
    .trim();
}

/**
 * What a message says in the app's language: typed text as typed; a bot or system key through the app's
 * words; a tapped button as that button's label. An unknown key shows a plain line (never the key itself);
 * null = nothing to show.
 */
export function messageText(t: T, m: ChatMessage): string | null {
  if (m.body) return m.body;
  const key = knownKey(m.textKey);
  if (key) return fill(t, key, m.params);
  if (m.sender === 'customer' && m.tappedButtonId) {
    const label = knownKey(`appchat.btn.${m.tappedButtonId}`);
    return label ? t(label) : null;
  }
  if (m.textKey && (m.sender === 'bot' || m.sender === 'system')) return t('appchat.ui.unknown');
  return null;
}

/** A button's label; null hides a button the app has no words for (a route button still reads "Open"). */
export function buttonLabel(t: T, b: ChatButton): string | null {
  const key = knownKey(b.labelKey) ?? knownKey(`appchat.btn.${b.id}`);
  if (key) return t(key);
  if (b.kind === 'route') return t('appchat.btn.open_screen');
  if (b.kind === 'confirm') return t('appchat.btn.confirm');
  if (b.kind === 'cancel') return t('appchat.btn.cancel');
  return null;
}

/** "18:00" → "6 PM", "09:30" → "9:30 AM" (the hours line). */
export function hourLabel(hhmm: string): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return hhmm;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  const h = hours % 12 === 0 ? 12 : hours % 12;
  return `${h}${minutes ? `:${String(minutes).padStart(2, '0')}` : ''} ${hours >= 12 ? 'PM' : 'AM'}`;
}

/** Adds new messages to the list: each id once (a newer copy wins), oldest first. */
export function mergeMessages(old: ChatMessage[], incoming: ChatMessage[]): ChatMessage[] {
  if (incoming.length === 0) return old;
  const byId = new Map<string, ChatMessage>();
  for (const m of old) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  const order = new Map<string, number>();
  [...old, ...incoming].forEach((m, i) => {
    if (!order.has(m.id)) order.set(m.id, i);
  });
  return [...byId.values()].sort((a, b) => {
    const ta = Date.parse(a.createdAt);
    const tb = Date.parse(b.createdAt);
    if (!Number.isNaN(ta) && !Number.isNaN(tb) && ta !== tb) return ta - tb;
    return (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0);
  });
}

/**
 * The conversation after new messages, when an answer carried none (an older or leaner `updates`):
 * an agent's message or "joined" means with an agent; a "closed" line means closed.
 */
export function nextConversation(current: ChatConversation | null, sent: ChatConversation | null, incoming: ChatMessage[]): ChatConversation | null {
  if (sent) return sent;
  if (!current) return null;
  let next = current;
  for (const m of incoming) {
    if (m.sender === 'agent' && next.status !== 'closed') next = { ...next, status: 'with_agent' };
    if (m.sender === 'system' && m.textKey === 'appchat.sys.agentJoined') {
      const name = typeof m.params?.name === 'string' ? m.params.name : next.agentFirstName;
      next = { ...next, status: 'with_agent', agentFirstName: name };
    }
    if (m.sender === 'system' && (m.textKey === 'appchat.sys.handoffNow' || m.textKey === 'appchat.sys.handoffLater') && next.status === 'bot') next = { ...next, status: 'waiting' };
    if (m.sender === 'system' && (m.textKey === 'appchat.sys.closedByAgent' || m.textKey === 'appchat.sys.closedByYou')) next = { ...next, status: 'closed' };
  }
  return next;
}
