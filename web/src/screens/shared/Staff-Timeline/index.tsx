import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { addDaysToKey, formatLongDateIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { formatLateMinutes } from '../../../lib/format/late';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { useClock } from '../../../lib/useNow';
import { STATUS_DEFS, statusLabelKey, type AttendanceStatus } from '../../../attendance/statuses';
import type { TodaySegment } from '../../../attendance/api';
import { span } from '../../../attendance/format';
import { hm, roleLabel } from '../../ceo/_kit/format';
import { timelineBlocks } from '../../call-agent/CA14b-AttendanceActive/timeline';
import '../../../attendance/attendance.css';

/**
 * Day timeline of one person (owner decision 29 Nov): every status they were
 * in, when it started and how long it lasted, day by day. Opened from the
 * agent's profile by their Team Lead, a Manager over them or the CEO.
 * API: GET /attendance/staff/:staffId/timeline?from&to (at most 31 days).
 */
interface TimelineDay {
  id: string;
  date: string;
  dayType: string;
  loginAt: string | null;
  logoutAt: string | null;
  closedReason: string | null;
  lateMinutes: number;
  productionSeconds: number;
  breakSeconds: number;
  startOfDaySeconds: number;
  segments: TodaySegment[];
}

interface StaffTimeline {
  staff: { id: string; name: string; code: string; role: string };
  days: TimelineDay[];
}

export const TIMELINE_MAX_DAYS = 31;
const DAY_TYPE: Record<string, string> = { full: 'Full day', half: 'Half day', absent: 'Absent', leave: 'Leave', off: 'Day off', open: 'Day still open' };
// B12 (5 Dec): the out time of a day closed by itself is the last activity, not midnight; say so plainly, no nested brackets.
const CLOSED: Record<string, string> = { logout: 'logged out', auto_closed_no_logout: 'no log out, the day was closed by itself at midnight', no_login: 'no login' };

/** Days between two YYYY-MM-DD keys, both counted. */
export function daysCovered(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

export default function StaffTimelineScreen() {
  const { staffId = '' } = useParams();
  const portal = usePortal();
  const to = useScreenPath();
  const t = useT();
  const clock = useClock();
  const today = istDateKey(clock());
  const [range, setRange] = useState({ from: addDaysToKey(today, -6), to: today });
  const covered = daysCovered(range.from, range.to);
  const rangeError = covered < 1 ? 'The first day must be on or before the last day.' : covered > TIMELINE_MAX_DAYS ? `Pick at most ${TIMELINE_MAX_DAYS} days.` : null;
  const timeline = useQuery({
    queryKey: ['attendance', 'timeline', staffId, range.from, range.to],
    queryFn: () => api.get<StaffTimeline>(`/attendance/staff/${staffId}/timeline?from=${range.from}&to=${range.to}`),
    enabled: !!staffId && !rangeError,
  });
  const back =
    portal.key === 'team-lead'
      ? { to: to('T-Agent', { id: staffId }), label: 'Agent' }
      : { to: to('C-Att-Person', { staffId }), label: 'Attendance' };
  const d = timeline.data;
  const title = d ? `Day timeline · ${d.staff.name}` : 'Day timeline';
  const daysWithWork = d?.days.filter((day) => day.loginAt) ?? [];

  return (
    <div className="lb-page">
      <TopBar
        showSearch={false}
        back={back}
        title={title}
        subtitle={d ? `${roleLabel(d.staff.role)} · ${d.staff.code}. Every status, when it started and how long it lasted.` : 'Every status, when it started and how long it lasted.'}
      />
      <Card title="Days">
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <label className="field">
            <span>From</span>
            <input type="date" value={range.from} max={today} onChange={(e) => e.target.value && setRange((r) => ({ ...r, from: e.target.value }))} />
          </label>
          <label className="field">
            <span>To</span>
            <input type="date" value={range.to} max={today} onChange={(e) => e.target.value && setRange((r) => ({ ...r, to: e.target.value }))} />
          </label>
          <button type="button" className="btn bs lb-btn" onClick={() => setRange({ from: today, to: today })}>Today</button>
          <button type="button" className="btn bs lb-btn" onClick={() => setRange({ from: addDaysToKey(today, -6), to: today })}>Last 7 days</button>
        </div>
        {rangeError && <p role="alert" className="sub" style={{ marginTop: 8 }}>{rangeError}</p>}
      </Card>
      {timeline.error && <ErrorState error={timeline.error} onRetry={() => void timeline.refetch()} />}
      {!rangeError && timeline.isPending && <SkeletonCard />}
      {d && daysWithWork.length === 0 && (
        <Card title="Nothing in these days">
          <p className="sub">No sign-in between {formatLongDateIST(`${range.from}T00:00:00+05:30`)} and {formatLongDateIST(`${range.to}T00:00:00+05:30`)}.</p>
        </Card>
      )}
      {daysWithWork.map((day) => {
        const blocks = timelineBlocks(day.segments);
        const end = day.logoutAt ? `${formatTimeIST(day.logoutAt)}${day.closedReason && CLOSED[day.closedReason] ? ` · ${CLOSED[day.closedReason]}` : ''}` : 'still working';
        // B12: Start of day before the shift starts is not counted (3 Dec), so a running one can read 0m; say why.
        const lastBlock = blocks[blocks.length - 1];
        const startOfDayNote = !day.logoutAt && !day.startOfDaySeconds && lastBlock?.status === 'start_of_day' && !lastBlock.endedAt
          ? ` (in Start of day since ${formatTimeIST(lastBlock.startedAt)}; time before the shift starts is not counted)`
          : '';
        return (
          <Card key={day.id} title={formatLongDateIST(`${day.date}T00:00:00+05:30`)} aside={<span className="sub">{DAY_TYPE[day.dayType] ?? day.dayType}</span>}>
            <p className="sub" style={{ marginBottom: 8 }}>
              In {day.loginAt ? formatTimeIST(day.loginAt) : '—'}
              {day.lateMinutes > 0 ? ` (${formatLateMinutes(day.lateMinutes)} late)` : ''} · out {end} · work {hm(day.productionSeconds)} · breaks {hm(day.breakSeconds)} · start of day {hm(day.startOfDaySeconds)}{startOfDayNote}
            </p>
            {blocks.length === 0 ? (
              <p className="sub">Signed in, no status changes recorded.</p>
            ) : (
              <ol className="lb-att-timeline" aria-label={`Timeline ${day.date}`}>
                {blocks.map((block, i) => {
                  const known = block.status in STATUS_DEFS ? (block.status as AttendanceStatus) : null;
                  const name = known ? t(statusLabelKey(known, 'office')) : block.status;
                  const calls = block.calls === 1 ? ' · 1 call' : block.calls > 1 ? ` · ${block.calls} calls` : '';
                  const length = block.endedAt ? span((Date.parse(block.endedAt) - Date.parse(block.startedAt)) / 1000) : 'now';
                  return (
                    <li key={`${block.startedAt}-${i}`} className="lb-att-row">
                      <span className="sub lb-att-row__time">
                        {formatTimeIST(block.startedAt)}
                        {block.endedAt ? ` – ${formatTimeIST(block.endedAt)}` : ''}
                      </span>
                      <span className="lb-att-dot" style={{ background: known ? STATUS_DEFS[known].dot : '#8290B8' }} aria-hidden="true" />
                      <span className="lb-att-row__what">
                        {name}
                        {calls}
                        {block.waitingApproval && <span className="sub"> · not approved yet</span>}
                      </span>
                      <span className="sub">{length}</span>
                    </li>
                  );
                })}
              </ol>
            )}
          </Card>
        );
      })}
    </div>
  );
}
