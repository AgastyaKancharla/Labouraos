import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ms } from '../../ceo/_kit/format';
import { CallPanel } from '../../team-lead/T-Quality';

interface HistoryRow {
  auditId: string;
  callId: string;
  callCode: string | null;
  direction: string | null;
  durationSec: number | null;
  agent: { id: string; name: string; role: string } | null;
  at: string;
  score: number;
  criticalFail: boolean;
  changed: boolean;
}
interface History {
  month: string;
  page: number;
  pageSize: number;
  total: number;
  summary: { audits: number; avgScore: number | null; criticalFails: number };
  rows: HistoryRow[];
}

/**
 * Q-History (9 Dec 2026): the audits this person wrote, one IST month at a time. Opening one shows the call and his
 * scores; he can change his own (with a reason, which is logged). Other people's audits are not listed here.
 */
export default function QualityHistory() {
  const to = useScreenPath();
  const now = useNow();
  const thisMonth = istDateKey(now).slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [page, setPage] = useState(1);
  const [callId, setCallId] = useState<string | null>(null);
  const list = useQuery({ queryKey: ['quality', 'history', month, page], queryFn: () => api.get<History>(`/quality/history?month=${month}&page=${page}`) });
  const d = list.data;
  const columns: Column<HistoryRow>[] = [
    { key: 'at', header: 'Audited (IST)', cell: (r) => `${formatDateIST(r.at)} ${formatTimeIST(r.at)}`, sortValue: (r) => r.at },
    { key: 'person', header: 'Person', cell: (r) => (r.agent ? (r.agent.role === 'team_lead' ? `${r.agent.name} (Team Lead)` : r.agent.name) : '—'), sortValue: (r) => r.agent?.name ?? '' },
    { key: 'call', header: 'Call', cell: (r) => r.callCode ?? '—', hideOnPhone: true },
    { key: 'len', header: 'Length', cell: (r) => ms(r.durationSec), hideOnPhone: true },
    { key: 'score', header: 'Score', cell: (r) => (r.criticalFail ? <StatusPill tone="danger">Critical fail</StatusPill> : `${r.score} / 100`), sortValue: (r) => r.score, align: 'right' },
    { key: 'changed', header: '', cell: (r) => (r.changed ? <span className="tl-sub">Changed</span> : null), hideOnPhone: true },
    { key: 'open', header: '', cell: (r) => <Button size="compact" onClick={() => setCallId(r.callId)}>Open</Button> },
  ];
  return (
    <div className="lb-page">
      <TopBar showSearch={false} back={{ to: to('Q-Home'), label: 'Call quality' }} title="My audits" subtitle="The audits you wrote, one month at a time." />
      <Card flush>
        <div className="tq-filters">
          <label>
            Month
            <input type="month" value={month} max={thisMonth} onChange={(e) => { if (e.target.value) { setMonth(e.target.value); setPage(1); } }} aria-label="Month" />
          </label>
        </div>
      </Card>
      <StatGrid>
        <StatTile label="Audits" value={d ? d.summary.audits : '—'} tone="royal" loading={list.isPending} />
        <StatTile label="Average score" value={d?.summary.avgScore == null ? '—' : `${d.summary.avgScore} / 100`} tone="good" loading={list.isPending} />
        <StatTile label="Critical fails" value={d?.summary.criticalFails ?? '—'} tone="red" loading={list.isPending} />
      </StatGrid>
      <Card flush>
        <DataTable columns={columns} rows={d?.rows} rowKey={(r) => r.auditId} caption="My audits" loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} pageSize={50} emptyTitle="You have not audited any call in this month." />
        {d && d.total > d.pageSize && (
          <div className="tl-actions" style={{ padding: '0 18px 14px' }}>
            <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</Button>
            <span className="tl-sub">Page {page} of {Math.ceil(d.total / d.pageSize)}</span>
            <Button disabled={page * d.pageSize >= d.total} onClick={() => setPage(page + 1)}>Older</Button>
          </div>
        )}
      </Card>
      {callId && <CallPanel key={callId} base="/quality" flagGoesTo="your Manager" callId={callId} onClose={() => setCallId(null)} />}
    </div>
  );
}
