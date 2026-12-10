import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { DataTable, type Column } from '../../../components/DataTable';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { HIRING_ROLE_NAME, OPENING_STATUS_NAME, type HrOpeningRow } from '../../hr/_kit/hiring';

const rupees = (paise?: number | null) => (paise ? `₹${(paise / 100).toLocaleString('en-IN')}` : '—');

/** C-HrOpenings (HR wave 4): the CEO approves HR's requests to hire and sets the monthly pay range. */
export default function CHrOpenings() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'openings'], queryFn: () => api.get<{ rows: HrOpeningRow[] }>('/hr/hiring/openings') });
  const approve = useMutation({
    mutationFn: ({ id, min, max }: { id: string; min: number; max: number }) => api.post(`/hr/hiring/openings/${id}/approve`, { salaryMinPaise: min, salaryMaxPaise: max }),
    onSuccess: () => {
      toast.success('Approved');
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not approve'),
  });
  const ask = (r: HrOpeningRow) => {
    const min = Number((window.prompt('Lowest monthly pay in rupees') ?? '').replace(/[^0-9]/g, ''));
    const max = Number((window.prompt('Highest monthly pay in rupees') ?? '').replace(/[^0-9]/g, ''));
    if (!min || !max) return;
    approve.mutate({ id: r.id, min: min * 100, max: max * 100 });
  };
  const columns: Column<HrOpeningRow>[] = [
    { key: 'role', header: 'Role', cell: (r) => HIRING_ROLE_NAME[r.role] ?? r.role },
    { key: 'headcount', header: 'People', cell: (r) => `${r.joined} of ${r.headcount} joined` },
    { key: 'neededBy', header: 'Needed by', cell: (r) => r.neededBy ?? '—' },
    { key: 'pay', header: 'Monthly pay range', cell: (r) => (r.salaryRangeSet ? `${rupees(r.salaryMinPaise)} to ${rupees(r.salaryMaxPaise)}` : '—') },
    { key: 'status', header: 'State', cell: (r) => <StatusPill tone={r.status === 'approved' ? 'good' : r.status === 'requested' ? 'warn' : 'muted'}>{OPENING_STATUS_NAME[r.status]}</StatusPill> },
    { key: 'note', header: 'Note', cell: (r) => r.note ?? '' },
    { key: 'act', header: 'Approve', cell: (r) => (r.status === 'requested' ? <Button size="compact" aria-label={`Approve ${HIRING_ROLE_NAME[r.role]} opening`} disabled={approve.isPending} onClick={() => ask(r)}>Approve</Button> : null) },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="CEO" title="Hiring requests" subtitle="HR asks to hire. You approve and set the pay range; HR never sees the amounts." showSearch={false} />
      <DataTable caption="Hiring requests" columns={columns} rows={query.data?.rows} rowKey={(r) => r.id} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="No hiring requests" emptyBody="HR's requests show up here." pageSize={25} />
    </div>
  );
}
