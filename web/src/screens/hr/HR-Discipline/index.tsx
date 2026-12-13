import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { ErrorState } from '../../../components/ErrorState';
import { DateField, SelectField, TextField } from '../../../components/fields';
import { Modal } from '../../../components/Modal';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateTimeIST } from '../../../lib/format/date';
import { APPEAL_NAME, DECISION_NAME, DISCIPLINE_STATUS_NAME, type DisciplineCase, type DisciplineList } from '../_kit/cases';
import { notSignedInSuffix, pickablePeople, type HrPeopleResponse } from '../_kit/people';
import { staffRoleLabel } from '../../../lib/format/staffRole';

/**
 * HR-Discipline (HR cases, plan PR 25) on /hr/discipline: a case is walked one recorded step at a time, show
 * cause, reply, hearing, decision, appeal. The server decides which step is open (`openSteps`) and checks it
 * again on every press; a termination and an appeal decision are the CEO's and never offered to HR. Text is
 * short and about the job only; no letters are made here, each step is only recorded.
 */
type Dialog = null | 'open' | 'reply' | 'hearing' | 'decision';

const STATUS_TONE: Record<DisciplineCase['status'], 'warn' | 'good' | 'muted' | 'crit' | 'info'> = {
  show_cause: 'warn',
  replied: 'info',
  hearing_set: 'info',
  decided: 'crit',
  appealed: 'warn',
  closed: 'muted',
};

/** An India-time day and clock time ("2026-12-30", "11:00") as the instant the server stores. */
const istInstant = (day: string, time: string): string => new Date(`${day}T${time}:00+05:30`).toISOString();

