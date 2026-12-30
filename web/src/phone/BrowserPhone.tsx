import './phone.css';
import { useState, useSyncExternalStore, type ReactNode } from 'react';
import { useT } from '../i18n/I18nProvider';
import { isNewVersionWaiting, subscribeNewVersionWaiting } from '../lib/staleBuild';
import { clockText, shownNumberText, type CallContext } from './phone';
import { EndedCallNotice } from './QuickActions';
import { PhoneProvider, usePhone, type PhoneEngineFactory } from './PhoneProvider';
import { usePresenceWarning } from './presenceStore';
import { testRingtone } from './ringtone';
import { SayFirstReminder } from './SayFirstReminder';
import { useDraggable } from './useDraggable';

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
      <SayFirstReminder />
    </PhoneProvider>
  );
}

function PhoneBar() {
  const t = useT();
  const phone = usePhone();
  const newVersion = useSyncExternalStore(subscribeNewVersionWaiting, isNewVersionWaiting, () => false);
  const drag = useDraggable('lb-phone-position');
  const presence = usePresenceWarning();
  // Owner, 28 Dec 2026: the card of a ringing or live call can be made small. A new ring always opens it again.
  const [minimised, setMinimised] = useState(false);
  const kind = phone?.state.kind;
  const [lastKind, setLastKind] = useState(kind);
  if (kind !== lastKind) {
    setLastKind(kind);
    if (kind !== 'live') setMinimised(false);
  }
  if (!phone || phone.state.kind === 'off') return null;
  const { state, actions, callContext, endedCall } = phone;
  const inCall = state.kind === 'live' || state.kind === 'ringing';
  const who = callContext ? callerText(callContext, t) : null;

  const small = inCall && minimised;
  // Signed in here, but TeleCMI does not hold this person as online: never say "Phone ready".
  const unreachable = state.kind === 'ready' ? presence : null;

  return (
    <div
      ref={drag.ref}
      onPointerDown={drag.onPointerDown}
      className={`lb-phone lb-phone--${unreachable ? 'problem' : state.kind}${inCall ? ' lb-phone--call' : ''}${small ? ' lb-phone--pill' : ''}`}
      style={drag.style}
      role="status"
      aria-live="polite"
      data-testid="browser-phone"
    >
      {/* Owner, 18 Dec 2026: drag the bar anywhere on the screen (it remembers where), so it never covers a button.
          The whole card drags (not its buttons); the grip is also the keyboard way. */}
      <span
        className="lb-phone__grip"
        title={t('phone.drag')}
        aria-label={t('phone.drag')}
        role="button"
        tabIndex={0}
        onKeyDown={drag.onKeyDown}
        data-testid="phone-drag"
      >
        ⠿
      </span>
      <span className="lb-phone__dot" aria-hidden="true" />
      {small ? (
        <>
          <span className="lb-phone__who">{who ?? (state.kind === 'ringing' ? t('phone.incoming') : t('phone.live'))}</span>
          <button type="button" className="lb-phone__size" onClick={() => setMinimised(false)} title={t('phone.restore')} aria-label={t('phone.restore')}>
            ▢
          </button>
        </>
      ) : (
        <>
          {state.kind === 'connecting' && <span>{t('phone.connecting')}</span>}
          {unreachable && (
            <>
              <span>{t('phone.unreachable')}</span>
              <button type="button" className="btn bs lb-btn" onClick={unreachable.retryNow}>
                {t('phone.retryNow')}
              </button>
            </>
          )}
          {state.kind === 'ready' && !unreachable && (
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
          {inCall && (
            <button type="button" className="lb-phone__size" onClick={() => setMinimised(true)} title={t('phone.minimise')} aria-label={t('phone.minimise')}>
              –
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
