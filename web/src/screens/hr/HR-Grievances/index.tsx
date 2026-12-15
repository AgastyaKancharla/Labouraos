import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { ErrorState } from '../../../components/ErrorState';
import { SelectField, TextField } from '../../../components/fields';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateTimeIST } from '../../../lib/format/date';
import { GRIEVANCE_STATUS_NAME, OUTCOME_NAME, type Grievance, type GrievanceList } from '../_kit/cases';
import { notSignedInSuffix, pickablePeople, type HrPeopleResponse } from '../_kit/people';
import { useAuth } from '../../../auth/AuthProvider';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/**
 * HR-Grievances (HR cases, plan PR 26) on /hr/grievances: a staff complaint with an owner and a due date.
 * The owner is chosen by the server, never by this screen, and is never the person complained about or
 * anyone in their reporting line (HR first, else the CEO). A complaint about HR itself is not shown here at
 * all. Complaints of a sexual nature go to the Internal Committee on paper, not through this list.
 */
type Dialog = null | 'raise' | 'close';

export default function HrGrievances() {
  const toast = useToast();
  const client = useQueryClient();
  const me = useAuth().session?.staff;
  const [status, setStatus] = useState('');
  const [dialog, setDialog] = useState<Dialog>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const query = useQuery({ queryKey: ['hr', 'grievances', { status }], queryFn: () => api.get<GrievanceList>('/hr/grievances', { query: { status: status || undefined } }) });
  const people = useQuery({ queryKey: ['hr', 'people', 'for-cases-all'], queryFn: () => api.get<HrPeopleResponse>('/hr/people'), enabled: dialog === 'raise' });
  const selected = query.data?.rows.find((r) => r.id === selectedId) ?? null;

  const [raisedBy, setRaisedBy] = useState('');
  const [about, setAbout] = useState('');
  const [category, setCategory] = useState('');
  const [text, setText] = useState('');
  const [outcome, setOutcome] = useState('');

  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
  const done = (message: string) => {
    void client.invalidateQueries({ queryKey: ['hr', 'grievances'] });
    setDialog(null);
    setText('');
    toast.success(message);
  };

  const raise = useMutation({
    mutationFn: () => api.post<Grievance | { id: string; routed: true }>('/hr/grievances', { raisedByStaffId: raisedBy, aboutStaffId: about || undefined, category, summary: text.trim() }),
    onSuccess: (res) => {
      setRaisedBy('');
      setAbout('');
      setCategory('');
      done('routed' in res ? 'Recorded and passed to the right person' : 'Recorded');
    },
    onError,
  });
  const start = useMutation({
    mutationFn: () => api.post<Grievance>(`/hr/grievances/${selectedId}/start`, {}),
    onSuccess: () => done('Saved'),
    onError,
  });
  const close = useMutation({
    mutationFn: () => api.post<Grievance>(`/hr/grievances/${selectedId}/close`, { outcome, note: text.trim() || undefined }),
    onSuccess: () => {
      setOutcome('');
      done('Closed');
    },
    onError,
  });

  const columns: Column<Grievance>[] = [
    { key: 'raisedBy', header: 'Raised by', sortValue: (r) => r.raisedBy?.name ?? '', cell: (r) => <button type="button" className="lb-link" onClick={() => setSelectedId(r.id)}>{r.raisedBy?.name ?? 'Unknown'}</button>, csv: (r) => r.raisedBy?.name ?? '' },
    { key: 'category', header: 'About', cell: (r) => r.categoryLabel },
    { key: 'owner', header: 'Owner', cell: (r) => r.owner?.name ?? '—', hideOnPhone: true },
    { key: 'status', header: 'Status', cell: (r) => <StatusPill tone={r.status === 'closed' ? 'muted' : r.overdue ? 'crit' : 'warn'}>{GRIEVANCE_STATUS_NAME[r.status]}{r.overdue ? ' · late' : ''}</StatusPill> },
    { key: 'due', header: 'Due', cell: (r) => formatDateTimeIST(r.dueAt), sortValue: (r) => r.dueAt, hideOnPhone: true },
  ];

  const mine = Boolean(selected && me && selected.owner?.id === me.id);
  // Everyone who has not left, new joiners who have not signed in yet included.
  const options = pickablePeople(people.data?.rows).map((p) => ({ value: p.id, label: `${p.name} (${staffRoleLabel(p.role)})${notSignedInSuffix(p)}` }));

  if (query.isError && !query.data) {
    return (
      <div className="lb-page">
        <TopBar eyebrow="HR" title="Grievances" showSearch={false} />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Grievances" subtitle="Staff complaints, each with an owner and a due date." showSearch={false} />
      <Card>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <SelectField label="Status" value={status} onChange={setStatus} placeholder="Every complaint" options={Object.entries(GRIEVANCE_STATUS_NAME).map(([value, label]) => ({ value, label }))} />
          <Button onClick={() => setDialog('raise')}>Record a complaint</Button>
        </div>
      </Card>
      <DataTable caption="Grievances" columns={columns} rows={query.data?.rows} rowKey={(r) => r.id} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="No complaints" emptyBody="Complaints you record appear here." pageSize={25} />

      {selected ? (
        <Card title={`${selected.raisedBy?.name ?? 'Complaint'} · ${selected.categoryLabel}`}>
          <dl>
            <dt>What happened</dt>
            <dd>{selected.summary}</dd>
            <dt>About</dt>
            <dd>{selected.about?.name ?? 'No one in particular'}</dd>
            <dt>Owner</dt>
            <dd>{selected.owner?.name ?? '—'}</dd>
            <dt>Due</dt>
            <dd>{formatDateTimeIST(selected.dueAt)}{selected.overdue ? ' (late)' : ''}</dd>
            {selected.outcome ? (
              <>
                <dt>Outcome</dt>
                <dd>{OUTCOME_NAME[selected.outcome] ?? selected.outcome}{selected.outcomeNote ? ` · ${selected.outcomeNote}` : ''}</dd>
              </>
            ) : null}
          </dl>
          {selected.status !== 'closed' && mine ? (
            <div style={{ display: 'flex', gap: 8 }}>
              {selected.status === 'open' ? <Button variant="secondary" onClick={() => start.mutate()} disabled={start.isPending}>Start work</Button> : null}
              <Button onClick={() => setDialog('close')}>Close with an outcome</Button>
            </div>
          ) : selected.status !== 'closed' ? (
            <p>Only the owner ({selected.owner?.name ?? 'unknown'}) works on this complaint.</p>
          ) : null}
        </Card>
      ) : null}

      <Modal open={dialog === 'raise'} onClose={() => setDialog(null)} title="Record a complaint" footer={<Button onClick={() => raise.mutate()} disabled={raise.isPending || !raisedBy || !category || text.trim().length < 3}>Record it</Button>}>
        <SelectField label="Raised by" value={raisedBy} onChange={setRaisedBy} options={options} placeholder="Choose" />
        <SelectField label="About (if a person)" value={about} onChange={setAbout} options={options.filter((o) => o.value !== raisedBy)} placeholder="No one in particular" hint="The complaint never goes to this person or anyone they report to." />
        <SelectField label="Kind of complaint" value={category} onChange={setCategory} options={(query.data?.categories ?? []).map((c) => ({ value: c.key, label: c.label }))} placeholder="Choose" />
        <TextField label="What happened" hint="Short, about the job only. No phone numbers or ID numbers." value={text} onChange={setText} maxLength={300} />
      </Modal>
      <Modal open={dialog === 'close'} onClose={() => setDialog(null)} title="Close the complaint" footer={<Button onClick={() => close.mutate()} disabled={close.isPending || !outcome}>Close it</Button>}>
        <SelectField label="Outcome" value={outcome} onChange={setOutcome} options={(query.data?.outcomes ?? []).map((o) => ({ value: o, label: OUTCOME_NAME[o] ?? o }))} placeholder="Choose" />
        <TextField label="Note" hint="Optional. Short, about the job only." value={text} onChange={setText} maxLength={300} />
      </Modal>
    </div>
  );
}
