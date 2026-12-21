import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { gateText } from '../../../i18n/outcomeGate';
import { api } from '../../../lib/api/client';
import { outcomeGateStore, type CallIntent } from '../../../phone/outcomeOwed';
import { usePhone } from '../../../phone/PhoneProvider';
import { CallOutcomeForm } from '../../shared/ContactOutcome/CallOutcomeForm';
import { outcomeKeys } from '../../shared/ContactOutcome/api';
import { useCallActions } from './useCallActions';
import { useProfile, type PlaceCallInput } from './api';

/** GET /contact-outcomes/pending: the answered call this agent still owes an outcome for (null when none). */
export interface PendingOutcome {
  callRecordId: string;
  code: string;
  endedAt: string | null;
  hasRecord: boolean;
  name: string | null;
  subjectType: string | null;
  subjectCode: string | null;
  channel: 'call';
}
interface PendingResponse {
  pending: PendingOutcome | null;
  gate: boolean;
}

/** How often the server is asked while the gate is on (a call that ended without the phone telling us is caught within this). */
export const GATE_POLL_MS = 5000;
/** When the switch is off we still look now and then, so turning it on reaches the agent without a reload. */
const SWITCH_OFF_POLL_MS = 60_000;

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Outcome gate (owner, 21 Dec 2026, "no way around it"): when a call ends and the agent has not picked its outcome, a
 * full-screen box opens on whatever page they are on. No close button; Esc and clicks outside do nothing; the page behind is
 * inert and focus stays inside. After Save it closes and the agent stays on the same page. It never dials by itself: if the
 * agent had pressed Call on someone else while the outcome was owed, a "Now call <name>" button waits for a press.
 * Mounted for the call agent console only; with the runtime switch `outcome_gate` off the server says gate:false and nothing shows.
 */
export function OutcomeGate() {
  const qc = useQueryClient();
  const phone = usePhone();
  const { pathname } = useLocation();
  const [savedFor, setSavedFor] = useState<{ intent: CallIntent | null; name: string | null } | null>(null);

  const query = useQuery({
    queryKey: outcomeKeys.pending,
    queryFn: () => api.get<PendingResponse>('/contact-outcomes/pending'),
    refetchInterval: (q) => (q.state.data?.gate === false ? SWITCH_OFF_POLL_MS : GATE_POLL_MS),
    refetchIntervalInBackground: true,
    staleTime: 0,
  });
  const gateOn = query.data?.gate === true;
  const pending = gateOn ? (query.data?.pending ?? null) : null;

  // The phone says the call ended: ask the server at once instead of waiting for the next poll.
  const endedId = phone?.endedCall?.callRecordId ?? null;
  useEffect(() => {
    if (endedId) void qc.invalidateQueries({ queryKey: outcomeKeys.pending });
  }, [endedId, qc]);

  const inLiveCall = phone?.callContext != null || phone?.state.kind === 'ringing' || phone?.state.kind === 'live';
  // The call page (CA05) already shows this very call's outcome form, so the gate stays out of its way.
  const onThatCallPage = pending ? pathname.endsWith(`/calls/${pending.callRecordId}`) : false;
  const open = Boolean(pending) && !inLiveCall && !onThatCallPage;

  useEffect(() => {
    outcomeGateStore.setActive(gateOn);
    return () => outcomeGateStore.setActive(false);
  }, [gateOn]);
  useEffect(() => {
    outcomeGateStore.setOwed(Boolean(pending));
  }, [pending]);

  const showSaved = savedFor !== null && !pending;
  if (!open && !showSaved) return null;
  return open && pending ? (
    <Box
      pending={pending}
      onSaved={() => {
        const intent = outcomeGateStore.get().intent;
        setSavedFor({ intent, name: null });
        qc.setQueryData<PendingResponse>(outcomeKeys.pending, (old) => (old ? { ...old, pending: null } : old));
        void qc.invalidateQueries({ queryKey: outcomeKeys.pending });
      }}
    />
  ) : (
    <Saved intent={savedFor!.intent} onDone={() => setSavedFor(null)} />
  );
}

function useTrap(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const root = ref.current;
    if (!root) return;
    // The page behind cannot be reached by keyboard, pointer or screen reader while the box is open.
    const parent = root.parentElement;
    const inerted: HTMLElement[] = [];
    parent?.childNodes.forEach((n) => {
      if (n instanceof HTMLElement && n !== root && !n.hasAttribute('inert')) {
        n.setAttribute('inert', '');
        inerted.push(n);
      }
    });
    const before = document.activeElement as HTMLElement | null;
    (root.querySelector<HTMLElement>(FOCUSABLE) ?? root).focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE));
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const at = document.activeElement;
      if (!root.contains(at)) {
        e.preventDefault();
        first.focus();
      } else if (e.shiftKey && at === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && at === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      inerted.forEach((n) => n.removeAttribute('inert'));
      before?.focus?.();
    };
  }, [ref]);
}

const overlay: React.CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 10000,
  background: 'var(--bg, #fff)',
  overflowY: 'auto',
  display: 'flex',
  justifyContent: 'center',
  alignItems: 'flex-start',
  padding: 16,
};

function Box({ pending, onSaved }: { pending: PendingOutcome; onSaved: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useTrap(ref);
  const name = pending.name ?? gateText('og.unknown');
  const ended = useMemo(() => (pending.endedAt ? new Date(pending.endedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Kolkata' }) : null), [pending.endedAt]);
  return (
    <div ref={ref} style={overlay} data-testid="outcome-gate">
      <div role="dialog" aria-modal="true" aria-labelledby="og-title" className="card" style={{ width: 'min(640px, 100%)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h1 id="og-title" className="h2">{gateText('og.title', { name })}</h1>
        <p className="sub">
          {[pending.subjectCode, ended ? gateText('og.endedAt', { time: ended }) : null].filter(Boolean).join(' · ')}
        </p>
        <p className="sub">{gateText('og.intro')}</p>
        <CallOutcomeForm callId={pending.callRecordId} profileCode={pending.subjectCode} showLinks={false} onSaved={onSaved} />
      </div>
    </div>
  );
}

/** After the save: only when the agent had pressed Call on someone while the outcome was owed. Nothing dials unless pressed. */
function Saved({ intent, onDone }: { intent: CallIntent | null; onDone: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const { call } = useCallActions();
  // The name of the person the agent tried to call (from their record; falls back to words with no name).
  const profile = useProfile(intent?.subjectId ?? '');
  const who = profile.data?.name ?? null;
  useEffect(() => {
    if (!intent) onDone();
  }, [intent, onDone]);
  if (!intent) return null;
  const press = () => {
    outcomeGateStore.rememberIntent(null);
    onDone();
    call(intent as PlaceCallInput);
  };
  const dismiss = () => {
    outcomeGateStore.rememberIntent(null);
    onDone();
  };
  return (
    <div ref={ref} style={overlay} data-testid="outcome-gate-saved">
      <div role="dialog" aria-modal="true" aria-labelledby="og-saved" className="card" style={{ width: 'min(480px, 100%)', display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h1 id="og-saved" className="h2">{gateText('og.saved')}</h1>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button type="button" className="btn bg lb-btn" onClick={press} autoFocus>{who ? gateText('og.nowCall', { name: who }) : gateText('og.nowCallThem')}</button>
          <button type="button" className="btn bs lb-btn" onClick={dismiss}>{gateText('og.notNow')}</button>
        </div>
      </div>
    </div>
  );
}