export default function HrDiscipline() {
  const toast = useToast();
  const client = useQueryClient();
  const [status, setStatus] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [dialog, setDialog] = useState<Dialog>(null);
  const query = useQuery({ queryKey: ['hr', 'discipline', { status }], queryFn: () => api.get<DisciplineList>('/hr/discipline', { query: { status: status || undefined } }) });
  const people = useQuery({ queryKey: ['hr', 'people', 'for-cases-all'], queryFn: () => api.get<HrPeopleResponse>('/hr/people'), enabled: dialog === 'open' || dialog === 'hearing' });
  const selected = query.data?.rows.find((r) => r.id === selectedId) ?? null;

  const [staffId, setStaffId] = useState('');
  const [category, setCategory] = useState('');
  const [text, setText] = useState('');
  const [day, setDay] = useState('');
  const [time, setTime] = useState('11:00');
  const [officer, setOfficer] = useState('');
  const [decision, setDecision] = useState('');

  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
  const done = (message: string) => {
    void client.invalidateQueries({ queryKey: ['hr', 'discipline'] });
    setDialog(null);
    setText('');
    toast.success(message);
  };

  const open = useMutation({
    mutationFn: () => api.post<DisciplineCase>('/hr/discipline', { staffId, category, summary: text.trim() }),
    onSuccess: (c) => {
      setSelectedId(c.id);
      setStaffId('');
      setCategory('');
      done('Show cause recorded');
    },
    onError,
  });
  const step = useMutation({
    mutationFn: ({ path, body }: { path: string; body?: Record<string, unknown> }) => api.post<DisciplineCase>(`/hr/discipline/${selectedId}/${path}`, body ?? {}),
    onSuccess: () => done('Saved'),
    onError,
  });

  const columns: Column<DisciplineCase>[] = [
    { key: 'staff', header: 'Person', sortValue: (r) => r.staff?.name ?? '', cell: (r) => <button type="button" className="lb-link" onClick={() => setSelectedId(r.id)}>{r.staff?.name ?? 'Unknown'}</button>, csv: (r) => r.staff?.name ?? '' },
    { key: 'category', header: 'About', cell: (r) => r.categoryLabel },
    { key: 'status', header: 'Step', cell: (r) => <StatusPill tone={STATUS_TONE[r.status]}>{DISCIPLINE_STATUS_NAME[r.status]}</StatusPill> },
    { key: 'due', header: 'Reply due', cell: (r) => (r.replyAt ? 'Replied' : <span>{formatDateTimeIST(r.replyDueAt)}{r.replyOverdue ? ' · late' : ''}</span>), hideOnPhone: true },
    { key: 'decision', header: 'Decision', cell: (r) => (r.decision ? DECISION_NAME[r.decision] ?? r.decision : '—'), hideOnPhone: true },
  ];

  const open_ = (s: string) => selected?.openSteps.includes(s as never) ?? false;
  // Everyone who has not left, new joiners who have not signed in yet included. A hearing officer must be signed in (the server says so too).
  const staffOptions = pickablePeople(people.data?.rows).map((p) => ({ value: p.id, label: `${p.name} (${staffRoleLabel(p.role)})${notSignedInSuffix(p)}` }));
  const officerOptions = pickablePeople(people.data?.rows).filter((p) => p.status === 'active' && (p.role === 'hr' || p.role === 'manager')).map((p) => ({ value: p.id, label: `${p.name} (${staffRoleLabel(p.role)})` }));

  if (query.isError && !query.data) {
    return (
      <div className="lb-page">
        <TopBar eyebrow="HR" title="Discipline" showSearch={false} />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title="Discipline" subtitle="Show cause, reply, hearing, decision and appeal, each step recorded and dated." showSearch={false} />
      <Card>
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <SelectField label="Step" value={status} onChange={setStatus} placeholder="Every case" options={Object.entries(DISCIPLINE_STATUS_NAME).map(([value, label]) => ({ value, label }))} />
          <Button onClick={() => setDialog('open')}>Open a case</Button>
        </div>
      </Card>
      <DataTable caption="Discipline cases" columns={columns} rows={query.data?.rows} rowKey={(r) => r.id} loading={query.isPending} error={query.isError ? query.error : undefined} onRetry={() => void query.refetch()} emptyTitle="No cases" emptyBody="Cases you open appear here." pageSize={25} />

      {selected ? (
        <Card title={`${selected.staff?.name ?? 'Case'} · ${selected.categoryLabel}`}>
          <dl>
            <dt>What is alleged</dt>
            <dd>{selected.summary}</dd>
            <dt>Raised by</dt>
            <dd>{selected.raisedBy?.name ?? '—'}</dd>
            <dt>Show cause issued</dt>
            <dd>{formatDateTimeIST(selected.showCauseIssuedAt)}</dd>
            <dt>Reply due</dt>
            <dd>{formatDateTimeIST(selected.replyDueAt)}{selected.replyOverdue ? ' (late)' : ''}</dd>
            <dt>Reply</dt>
            <dd>{selected.replyAt ? `${formatDateTimeIST(selected.replyAt)}${selected.replySummary ? ` · ${selected.replySummary}` : ''}` : 'Not yet'}</dd>
            <dt>Hearing</dt>
            <dd>{selected.hearingAt ? `${formatDateTimeIST(selected.hearingAt)}${selected.hearingBy ? ` · ${selected.hearingBy.name}` : ''}` : 'Not set'}</dd>
            <dt>Decision</dt>
            <dd>{selected.decision ? `${DECISION_NAME[selected.decision] ?? selected.decision}${selected.decidedBy ? ` · ${selected.decidedBy.name}` : ''}${selected.decisionNote ? ` · ${selected.decisionNote}` : ''}` : 'Not yet'}</dd>
            <dt>Appeal</dt>
            <dd>{selected.appealAt ? `${formatDateTimeIST(selected.appealAt)}${selected.appealDecision ? ` · ${APPEAL_NAME[selected.appealDecision] ?? selected.appealDecision}` : ' · waiting for the CEO'}` : 'None'}</dd>
          </dl>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {open_('reply') ? <Button onClick={() => setDialog('reply')}>Record the reply</Button> : null}
            {open_('hearing') ? <Button onClick={() => setDialog('hearing')}>{selected.hearingAt ? 'Move the hearing' : 'Set the hearing'}</Button> : null}
            {open_('decision') ? <Button onClick={() => setDialog('decision')}>Record the decision</Button> : null}
            {open_('appeal') ? <Button variant="secondary" onClick={() => step.mutate({ path: 'appeal' })} disabled={step.isPending}>Record an appeal</Button> : null}
            {open_('close') ? <Button variant="secondary" onClick={() => step.mutate({ path: 'close' })} disabled={step.isPending}>Close the case</Button> : null}
            {selected.status === 'appealed' && !open_('appeal_decision') ? <span>The CEO decides the appeal.</span> : null}
          </div>
        </Card>
      ) : null}

      <Modal
        open={dialog === 'open'}
        onClose={() => setDialog(null)}
        title="Open a case and issue the show cause"
        footer={<Button onClick={() => open.mutate()} disabled={open.isPending || !staffId || !category || text.trim().length < 3}>Issue show cause</Button>}
      >
        <SelectField label="Person" value={staffId} onChange={setStaffId} options={staffOptions} placeholder="Choose" />
        <SelectField label="About" value={category} onChange={setCategory} options={(query.data?.categories ?? []).map((c) => ({ value: c.key, label: c.label }))} placeholder="Choose" />
        <TextField label="What is alleged" hint="Short, about the job only. No phone numbers or ID numbers." value={text} onChange={setText} maxLength={300} />
      </Modal>
      <Modal open={dialog === 'reply'} onClose={() => setDialog(null)} title="Record the reply" footer={<Button onClick={() => step.mutate({ path: 'reply', body: { summary: text.trim() || undefined } })} disabled={step.isPending}>Save the reply</Button>}>
        <TextField label="The reply, in short" hint="Optional. About the job only." value={text} onChange={setText} maxLength={300} />
      </Modal>
      <Modal
        open={dialog === 'hearing'}
        onClose={() => setDialog(null)}
        title="Set the hearing"
        footer={<Button onClick={() => step.mutate({ path: 'hearing', body: { hearingAt: istInstant(day, time), hearingByStaffId: officer } })} disabled={step.isPending || !day || !time || !officer}>Save the hearing</Button>}
      >
        <DateField label="Day" value={day} onChange={setDay} required />
        <TextField label="Time (India time)" type="time" value={time} onChange={setTime} />
        <SelectField label="Hearing officer" hint="Not the person concerned and not the person who raised the case." value={officer} onChange={setOfficer} options={officerOptions} placeholder="Choose" />
      </Modal>
      <Modal
        open={dialog === 'decision'}
        onClose={() => setDialog(null)}
        title="Record the decision"
        footer={<Button onClick={() => step.mutate({ path: 'decision', body: { decision, note: text.trim() || undefined } })} disabled={step.isPending || !decision}>Record the decision</Button>}
      >
        <SelectField label="Decision" value={decision} onChange={setDecision} options={(query.data?.decisions ?? []).filter((d) => d !== 'termination').map((d) => ({ value: d, label: DECISION_NAME[d] ?? d }))} placeholder="Choose" hint="Only the CEO records a termination." />
        <TextField label="Note" hint="Optional. Short, about the job only." value={text} onChange={setText} maxLength={300} />
      </Modal>
    </div>
  );
}
