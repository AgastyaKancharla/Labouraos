import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, CALL_CREATED_EVENT, CALL_PLACED_EVENT } from '../lib/api/client';
import { useNow } from '../lib/useNow';
import { NO_TRANSFER, isDtmfKey, nextTransfer, shouldAutoAnswer, type PhoneState, type TransferState } from './phone';

interface BrowserPhoneLogin {
  enabled: boolean;
  userId?: string;
  password?: string;
  sbc?: string;
}

/** The part of TeleCMI's phone (piopiyjs) the app uses; the tests pass a stand-in. */
export interface PhoneEngine {
  login(userId: string, password: string, sbc: string): void;
  logout(): void;
  answer(): void;
  reject(): void;
  terminate(): void;
  mute(): void;
  unMute(): void;
  hold(): void;
  unHold(): void;
  sendDtmf(tone: string): void;
  transfer(target: string): void;
  merge(): void;
  cancel(): void;
  on(event: string, handler: (data: { code?: number; status?: string; state?: string }) => void): void;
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

export interface PhoneActions {
  answer(): void;
  reject(): void;
  hangUp(): void;
  toggleMute(): void;
  toggleHold(): void;
  sendKey(key: string): void;
  /** Call another person from this call: the caller is put on hold. `handOver` hangs up our side once they answer (a cold transfer). */
  transferTo(target: string, label: string, handOver: boolean): void;
  /** Join the caller and the person just called into one call (three-way). */
  merge(): void;
  /** Give up the hand-over: back to the caller alone. */
  cancelTransfer(): void;
  /** Hang up our own side and leave the other two talking (after a warm transfer). */
  handOverNow(): void;
  retry(): void;
}

export interface PhoneApi {
  state: PhoneState;
  /** Seconds of the running call (0 when none). */
  seconds: number;
  /** The call record of the call this tab just placed (so the panel can say who it is), or null. */
  callRecordId: string | null;
  /** The tones sent on this call, to show what was pressed. */
  keysSent: string;
  actions: PhoneActions;
}

const PhoneContext = createContext<PhoneApi | null>(null);

/** The phone, or null where no phone is mounted (the Finance portal, the public pages, field agents). */
export function usePhone(): PhoneApi | null {
  return useContext(PhoneContext);
}

/**
 * 7 Dec 2026: office staff (call agent, Team Lead, Manager, CEO) take calls in the browser, so nothing rings on a personal
 * phone. Mounted once in the page frame, it signs in to TeleCMI's phone with this person's own login (GET
 * /telephony/browser-phone), asks for the microphone, and answers the agent's side by itself when a call was just
 * placed from this tab. Calls from outside wait for Answer. It keeps the one running call (mute, hold, keypad, hand-over)
 * for the bar and for the Call tab. Field agents call from their mobile and never see this.
 */
export function PhoneProvider({
  children,
  engineFactory = loadEngine,
  displayName = 'Laboura',
}: {
  children?: ReactNode;
  engineFactory?: PhoneEngineFactory;
  displayName?: string;
}) {
  const [state, setState] = useState<PhoneState>({ kind: 'off' });
  const [attempt, setAttempt] = useState(0);
  const [liveSince, setLiveSince] = useState<number | null>(null);
  const [callRecordId, setCallRecordId] = useState<string | null>(null);
  const [keysSent, setKeysSent] = useState('');
  const engine = useRef<PhoneEngine | null>(null);
  const lastPlacedAt = useRef<number | null>(null);
  const outgoingCall = useRef(false);
  const stateRef = useRef<PhoneState>(state);
  stateRef.current = state;
  const now = useNow(1000);

  useEffect(() => {
    const onPlaced = () => {
      lastPlacedAt.current = Date.now();
    };
    const onCreated = (e: Event) => {
      const id = (e as CustomEvent<{ callRecordId?: string }>).detail?.callRecordId;
      if (typeof id === 'string') setCallRecordId(id);
    };
    window.addEventListener(CALL_PLACED_EVENT, onPlaced);
    window.addEventListener(CALL_CREATED_EVENT, onCreated);
    return () => {
      window.removeEventListener(CALL_PLACED_EVENT, onPlaced);
      window.removeEventListener(CALL_CREATED_EVENT, onCreated);
    };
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
        outgoingCall.current = auto;
        setState({ kind: 'ringing', auto });
        if (auto) phone?.answer();
      });
      phone.on('answered', () => {
        setLiveSince((since) => since ?? Date.now());
        setState((s) => (s.kind === 'live' ? s : { kind: 'live', muted: false, held: false, transfer: NO_TRANSFER, outgoing: outgoingCall.current }));
      });
      phone.on('hold', () => setState((s) => (s.kind === 'live' ? { ...s, held: true } : s)));
      phone.on('unhold', () => setState((s) => (s.kind === 'live' ? { ...s, held: false } : s)));
      phone.on('transfer', (data) => {
        setState((s) => {
          if (s.kind !== 'live') return s;
          const next = nextTransfer(s.transfer, data?.state ?? data?.status);
          // A cold transfer: they answered, so our side leaves and the two of them talk.
          if (next.stage === 'talking' && next.handOverWhenConnected) {
            window.setTimeout(() => phone?.terminate(), 0);
          }
          return { ...s, transfer: next };
        });
      });
      const finished = () => {
        setLiveSince(null);
        setKeysSent('');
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

  const actions = useMemo<PhoneActions>(() => {
    const live = (change: (s: Extract<PhoneState, { kind: 'live' }>) => PhoneState) =>
      setState((s) => (s.kind === 'live' ? change(s) : s));
    return {
      answer: () => engine.current?.answer(),
      reject: () => engine.current?.reject(),
      hangUp: () => engine.current?.terminate(),
      toggleMute: () => {
        const s = stateRef.current;
        if (s.kind !== 'live') return;
        if (s.muted) engine.current?.unMute();
        else engine.current?.mute();
        live((cur) => ({ ...cur, muted: !cur.muted }));
      },
      toggleHold: () => {
        const s = stateRef.current;
        if (s.kind !== 'live') return;
        if (s.held) engine.current?.unHold();
        else engine.current?.hold();
        live((cur) => ({ ...cur, held: !cur.held }));
      },
      sendKey: (key) => {
        if (stateRef.current.kind !== 'live' || !isDtmfKey(key)) return;
        engine.current?.sendDtmf(key);
        setKeysSent((k) => (k + key).slice(-24));
      },
      transferTo: (target, label, handOver) => {
        if (stateRef.current.kind !== 'live') return;
        engine.current?.transfer(target);
        live((cur) => ({ ...cur, transfer: { stage: 'calling', label, handOverWhenConnected: handOver } }));
      },
      merge: () => {
        if (stateRef.current.kind !== 'live') return;
        engine.current?.merge();
        live((cur) => ({ ...cur, transfer: { ...cur.transfer, stage: 'merged', handOverWhenConnected: false } }));
      },
      cancelTransfer: () => {
        if (stateRef.current.kind !== 'live') return;
        engine.current?.cancel();
        live((cur) => ({ ...cur, transfer: NO_TRANSFER }));
      },
      handOverNow: () => engine.current?.terminate(),
      retry: () => setAttempt((n) => n + 1),
    };
  }, []);

  const seconds = liveSince ? (now.getTime() - liveSince) / 1000 : 0;
  const value = useMemo<PhoneApi>(() => ({ state, seconds, callRecordId, keysSent, actions }), [state, seconds, callRecordId, keysSent, actions]);
  return <PhoneContext.Provider value={value}>{children}</PhoneContext.Provider>;
}

export type { TransferState };
