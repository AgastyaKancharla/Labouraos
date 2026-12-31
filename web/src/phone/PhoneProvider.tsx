import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, CALL_CREATED_EVENT, CALL_OUTCOME_SAVED_EVENT, CALL_PLACED_EVENT, RECORD_REGISTERED_EVENT } from '../lib/api/client';
import { isApiError } from '../lib/api/errors';
import { setCallInProgress } from '../lib/staleBuild';
import { useNow } from '../lib/useNow';
import { incomingLabel, markTabRinging, notifyIncoming } from './incomingAlert';
import { startRingtone, stopRingtone, unlockRingtone } from './ringtone';
import { askForPhoneHere, claimPhoneTab, hasTabLock, onPhoneWanted, phoneLockName } from './tabLock';
import { sessionStore } from '../auth/session';
import { takeNumberAnswer } from './numberAnswer';
import {
  ENDED_CALL_KEEP_MS,
  NO_TRANSFER,
  isDtmfKey,
  nextTransfer,
  shouldAutoAnswer,
  subjectTypeOfCode,
  type CallContext,
  type CallSubjectType,
  type CallSubject,
  type EndedCall,
  type PhoneState,
  type TransferState,
} from './phone';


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
  /** The live call's id, for a hand-over through our server. */
  getCallId?(): string | false;
  on(event: string, handler: (data: { code?: number; status?: string; state?: string; reason?: string }) => void): void;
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
  /** This tab waits because another tab has the phone: ask that tab to let it go (Owner, 18 Dec 2026). */
  usePhoneHere(): void;
  /** The live channel says who is ringing (IncomingCallWatcher): the name, code and LAST 4 digits only. */
  noteIncoming(hint: IncomingHint): void;
  /** False while this person is not Active: a call from outside is refused at once and never rings here (owner, 30 Dec 2026). */
  setTakesCalls(takes: boolean): void;
  /** Close "Call ended · Save outcome" without saving (the agent chose to). */
  dismissEnded(): void;
}

/** What the server tells the console about a call that is ringing (the number as office staff may see it, 17 Dec 2026). */
export interface IncomingHint {
  /** Null while the call is only ringing (26 Dec 2026: TeleCMI's live event has no callback task yet). */
  callbackTaskId: string | null;
  known: boolean;
  name: string | null;
  code: string | null;
  /** The masked number as the server sent it; only its last 4 digits are kept. */
  maskedPhone?: string | null;
}

export interface PhoneApi {
  state: PhoneState;
  /** Seconds of the running call (0 when none). */
  seconds: number;
  /** The call record of the call this tab just placed (so the panel can say who it is), or null. */
  callRecordId: string | null;
  /** The tones sent on this call, to show what was pressed. */
  keysSent: string;
  /** Who the ringing or live call is with, in memory only (null when there is no call). */
  callContext: CallContext | null;
  /** A call that just ended and waits for its outcome, or null. */
  endedCall: EndedCall | null;
  actions: PhoneActions;
}

const PhoneContext = createContext<PhoneApi | null>(null);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** A hint older than this did not come from the call that is ringing now. */
const HINT_FRESH_MS = 90_000;

function subjectFromHint(hint: IncomingHint): CallSubject | null {
  const digits = hint.maskedPhone ? hint.maskedPhone.replace(/\D/g, '') : '';
  const last4 = digits.slice(-4) || null;
  const code = hint.known ? hint.code : null;
  return { type: subjectTypeOfCode(code), code, name: code ? hint.name : null, last4, number: digits.length >= 10 ? hint.maskedPhone : null };
}

