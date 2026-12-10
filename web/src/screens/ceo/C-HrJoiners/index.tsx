import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { DataTable, type Column } from '../../../components/DataTable';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { JOINER_ROLE_NAME, JOINER_STATUS_NAME, type HrJoinerRow } from '../../hr/_kit/joiners';

const rupees = (paise?: number | null) => (paise ? `₹${(paise / 100).toLocaleString('en-IN')}` : '—');

/** C-HrJoiners: the CEO approves a joiner HR asked for and sets the probation pay and the confirmed pay. */
export default function CHrJoiners() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'joiners'], queryFn: () => api.get<{ rows: HrJoinerRow[] }>('/hr/joiners') });
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr'] });
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const approve = useMutation({
    mutationFn: ({ id, probation, confirmed }: { id: string; probation: number; confirmed: number }) => api.post(`/hr/joiners/${id}/approve`, { probationPaise: probation, confirmedPaise: confirmed }),
    onSuccess: () => {
      toast.success('Approved. HR can now make the login');
      refresh();
    },
    onError,
  });
  const reject = useMutation({ mutationFn: (id: string) => api.post(`/hr/joiners/${id}/reject`), onSuccess: refresh, onError });
  const ask = (r: HrJoinerRow) => {
    const probation = Number((window.prompt('Monthly pay during probation, in rupees') ?? '').replace(/[^0-9]/g, ''));
    const confirmed = Number((window.prompt('Monthly pay once confirmed, in rupees') ?? '').replace(/[^0-9]/g, ''));
    if (!probation || !confirmed) return;
    approve.mutate({ id: r.id, probation: probation * 100, confirmed: confirmed * 100 });
  };
  const columns: Column<HrJoinerRow>[] = [
    { key: 'name', header: 'Name', cell: (r) => r.name, sortValue: (r) => r.name },
    { key: 'role', header: 'Role', cell: (r) => JOINER_ROLE_NAME[r.role] ?? r.role },
    { key: 'joinedOn', header: 'Joins on', cell: (r) => r.joinedOn },
    { key: 'probation', header: 'Probation pay', cell: (r) => rupees(r.probationPaise) },
    { key: 'confirmed', header: 'Confirmed pay', cell: (r) => rupees(r.confirmedPaise) },
    { key: 'status', header: 'State', cell: (r) => <StatusPill tone={r.status === 'login_created' ? 'good' : r.status === 'rejected' || r.status === 'cancelled' ? 'muted' : 'warn'}>{JOINER_STATUS_NAME[r.status]}</StatusPill> },
    {
      key: 'act',
      header: 'Decide',
      cell: (r) =>
        r.status === 'requested' ? (
          <span style={{ display: 'flex', gap: 8 }}>
            <Button size="compact" aria-label={`Approve ${r.name}`} disabled={approve.isPending} onClick={() => ask(r)}>
              Approve
            </Button>
            <Button size="compact" variant="secondary" aria-label={`Turn down ${r.name}`} disabled={reject.isPending} onClick={() => reject.mutate(r.id)}>
              Turn down
            </Button>
          </span>
        ) : r.status === 'login_created' && !r.paySet ? (
          'Pay not set: set it on the pay screen'
        ) : null,
    },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="CEO" title="New joiners" subtitle="HR asks for a login. You set the probation pay and the confirmed pay; HR never sees the amounts. The probation pay starts from the joining month. Set the confirmed pay on the pay screen when the probation is confirmed." showSearch={false} />
      <DataTable caption="Joiner requests" columns={columns} rows={query.data?.rows} rowKey={(r) => r.id} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="No joiner requests" emptyBody="HR's requests show up here." pageSize={25} />
    </div>
  );
}
