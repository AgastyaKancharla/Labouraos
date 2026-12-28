import './phone.css';
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useT } from '../i18n/I18nProvider';
import { isNewVersionWaiting, subscribeNewVersionWaiting } from '../lib/staleBuild';
import { clockText, shownNumberText, type CallContext } from './phone';
import { EndedCallNotice } from './QuickActions';
import { PhoneProvider, usePhone, type PhoneEngineFactory } from './PhoneProvider';
import { testRingtone } from './ringtone';

export type { PhoneEngine, PhoneEngineFactory } from './PhoneProvider';

/**
 * The small phone bar in the corner of every page of an office portal (7 Dec 2026). Short and always there; the full
 * call screen (hold, keypad, hand-over) is the Call tab. Wraps the page in the phone's provider so any screen can use it.
 */
export function BrowserPhone({
  children,
  engineFactory,
  displayName,
}: {
  children?: ReactNode;
  engineFactory?: PhoneEngineFactory;
  displayName?: string;
}) {
  return (
    <PhoneProvider engineFactory={engineFactory} displayName={displayName}>
      {children}
      <PhoneBar />
    </PhoneProvider>
  );
}

function PhoneBar() {
  const t = useT();
  const phone = usePhone();
  const newVersion = useSyncExternalStore(subscribeNewVersionWaiting, isNewVersionWaiting, () => false);
  const drag = useDraggable('lb-phone-position');
  if (!phone || phone.state.kind === 'off') return null;
  const { state, actions, callContext, endedCall } = phone;
  const inCall = state.kind === 'live' || state.kind === 'ringing';
  const who = callContext ? callerText(callContext, t) : null;

  return (
    <div
      ref={drag.ref}
      className={`lb-phone lb-phone--${state.kind}${inCall ? ' lb-phone--call' : ''}`}
      style={drag.style}
      role="status"
      aria-live="polite"
      data-testid="browser-phone"
    >
      {/* Owner, 18 Dec 2026: drag the bar anywhere on the screen (it remembers where), so it never covers a button. */}
      <span
        className="lb-phone__grip"
        title={t('phone.drag')}
        aria-label={t('phone.drag')}
        role="button"
        tabIndex={0}
        onPointerDown={drag.onPointerDown}
        onKeyDown={drag.onKeyDown}
        data-testid="phone-drag"
      >
        ⠿
      </span>
      <span className="lb-phone__dot" aria-hidden="true" />
      {state.kind === 'connecting' && <span>{t('phone.connecting')}</span>}
      {state.kind === 'ready' && (
        <>
          <span>{t('phone.ready')}</span>
          <button type="button" className="btn bs lb-btn" onClick={testRingtone}>
            {t('phone.testRing')}
          </button>
        </>
      )}
      {inCall && who && (
        <span className="lb-phone__who" data-testid="phone-who">
          <span aria-label={callContext?.direction === 'inbound' ? t('phone.caller.in') : t('phone.caller.out')}>{callContext?.direction === 'inbound' ? '↙' : '↗'}</span> {who}
        </span>
      )}
      {state.kind === 'ringing' && (
        <>
          <span>{state.auto ? t('phone.ringing') : t('phone.incoming')}</span>
          {!state.auto && (
            <>
              <button type="button" className="btn bg lb-btn" onClick={actions.answer}>
                {t('phone.answer')}
              </button>
              <button type="button" className="btn bs lb-btn" onClick={actions.reject}>
                {t('phone.hangup')}
              </button>
            </>
          )}
        </>
      )}
      {/* Owner, 18 Dec 2026: during a call the bar is ONE slim line — who (name · number) and Hang up. Mute, the timer
          and the "+ Job seeker / Business / Find / Note / Book interview" buttons are on the Call page. */}
      {state.kind === 'live' && (
        <button type="button" className="btn bd lb-btn" onClick={actions.hangUp}>
          {t('phone.hangup')}
        </button>
      )}
      {inCall && newVersion && (
        <span className="lb-phone__note" role="note">
          {t('phone.newVersion')}
        </span>
      )}
      {!inCall && endedCall && <EndedCallNotice ended={endedCall} time={clockText(endedCall.seconds)} onDismiss={actions.dismissEnded} />}
      {state.kind === 'problem' && (
        <>
          <span>{t(`phone.problem.${state.reason}`)}</span>
          {state.reason !== 'unavailable' && state.reason !== 'othertab' && (
            <button type="button" className="btn bs lb-btn" onClick={actions.retry}>
              {t('phone.retry')}
            </button>
          )}
          {state.reason === 'othertab' && (
            <button type="button" className="btn bp lb-btn" onClick={actions.usePhoneHere}>
              {t('phone.useHere')}
            </button>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Who the call is with, for the bar: the name when known; "Incoming call · 98765 43210" for a caller we have no record of
 * (owner, 26 Dec 2026: say the number, not "Unknown caller"); "Unknown caller ••1234" when only the last 4 digits are
 * known and "Unknown caller" only when nothing about the number is known.
 */
export function callerText(ctx: CallContext, t: ReturnType<typeof useT>): string | null {
  const s = ctx.subject;
  // Owner, 17 Dec 2026: always say which number the call is with.
  const number = s?.number ? shownNumberText(s.number) : null;
  if (s?.name) return [s.name, s.code, number].filter(Boolean).join(' · ');
  if (s?.code) return number ? `${s.code} · ${number}` : s.code;
  if (number) return ctx.direction === 'inbound' ? t('phone.caller.unknownNumber', { number }) : t('phone.caller.newNumber', { number });
  if (ctx.direction === 'inbound') return s?.last4 ? t('phone.caller.unknownLast4', { last4: s.last4 }) : t('phone.caller.unknown');
  return null;
}

interface Spot {
  x: number;
  y: number;
}

/** Keeps the bar fully on screen. */
function clampSpot(spot: Spot, el: HTMLElement | null): Spot {
  const w = el?.offsetWidth ?? 280;
  const h = el?.offsetHeight ?? 56;
  const maxX = Math.max(0, window.innerWidth - w - 8);
  const maxY = Math.max(0, window.innerHeight - h - 8);
  return { x: Math.min(Math.max(8, spot.x), maxX), y: Math.min(Math.max(8, spot.y), maxY) };
}

/**
 * Owner, 18 Dec 2026: "they can drag that thing wherever they want". Drag by the grip (mouse or touch), or move it with
 * the arrow keys on the grip; the spot is kept in this browser. Until it is moved the bar stays bottom-left.
 */
export function useDraggable(storageKey: string) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [spot, setSpot] = useState<Spot | null>(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      const parsed = saved ? (JSON.parse(saved) as Spot) : null;
      return parsed && Number.isFinite(parsed.x) && Number.isFinite(parsed.y) ? parsed : null;
    } catch {
      return null;
    }
  });
  const keep = useCallback(
    (next: Spot) => {
      setSpot(next);
      try {
        localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // private mode: kept for this page only
      }
    },
    [storageKey],
  );
  // A smaller window, or the bar growing when a call starts (more buttons), must not leave any of it off screen.
  useEffect(() => {
    if (!spot) return;
    const reclamp = () =>
      setSpot((s) => {
        if (!s) return s;
        const next = clampSpot(s, ref.current);
        return next.x === s.x && next.y === s.y ? s : next;
      });
    reclamp();
    window.addEventListener('resize', reclamp);
    const el = ref.current;
    const watcher = typeof ResizeObserver !== 'undefined' && el ? new ResizeObserver(reclamp) : null;
    if (watcher && el) watcher.observe(el);
    return () => {
      window.removeEventListener('resize', reclamp);
      watcher?.disconnect();
    };
  }, [spot === null]); // eslint-disable-line react-hooks/exhaustive-deps

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const el = ref.current;
      if (!el) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const dx = e.clientX - box.left;
      const dy = e.clientY - box.top;
      const move = (ev: PointerEvent) => keep(clampSpot({ x: ev.clientX - dx, y: ev.clientY - dy }, el));
      const up = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);
    },
    [keep],
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      const step = e.shiftKey ? 80 : 20;
      const moves: Record<string, Spot> = { ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step }, ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 } };
      const by = moves[e.key];
      if (!by) return;
      e.preventDefault();
      const el = ref.current;
      const box = el?.getBoundingClientRect();
      const from = spot ?? { x: box?.left ?? 16, y: box?.top ?? window.innerHeight - 72 };
      keep(clampSpot({ x: from.x + by.x, y: from.y + by.y }, el));
    },
    [keep, spot],
  );

  const style: React.CSSProperties | undefined = spot ? { left: spot.x, top: spot.y, bottom: 'auto', right: 'auto' } : undefined;
  return { ref, style, onPointerDown, onKeyDown };
}
