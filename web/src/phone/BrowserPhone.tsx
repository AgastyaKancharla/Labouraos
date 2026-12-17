import './phone.css';
import { useSyncExternalStore, type ReactNode } from 'react';
import { useT } from '../i18n/I18nProvider';
import { isNewVersionWaiting, subscribeNewVersionWaiting } from '../lib/staleBuild';
import { clockText, type CallContext } from './phone';
import { EndedCallNotice, QuickActions } from './QuickActions';
import { PhoneProvider, usePhone, type PhoneEngineFactory } from './PhoneProvider';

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
  if (!phone || phone.state.kind === 'off') return null;
  const { state, seconds, actions, callContext, endedCall } = phone;
  const inCall = state.kind === 'live' || state.kind === 'ringing';
  const who = callContext ? callerText(callContext, t) : null;

  return (
    <div className={`lb-phone lb-phone--${state.kind}${inCall ? ' lb-phone--call' : ''}`} role="status" aria-live="polite" data-testid="browser-phone">
      <span className="lb-phone__dot" aria-hidden="true" />
      {state.kind === 'connecting' && <span>{t('phone.connecting')}</span>}
      {state.kind === 'ready' && <span>{t('phone.ready')}</span>}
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
      {state.kind === 'live' && (
        <>
          <span>
            {state.held ? t('phone.onHold') : t('phone.live')} · {clockText(seconds)}
          </span>
          <button type="button" className="btn bs lb-btn" onClick={actions.toggleMute} aria-pressed={state.muted}>
            {state.muted ? t('phone.unmute') : t('phone.mute')}
          </button>
          <button type="button" className="btn bd lb-btn" onClick={actions.hangUp}>
            {t('phone.hangup')}
          </button>
        </>
      )}
      {inCall && <QuickActions variant="bar" />}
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

/** Who the call is with, for the bar: the name when known, "Unknown caller ••1234" for a caller we have no record of. */
function callerText(ctx: CallContext, t: ReturnType<typeof useT>): string | null {
  const s = ctx.subject;
  // Owner, 17 Dec 2026: always say which number the call is with.
  const number = s?.number ?? null;
  if (s?.name) return [s.name, s.code, number].filter(Boolean).join(' · ');
  if (s?.code) return number ? `${s.code} · ${number}` : s.code;
  if (number) return ctx.direction === 'inbound' ? t('phone.caller.unknownNumber', { number }) : t('phone.caller.newNumber', { number });
  if (ctx.direction === 'inbound') return s?.last4 ? t('phone.caller.unknownLast4', { last4: s.last4 }) : t('phone.caller.unknown');
  return null;
}
