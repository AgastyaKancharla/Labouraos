import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { StatusPill } from '../components/Badge';
import { Button } from '../components/Button';
import { Card } from '../components/Card';
import { DataTable, type Column } from '../components/DataTable';
import { SelectField, TextField } from '../components/fields';
import { StatGrid, StatTile } from '../components/StatTile';
import { TopBar } from '../components/TopBar';
import { api } from '../lib/api/client';
import { formatDateTimeIST } from '../lib/format/date';
import { monthName } from '../screens/ceo/_kit/month';
import { FormAction } from '../screens/finance/_kit/kit';
import { LogComplaint } from './LogComplaint';

export interface ComplaintRow {
  id: string;
  code: string;
  complainantKind: string;
  complainantCode: string | null;
  category: string;
  categoryLabel: string;
  channel: string;
  summary: string;
  routedTo: string;
  ownerName: string | null;
  status: string;
  statusLabel: string;
  createdAt: string;
  ackDueAt: string;
  acknowledgedAt: string | null;
  dueAt: string;
  overdue: boolean;
  ackOverdue: boolean;
  escalationLevel: 0 | 1 | 2;
  reopenCount: number;
  outcome: string | null;
  resolvedAt: string | null;
  canAct: boolean;
  canReopen: boolean;
  mine: boolean;
}
interface ComplaintDetail extends ComplaintRow {
  loggedBy: string | null;
  closedBy: string | null;
  events: { id: string; kind: string; by: string | null; note: string | null; at: string }[];
}
interface Summary {
  open: number;
  overdue: number;
  toAcknowledge: number;
  escalated: number;
}
interface Report {
  month: string;
  came: number;
  resolved: number;
  averageDaysToResolve: number | null;
  reopened: number;
  overdueNow: number;
  openNow: number;
  byCategory: { category: string; label: string; count: number }[];
}

const WITH: Record<string, string> = { team_lead: 'Team Lead', finance: 'Finance', ceo: 'CEO', hr: 'HR' };
const WHO: Record<string, string> = { job_seeker: 'Job seeker', business: 'Business', partner: 'Partner', staff: 'Staff', other: 'Other' };
const EVENT: Record<string, string> = {
  logged: 'Logged',
  acknowledged: 'Acknowledged',
  note: 'Note',
  status: 'Status changed',
  resolved: 'Resolved',
  closed: 'Closed',
  reopened: 'Reopened: not solved',
  rerouted: 'Sent to someone else',
};

function tone(row: ComplaintRow): 'good' | 'warn' | 'crit' | 'info' | 'muted' {
  if (row.status === 'resolved' || row.status === 'closed') return 'good';
  if (row.overdue) return 'crit';
  if (row.status === 'waiting_for_customer') return 'info';
  return row.status === 'new' || row.status === 'reopened' ? 'warn' : 'info';
}

/**
 * Complaints (10 Dec 2026): the list of what is with this person (Team Lead, Manager, Finance, HR, CEO), one
 * complaint's steps with the buttons it allows, and "Log a complaint". The server decides who sees and who acts;
 * a button shows only when the server says `canAct`. The CEO also sees the month's report.
 */
