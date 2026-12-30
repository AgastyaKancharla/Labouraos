import { useCallback, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLiveEvent } from '../lib/live/liveChannel';
import { useAttendance } from '../attendance/AttendanceProvider';
import type { AttendanceStatus } from '../attendance/statuses';
import { api } from '../lib/api/client';
import { usePhone, type PhoneApi } from './PhoneProvider';
import { setPresenceWarning } from './presenceStore';

/**
 * Statuses in which TeleCMI holds this agent online: Active, and on a call (TeleCMI itself sees him busy then). After-call
 * work is NOT online: a new company-number call must not ring while he saves the last call's outcome (AGENTS.md, attendance).
 */
const TAKES_CALLS: ReadonlySet<AttendanceStatus> = new Set<AttendanceStatus>(['available', 'on_call']);

export type TeleCmiStatus = 'online' | 'break' | 'offline';

/** How long after a failed report the console says it again (never sooner by itself). */
export const PRESENCE_RETRY_MS = 15_000;
/** The longest a new report waits for the one before it to be answered. */
export const PRESENCE_WAIT_MS = 10_000;
/** While he takes calls, `online` is said again this often. */
const ONLINE_AGAIN_MS = 5 * 60_000;
/** While he is on a break or in a meeting, `break` is said again this often: a call must not ring him there. */
export const BREAK_AGAIN_MS = 60_000;

/**
 * What TeleCMI should hold this agent as, or null when this tab has nothing to say (the phone is still connecting,
 * is off for this role, or another tab holds it: that tab speaks for him).
 */
export function wantedTeleCmiStatus(phone: Pick<PhoneApi, 'state'> | null, status: AttendanceStatus | null | undefined): TeleCmiStatus | null {
  // No attendance at all (a page outside the attendance consoles): nothing to say.
  if (!phone || status === undefined) return null;
  const kind = phone.state.kind;
  if (kind === 'off' || kind === 'connecting') return null;
  if (kind === 'problem') return phone.state.reason === 'othertab' ? null : 'offline';
  if (!status) return 'offline';
  return TAKES_CALLS.has(status) ? 'online' : 'break';
}

/**
 * 17 Dec 2026 (owner: "when a call comes in, the console should show it so they can pick"): TeleCMI rings only agents it
 * holds as online, and signing the browser phone in does not make him online, so every call to the company number was
 * missed. This keeps TeleCMI's status in step with the console: online while the phone is ready and he is Active (or on
 * a call), break during after-call work, a break or a meeting, offline when the phone cannot take calls.
 *
 * 28 Dec 2026: a report that fails (request error or `{ ok: false }`) is said again every 15 seconds, and while the
 * failed one is `online` the phone bar warns that calls cannot reach him (presenceStore).
 *
 * 29 Dec 2026 (owner: agents get calls in a team meeting): one report at a time, so an `online` sent seconds before cannot
 * land after the `break` and undo it; and `break` is said again every minute while it holds.
 */
export function TeleCmiPresence() {
  const phone = usePhone();
  const attendance = useAttendance();
  const wanted = wantedTeleCmiStatus(phone, attendance?.status);
  // 30 Dec 2026: TeleCMI was seen ringing agents it had been told are on a break, so the phone refuses those calls itself.
  // Until the status is known (or attendance is not marked here) nothing is refused.
  const takesCalls = !attendance?.status || TAKES_CALLS.has(attendance.status);
  const setTakesCalls = phone?.actions?.setTakesCalls;
  useEffect(() => {
    setTakesCalls?.(takesCalls);
    return () => setTakesCalls?.(true);
  }, [setTakesCalls, takesCalls]);
  const sent = useRef<TeleCmiStatus | null>(null);
  const qc = useQueryClient();

  const retry = useRef<number | undefined>(undefined);
  // Only the answer to the newest report counts.
  const latest = useRef(0);
  /** The report still waiting for its answer. */
  const busy = useRef<Promise<void> | null>(null);

  const cancelRetry = useCallback(() => {
    latest.current += 1;
    window.clearTimeout(retry.current);
  }, []);

  const send = useCallback(
    function say(status: TeleCmiStatus) {
      cancelRetry();
      const mine = latest.current;
      sent.current = status;
      // The warning stays while an `online` report is being tried again.
      if (status !== 'online') setPresenceWarning(null);
      const failed = () => {
        if (mine !== latest.current) return;
        sent.current = null;
        if (status === 'online') setPresenceWarning({ retryNow: () => say(status) });
        retry.current = window.setTimeout(() => say(status), PRESENCE_RETRY_MS);
      };
      const go = () => {
        // A newer report (or the phone stopping) replaced this one while it waited.
        if (mine !== latest.current) return;
        const answered = api.post<{ ok?: boolean }>('/telephony/browser-phone/status', { status }).then((res) => {
          if (!res?.ok) failed();
          else if (mine === latest.current) setPresenceWarning(null);
        }, failed);
        const turn: Promise<void> = Promise.race([answered, new Promise<void>((next) => window.setTimeout(next, PRESENCE_WAIT_MS))]).then(() => {
          if (busy.current === turn) busy.current = null;
        });
        busy.current = turn;
      };
      if (busy.current) void busy.current.then(go);
      else go();
    },
    [cancelRetry],
  );

  const stop = useCallback(() => {
    cancelRetry();
    sent.current = null;
    setPresenceWarning(null);
  }, [cancelRetry]);
  useEffect(() => stop, [stop]);

  // Work queues (21 Dec 2026): the CEO or Manager moved me to another queue. Say my status again (the server holds me as
  // `break` when my queue takes no calls and the setting is on) and refresh my Home.
  useLiveEvent('work_queue_changed', () => {
    if (wanted) send(wanted);
    void qc.invalidateQueries({ queryKey: ['call-work'] });
  });

  useEffect(() => {
    if (!wanted) stop();
    else if (sent.current !== wanted) send(wanted);
  }, [wanted, send, stop]);

  // TeleCMI may lose either one, so it is said again while it holds.
  useEffect(() => {
    if (wanted !== 'online' && wanted !== 'break') return undefined;
    const id = window.setInterval(() => send(wanted), wanted === 'online' ? ONLINE_AGAIN_MS : BREAK_AGAIN_MS);
    return () => window.clearInterval(id);
  }, [wanted, send]);

  return null;
}
