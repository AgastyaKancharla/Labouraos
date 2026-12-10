import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import type { HrPeopleResponse } from '../_kit/people';
import { JOINER_ROLE_NAME, JOINER_STATUS_NAME, type CreatedLogin, type HrJoinerRow } from '../_kit/joiners';

/**
 * HR-Joiners ("Create login"): HR asks for a new joiner's login, the CEO approves it with the pay, and HR makes the login
 * here once. HR sees whether the pay is approved, never the amount. The temporary password is shown once, on this screen.
 */
export default function HrJoiners() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({ name: '', role: 'call_agent', teamLeadId: '', email: '', joinedOn: '' });
  const [created, setCreated] = useState<CreatedLogin | null>(null);
  const list = useQuery({ queryKey: ['hr', 'joiners'], queryFn: () => api.get<{ rows: HrJoinerRow[] }>('/hr/joiners') });
  const leads = useQuery({ queryKey: ['hr', 'people', 'team_lead'], queryFn: () => api.get<HrPeopleResponse>('/hr/people', { query: { role: 'team_lead', status: 'active' } }) });
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr'] });
  const ask = useMutation({
    mutationFn: () => api.post('/hr/joiners', { name: form.name.trim(), role: form.role, teamLeadId: form.teamLeadId || undefined, email: form.email.trim() || undefined, joinedOn: form.joinedOn }),
    onSuccess: () => {
      toast.success('Sent to the CEO for approval');
      setForm({ ...form, name: '', email: '' });
      refresh();
    },
    onError,
  });
  const make = useMutation({
    mutationFn: (id: string) => api.post<CreatedLogin>(`/hr/joiners/${id}/create-login`),
    onSuccess: (res) => {
      setCreated(res);
      refresh();
    },
    onError,
  });
  const cancel = useMutation({ mutationFn: (id: string) => api.post(`/hr/joiners/${id}/cancel`), onSuccess: refresh, onError });
  const columns: Column<HrJoinerRow>[] = [
    { key: 'name', header: 'Name', sortValue: (r) => r.name, cell: (r) => r.name, csv: (r) => r.name },
    { key: 'role', header: 'Role', cell: (r) => JOINER_ROLE_NAME[r.role] ?? r.role },
    { key: 'joinedOn', header: 'Joins on', cell: (r) => r.joinedOn },
    { key: 'pay', header: 'Pay', cell: (r) => (r.payApproved ? 'Set by the CEO' : 'Not set yet') },
    { key: 'status', header: 'State', cell: (r) => <StatusPill tone={r.status === 'login_created' ? 'good' : r.status === 'rejected' || r.status === 'cancelled' ? 'muted' : 'warn'}>{JOINER_STATUS_NAME[r.status]}</StatusPill> },
    {
      key: 'act',
      header: 'Action',
      cell: (r) =>
        r.status === 'approved' ? (
          <Button size="compact" aria-label={`Create login for ${r.name}`} disabled={make.isPending} onClick={() => make.mutate(r.id)}>
            Create login
          </Button>
        ) : r.status === 'requested' ? (
          <Button size="compact" variant="secondary" aria-label={`Cancel request for ${r.name}`} disabled={cancel.isPending} onClick={() => cancel.mutate(r.id)}>
            Cancel
          </Button>
        ) : null,
    },
  ];
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="New joiners" subtitle="Ask for a login, the CEO approves the pay, then make the login here." showSearch={false} />
      {created ? (
        <Card title={`Login made for ${created.staff.name}`}>
          <p>
            Staff code <strong>{created.staff.code}</strong>. Temporary password: <strong data-testid="temp-password">{created.tempPassword}</strong>
          </p>
          <p>Give this to the person now. It is shown only once, expires, and they choose their own password on first sign-in.</p>
          {created.payPending ? <p>The pay could not be set automatically. Tell the CEO to set it on the pay screen.</p> : null}
          <Button variant="secondary" onClick={() => setCreated(null)}>
            Done
          </Button>
        </Card>
      ) : null}
      <Card title="Ask for a login">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            ask.mutate();
          }}
        >
          <TextField label="Name" value={form.name} onChange={(v) => setForm({ ...form, name: v })} />
          <SelectField label="Role" value={form.role} onChange={(v) => setForm({ ...form, role: v })} options={Object.entries(JOINER_ROLE_NAME).map(([value, label]) => ({ value, label }))} />
          {form.role !== 'team_lead' ? <SelectField label="Team lead" value={form.teamLeadId} onChange={(v) => setForm({ ...form, teamLeadId: v })} placeholder="Pick one" options={(leads.data?.rows ?? []).map((p) => ({ value: p.id, label: p.name }))} /> : null}
          <TextField label="Email (optional)" value={form.email} onChange={(v) => setForm({ ...form, email: v })} inputMode="email" />
          <TextField label="Joining date" type="date" value={form.joinedOn} onChange={(v) => setForm({ ...form, joinedOn: v })} />
          <Button type="submit" disabled={ask.isPending}>
            Send to the CEO
          </Button>
        </form>
      </Card>
      <DataTable caption="Joiner requests" columns={columns} rows={list.data?.rows} rowKey={(r) => r.id} loading={list.isPending} error={list.isError ? list.error : undefined} onRetry={() => void list.refetch()} emptyTitle="No joiner requests" emptyBody="Ask for a login above." pageSize={25} />
    </div>
  );
}
