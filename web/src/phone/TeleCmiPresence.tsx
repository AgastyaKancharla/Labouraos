import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useLiveEvent } from '../lib/live/liveChannel';
import { useAttendance } from '../attendance/AttendanceProvider';
import type { AttendanceStatus } from '../attendance/statuses';
import { api } from '../lib/api/client';
import { usePhone, type PhoneApi } from './PhoneProvider';

/**
 * Statuses in which TeleCMI holds this agent online: Active, and on a call (TeleCMI itself sees him busy then). After-call
 * work is NOT online: a new company-number call must not ring while he saves the last call's outcome (AGENTS.md, attendance).
 */
const TAKES_CALLS: ReadonlySet<AttendanceStatus> = new Set<AttendanceStatus>(['available', 'on_call']);

export type TeleCmiStatus = 'online' | 'break' | 'offline';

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
 * a call), break during after-call work, a break or a meeting, offline when the phone cannot take calls. Nothing is shown on screen.
 */
export function TeleCmiPresence() {
  const phone = usePhone();
  const attendance = useAttendance();
  const wanted = wantedTeleCmiStatus(phone, attendance?.status);
  const sent = useRef<TeleCmiStatus | null>(null);
  const qc = useQueryClient();

  // Work queues (21 Dec 2026): the CEO or Manager moved me to another queue. Say my status again (the server holds me as
  // `break` when my queue takes no calls and the setting is on) and refresh my Home.
  useLiveEvent('work_queue_changed', () => {
    sent.current = null;
    if (wanted) void api.post('/telephony/browser-phone/status', { status: wanted }).then(() => { sent.current = wanted; }).catch(() => undefined);
    void qc.invalidateQueries({ queryKey: ['call-work'] });
  });

  useEffect(() => {
    if (!wanted || sent.current === wanted) return;
    sent.current = wanted;
    void api.post('/telephony/browser-phone/status', { status: wanted }).catch(() => {
      sent.current = null;
    });
  }, [wanted]);

  // Still online after a long day (TeleCMI may have dropped him): say it again every 5 minutes while it holds.
  useEffect(() => {
    if (wanted !== 'online') return undefined;
    const id = window.setInterval(() => {
      void api.post('/telephony/browser-phone/status', { status: 'online' }).catch(() => undefined);
    }, 5 * 60_000);
    return () => window.clearInterval(id);
  }, [wanted]);

  return null;
}
