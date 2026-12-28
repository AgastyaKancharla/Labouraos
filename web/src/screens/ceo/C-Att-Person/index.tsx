import { QueueChip } from '../../shared/QueueChip';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { DataTable, type Column } from '../../../components/DataTable';
import { ErrorState } from '../../../components/ErrorState';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TEAM_COUNTS } from '../../../i18n/tileWords';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { ButtonLink } from '../../../components/Button';
import { api } from '../../../lib/api/client';
import { addDaysToKey, formatDayMonthIST, istDateKey, istStartOfDay } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { AttendanceTabs as ManagerAttendanceTabs } from '../../manager/_kit/tabs';
import { ActionButton } from '../_kit/actions';
import { hm, roleLabel, timeOrDash } from '../_kit/format';
import { AttendanceTabs } from '../_kit/tabs';
import { formatLateMinutes } from '../../../lib/format/late';
import { leaveKindWord } from '../../../attendance/leaveKind';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/** Attendance · one person — design C-Att-Person.dc.html. Any person, any dates (up to 92 days). */
interface Day {
  id: string;
  date: string;
  dayType: string;
  loginAt: string | null;
  logoutAt: string | null;
  lateMinutes: number;
  productionSeconds: number;
  breakOverSeconds: number;
  breakCount?: number;
  /** "Resume my day" presses that day (21 Nov). */
  resumeCount?: number;
  extraBreaks?: number;
  idleSeconds: number;
  /** Start of day (22 Nov): unproductive. */
  startOfDaySeconds?: number;
  shortfallSeconds: number;
  makeUpSeconds: number;
  hoursLostSeconds: number;
  leaveKind: string | null;
  change: { byStaffId: string | null; at: string; reason: string | null } | null;
}
interface Report {
  staff: { id: string; code: string; name: string; role: string };
  from: string;
  to: string;
  lateLogins: { count: number; days: { date: string; minutes: number }[] };
  days: Day[];
  totals: { productionSeconds: number; hoursLostSeconds: number; lateLogins: number; absentDays: number; shortfallSeconds: number; makeUpSeconds: number };
}
interface Balance {
  casual: { left: number };
  emergency: { left: number };
}
interface TeamLite {
  rows: { id: string; name: string; role: string; state: string; workQueue?: string | null }[];
}

const FULL_DAY_SECONDS = 8 * 3600;
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function dayLabel(key: string) {
  const d = istStartOfDay(key);
  return `${WEEKDAY[new Date(`${key}T00:00:00Z`).getUTCDay()]} ${formatDayMonthIST(d).split(' ')[0]}`;
}

function countsAs(d: Day): string {
  if (d.change) return `Changed to ${d.dayType === 'half' ? 'half' : 'full'} day${d.change.reason ? ` · ${d.change.reason}` : ''}`;
  if (d.dayType === 'absent') return 'Absent · no leave';
  if (d.dayType === 'leave') return `${leaveKindWord(d.leaveKind)} leave`;
  if (d.dayType === 'half') return 'Half day';
  if (d.dayType === 'full') return d.shortfallSeconds > d.makeUpSeconds ? 'Short · make-up owed' : d.lateMinutes ? 'Full day (tolerance)' : 'Full day';
  return d.dayType.replace(/_/g, ' ');
}

