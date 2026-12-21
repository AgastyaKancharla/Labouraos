import { api } from '../../../lib/api/client';
import { formatTimeIST } from '../../../lib/format/date';
import { liveLabel } from './format';

/**
 * GET /attendance/live — the one live board (Team Lead: their team, Manager: their tree, CEO: everyone). The CEO's
 * live board (C-Att-Live), the Manager's and the Command Center's "Who's doing what now" all read it, with the same
 * cache key as the Team Lead console, so there is one source of truth for who is doing what.
 */
export interface LiveRow {
  staff: { id: string; code: string; name: string; role: string; /** Work queue (21 Dec 2026), call agents only. */ workQueue?: string | null };
  status: string;
  since: string | null;
  loginAt: string | null;
  lateMinutes: number;
  productionSeconds: number;
  breakSeconds: number;
  breakOverSeconds: number;
  overBreak: boolean;
  idle: boolean;
  idleSeconds: number;
  /** Time in Start of day today (22 Nov): unproductive. */
  startOfDaySeconds?: number;
  /** 18 Dec 2026: the shop a field agent is in right now (older servers leave it out). */
  atBusiness?: { id: string | null; code: string | null; name: string } | null;
}
export interface LiveBoard {
  asOf: string;
  counts: Record<string, number>;
  people: LiveRow[];
}

export const liveBoardKey = ['attendance', 'live'] as const;
export const liveBoardQuery = { queryKey: liveBoardKey, queryFn: () => api.get<LiveBoard>('/attendance/live') } as const;

export const BUSY_STATUSES = ['on_call', 'after_call_notes', 'on_visit', 'travelling'];
export const BREAK_STATUSES = ['short_break', 'lunch'];
/** Not working right now: not signed in, signed out or on leave. */
export const NOT_WORKING_STATUSES = ['not_logged_in', 'logged_out', 'on_leave'];

/** "On call · 03:12", "Short break · over break time", "Idle · 6 min", "Active · since 10:02 AM". */
export function rightNow(r: LiveRow, now: Date): string {
  const l = liveLabel(r.status).label;
  const mins = r.since ? Math.max(0, Math.floor((now.getTime() - new Date(r.since).getTime()) / 60000)) : null;
  if (r.status === 'on_call' && r.since) {
    const s = Math.max(0, Math.floor((now.getTime() - new Date(r.since).getTime()) / 1000));
    return `${l} · ${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }
  if (r.overBreak) return `${l} · over break time`;
  if (r.status === 'idle') return `${l} · ${Math.round(r.idleSeconds / 60) || mins || 0} min`;
  if (r.status === 'not_logged_in') return `${l}`;
  if (r.since) return `${l} · since ${formatTimeIST(r.since)}`;
  return l;
}
