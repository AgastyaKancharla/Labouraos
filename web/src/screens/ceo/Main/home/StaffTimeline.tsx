import { staffDayWords as w } from '../../../../i18n/homeTeam';
import { formatTimeIST, hhmmTo12h, istDateKey, istMinutesOfDay } from '../../../../lib/format/date';
import { timeRange } from './format';

export interface Segment {
  status: string;
  startedAt: string;
  endedAt: string | null;
}

export const STATUS_COLOURS: Record<string, string> = {
  available: '#16a34a',
  on_call: '#16a34a',
  on_visit: '#16a34a',
  travelling: '#16a34a',
  start_of_day: '#7c3aed',
  short_break: '#f59e0b',
  lunch: '#be185d',
  team_meeting: '#2563eb',
  one_to_one: '#2563eb',
  training: '#0d9488',
  after_call_notes: '#06b6d4',
  system_problem: '#dc2626',
  idle: '#94a3b8',
  signed_out: '#334155',
  not_signed_in: '#cbd5e1',
  on_leave: '#cbd5e1',
};
export const LEGEND = ['available', 'start_of_day', 'short_break', 'lunch', 'team_meeting', 'training', 'after_call_notes', 'system_problem', 'idle', 'signed_out', 'not_signed_in'];
/** Left out of the line of times: working time needs no entry. */
const UNLISTED = ['available', 'on_call', 'after_call_notes'];

export interface Axis {
  /** Minutes since midnight IST. */
  from: number;
  to: number;
}

/** Minutes since midnight of the row's day; a time on a later day counts as the end of the day. */
const minuteOn = (iso: string, ymd: string) => (istDateKey(iso) > ymd ? 24 * 60 : istMinutesOfDay(iso));

/** One scale for every row: 9 AM to 7 PM, widened to the earliest sign-in and to the latest end shown, or now for someone still in. */
export function axisFor(rows: readonly { ymd: string; loginAt: string | null; logoutAt: string | null; segments: Segment[] }[], now: Date): Axis {
  let from = 9 * 60;
  let to = 19 * 60;
  for (const r of rows) {
    if (r.loginAt) from = Math.min(from, minuteOn(r.loginAt, r.ymd));
    for (const s of r.segments) {
      from = Math.min(from, minuteOn(s.startedAt, r.ymd));
      to = Math.max(to, minuteOn(s.endedAt ?? now.toISOString(), r.ymd));
    }
    if (r.logoutAt) to = Math.max(to, minuteOn(r.logoutAt, r.ymd));
  }
  return { from: Math.floor(from / 60) * 60, to: Math.min(24 * 60, Math.ceil(to / 60) * 60) };
}

const percent = (minute: number, axis: Axis) => Math.min(100, Math.max(0, ((minute - axis.from) * 100) / (axis.to - axis.from)));
const minutesOf = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
};

export function StaffTimeline({ ymd, loginAt, logoutAt, segments, shift, axis, now }: { ymd: string; loginAt: string; logoutAt: string | null; segments: Segment[]; shift: { start: string; end: string }; axis: Axis; now: Date }) {
  const nowIso = now.toISOString();
  return (
    <div data-testid="staff-timeline">
      <div style={{ position: 'relative' }}>
        <div className="h-bar">
          {segments.map((s, i) => {
            const left = percent(minuteOn(s.startedAt, ymd), axis);
            const right = percent(minuteOn(s.endedAt ?? nowIso, ymd), axis);
            return <span key={i} title={w.status[s.status] ?? s.status} style={{ left: `${left}%`, width: `${Math.max(0, right - left)}%`, background: STATUS_COLOURS[s.status] }} />;
          })}
        </div>
        {[shift.start, shift.end].map((t) => (
          <span key={t} className="h-mark" style={{ left: `${percent(minutesOf(t), axis)}%` }} title={hhmmTo12h(t)} />
        ))}
      </div>
      <div className="h-times">
        <span>
          <b>in {formatTimeIST(loginAt)}</b>
        </span>
        {segments
          .filter((s) => !UNLISTED.includes(s.status))
          .map((s, i) => (
            <span key={i}>
              → <span className="h-dot" style={{ background: STATUS_COLOURS[s.status], borderRadius: 2 }} />
              {w.status[s.status] ?? s.status} <b>{timeRange(s.startedAt, s.endedAt)}</b>
            </span>
          ))}
        {logoutAt && (
          <span>
            → <b>out {formatTimeIST(logoutAt)}</b>
          </span>
        )}
      </div>
    </div>
  );
}

export function TimeScale({ axis, shift }: { axis: Axis; shift: { start: string; end: string } }) {
  const hour = (m: number) => {
    const h = m / 60;
    const short = String(h % 12 === 0 ? 12 : h % 12);
    return m === axis.from || h === 12 || m === axis.to ? `${short} ${h < 12 || h === 24 ? 'AM' : 'PM'}` : short;
  };
  const ticks = [];
  for (let m = axis.from; m <= axis.to; m += 60) ticks.push({ at: m, label: hour(m) });
  for (const t of [shift.start, shift.end]) if (minutesOf(t) % 60) ticks.push({ at: minutesOf(t), label: hhmmTo12h(t).replace(/ [AP]M$/, '') });
  return (
    <div className="h-scale">
      {ticks.map((t) => (
        <span key={t.at} style={{ left: `${percent(t.at, axis)}%` }}>
          {t.label}
        </span>
      ))}
    </div>
  );
}
