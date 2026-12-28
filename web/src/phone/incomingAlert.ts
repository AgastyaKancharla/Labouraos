/** What an incoming ring does besides the sound: a browser notification and a mark on the tab title. */
import { shownNumberText, type CallContext } from './phone';

export const RINGING_PREFIX = '📞 Ringing · ';

/** The name when known, else the number, else what little is known. */
export function incomingLabel(ctx: CallContext | null): string | null {
  const s = ctx?.subject;
  if (!s) return null;
  if (s.name) return s.name;
  if (s.number) return shownNumberText(s.number);
  if (s.code) return s.code;
  return s.last4 ? `••${s.last4}` : null;
}

/** Puts "📞 Ringing · " on the tab title (after an unread "(3) ", which the WhatsApp alerts keep in front); returns the undo. */
export function markTabRinging(): () => void {
  const apply = () => {
    if (document.title.includes(RINGING_PREFIX)) return;
    document.title = document.title.replace(/^(\(\d+\) )?/, (count) => `${count}${RINGING_PREFIX}`);
  };
  apply();
  // A screen opened while it rings sets its own title: put the mark back.
  const node = document.querySelector('title');
  const observer = node && typeof MutationObserver !== 'undefined' ? new MutationObserver(apply) : null;
  if (node && observer) observer.observe(node, { childList: true, characterData: true, subtree: true });
  return () => {
    observer?.disconnect();
    document.title = document.title.split(RINGING_PREFIX).join('');
  };
}

/** A browser notification, only when the person has already allowed them (never asks). Returns the undo. */
export function notifyIncoming(label: string | null): () => void {
  try {
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return () => undefined;
    const popup = new Notification(label ? `Incoming call — ${label}` : 'Incoming call', { tag: 'lb-incoming-call', requireInteraction: true });
    popup.onclick = () => {
      window.focus();
      popup.close();
    };
    return () => popup.close();
  } catch {
    // Some phone browsers refuse `new Notification`: the ring and the bar remain.
    return () => undefined;
  }
}