export function ComplaintsBoard({ eyebrow, subtitle, showReport = false }: { eyebrow: string; subtitle: string; showReport?: boolean }) {
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState('open');
  const [q, setQ] = useState('');
  const selected = params.get('id');
  const list = useQuery({ queryKey: ['complaints', { status, q }], queryFn: () => api.get<{ rows: ComplaintRow[] }>('/complaints', { query: { status: status === 'all' ? undefined : status, q: q.trim() || undefined } }) });
  const summary = useQuery({ queryKey: ['complaints', 'summary'], queryFn: () => api.get<Summary>('/complaints/summary') });
  const report = useQuery({ queryKey: ['complaints', 'report'], queryFn: () => api.get<Report>('/complaints/report'), enabled: showReport });
  const columns: Column<ComplaintRow>[] = [
    {
      key: 'code',
      header: 'Complaint',
      sortValue: (r) => r.code,
      cell: (r) => (
        <Button size="compact" onClick={() => setParams({ id: r.id })}>
          {r.code}
        </Button>
      ),
      csv: (r) => r.code,
    },
    { key: 'about', header: 'About', cell: (r) => r.categoryLabel, sortValue: (r) => r.categoryLabel, csv: (r) => r.categoryLabel },
    { key: 'who', header: 'From', cell: (r) => `${WHO[r.complainantKind] ?? r.complainantKind}${r.complainantCode ? ` · ${r.complainantCode}` : ''}`, hideOnPhone: true, csv: (r) => `${r.complainantKind} ${r.complainantCode ?? ''}` },
    { key: 'with', header: 'With', cell: (r) => r.ownerName ?? WITH[r.routedTo] ?? r.routedTo, hideOnPhone: true, csv: (r) => r.ownerName ?? r.routedTo },
    {
      key: 'status',
      header: 'Status',
      sortValue: (r) => r.statusLabel,
      cell: (r) => (
        <>
          <StatusPill tone={tone(r)}>{r.statusLabel}</StatusPill>
          {r.escalationLevel > 0 && <StatusPill tone="danger">{r.escalationLevel === 2 ? 'CEO knows' : 'Manager knows'}</StatusPill>}
        </>
      ),
      csv: (r) => r.statusLabel,
    },
    {
      key: 'due',
      header: 'Resolve by',
      sortValue: (r) => r.dueAt,
      cell: (r) => (
        <>
          {formatDateTimeIST(r.dueAt)} {r.overdue && <StatusPill tone="crit">Overdue</StatusPill>}
        </>
      ),
      csv: (r) => r.dueAt,
    },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow={eyebrow} title="Complaints" subtitle={subtitle} showSearch={false} actions={<LogComplaint />} />
      <StatGrid>
        <StatTile label="Open" value={summary.data?.open ?? '—'} />
        <StatTile label="To acknowledge" value={summary.data?.toAcknowledge ?? '—'} />
        <StatTile label="Overdue" value={summary.data?.overdue ?? '—'} />
        <StatTile label="Escalated" value={summary.data?.escalated ?? '—'} />
      </StatGrid>
      {showReport && report.data && <ReportCard report={report.data} />}
      {selected && <ComplaintCard id={selected} onClose={() => setParams({})} />}
      <Card>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          <SelectField
            label="Show"
            value={status}
            onChange={setStatus}
            options={[
              { value: 'open', label: 'Open' },
              { value: 'resolved', label: 'Resolved' },
              { value: 'closed', label: 'Closed' },
              { value: 'all', label: 'All' },
            ]}
          />
          <TextField label="Complaint or customer code" value={q} onChange={setQ} />
        </div>
      </Card>
      <DataTable
        caption="Complaints"
        columns={columns}
        rows={list.data?.rows}
        rowKey={(r) => r.id}
        loading={list.isPending}
        error={list.isError ? list.error : undefined}
        onRetry={() => void list.refetch()}
        emptyTitle="No complaints here"
        emptyBody={status === 'open' ? 'Nothing is waiting. A new complaint shows up here and in your bell.' : 'Change the filter above.'}
        pageSize={25}
      />
    </div>
  );
}

