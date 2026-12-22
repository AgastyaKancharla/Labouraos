import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { DataTable, type Column } from '../../../components/DataTable';
import { TopBar } from '../../../components/TopBar';
import { formatTimeIST } from '../../../lib/format/date';
import { formatLateMinutes } from '../../../lib/format/late';
import { useScreenPath } from '../../../portals/PortalContext';
import { liveLabel, roleLabel } from '../../ceo/_kit/format';
import { agentListQuery, type AgentRow } from './agentDay';

/**
 * Agent day: the list (owner, 21 Dec 2026: "one page where I pick an agent and a date and see everything he did").
 * The CEO sees every call and field agent, a Manager their tree, a Team Lead their own team. Click an agent to open his day.
 */
export default function AgentDayList() {
  const to = useScreenPath();
  const navigate = useNavigate();
  const list = useQuery({ ...agentListQuery, refetchInterval: 15000 });
  const columns: Column<AgentRow>[] = [
    { key: 'staff', header: 'Agent', cell: (r) => <div><div style={{ fontWeight: 600 }}>{r.staff.name}</div><div className="ceo-cell-sub">{r.staff.code}</div></div>, filter: 'text', filterValue: (r) => `${r.staff.name} ${r.staff.code}`, sortValue: (r) => r.staff.name },
    { key: 'role', header: 'Role', cell: (r) => roleLabel(r.staff.role), filter: 'select', filterValue: (r) => roleLabel(r.staff.role) },
    {
      key: 'now',
      header: 'Right now',
      cell: (r) => (
        <div>
          <StatusPill tone={r.overBreak ? 'danger' : liveLabel(r.status).tone}>{liveLabel(r.status).label}{r.overBreak ? ' · over break time' : ''}</StatusPill>
          {r.atBusiness && <div className="ceo-cell-sub">at {r.atBusiness}</div>}
        </div>
      ),
      filter: 'select',
      filterValue: (r) => liveLabel(r.status).label,
    },
    { key: 'login', header: 'Login today', cell: (r) => (r.loginAt ? <span>{formatTimeIST(r.loginAt)}{r.lateMinutes > 0 ? <span className="ceo-cell-sub"> · {formatLateMinutes(r.lateMinutes)} late</span> : null}</span> : '—'), hideOnPhone: true },
  ];
  return (
    <div className="lb-page">
      <TopBar title="Agent day" subtitle="Pick an agent, then Today, Yesterday or any date: login, breaks, calls, chats, registrations and field work in one page. Counts only." />
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <DataTable
          columns={columns}
          rows={list.data?.people}
          rowKey={(r) => r.staff.id}
          caption="Agents"
          loading={list.isPending}
          error={list.error}
          onRetry={() => void list.refetch()}
          emptyTitle="No agents to show."
          onRowClick={(r) => navigate(to('Agent-Day-One', { staffId: r.staff.id }))}
        />
        <div className="ceo-note">Click an agent to open his day. Status updates every few seconds.</div>
      </div>
    </div>
  );
}
