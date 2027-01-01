import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { DateField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { HIRING_ROLE_NAME, openingStatusName, type HrOpeningRow } from '../_kit/hiring';

/**
 * HR-Openings (HR wave 4) on GET /hr/hiring/openings: HR asks to hire and the CEO approves the opening (pay is
 * set on the joiner; HR never sees an amount here, only that a range is set).
 */
export default function HrOpenings() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [role, setRole] = useState('call_agent');
  const [headcount, setHeadcount] = useState('1');
  const [neededBy, setNeededBy] = useState('');
  const [note, setNote] = useState('');
  const query = useQuery({ queryKey: ['hr', 'openings'], queryFn: () => api.get<{ rows: HrOpeningRow[] }>('/hr/hiring/openings') });
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr', 'openings'] });
  const create = useMutation({
    mutationFn: () => api.post('/hr/hiring/openings', { role, headcount: Number(headcount), neededBy: neededBy || null, note: note.trim() || null }),
    onSuccess: () => {
      toast.success('Request sent to the CEO');
      setNote('');
      refresh();
    },
    onError,
  });
  const close = useMutation({
    mutationFn: ({ id, filled }: { id: string; filled: boolean }) => api.post(`/hr/hiring/openings/${id}/close`, { filled }),
    onSuccess: refresh,
    onError,
  });
  const columns: Column<HrOpeningRow>[] = [
    { key: 'role', header: 'Role', cell: (r) => HIRING_ROLE_NAME[r.role] ?? r.role },
    { key: 'headcount', header: 'People needed', cell: (r) => `${r.joined} of ${r.headcount} joined` },
    { key: 'neededBy', header: 'Needed by', cell: (r) => r.neededBy ?? '—' },
    { key: 'status', header: 'State', cell: (r) => <StatusPill tone={r.status === 'approved' && r.joined < r.headcount ? 'good' : r.status === 'requested' ? 'warn' : 'muted'}>{openingStatusName(r)}</StatusPill> },
    { key: 'pay', header: 'Pay range', cell: (r) => (r.salaryRangeSet ? 'Set by the CEO' : 'Not set') },
    { key: 'note', header: 'Note', cell: (r) => r.note ?? '' },
    {
      key: 'act',
      header: 'Close',
      cell: (r) =>
        r.status === 'approved' || r.status === 'requested' ? (
          <span style={{ display: 'inline-flex', gap: 6 }}>
            <Button variant="secondary" size="compact" aria-label={`Mark ${HIRING_ROLE_NAME[r.role]} opening filled`} disabled={close.isPending} onClick={() => close.mutate({ id: r.id, filled: true })}>
              Filled
            </Button>
            <Button variant="secondary" size="compact" aria-label={`Close ${HIRING_ROLE_NAME[r.role]} opening`} disabled={close.isPending} onClick={() => close.mutate({ id: r.id, filled: false })}>
              Close
            </Button>
          </span>
        ) : null,
    },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Openings" subtitle="Ask to hire. The CEO approves the opening. Pay is set on the joiner." showSearch={false} />
      <Card title="Ask to hire">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <SelectField label="Role" value={role} onChange={setRole} options={Object.entries(HIRING_ROLE_NAME).map(([value, label]) => ({ value, label }))} />
          <TextField label="How many people" value={headcount} onChange={setHeadcount} inputMode="numeric" />
          <DateField label="Needed by" value={neededBy} onChange={setNeededBy} required />
          <TextField label="Note (about the job only)" value={note} onChange={setNote} required hint="Why this role is needed now, so the CEO is not asked to approve a blank, default-filled request." />
          <Button type="submit" disabled={create.isPending || !neededBy || !note.trim()}>
            Send request
          </Button>
        </form>
      </Card>
      <DataTable caption="Openings" columns={columns} rows={query.data?.rows} rowKey={(r) => r.id} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="No openings yet" emptyBody="Ask to hire above." pageSize={25} />
    </div>
  );
}