/** One row of GET /call-tab/recent (own calls, newest first) for this call: who it is with. Defensive: the answer is not trusted. */
function subjectFromRecent(rows: unknown, callRecordId: string): CallSubject | null {
  if (!Array.isArray(rows)) return null;
  const row = rows.find((r) => isRecord(r) && r.id === callRecordId);
  if (!isRecord(row)) return null;
  const code = text(row.personCode);
  const type = subjectTypeOfCode(code);
  const number = text(row.phone);
  if (type) return { type, code, name: text(row.name), last4: null, number };
  // A number we have no record of (17 Dec 2026): the bar still says which number the call is with.
  return number ? { type: null, code: null, name: null, last4: text(row.last4), number } : null;
}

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
  // null until it is known whether this tab owns the phone; a browser without tab locks owns it at once.
  const [ownsPhone, setOwnsPhone] = useState<boolean | null>(() => (hasTabLock() ? null : true));
  const [liveSince, setLiveSince] = useState<number | null>(null);
  const [callRecordId, setCallRecordId] = useState<string | null>(null);
  const [keysSent, setKeysSent] = useState('');
  const [callContext, setCallContext] = useState<CallContext | null>(null);
  const [endedCall, setEndedCall] = useState<EndedCall | null>(null);
  const contextRef = useRef<CallContext | null>(null);
  contextRef.current = callContext;
  const endedRef = useRef<EndedCall | null>(null);
  endedRef.current = endedCall;
  const liveSinceRef = useRef<number | null>(null);
  liveSinceRef.current = liveSince;
  const hintRef = useRef<{ hint: IncomingHint; at: number } | null>(null);
  const engine = useRef<PhoneEngine | null>(null);
  /** The newest hand-over: a late answer to an older one is dropped. */
  const transferTry = useRef(0);
  const lastPlacedAt = useRef<number | null>(null);
  const outgoingCall = useRef(false);
  const takesCalls = useRef(true);
  const stateRef = useRef<PhoneState>(state);
  stateRef.current = state;
  const now = useNow(1000);

  useEffect(() => {
    /** Adds what is known to the running call and, when it has already ended, to the call waiting for its outcome. */
    const mergeCall = (id: string, change: Partial<CallContext>) => {
      setCallContext((c) => (c && c.callRecordId === id ? { ...c, ...change } : c));
      setEndedCall((e) => (e && e.callRecordId === id && change.subject ? { ...e, subject: change.subject } : e));
    };
    const onPlaced = () => {
      lastPlacedAt.current = Date.now();
      // A new call is being asked for: nothing of the last one carries over.
      setCallRecordId(null);
      setCallContext(null);
      setEndedCall(null);
    };
    const onCreated = (e: Event) => {
      const id = (e as CustomEvent<{ callRecordId?: string }>).detail?.callRecordId;
      if (typeof id !== 'string') return;
      setCallRecordId(id);
      setCallContext((c) => ({ direction: 'outbound', callbackTaskId: null, startedAt: null, subject: null, ...(c?.direction === 'outbound' ? c : {}), callRecordId: id }));
      // Who it is with: own recent calls list (every office role may read it; whole numbers only for roles allowed them).
      void api
        .get<unknown>('/call-tab/recent')
        .then((rows) => {
          const subject = subjectFromRecent(rows, id);
          if (subject) mergeCall(id, { subject });
        })
        .catch(() => undefined);
    };
    const onOutcomeSaved = (e: Event) => {
      const id = (e as CustomEvent<{ callRecordId?: string }>).detail?.callRecordId;
      setEndedCall((ended) => (ended && id && ended.callRecordId === id ? null : ended));
    };
    // A call to a number nobody knew, and this agent has just registered the person: link the call to the new record.
    const onRegistered = (e: Event) => {
      const made = (e as CustomEvent<{ subjectType?: CallSubjectType; id?: string; code?: string }>).detail;
      const call = contextRef.current ?? endedRef.current;
      const callId = call?.callRecordId;
      if (!made?.subjectType || !made.id || !made.code || !call || !callId || call.subject?.type) return;
      const answer = takeNumberAnswer(callId);
      if (answer === 'another_person') return;
      void api
        .post(`/calls/${callId}/subject`, { subjectType: made.subjectType, subjectId: made.id, ...(answer === 'same_person' ? { otherNumber: true } : {}) })
        .then(() => mergeCall(callId, { subject: { type: made.subjectType ?? null, code: made.code ?? null, name: null, last4: call.subject?.last4 ?? null, number: call.subject?.number ?? null } }))
        .catch(() => undefined);
    };
    window.addEventListener(RECORD_REGISTERED_EVENT, onRegistered);
    window.addEventListener(CALL_PLACED_EVENT, onPlaced);
    window.addEventListener(CALL_CREATED_EVENT, onCreated);
    window.addEventListener(CALL_OUTCOME_SAVED_EVENT, onOutcomeSaved);
    return () => {
      window.removeEventListener(RECORD_REGISTERED_EVENT, onRegistered);
      window.removeEventListener(CALL_PLACED_EVENT, onPlaced);
      window.removeEventListener(CALL_CREATED_EVENT, onCreated);
      window.removeEventListener(CALL_OUTCOME_SAVED_EVENT, onOutcomeSaved);
    };
  }, []);

  // "Call ended · Save outcome" goes away by itself 10 minutes after the call.
  useEffect(() => {
    if (!endedCall) return;
    const wait = Math.max(0, endedCall.endedAt + ENDED_CALL_KEEP_MS - Date.now());
    const timer = window.setTimeout(() => setEndedCall(null), wait);
    return () => window.clearTimeout(timer);
  }, [endedCall]);

  // Owner, 17 Dec 2026: After-call work ends after 1 minute, always. The console no longer tells the server every 30
  // seconds that "Call ended · Save outcome" is still open (that used to keep After-call work for up to 10 minutes);
  // the Save outcome box itself stays, so the outcome can still be saved after the minute.

  // A live or ringing call must not be dropped by a reload: no automatic new-version reload (lib/staleBuild.ts), and the
  // browser asks before the tab is closed or reloaded.
  const inCall = state.kind === 'ringing' || state.kind === 'live';
  useEffect(() => {
    setCallInProgress(inCall);
    if (!inCall) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      // Older browsers need a value; the words shown are the browser's own.
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [inCall]);
  useEffect(() => () => setCallInProgress(false), []);

  // The first click or key press lets the browser ring later (browsers keep sound locked until then).
  useEffect(() => {
    const remove = () => {
      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
    const unlock = () => {
      remove();
      unlockRingtone();
    };
    window.addEventListener('pointerdown', unlock, true);
    window.addEventListener('keydown', unlock, true);
    return remove;
  }, []);

  // Owner, 28 Dec 2026: a real incoming call RINGS (never the leg of a call this tab placed), until it is answered,
  // refused or given up by the caller.
  const ringingIn = state.kind === 'ringing' && !state.auto;
  useEffect(() => {
    if (!ringingIn) return;
    startRingtone();
    const unmark = markTabRinging();
    return () => {
      stopRingtone();
      unmark();
    };
  }, [ringingIn]);
  // Apart from the sound: who it is may arrive a moment after the ring starts.
  const callerLabel = ringingIn ? incomingLabel(callContext) : null;
  useEffect(() => {
    if (!ringingIn) return;
    return notifyIncoming(callerLabel);
  }, [ringingIn, callerLabel]);

  // One tab has the phone. Another tab's "Use the phone here" takes it over: this tab lets go at once, or right after the
  // call it is on, and gets back in line behind the asking tab.
  const ownsRef = useRef<boolean | null>(ownsPhone);
  ownsRef.current = ownsPhone;
  const inCallRef = useRef(false);
  inCallRef.current = inCall;
  const releaseTab = useRef<(() => void) | null>(null);
  // One phone per signed-in person (two agents in two tabs of one Chrome each have their own).
  const phoneKey = useRef(phoneLockName(sessionStore.get()?.staff.id)).current;
  const wantedElsewhere = useRef(false);
  const letPhoneGo = useRef(() => {
    wantedElsewhere.current = false;
    releaseTab.current?.();
    setOwnsPhone(false);
    releaseTab.current = claimPhoneTab(() => setOwnsPhone(true), () => setOwnsPhone(false), undefined, phoneKey);
  });
  useEffect(() => {
    releaseTab.current = claimPhoneTab(() => setOwnsPhone(true), () => setOwnsPhone(false), undefined, phoneKey);
    const stop = onPhoneWanted(() => {
      if (!ownsRef.current) return;
      if (inCallRef.current) {
        wantedElsewhere.current = true;
        return;
      }
      letPhoneGo.current();
    }, phoneKey);
    return () => {
      stop();
      releaseTab.current?.();
    };
  }, [phoneKey]);
  useEffect(() => {
    if (!inCall && wantedElsewhere.current && ownsRef.current) letPhoneGo.current();
  }, [inCall]);

  useEffect(() => {
    if (ownsPhone === null) return;
    if (ownsPhone === false) {
      setState({ kind: 'problem', reason: 'othertab' });
      return;
    }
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
      // 28 Dec 2026: the phone lost its sign-in (line dropped, or TeleCMI signed it out): calls cannot ring here, so the
      // bar must not go on saying "Phone ready". A call that is on is left alone.
      let lost = false;
      const signedOut = () => {
        if (cancelled) return;
        lost = true;
        setState((s) => (s.kind === 'connecting' || s.kind === 'ready' ? { kind: 'problem', reason: 'network' } : s));
      };
      phone.on('disconnected', signedOut);
      phone.on('logout', signedOut);
      phone.on('sbc_logout', signedOut);
      phone.on('login', () => {
        lost = false;
        setState((s) => (s.kind === 'connecting' || s.kind === 'problem' ? { kind: 'ready' } : s));
      });
      phone.on('loginFailed', () => setState({ kind: 'problem', reason: 'login' }));
      phone.on('error', () => setState((s) => (s.kind === 'live' || s.kind === 'ringing' ? s : { kind: 'problem', reason: 'network' })));
      phone.on('inComingCall', () => {
        const auto = shouldAutoAnswer(lastPlacedAt.current, Date.now());
        // Owner, 30 Dec 2026: only Active agents get calls. TeleCMI rings people it was told are on a break, so the phone
        // itself says no, without a sound; TeleCMI then goes to the next agent at once.
        if (!auto && !takesCalls.current) {
          phone?.reject();
          return;
        }
        outgoingCall.current = auto;
        setEndedCall(null);
        const hint = hintRef.current && Date.now() - hintRef.current.at <= HINT_FRESH_MS ? hintRef.current.hint : null;
        setCallContext((c) =>
          auto
            ? { direction: 'outbound', callRecordId: c?.direction === 'outbound' ? c.callRecordId : null, callbackTaskId: null, startedAt: null, subject: c?.direction === 'outbound' ? c.subject : null }
            : { direction: 'inbound', callRecordId: null, callbackTaskId: hint?.callbackTaskId ?? null, startedAt: null, subject: hint ? subjectFromHint(hint) : null },
        );
        setState({ kind: 'ringing', auto });
        if (auto) phone?.answer();
      });
      phone.on('answered', () => {
        setLiveSince((since) => since ?? Date.now());
        setCallContext((c) => (c ? { ...c, startedAt: c.startedAt ?? Date.now() } : c));
        setState((s) => (s.kind === 'live' ? s : { kind: 'live', muted: false, held: false, transfer: NO_TRANSFER, outgoing: outgoingCall.current }));
      });
      phone.on('hold', () => setState((s) => (s.kind === 'live' ? { ...s, held: true } : s)));
      phone.on('unhold', () => setState((s) => (s.kind === 'live' ? { ...s, held: false } : s)));
      phone.on('transfer', (data) => {
        setState((s) => {
          if (s.kind !== 'live') return s;
          const next = nextTransfer(s.transfer, data?.state ?? data?.status, data?.reason);
          // A cold transfer: they answered, so our side leaves and the two of them talk.
          if (next.stage === 'talking' && next.handOverWhenConnected) {
            window.setTimeout(() => phone?.terminate(), 0);
          }
          return { ...s, transfer: next };
        });
      });
      const finished = () => {
        const ctx = contextRef.current;
        const since = liveSinceRef.current;
        // An answered call waits for its outcome; a call nobody picked up has nothing to save.
        if (ctx && since !== null) {
          setEndedCall({
            direction: ctx.direction,
            callRecordId: ctx.callRecordId,
            callbackTaskId: ctx.callbackTaskId,
            subject: ctx.subject,
            seconds: (Date.now() - since) / 1000,
            endedAt: Date.now(),
          });
        }
        setCallContext(null);
        setLiveSince(null);
        setKeysSent('');
        setState((s) => (s.kind === 'problem' ? s : lost ? { kind: 'problem', reason: 'network' } : { kind: 'ready' }));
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
  }, [engineFactory, displayName, attempt, ownsPhone]);

  const actions = useMemo<PhoneActions>(() => {
    const live = (change: (s: Extract<PhoneState, { kind: 'live' }>) => PhoneState) =>
      setState((s) => (s.kind === 'live' ? change(s) : s));
    /**
     * One step of a hand-over, through our server (28 Dec 2026). `reason` is null when TeleCMI took it; `unsure` when no
     * clear answer came, so the second person may be ringing and the buttons must stay.
     */
    const transferStep = async (path: '' | '/control', body: { to?: string; action?: 'merge' | 'cancel' }): Promise<{ reason: string | null; unsure: boolean }> => {
      const callId = engine.current?.getCallId?.();
      if (!callId) return { reason: 'the phone does not know this call', unsure: false };
      try {
        const answer = await api.post<{ ok: boolean; reason: string | null; maybeCalling?: boolean }>(`/telephony/browser-phone/transfer${path}`, { callId, ...body });
        return answer?.ok ? { reason: null, unsure: false } : { reason: answer?.reason || 'no reason given', unsure: answer?.maybeCalling === true };
      } catch (e) {
        const refused = isApiError(e) && e.status >= 400 && e.status < 500;
        return { reason: isApiError(e) ? e.message : 'our server did not answer', unsure: !refused };
      }
    };
    return {
      // The ring stops on the press itself, without waiting for the calling system.
      answer: () => {
        stopRingtone();
        engine.current?.answer();
      },
      reject: () => {
        stopRingtone();
        engine.current?.reject();
      },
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
        const mine = (transferTry.current += 1);
        const mobile = /^91\d{10}$/.test(target);
        live((cur) => ({ ...cur, transfer: { stage: 'calling', label, handOverWhenConnected: handOver, mobile, busy: true } }));
        void transferStep('', { to: target }).then(({ reason, unsure }) => {
          if (mine !== transferTry.current) return;
          live((cur) => {
            if (cur.transfer.stage !== 'calling') return { ...cur, transfer: { ...cur.transfer, busy: false } };
            if (!reason) return { ...cur, transfer: { ...cur.transfer, busy: false } };
            return { ...cur, transfer: unsure ? { ...cur.transfer, busy: false, failed: reason } : { ...NO_TRANSFER, label, failed: reason } };
          });
        });
      },
      merge: () => {
        if (stateRef.current.kind !== 'live') return;
        const mine = transferTry.current;
        live((cur) => ({ ...cur, transfer: { ...cur.transfer, handOverWhenConnected: false, failed: null, busy: true } }));
        void transferStep('/control', { action: 'merge' }).then(({ reason }) => {
          if (mine !== transferTry.current) return;
          live((cur) => {
            if (cur.transfer.stage === 'none' || cur.transfer.stage === 'merged') return { ...cur, transfer: { ...cur.transfer, busy: false } };
            return { ...cur, transfer: { ...cur.transfer, busy: false, ...(reason ? { failed: reason } : { stage: 'merged' as const, failed: null }) } };
          });
        });
      },
      cancelTransfer: () => {
        if (stateRef.current.kind !== 'live') return;
        const mine = (transferTry.current += 1);
        live((cur) => ({ ...cur, transfer: { ...cur.transfer, failed: null, busy: true } }));
        void transferStep('/control', { action: 'cancel' }).then(({ reason }) => {
          if (mine !== transferTry.current) return;
          // "No active transfer": the second person is already gone, so he is back with the first.
          const gone = !reason || /no active transfer/i.test(reason);
          live((cur) => (cur.transfer.stage === 'none' ? cur : { ...cur, transfer: gone ? NO_TRANSFER : { ...cur.transfer, busy: false, failed: reason } }));
        });
      },
      handOverNow: () => engine.current?.terminate(),
      retry: () => setAttempt((n) => n + 1),
      usePhoneHere: () => askForPhoneHere(phoneKey),
      noteIncoming: (hint) => {
        hintRef.current = { hint, at: Date.now() };
        // The ring may already be on: add who it is to the incoming call (never to a call this tab placed).
        setCallContext((c) => (c && c.direction === 'inbound' ? { ...c, callbackTaskId: hint.callbackTaskId ?? c.callbackTaskId, subject: subjectFromHint(hint) } : c));
      },
      setTakesCalls: (takes) => {
        takesCalls.current = takes;
        // Went on a break while it was ringing: let the next agent have it.
        const s = stateRef.current;
        if (!takes && s.kind === 'ringing' && !s.auto) {
          stopRingtone();
          engine.current?.reject();
        }
      },
      dismissEnded: () => setEndedCall(null),
    };
  }, [phoneKey]);

  const seconds = liveSince ? (now.getTime() - liveSince) / 1000 : 0;
  const value = useMemo<PhoneApi>(
    () => ({ state, seconds, callRecordId, keysSent, callContext: inCall ? callContext : null, endedCall, actions }),
    [state, seconds, callRecordId, keysSent, callContext, endedCall, actions, inCall],
  );
  return <PhoneContext.Provider value={value}>{children}</PhoneContext.Provider>;
}

export type { TransferState };