function ReportCard({ report }: { report: Report }) {
  return (
    <Card title={`Complaints in ${monthName(report.month)}`}>
      <p>
        {report.came} came in · {report.resolved} resolved · {report.averageDaysToResolve === null ? 'no average yet' : `${report.averageDaysToResolve} days on average to resolve`} · {report.reopened} reopened · {report.openNow} open now, {report.overdueNow} overdue
      </p>
      {report.byCategory.length > 0 && (
        <ul>
          {report.byCategory.map((c) => (
            <li key={c.category}>
              {c.label}: {c.count}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function ComplaintCard({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useQuery({ queryKey: ['complaints', 'one', id], queryFn: () => api.get<ComplaintDetail>(`/complaints/${id}`) });
  const c = detail.data;
  if (detail.isError) return <Card title="Complaint">This complaint is not with you.</Card>;
  if (!c) return <Card title="Complaint">Loading…</Card>;
  const open = ['new', 'in_progress', 'waiting_for_customer', 'reopened'].includes(c.status);
  const post = (path: string, body: Record<string, unknown> = {}) => api.post(`/complaints/${c.id}/${path}`, body);
  return (
    <Card
      title={`${c.code} · ${c.categoryLabel}`}
      aside={
        <Button size="compact" onClick={onClose}>
          Close this view
        </Button>
      }
    >
      <p>
        <StatusPill tone={tone(c)}>{c.statusLabel}</StatusPill> {WHO[c.complainantKind] ?? c.complainantKind}
        {c.complainantCode ? ` · ${c.complainantCode}` : ''} · came by {c.channel} · with {c.ownerName ?? WITH[c.routedTo]} · logged by {c.loggedBy ?? '—'}
      </p>
      <p>{c.summary}</p>
      <p>
        Acknowledge by {formatDateTimeIST(c.ackDueAt)}
        {c.acknowledgedAt ? ` (done ${formatDateTimeIST(c.acknowledgedAt)})` : c.ackOverdue ? ' (late)' : ''} · Resolve by {formatDateTimeIST(c.dueAt)}
        {c.overdue ? ' (overdue)' : ''}
      </p>
      {c.outcome && <p>Outcome: {c.outcome}</p>}
      {c.canAct && (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
          {open && !c.acknowledgedAt && (
            <FormAction label="Acknowledge" variant="primary" size="compact" title={`Acknowledge ${c.code}`} confirmLabel="Acknowledge" run={() => post('acknowledge')} success="Acknowledged" />
          )}
          {open && (
            <FormAction label="Add a note" size="compact" title="Add a note" confirmLabel="Save the note" fields={[{ name: 'note', kind: 'text', label: 'What was done or said', required: true }]} run={(v) => post('note', { note: v.note })} success="Note added" />
          )}
          {open && (
            <FormAction
              label={c.status === 'waiting_for_customer' ? 'Back to in progress' : 'Waiting for the customer'}
              size="compact"
              title={c.status === 'waiting_for_customer' ? 'Back to in progress' : 'Waiting for the customer'}
              fields={[{ name: 'note', kind: 'text', label: 'Note (optional)' }]}
              run={(v) => post('status', { status: c.status === 'waiting_for_customer' ? 'in_progress' : 'waiting_for_customer', note: v.note || undefined })}
              success="Status changed"
            />
          )}
          {open && (
            <FormAction label="Resolve" variant="primary" size="compact" title={`Resolve ${c.code}`} description="Write what was done. Tell the customer on WhatsApp or by call: if they say it is not solved, reopen it within 7 days." confirmLabel="Mark resolved" fields={[{ name: 'outcome', kind: 'text', label: 'What was done (at least 10 characters)', required: true }]} run={(v) => post('resolve', { outcome: v.outcome })} success="Resolved" />
          )}
          {c.status === 'resolved' && <FormAction label="Close" size="compact" title={`Close ${c.code}`} description="The customer has been told." confirmLabel="Close it" run={() => post('close')} success="Closed" />}
          {open && (
            <FormAction
              label="Send to…"
              size="compact"
              title="Send to someone else"
              confirmLabel="Send"
              fields={[
                { name: 'to', kind: 'select', label: 'Send to', options: Object.entries(WITH).filter(([k]) => k !== c.routedTo).map(([value, label]) => ({ value, label })) },
                { name: 'note', kind: 'text', label: 'Why', required: true },
              ]}
              run={(v) => post('reroute', { to: v.to, note: v.note })}
              success="Sent"
            />
          )}
        </div>
      )}
      {c.canReopen && (
        <FormAction label="Reopen: not solved" size="compact" title={`Reopen ${c.code}`} confirmLabel="Reopen" fields={[{ name: 'note', kind: 'text', label: 'What is still not solved', required: true }]} run={(v) => post('reopen', { note: v.note })} success="Reopened" />
      )}
      <ol>
        {c.events.map((e) => (
          <li key={e.id}>
            {formatDateTimeIST(e.at)} · {EVENT[e.kind] ?? e.kind}
            {e.by ? ` · ${e.by}` : ''}
            {e.note ? `: ${e.note}` : ''}
          </li>
        ))}
      </ol>
    </Card>
  );
}
