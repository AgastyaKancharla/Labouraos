import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { PeriodPicker } from '../../../components/PeriodPicker';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { customPeriod, mondayOf, periodRangeLabel, type Period } from '../../../lib/period';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { useAuth } from '../../../auth/AuthProvider';
import { api } from '../../../lib/api/client';
import { formatDateIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { roleLabel } from '../../ceo/_kit/format';
import { firstName, useTeam, useWaiting, type RequestView } from '../_kit/api';
import { averageAnswerHours, RequestTabs } from '../_kit/requests';
import { decidedStatusLabel, decidedStatusTone } from '../../../attendance/requestStatus';

/**
 * Decided this week — design T-Decided.dc.html. 5 Dec (M-6): any range up to a
 * year (GET /requests/decided?since&until), starting on this week's Monday;
 * "Your average answer time" uses the same range.
 */
export default function TeamLeadDecided() {
  const to = useScreenPath();
  const navigate = useNavigate();
  const now = useNow();
  const { session } = useAuth();
  const team = useTeam();
  const waiting = useWaiting();
  const [period, setPeriod] = useState<Period>(() => customPeriod(mondayOf(now), istDateKey(now)));
  const decided = useQuery({
    queryKey: ['requests', 'decided', period.from, period.to],
    queryFn: () => api.get<RequestView[]>('/requests/decided', { query: { since: period.from, until: period.to } }),
  });
  const avgHours = averageAnswerHours(decided.data ?? [], session?.staff.id);
  const range = periodRangeLabel(period);
  const manager = team.data?.manager;
  const byText = (r: RequestView) => {
    const by = r.overturned?.by ?? r.decided?.by;
    if (!by) return '—';
    if (by.id === session?.staff.id) return 'You';
    return `${firstName(by.name)} (${roleLabel(by.role)})`;
  };
  const when = (r: RequestView) => {
    const at = r.overturned?.at ?? r.decided?.at ?? r.createdAt;
    return istDateKey(at) === istDateKey(now) ? `Today ${formatTimeIST(at)}` : formatDateIST(at);
  };
  const columns: Column<RequestView>[] = [
    { key: 'when', header: 'When', cell: when, sortValue: (r) => r.decided?.at ?? '', csv: when },
    { key: 'by', header: 'Decided by', cell: byText, filter: 'select', filterValue: byText, csv: byText },
    {
      key: 'about',
      header: 'About',
      cell: (r) =>
        r.about && r.about.type !== 'staff' ? (
          <div className="tl-strong">
            {r.about.code} · {r.about.name}
          </div>
        ) : (
          <div>
            <div className="tl-strong">{r.person?.name ?? '—'}</div>
            <div className="tl-sub">{roleLabel(r.person?.role)}</div>
          </div>
        ),
    },
    { key: 'request', header: 'Request', cell: (r) => `${r.title} · ${r.summary}`, filter: 'select', filterValue: (r) => r.title },
    {
      key: 'decision',
      header: 'Decision',
      cell: (r) => (
        <StatusPill tone={decidedStatusTone(r.status)}>
          {decidedStatusLabel(r.status)}
          {r.overturned ? ' · overturned' : ''}
        </StatusPill>
      ),
    },
    { key: 'reason', header: 'Reason', cell: (r) => { const reason = r.overturned?.reason ?? r.decided?.reason; return reason && reason !== 'Approved' ? `"${reason}"` : '—'; } },
  ];
  return (
    <div className="lb-page">
      <TopBar icon="requests" iconTone="navy" showSearch={false} back={{ to: to('T-Requests'), label: 'Requests' }} title="Decided" subtitle="Every request from your team that was decided, and by whom. Pick any dates up to a year." />
      <RequestTabs waiting={waiting.data?.length} />
      <PeriodPicker value={period} onChange={setPeriod} />
      <StatGrid>
        <StatTile label={`Decided · ${range}`} value={decided.data ? decided.data.length : '—'} tone="navy" loading={decided.isPending} />
        <StatTile label={`Your average answer time · ${range}`} value={avgHours === null ? '—' : `${avgHours} h`} tone="royal" loading={decided.isPending} />
      </StatGrid>
      <Card flush>
        <DataTable columns={columns} rows={decided.data} rowKey={(r) => r.ref} onRowClick={(r) => navigate(to('T-Req-Sneha', { id: r.ref }))} caption={`Decided · ${range}`} loading={decided.isPending} error={decided.error} onRetry={() => void decided.refetch()} emptyTitle="Nothing was decided on these dates." />
        <div className="tl-note" style={{ padding: '0 18px 14px' }}>
          {manager ? firstName(manager.name) : 'The Manager'} can overturn your decisions with a reason · you'll see it here
        </div>
      </Card>
    </div>
  );
}
