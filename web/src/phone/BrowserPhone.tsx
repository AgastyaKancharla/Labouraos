import './phone.css';
import type { ReactNode } from 'react';
import { useT } from '../i18n/I18nProvider';
import { clockText } from './phone';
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
  if (!phone || phone.state.kind === 'off') return null;
  const { state, seconds, actions } = phone;

  return (
    <div className={`lb-phone lb-phone--${state.kind}`} role="status" aria-live="polite" data-testid="browser-phone">
      <span className="lb-phone__dot" aria-hidden="true" />
      {state.kind === 'connecting' && <span>{t('phone.connecting')}</span>}
      {state.kind === 'ready' && <span>{t('phone.ready')}</span>}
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
      {state.kind === 'problem' && (
        <>
          <span>{t(`phone.problem.${state.reason}`)}</span>
          {state.reason !== 'unavailable' && (
            <button type="button" className="btn bs lb-btn" onClick={actions.retry}>
              {t('phone.retry')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
