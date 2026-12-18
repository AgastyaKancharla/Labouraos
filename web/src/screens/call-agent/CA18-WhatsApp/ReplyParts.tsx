import { useRef, type PointerEvent } from 'react';
import { useT } from '../../../i18n/I18nProvider';
import type { ThreadMessage } from './api';
import { quoteBarText } from './replySearch';
import './replySearch.css';

/** Holding a bubble this long on a phone starts a reply to it. */
export const LONG_PRESS_MS = 500;
/** A finger that moves more than this is scrolling, not holding. */
const MOVE_PX = 10;

/**
 * Long-press on a touch screen (owner, 18 Dec 2026: "long-press or a small menu on phones"). A mouse
 * uses the hover button instead, so only touch and pen count; scrolling cancels it.
 */
export function useLongPress(onLongPress: (() => void) | undefined) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const cancel = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  };
  if (!onLongPress) return {};
  return {
    onPointerDown: (e: PointerEvent) => {
      if (e.pointerType === 'mouse') return;
      cancel();
      start.current = { x: e.clientX, y: e.clientY };
      timer.current = setTimeout(() => {
        timer.current = null;
        onLongPress();
      }, LONG_PRESS_MS);
    },
    onPointerMove: (e: PointerEvent) => {
      if (start.current && Math.hypot(e.clientX - start.current.x, e.clientY - start.current.y) > MOVE_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
  };
}

/** The small ↩ Reply button on a bubble: shown on hover or focus with a mouse, always on a phone. */
export function ReplyButton({ onReply }: { onReply: () => void }) {
  const t = useT();
  return (
    <button type="button" className="wa-reply-btn" aria-label={t('wa.quote.replyTo')} title={t('wa.quote.reply')} onClick={onReply}>
      ↩
    </button>
  );
}

/** "Replying to Ravi: Can I start Monday?" above the composer, with ✕ to cancel (Esc does too). */
export function QuoteBar({ message, name, onCancel }: { message: ThreadMessage; name: string; onCancel: () => void }) {
  const t = useT();
  const who = message.direction === 'out' ? t('wa.quote.you') : name;
  return (
    <div className="wa-quote-bar" role="status">
      <div className="wa-quote-bar-text">
        <span className="wa-quote-bar-who">{t('wa.quote.replyingTo', { name: who })}</span>{' '}
        <span className="wa-quote-bar-words">{quoteBarText(message, t('wa.quote.media'))}</span>
      </div>
      <button type="button" className="wa-icon-btn" aria-label={t('wa.quote.cancel')} onClick={onCancel}>✕</button>
    </div>
  );
}
