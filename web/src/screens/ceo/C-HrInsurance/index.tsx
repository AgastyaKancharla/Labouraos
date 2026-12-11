import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { DateField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import type { InsurancePolicyRow } from '../../hr/_kit/insurance';

const rupees = (paise?: number) => (paise === undefined ? '—' : `₹${(paise / 100).toLocaleString('en-IN')}`);

/** C-HrInsurance: the CEO keeps the company group accident policy (insurer, policy number, sum insured per person, renewal). */
export default function CHrInsurance() {
  const toast = useToast();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'insurance', 'policies'], queryFn: () => api.get<{ rows: InsurancePolicyRow[] }>('/hr/insurance/policies') });
  const [form, setForm] = useState({ insurer: '', policyNumber: '', sumRupees: '', startsOn: '', renewsOn: '', note: '' });
  const set = (k: keyof typeof form) => (v: string) => setForm((f) => ({ ...f, [k]: v }));
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['hr'] });
  };
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const hasActive = (query.data?.rows ?? []).some((r) => r.status === 'active');
  const add = useMutation({
    mutationFn: () => api.post('/hr/insurance/policies', { insurer: form.insurer, policyNumber: form.policyNumber, sumInsuredPaise: Math.round(Number(form.sumRupees.replace(/[^0-9.]/g, '')) * 100), startsOn: form.startsOn, renewsOn: form.renewsOn, note: form.note || undefined }),
    onSuccess: () => {
      toast.success('Policy added');
      setForm({ insurer: '', policyNumber: '', sumRupees: '', startsOn: '', renewsOn: '', note: '' });
      refresh();
    },
    onError,
  });
  const update = useMutation({ mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) => api.put(`/hr/insurance/policies/${id}`, body), onSuccess: refresh, onError });
  const renew = (p: InsurancePolicyRow) => {
    const next = (window.prompt('New renewal date (yyyy-mm-dd)', p.renewsOn) ?? '').trim();
    if (next) update.mutate({ id: p.id, body: { renewsOn: next } });
  };
  const columns: Column<InsurancePolicyRow>[] = [
    { key: 'insurer', header: 'Insurer', cell: (r) => r.insurer },
    { key: 'number', header: 'Policy number', cell: (r) => `ends ${r.policyNumberLast4}` },
    { key: 'sum', header: 'Sum insured each', cell: (r) => rupees(r.sumInsuredPaise) },
    { key: 'renews', header: 'Renews on', cell: (r) => `${r.renewsOn}${r.daysLeft !== null ? ` (${r.daysLeft} days)` : ''}` },
    { key: 'enrolled', header: 'People covered', cell: (r) => r.enrolled },
    { key: 'status', header: 'State', cell: (r) => <StatusPill tone={r.status === 'active' ? 'good' : 'muted'}>{r.status === 'active' ? 'Active' : 'Ended'}</StatusPill> },
    {
      key: 'act',
      header: 'Change',
      cell: (r) =>
        r.status === 'active' ? (
          <span style={{ display: 'flex', gap: 8 }}>
            <Button size="compact" aria-label={`Renew ${r.insurer}`} onClick={() => renew(r)} disabled={update.isPending}>
              Renew
            </Button>
            <Button size="compact" variant="secondary" aria-label={`End ${r.insurer}`} onClick={() => update.mutate({ id: r.id, body: { status: 'ended' } })} disabled={update.isPending}>
              End policy
            </Button>
          </span>
        ) : null,
    },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="CEO" title="Staff insurance" subtitle="The company's group accident policy. HR enrols people and records the nominee; HR never sees the amount." showSearch={false} />
      <DataTable caption="Group policies" columns={columns} rows={query.data?.rows} rowKey={(r) => r.id} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="No group policy yet." emptyBody="Add the policy below, then HR can enrol people." pageSize={25} />
      <Card title="Add a policy">
        <p>There is one group policy at a time. Adding a new policy ends the current one, and people must then be enrolled under the new one.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (hasActive && !window.confirm('This ends the current policy. People will need to be enrolled under the new one. Go on?')) return;
            add.mutate();
          }}
        >
          <TextField label="Insurer" value={form.insurer} onChange={set('insurer')} />
          <TextField label="Policy number" value={form.policyNumber} onChange={set('policyNumber')} hint="Kept encrypted; only the last 4 are shown." />
          <TextField label="Sum insured for each person (rupees)" value={form.sumRupees} onChange={set('sumRupees')} inputMode="numeric" />
          <DateField label="Starts on" value={form.startsOn} onChange={set('startsOn')} />
          <DateField label="Renews on" value={form.renewsOn} onChange={set('renewsOn')} />
          <TextField label="Note (optional)" value={form.note} onChange={set('note')} />
          <Button type="submit" variant="primary" disabled={add.isPending || !form.insurer || !form.policyNumber || !form.sumRupees || !form.startsOn || !form.renewsOn}>
            Add policy
          </Button>
        </form>
      </Card>
    </div>
  );
}