export default function AttendancePerson() {
  const to = useScreenPath();
  const navigate = useNavigate();
  const { staffId = '' } = useParams();
  const today = istDateKey(useNow());
  const [from, setFrom] = useState(`${today.slice(0, 8)}01`);
  const [toDate, setTo] = useState(today);
  const report = useQuery({ queryKey: ['attendance', 'report', staffId, from, toDate], queryFn: () => api.get<Report>('/attendance/report', { query: { staffId, from, to: toDate } }), enabled: Boolean(staffId) });
  const balance = useQuery({ queryKey: ['attendance', 'balance', staffId], queryFn: () => api.get<Balance>('/attendance/leave/balance', { query: { staffId } }), enabled: Boolean(staffId) });
  // Also the Manager's "One person's report" (MG-Attendance): people in their own teams only.
  const isManager = usePortal().key === 'manager';
  const team = useQuery({ queryKey: [isManager ? 'manager' : 'ceo', isManager ? 'staff' : 'team'], queryFn: () => api.get<TeamLite>(isManager ? '/manager/staff' : '/ceo/team') });
  const r = report.data;
  const worked = r ? r.days.filter((d) => d.loginAt).length : 0;
  const lateMinutes = r ? r.lateLogins.days.reduce((s, x) => s + x.minutes, 0) : 0;
  const people = (team.data?.rows ?? []).filter((p) => p.role !== 'ceo' && p.state !== 'deactivated');

  const columns: Column<Day>[] = [
    { key: 'day', header: 'Day', cell: (d) => dayLabel(d.date), sortValue: (d) => d.date, csv: (d) => d.date },
    {
      key: 'login',
      header: 'Login',
      cell: (d) => (
        <span>
          {timeOrDash(d.loginAt)}
          {d.resumeCount ? <span className="ceo-cell-sub"> · resumed {d.resumeCount === 1 ? 'once' : `${d.resumeCount} times`}</span> : null}
        </span>
      ),
      csv: (d) => d.loginAt,
    },
    { key: 'late', header: 'Late login', cell: (d) => (d.lateMinutes ? formatLateMinutes(d.lateMinutes) : '—'), csv: (d) => d.lateMinutes },
    { key: 'prod', header: 'Hours worked', cell: (d) => (d.loginAt ? hm(d.productionSeconds) : '—'), sortValue: (d) => d.productionSeconds, csv: (d) => hm(d.productionSeconds) },
    {
      key: 'breakCount',
      header: 'Breaks',
      cell: (d) => (d.loginAt ? (d.extraBreaks ? <StatusPill tone="warn">{`${d.breakCount ?? 0} · ${d.extraBreaks} extra`}</StatusPill> : String(d.breakCount ?? 0)) : '—'),
      sortValue: (d) => d.breakCount ?? 0,
      csv: (d) => d.breakCount ?? 0,
      hideOnPhone: true,
    },
    { key: 'breaks', header: 'Breaks over', cell: (d) => hm(d.breakOverSeconds), csv: (d) => hm(d.breakOverSeconds), hideOnPhone: true },
    { key: 'startOfDay', header: 'Getting ready', cell: (d) => (d.loginAt ? hm(d.startOfDaySeconds ?? 0) : '—'), csv: (d) => hm(d.startOfDaySeconds ?? 0), hideOnPhone: true },
    { key: 'lost', header: 'Hours short', cell: (d) => (d.hoursLostSeconds ? hm(d.hoursLostSeconds) : '—'), csv: (d) => hm(d.hoursLostSeconds) },
    { key: 'counts', header: 'Day counted as', cell: (d) => <StatusPill tone={d.dayType === 'absent' ? 'danger' : d.change ? 'info' : /short|half/i.test(countsAs(d)) ? 'warn' : 'good'}>{countsAs(d)}</StatusPill>, filter: 'select', filterValue: (d) => countsAs(d).split(' · ')[0], csv: (d) => countsAs(d) },
    {
      key: 'change',
      header: '',
      cell: (d) =>
        ['full', 'half', 'absent'].includes(d.dayType) ? (
          <ActionButton
            label="Change full or half day"
            title={`Change ${dayLabel(d.date)}`}
            description="When something went wrong (system down, a call that ran over). The change and the reason are kept in the day's history."
            choice={{ label: 'Day counted as', options: [{ value: 'full', label: 'Full day' }, { value: 'half', label: 'Half day' }], initial: d.dayType === 'full' ? 'half' : 'full' }}
            reason
            run={({ choice, reason }) => api.post(`/attendance/days/${d.id}/day-type`, { dayType: choice, reason })}
            success="Day changed"
          />
        ) : null,
    },
  ];

  return (
    <div className="lb-page">
      <TopBar
        back={{ to: to(isManager ? 'MG-Attendance' : 'C-Team-Attendance'), label: 'Attendance' }}
        title={`Attendance · ${r?.staff.name ?? '…'}`}
        subtitle="Every late login, hours worked day by day and hours short, for any person and dates."
        actions={<span style={{ display: 'flex', gap: 8 }}>{(r?.staff.role === 'call_agent' || r?.staff.role === 'field_agent') && <ButtonLink to={to('Agent-Day-One', { staffId })}>Agent day</ButtonLink>}<ButtonLink to={to('Staff-Timeline', { staffId })}>Day timeline</ButtonLink></span>}
      />
      {isManager ? <ManagerAttendanceTabs /> : <AttendanceTabs personId={staffId} />}
      <div className="panel ceo-filters">
        <span className="ceo-grow" style={{ alignSelf: 'center' }}>
          Showing <strong>{r?.staff.name ?? '…'}</strong>
          {r ? ` · ${roleLabel(r.staff.role).toLowerCase()}` : ''}{' '}
          <QueueChip queue={team.data?.rows.find((p) => p.id === staffId)?.workQueue} />
        </span>
        <label className="field">
          From
          <input type="date" value={from} max={toDate} onChange={(e) => e.target.value && setFrom(e.target.value)} />
        </label>
        <label className="field">
          to
          <input type="date" value={toDate} min={from} max={addDaysToKey(from, 91)} onChange={(e) => e.target.value && setTo(e.target.value)} />
        </label>
        <label className="field">
          Pick another person →
          <SearchSelect aria-label="Pick another person" value={staffId} onChange={(e) => navigate(to('C-Att-Person', { staffId: e.target.value }))}>
            {!people.some((p) => p.id === staffId) && <option value={staffId}>{r?.staff.name ?? '…'}</option>}
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {roleLabel(p.role)}
              </option>
            ))}
          </SearchSelect>
        </label>
      </div>
      {report.error ? (
        <ErrorState error={report.error} onRetry={() => void report.refetch()} />
      ) : (
        <>
          <StatGrid>
            <StatTile label="Late logins" value={r ? `${r.lateLogins.count} days · ${formatLateMinutes(lateMinutes)}` : '—'} tone="gold" loading={report.isPending} counts={TEAM_COUNTS.personLate} />
            <StatTile label={`Hours worked of ${worked * 8}h`} value={r ? hm(r.totals.productionSeconds) : '—'} tone="royal" loading={report.isPending} detail={r && worked ? `${Math.round((r.totals.productionSeconds * 100) / (worked * FULL_DAY_SECONDS))}%` : undefined} counts={TEAM_COUNTS.personWorked} />
            <StatTile label="Hours short" value={r ? hm(r.totals.hoursLostSeconds) : '—'} tone="orange" loading={report.isPending} counts={TEAM_COUNTS.personShort} />
            <StatTile label="Leave balance" value={balance.data ? `${balance.data.casual.left + balance.data.emergency.left} days` : '—'} tone="good" loading={balance.isPending} detail={balance.data ? `${balance.data.casual.left} casual · ${balance.data.emergency.left} emergency` : undefined} counts={TEAM_COUNTS.leaveBalance} />
          </StatGrid>
          <div className="panel" style={{ padding: '6px 18px 14px' }}>
            <DataTable columns={columns} rows={r?.days} rowKey={(d) => d.id} caption="Days" loading={report.isPending} download={`attendance-${r?.staff.code ?? staffId}-${from}-${toDate}`} emptyTitle="No attendance days in these dates." />
          </div>
        </>
      )}
    </div>
  );
}
