import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TEAM_COUNTS } from '../../../i18n/tileWords';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { formatTimeIST } from '../../../lib/format/date';
import { BREAK_STATUSES as BREAKS, BUSY_STATUSES as BUSY, liveBoardQuery, rightNow, type LiveRow } from '../_kit/liveBoard';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { hm, liveLabel, roleLabel } from '../_kit/format';
import { AttendanceTabs } from '../_kit/tabs';
import { formatLateMinutes } from '../../../lib/format/late';
import { QueueChip, queueText } from '../../shared/QueueChip';
import { LogOutPersonButton } from '../../../attendance/LogOutPersonButton';

/** Attendance · live board — design C-Att-Live.dc.html. Refreshes every few seconds. */
export { rightNow, type LiveBoard, type LiveRow } from '../_kit/liveBoard';

export default function AttendanceLive() {
  const to = useScreenPath();
  const navigate = useNavigate();
  const now = useNow();
  const board = useQuery({ ...liveBoardQuery, refetchInterval: 5000 });
  const people = board.data?.people;
  const count = (pred: (r: LiveRow) => boolean) => (people ? people.filter(pred).length : '—');

  const columns: Column<LiveRow>[] = [
    { key: 'staff', header: 'Staff', cell: (r) => <div><div style={{ fontWeight: 600 }}>{r.staff.name}</div><div className="ceo-cell-sub">{r.staff.code}</div></div>, filter: 'text', filterValue: (r) => `${r.staff.name} ${r.staff.code}`, sortValue: (r) => r.staff.name, csv: (r) => r.staff.name },
    { key: 'queue', header: 'Queue', cell: (r) => <QueueChip queue={r.staff.workQueue} label={false} />, filter: 'select', filterValue: (r) => queueText(r.staff.workQueue), sortValue: (r) => queueText(r.staff.workQueue), csv: (r) => queueText(r.staff.workQueue) },
    { key: 'role', header: 'Role', cell: (r) => roleLabel(r.staff.role), filter: 'select', filterValue: (r) => roleLabel(r.staff.role), csv: (r) => roleLabel(r.staff.role) },
    {
      key: 'now',
      header: 'Right now',
      cell: (r) => (
        <div>
          <StatusPill tone={r.overBreak ? 'danger' : liveLabel(r.status).tone}>{rightNow(r, now)}</StatusPill>
          {r.atBusiness && <div className="ceo-cell-sub">at {r.atBusiness.name}</div>}
        </div>
      ),
      filter: 'select',
      filterValue: (r) => liveLabel(r.status).label,
      csv: (r) => `${rightNow(r, now)}${r.atBusiness ? ` · at ${r.atBusiness.name}` : ''}`,
    },
    { key: 'login', header: 'Login', cell: (r) => (r.loginAt ? <span>{formatTimeIST(r.loginAt)}{r.lateMinutes > 0 ? <span className="ceo-cell-sub"> · {formatLateMinutes(r.lateMinutes)} late</span> : null}</span> : '—'), csv: (r) => r.loginAt, hideOnPhone: true },
    { key: 'prod', header: 'Hours worked today', cell: (r) => hm(r.productionSeconds), sortValue: (r) => r.productionSeconds, csv: (r) => hm(r.productionSeconds), hideOnPhone: true },
    { key: 'breaks', header: 'Breaks', cell: (r) => `${hm(r.breakSeconds)}${r.breakOverSeconds ? ` (${hm(r.breakOverSeconds)} over)` : ''}`, csv: (r) => hm(r.breakSeconds), hideOnPhone: true },
    { key: 'logout', header: '', cell: (r) => <LogOutPersonButton staffId={r.staff.id} name={r.staff.name} status={r.status} />, csv: () => '' },
  ];

  return (
    <div className="lb-page">
      <TopBar back={{ to: to('C-Team-Attendance'), label: 'Attendance' }} title="Attendance · live board" subtitle="Who is working right now, across every team." />
      <AttendanceTabs />
      <StatGrid>
        <StatTile label="Active" value={count((r) => r.status === 'available')} tone="good" loading={board.isPending} counts={TEAM_COUNTS.active} />
        <StatTile label="Getting ready" value={count((r) => r.status === 'start_of_day')} tone="violet" loading={board.isPending} counts={TEAM_COUNTS.gettingReady} />
        <StatTile label="On calls / visits" value={count((r) => BUSY.includes(r.status))} tone="royal" loading={board.isPending} counts={TEAM_COUNTS.onCalls} />
        <StatTile label="On break" value={count((r) => BREAKS.includes(r.status) && !r.overBreak)} tone="cyan" loading={board.isPending} counts={TEAM_COUNTS.onBreak} />
        <StatTile label="Over break time" value={count((r) => r.overBreak)} tone="orange" loading={board.isPending} counts={TEAM_COUNTS.overBreak} />
        <StatTile label="Idle" value={count((r) => r.status === 'idle')} tone="gold" loading={board.isPending} counts={TEAM_COUNTS.idle} />
        <StatTile label="Not logged in" value={count((r) => r.status === 'not_logged_in')} tone="red" loading={board.isPending} counts={TEAM_COUNTS.notIn} />
      </StatGrid>
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <DataTable columns={columns} rows={people} rowKey={(r) => r.staff.id} caption="Live board" loading={board.isPending} error={board.error} onRetry={() => void board.refetch()} download="attendance-live" emptyTitle="Nobody marks attendance yet." onRowClick={(r) => navigate(to('C-Att-Person', { staffId: r.staff.id }))} />
        <div className="ceo-note">Updates every few seconds · calls go only to people who are Active · Getting ready (not yet taking calls) does not count as hours worked</div>
      </div>
    </div>
  );
}
