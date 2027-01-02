import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { OTHER_COUNTS } from '../../../i18n/tileWords';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { QUEUE_HELP, QUEUE_LABELS, QueueChip, WORK_QUEUES, type WorkQueue } from '../../shared/QueueChip';
import '../_kit/ceo.css';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/**
 * Queues (owner decision 21 Dec 2026): who takes chats, who takes calls (live and missed together), who takes both and who
 * does outbound work only. One queue per call agent; the change works at once (his untouched chats and missed calls go back
 * to the pile). CEO: every call agent. Manager: only the agents in his own team (the API checks it). A Team Lead and HR
 * do not have this screen. Counts and names only: no money anywhere. GET /staff/work-queues, PUT /staff/:id/work-queue.
 */
export interface QueueAgent {
  id: string;
  code: string;
  name: string;
  workQueue: WorkQueue;
  workQueueChangedAt: string | null;
  callLane: string | null;
  teamLeadName: string | null;
  loggedIn: boolean;
  status: string | null;
}
export interface QueueSummary {
  people: number;
  loggedIn: number;
  available: number;
}
export interface QueuesResponse {
  agents: QueueAgent[];
  summary: Record<WorkQueue, QueueSummary>;
  nobodyInCalls: boolean;
  nobodyInChats: boolean;
}

const LANE: Record<string, string> = { supply: 'Supply', matchmaker: 'Matchmaker' };

function statusText(a: QueueAgent): string {
  if (!a.loggedIn || !a.status) return 'Not working now';
  return a.status === 'available' ? 'Available' : a.status.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
}

export default function Queues() {
  const toast = useToast();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: ['staff', 'work-queues'], queryFn: () => api.get<QueuesResponse>('/staff/work-queues'), refetchInterval: 15_000 });
  const change = useMutation({
    mutationFn: ({ id, workQueue }: { id: string; workQueue: WorkQueue; name: string }) => api.put(`/staff/${id}/work-queue`, { workQueue }),
    onSuccess: (_data, vars) => {
      toast.success(`${vars.name} is now in the ${QUEUE_LABELS[vars.workQueue]} queue`);
      void qc.invalidateQueries({ queryKey: ['staff', 'work-queues'] });
      void qc.invalidateQueries({ queryKey: ['attendance', 'live'] });
      void qc.invalidateQueries({ queryKey: ['ceo', 'team'] });
      void qc.invalidateQueries({ queryKey: ['manager', 'staff'] });
    },
    onError: (error) => toast.error(error instanceof ApiError ? error.message : 'The queue was not changed. Try again.'),
  });

  const data = query.data;
  const summary = data?.summary;
  const columns: Column<QueueAgent>[] = [
    {
      key: 'agent',
      header: 'Agent',
      cell: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.name}</div>
          <div className="ceo-cell-sub">{r.code}</div>
        </div>
      ),
      filter: 'text',
      filterValue: (r) => `${r.name} ${r.code}`,
      sortValue: (r) => r.name,
      csv: (r) => r.name,
    },
    { key: 'lead', header: 'Team Lead', cell: (r) => r.teamLeadName ?? '—', sortValue: (r) => r.teamLeadName ?? '', csv: (r) => r.teamLeadName ?? '' },
    {
      key: 'now',
      header: 'Today',
      cell: (r) => <StatusPill tone={r.status === 'available' ? 'good' : r.loggedIn ? 'warn' : 'muted'}>{statusText(r)}</StatusPill>,
      filter: 'select',
      filterValue: (r) => statusText(r),
      sortValue: (r) => statusText(r),
      csv: (r) => statusText(r),
    },
    {
      key: 'lane',
      header: 'Lists',
      cell: (r) => (r.callLane ? LANE[r.callLane] ?? r.callLane : 'All lists'),
      sortValue: (r) => r.callLane ?? '',
      csv: (r) => r.callLane ?? 'all',
    },
    {
      key: 'queue',
      header: 'Queue',
      cell: (r) => (
        <SearchSelect
          className="input"
          aria-label={`Queue for ${r.name}`}
          value={r.workQueue}
          disabled={change.isPending}
          onClick={(e) => e.stopPropagation()}
          onChange={(e) => change.mutate({ id: r.id, workQueue: e.target.value as WorkQueue, name: r.name })}
        >
          {WORK_QUEUES.map((q) => (
            <option key={q} value={q}>
              {QUEUE_LABELS[q]}
            </option>
          ))}
        </SearchSelect>
      ),
      filter: 'select',
      filterValue: (r) => QUEUE_LABELS[r.workQueue],
      sortValue: (r) => QUEUE_LABELS[r.workQueue],
      csv: (r) => QUEUE_LABELS[r.workQueue],
    },
    { key: 'chip', header: '', cell: (r) => <QueueChip queue={r.workQueue} label={false} />, csv: () => '' },
  ];

  return (
    <div className="lb-page">
      <TopBar
        icon="callCenter"
        iconTone="orange"
        title="Queues"
        subtitle="Who gets which incoming work. Pick a queue for each agent; it works at once. Untouched chats and missed calls go back to the pile."
      />
      {data?.nobodyInCalls && (
        <div className="warn" role="alert" data-testid="nobody-calls">
          Nobody is in the Calls queue now. Live calls will ring out and missed calls wait until someone in Calls, or Calls and chats, is back.
        </div>
      )}
      {data?.nobodyInChats && (
        <div className="warn" role="alert" data-testid="nobody-chats">
          Nobody is in the Chats queue now. New WhatsApp chats wait until someone in Chats, or Calls and chats, is back.
        </div>
      )}
      <StatGrid>
        {WORK_QUEUES.map((q) => {
          const s = summary?.[q];
          const takesWork = q !== 'outbound';
          const nobody = takesWork && s !== undefined && s.loggedIn === 0;
          return (
            <StatTile counts={OTHER_COUNTS.quQueue}
              key={q}
              label={QUEUE_LABELS[q]}
              value={s ? `${s.available} available` : '—'}
              tone={nobody ? 'red' : 'royal'}
              detail={s ? `${s.people} in queue · ${s.loggedIn} working${nobody ? ' · nobody here' : ''}` : QUEUE_HELP[q]}
              loading={query.isPending}
            />
          );
        })}
      </StatGrid>
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <DataTable
          columns={columns}
          rows={data?.agents}
          rowKey={(r) => r.id}
          caption="Queues"
          loading={query.isPending}
          error={query.error}
          onRetry={() => void query.refetch()}
          emptyTitle="No call agents yet."
          download="queues"
        />
        <div className="ceo-note">
          A Team Lead can see an agent's queue but cannot change it. An agent can be in one queue at a time. The queue only decides new incoming chats and calls: each agent keeps his own follow-up call list.
        </div>
      </div>
    </div>
  );
}
