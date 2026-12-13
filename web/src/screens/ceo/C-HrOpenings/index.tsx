import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { DataTable, type Column } from '../../../components/DataTable';
import { MoneyField } from '../../../components/fields';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST } from '../../../lib/format/date';
import { HIRING_ROLE_NAME, OPENING_STATUS_NAME, type HrOpeningRow } from '../../hr/_kit/hiring';
import { validatePayRange, type PayRangeErrors } from './payRange';

const rupees = (paise?: number | null) => (paise ? `₹${(paise / 100).toLocaleString('en-IN')}` : '—');

/** C-HrOpenings (HR wave 4): the CEO approves HR's requests to hire and sets the monthly pay range. */
export default function CHrOpenings() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'openings'], queryFn: () => api.get<{ rows: HrOpeningRow[] }>('/hr/hiring/openings') });
  const [target, setTarget] = useState<HrOpeningRow | null>(null);
  const [minPaise, setMinPaise] = useState<number | null>(null);
  const [maxPaise, setMaxPaise] = useState<number | null>(null);
  const [errors, setErrors] = useState<PayRangeErrors>({});
  const [serverError, setServerError] = useState('');
  const close = () => {
    setTarget(null);
    setMinPaise(null);
    setMaxPaise(null);
    setErrors({});
    setServerError('');
  };
  const approve = useMutation({
    mutationFn: ({ id, min, max }: { id: string; min: number; max: number }) => api.post(`/hr/hiring/openings/${id}/approve`, { salaryMinPaise: min, salaryMaxPaise: max }),
    onSuccess: () => {
      toast.success('Approved');
      close();
      void queryClient.invalidateQueries({ queryKey: ['hr'] });
    },
    onError: (e) => setServerError(e instanceof ApiError ? e.message : 'Could not approve. Try again.'),
  });
  const submit = () => {
    if (!target) return;
    const found = validatePayRange(minPaise, maxPaise);
    setErrors(found);
    setServerError('');
    if (found.min || found.max || minPaise === null || maxPaise === null) return;
    approve.mutate({ id: target.id, min: minPaise, max: maxPaise });
  };
  const change = (which: 'min' | 'max', paise: number | null) => {
    if (which === 'min') setMinPaise(paise);
    else setMaxPaise(paise);
    setErrors({});
    setServerError('');
  };
  const columns: Column<HrOpeningRow>[] = [
    { key: 'role', header: 'Role', cell: (r) => HIRING_ROLE_NAME[r.role] ?? r.role },
    { key: 'headcount', header: 'People', cell: (r) => `${r.joined} of ${r.headcount} joined` },
    { key: 'neededBy', header: 'Needed by', cell: (r) => (r.neededBy ? formatDateIST(`${r.neededBy}T00:00:00+05:30`) : '—') },
    { key: 'pay', header: 'Monthly pay range', cell: (r) => (r.salaryRangeSet ? `${rupees(r.salaryMinPaise)} to ${rupees(r.salaryMaxPaise)}` : '—') },
    { key: 'status', header: 'State', cell: (r) => <StatusPill tone={r.status === 'approved' ? 'good' : r.status === 'requested' ? 'warn' : 'muted'}>{OPENING_STATUS_NAME[r.status]}</StatusPill> },
    { key: 'note', header: 'Note', cell: (r) => r.note ?? '' },
    { key: 'act', header: 'Approve', cell: (r) => (r.status === 'requested' ? <Button size="compact" aria-label={`Approve ${HIRING_ROLE_NAME[r.role]} opening`} disabled={approve.isPending} onClick={() => setTarget(r)}>Approve</Button> : null) },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="CEO" title="Hiring requests" subtitle="HR asks to hire. You approve and set the pay range; HR never sees the amounts." showSearch={false} />
      <Modal
        open={target !== null}
        onClose={close}
        dismissible={!approve.isPending}
        title={target ? `Approve the ${HIRING_ROLE_NAME[target.role] ?? target.role} opening` : ''}
        footer={
          <>
            <Button onClick={close} disabled={approve.isPending}>
              Cancel
            </Button>
            <Button onClick={submit} loading={approve.isPending}>
              Approve
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <MoneyField label="Lowest monthly pay" value={minPaise} onChange={(v) => change('min', v)} required error={errors.min} />
          <MoneyField label="Highest monthly pay" value={maxPaise} onChange={(v) => change('max', v)} required error={errors.max} />
          {serverError ? <p role="alert">{serverError}</p> : null}
        </div>
      </Modal>
      <DataTable caption="Hiring requests" columns={columns} rows={query.data?.rows} rowKey={(r) => r.id} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="No hiring requests" emptyBody="HR's requests show up here." pageSize={25} />
    </div>
  );
}
