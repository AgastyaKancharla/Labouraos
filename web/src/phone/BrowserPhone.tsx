import './phone.css';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n/I18nProvider';
import { api, CALL_PLACED_EVENT } from '../lib/api/client';
import { useNow } from '../lib/useNow';
import { clockText, shouldAutoAnswer, type PhoneState } from './phone';

interface BrowserPhoneLogin {
  enabled: boolean;
  userId?: string;
  password?: string;
  sbc?: string;
}

/** The minimum of TeleCMI's phone (piopiyjs) this component uses; the tests pass a stand-in. */
export interface PhoneEngine {
  login(userId: string, password: string, sbc: string): void;
  logout(): void;
  answer(): void;
  reject(): void;
  terminate(): void;
  mute(): void;
  unMute(): void;
  on(event: string, handler: (data: { code?: number; status?: string }) => void): void;
}

export type PhoneEngineFactory = (displayName: string) => Promise<PhoneEngine>;

const loadEngine: PhoneEngineFactory = async (displayName) => {
  const { default: PIOPIY } = await import('piopiyjs');
  return new PIOPIY({ name: displayName, debug: false, autoplay: true, ringTime: 60 });
};

/** Asks the browser for the microphone once, then lets go of it (the phone asks again when a call is live). */
async function microphoneAllowed(): Promise<boolean> {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => track.stop());
    return true;
  } catch {
    return false;
  }
}

/**
 * 7 Dec 2026: office staff (call agent, Team Lead, Manager, CEO) take calls in the browser, so nothing rings on a personal
 * phone. Mounted once in the page frame, it signs in to TeleCMI's phone with this person's own login (GET
 * /telephony/browser-phone), asks for the microphone, and answers the agent's side by itself when the Call button was
 * just pressed. Calls from outside wait for Answer. Field agents call from their mobile and never see this.
 */
export function BrowserPhone({ engineFactory = loadEngine, displayName = 'Laboura' }: { engineFactory?: PhoneEngineFactory; displayName?: string }) {
  const t = useT();
  const [state, setState] = useState<PhoneState>({ kind: 'off' });
  const [attempt, setAttempt] = useState(0);
  const [liveSince, setLiveSince] = useState<number | null>(null);
  const engine = useRef<PhoneEngine | null>(null);
  const lastPlacedAt = useRef<number | null>(null);
  const now = useNow(1000);

  useEffect(() => {
    const onPlaced = () => {
      lastPlacedAt.current = Date.now();
    };
    window.addEventListener(CALL_PLACED_EVENT, onPlaced);
    return () => window.removeEventListener(CALL_PLACED_EVENT, onPlaced);
  }, []);

  useEffect(() => {
    let cancelled = false;
    let phone: PhoneEngine | null = null;
    (async () => {
      let login: BrowserPhoneLogin;
      try {
        login = await api.get<BrowserPhoneLogin>('/telephony/browser-phone');
      } catch {
        // No login for this person (calling phone not set, or the calling system did not answer): show it, never block work.
        if (!cancelled) setState({ kind: 'problem', reason: 'unavailable' });
        return;
      }
      if (cancelled || !login.enabled || !login.userId || !login.password || !login.sbc) return;
      setState({ kind: 'connecting' });
      if (!(await microphoneAllowed())) {
        if (!cancelled) setState({ kind: 'problem', reason: 'microphone' });
        return;
      }
      try {
        phone = await engineFactory(displayName);
      } catch {
        if (!cancelled) setState({ kind: 'problem', reason: 'network' });
        return;
      }
      if (cancelled) return;
      engine.current = phone;
      phone.on('login', () => setState((s) => (s.kind === 'connecting' || s.kind === 'problem' ? { kind: 'ready' } : s)));
      phone.on('loginFailed', () => setState({ kind: 'problem', reason: 'login' }));
      phone.on('error', () => setState((s) => (s.kind === 'live' || s.kind === 'ringing' ? s : { kind: 'problem', reason: 'network' })));
      phone.on('inComingCall', () => {
        const auto = shouldAutoAnswer(lastPlacedAt.current, Date.now());
        setState({ kind: 'ringing', auto });
        if (auto) phone?.answer();
      });
      phone.on('answered', () => {
        setLiveSince(Date.now());
        setState({ kind: 'live', muted: false });
      });
      const finished = () => {
        setLiveSince(null);
        setState((s) => (s.kind === 'problem' ? s : { kind: 'ready' }));
      };
      phone.on('ended', finished);
      phone.on('hangup', finished);
      phone.login(login.userId, login.password, login.sbc);
    })();
    return () => {
      cancelled = true;
      try {
        phone?.logout();
      } catch {
        // the page is closing; nothing to tidy
      }
      engine.current = null;
    };
  }, [engineFactory, displayName, attempt]);

  const toggleMute = useCallback(() => {
    setState((s) => {
      if (s.kind !== 'live') return s;
      if (s.muted) engine.current?.unMute();
      else engine.current?.mute();
      return { kind: 'live', muted: !s.muted };
    });
  }, []);

  if (state.kind === 'off') return null;
  const seconds = liveSince ? (now.getTime() - liveSince) / 1000 : 0;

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
              <button type="button" className="btn bg lb-btn" onClick={() => engine.current?.answer()}>
                {t('phone.answer')}
              </button>
              <button type="button" className="btn bs lb-btn" onClick={() => engine.current?.reject()}>
                {t('phone.hangup')}
              </button>
            </>
          )}
        </>
      )}
      {state.kind === 'live' && (
        <>
          <span>
            {t('phone.live')} · {clockText(seconds)}
          </span>
          <button type="button" className="btn bs lb-btn" onClick={toggleMute} aria-pressed={state.muted}>
            {state.muted ? t('phone.unmute') : t('phone.mute')}
          </button>
          <button type="button" className="btn bd lb-btn" onClick={() => engine.current?.terminate()}>
            {t('phone.hangup')}
          </button>
        </>
      )}
      {state.kind === 'problem' && (
        <>
          <span>{t(`phone.problem.${state.reason}`)}</span>
          {state.reason !== 'unavailable' && (
            <button type="button" className="btn bs lb-btn" onClick={() => setAttempt((n) => n + 1)}>
              {t('phone.retry')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
