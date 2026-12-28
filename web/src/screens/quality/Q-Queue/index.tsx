import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ms } from '../../ceo/_kit/format';
import { humanize } from '../../ceo/_kit/kit';
import { CallPanel, FILTERS } from '../../team-lead/T-Quality';
import { SearchSelect } from '../../../components/fields/SearchSelect';

interface QueueRow {
  id: string;
  code: string;
  agent: { id: string; name: string; role: string } | null;
  at: string;
  direction: string | null;
  with: string | null;
  phoneLast4: string | null;
  phone?: string | null;
  durationSec: number | null;
  outcome: string | null;
  hasRecording: boolean;
  /** Every audit of this call, oldest first (several people may audit one call; each edits only his own). */
  audits: Array<{ id: string; score: number; criticalFail: boolean; by: string | null; byRole: string | null; auditLabel: string | null; at: string; byMe: boolean }>;
  auditedByMe: boolean;
}
interface Queue {
  total: number;
  page: number;
  pageSize: number;
  rows: QueueRow[];
}

/** The queue lists recorded calls only; the Recording filter does not apply. */
const QUEUE_FILTERS = FILTERS.filter((f) => f.key !== 'recording');

/**
 * Q-Queue (9 Dec 2026): recorded calls under the auditor's Manager that this person has not audited yet, newest first.
 * "Audited" badges show every audit of a call (several people may audit one call; he can read the others, not change them). The recording
 * plays only when he presses play inside the call, and each play is written to the audit log.
 */
export default function QualityQueue() {
  const to = useScreenPath();
  const now = useNow();
  const today = istDateKey(now);
  const [range, setRange] = useState({ from: `${today.slice(0, 8)}01`, to: today });
  const [filters, setFilters] = useState<Record<string, string>>({ audited: 'not_by_me' });
  const [page, setPage] = useState(1);
  const [callId, setCallId] = useState<string | null>(null);
  const query = new URLSearchParams({ from: range.from, to: range.to, page: String(page) });
  for (const [k, v] of Object.entries(filters)) if (v) query.set(k, v);
  const list = useQuery({ queryKey: ['quality', 'queue', query.toString()], queryFn: () => api.get<Queue>(`/quality/queue?${query.toString()}`) });
  const d = list.data;
  const when = (iso: string) => (istDateKey(iso) === today ? `Today ${formatTimeIST(iso)}` : `${formatDateIST(iso)} ${formatTimeIST(iso)}`);
  const columns: Column<QueueRow>[] = [
    { key: 'play', header: '▶', cell: (c) => <Button size="compact" onClick={() => setCallId(c.id)} aria-label={`Open call ${c.code}`}>▶</Button> },
    { key: 'time', header: 'Time (IST)', cell: (c) => when(c.at), sortValue: (c) => c.at },
    { key: 'agent', header: 'Person', cell: (c) => (c.agent ? (c.agent.role === 'team_lead' ? `${c.agent.name} (Team Lead)` : c.agent.name) : '—'), sortValue: (c) => c.agent?.name ?? '' },
    { key: 'dir', header: 'In/Out', cell: (c) => (c.direction === 'inbound' ? 'In' : 'Out'), hideOnPhone: true },
    { key: 'with', header: 'With', cell: (c) => c.with ?? '—', hideOnPhone: true },
    { key: 'phone', header: 'Phone', cell: (c) => c.phone ?? (c.phoneLast4 ? `••${c.phoneLast4}` : '—'), hideOnPhone: true },
    { key: 'len', header: 'Length', cell: (c) => ms(c.durationSec) },
    { key: 'outcome', header: 'Outcome', cell: (c) => (c.outcome ? humanize(c.outcome) : '—'), hideOnPhone: true },
    {
      key: 'audit',
      header: 'Audit',
      cell: (c) => (
        <span className="tq-badges">
          {c.audits.map((a) => (
            <Button key={a.id} size="compact" onClick={() => setCallId(c.id)} title={`Audited by ${a.byMe ? 'you' : (a.by ?? 'someone else')} (${a.auditLabel ?? 'audit'}) on ${formatDateIST(a.at)}`}>
              Audited · {a.auditLabel ?? humanize(a.byRole ?? 'staff')} · {formatDateIST(a.at)} · {a.criticalFail ? 'FAIL' : `${a.score} / 100`}
            </Button>
          ))}
          {!c.auditedByMe && <Button size="compact" variant="primary" onClick={() => setCallId(c.id)}>{c.audits.length > 0 ? 'Add my audit' : 'Listen and audit'}</Button>}
        </span>
      ),
    },
  ];
  return (
    <div className="lb-page">
      <TopBar showSearch={false} back={{ to: to('Q-Home'), label: 'Call quality' }} title="Calls to audit" subtitle="Recorded calls you have not audited yet, newest first." />
      <Card flush>
        <div className="tq-filters" role="group" aria-label="Filters">
          <label>
            From
            <input type="date" value={range.from} max={range.to} onChange={(e) => { if (e.target.value) { setRange({ ...range, from: e.target.value }); setPage(1); } }} aria-label="From" />
          </label>
          <label>
            To
            <input type="date" value={range.to} min={range.from} max={today} onChange={(e) => { if (e.target.value) { setRange({ ...range, to: e.target.value }); setPage(1); } }} aria-label="To" />
          </label>
          {QUEUE_FILTERS.map((f) => (
            <label key={f.key}>
              {f.label}
              <SearchSelect value={filters[f.key] ?? ''} onChange={(e) => { setFilters({ ...filters, [f.key]: e.target.value }); setPage(1); }} aria-label={f.label}>
                {/* The queue always means "not audited by me" unless another audit choice is made; there is no "All". */}
                {f.key !== 'audited' && <option value="">All</option>}
                {f.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </SearchSelect>
            </label>
          ))}
        </div>
        <DataTable columns={columns} rows={d?.rows} rowKey={(c) => c.id} caption="Calls to audit" loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} pageSize={50} emptyTitle="Nothing left to audit in these dates." />
        {d && d.total > d.pageSize && (
          <div className="tl-actions" style={{ padding: '0 18px 14px' }}>
            <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</Button>
            <span className="tl-sub">Page {page} of {Math.ceil(d.total / d.pageSize)}</span>
            <Button disabled={page * d.pageSize >= d.total} onClick={() => setPage(page + 1)}>Older</Button>
          </div>
        )}
        <div className="tl-note" style={{ padding: '0 18px 14px' }}>Recordings play only when you press ▶ inside the call. You can change only your own audits.</div>
      </Card>
      {callId && <CallPanel key={callId} base="/quality" flagGoesTo="your Manager" callId={callId} onClose={() => setCallId(null)} />}
    </div>
  );
}
