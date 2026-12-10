import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { ErrorState } from '../../../components/ErrorState';
import { SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { HIRING_ROLE_NAME, KIND_NAME, QUESTION_NAME, REASON_NAME, SOURCE_NAME, STAGE_NAME, type HrCandidateDetail, type HrRoundRow } from '../_kit/hiring';
import type { HrPeopleResponse } from '../_kit/people';

/** HR-Candidate (HR wave 4): one candidate's interview rounds, with the scorecard of each. */
export default function HrCandidate() {
  const { id = '' } = useParams();
  const to = useScreenPath();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'candidate', id], queryFn: () => api.get<HrCandidateDetail>(`/hr/hiring/candidates/${id}`) });
  const people = useQuery({ queryKey: ['hr', 'people', { all: true }], queryFn: () => api.get<HrPeopleResponse>('/hr/people') });
  const [round, setRound] = useState({ kind: 'voice', interviewerStaffId: '', scheduledAt: '' });
  const [scoring, setScoring] = useState<string | null>(null);
  const [result, setResult] = useState('go');
  const [reason, setReason] = useState('');
  const [scores, setScores] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr'] });
  const schedule = useMutation({
    mutationFn: () => api.post(`/hr/hiring/candidates/${id}/rounds`, { kind: round.kind, interviewerStaffId: round.interviewerStaffId, scheduledAt: round.scheduledAt ? new Date(round.scheduledAt).toISOString() : '' }),
    onSuccess: () => {
      toast.success('Interview scheduled');
      refresh();
    },
    onError,
  });
  const record = useMutation({
    mutationFn: (roundId: string) => {
      const body: Record<string, number> = {};
      for (const [k, v] of Object.entries(scores)) if (v) body[k] = Number(v);
      return api.put(`/hr/hiring/rounds/${roundId}/result`, { result, scores: body, reasonCategory: reason || null, note: note.trim() || null });
    },
    onSuccess: () => {
      toast.success('Result saved');
      setScoring(null);
      setScores({});
      setNote('');
      refresh();
    },
    onError,
  });
  const nameOf = (staffId: string) => people.data?.rows.find((p) => p.id === staffId)?.name ?? 'Interviewer';
  const columns: Column<HrRoundRow>[] = [
    { key: 'kind', header: 'Round', cell: (r) => KIND_NAME[r.kind] ?? r.kind },
    { key: 'who', header: 'Interviewer', cell: (r) => nameOf(r.interviewerStaffId) },
    { key: 'when', header: 'When', cell: (r) => r.scheduledAt.slice(0, 16).replace('T', ' ') },
    { key: 'result', header: 'Result', cell: (r) => (r.result ? <StatusPill tone={r.result === 'go' ? 'good' : r.result === 'no_go' ? 'crit' : 'warn'}>{r.result === 'go' ? 'Go' : r.result === 'no_go' ? 'No go' : 'Hold'}</StatusPill> : <StatusPill tone="muted">Not recorded</StatusPill>) },
    { key: 'scores', header: 'Scores', cell: (r) => (r.scores ? Object.entries(r.scores).map(([k, v]) => `${QUESTION_NAME[k] ?? k} ${v}`).join(' · ') : '—'), hideOnPhone: true },
    { key: 'act', header: 'Record', cell: (r) => <Button variant="secondary" size="compact" aria-label={`Record result of ${KIND_NAME[r.kind]}`} onClick={() => setScoring(r.id)}>{r.result ? 'Change' : 'Record result'}</Button> },
  ];
  if (query.isError) {
    return (
      <div className="lb-page">
        <TopBar eyebrow="HR" title="Candidate" back={{ to: to('HR-Candidates'), label: 'Candidates' }} showSearch={false} />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    );
  }
  const d = query.data;
  return (
    <div className="lb-page">
      <TopBar
        eyebrow="HR"
        title={d?.name ?? 'Candidate'}
        subtitle={d ? `${HIRING_ROLE_NAME[d.role] ?? d.role} · ${SOURCE_NAME[d.source] ?? d.source} · ${STAGE_NAME[d.stage] ?? d.stage}${d.phoneLast4 ? ` · phone ends ${d.phoneLast4}` : ''}${d.reasonCategory ? ` · ${REASON_NAME[d.reasonCategory]}` : ''}` : undefined}
        back={{ to: to('HR-Candidates'), label: 'Candidates' }}
        showSearch={false}
      />
      <Card title="Schedule a round">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            schedule.mutate();
          }}
        >
          <SelectField label="Round" value={round.kind} onChange={(v) => setRound({ ...round, kind: v })} options={Object.entries(KIND_NAME).map(([value, label]) => ({ value, label }))} />
          <SelectField label="Interviewer" value={round.interviewerStaffId} onChange={(v) => setRound({ ...round, interviewerStaffId: v })} placeholder="Choose" options={(people.data?.rows ?? []).map((p) => ({ value: p.id, label: p.name }))} />
          <TextField label="Date and time" type="datetime-local" value={round.scheduledAt} onChange={(v) => setRound({ ...round, scheduledAt: v })} />
          <Button type="submit" disabled={schedule.isPending}>
            Schedule
          </Button>
        </form>
      </Card>
      {scoring ? (
        <Card title="Record the result">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              record.mutate(scoring);
            }}
          >
            <SelectField label="Result" value={result} onChange={setResult} options={[{ value: 'go', label: 'Go' }, { value: 'no_go', label: 'No go' }, { value: 'hold', label: 'Hold' }]} />
            {Object.entries(QUESTION_NAME).map(([key, label]) => (
              <SelectField key={key} label={`${label} (1 to 5)`} value={scores[key] ?? ''} onChange={(v) => setScores({ ...scores, [key]: v })} placeholder="Not scored" options={['1', '2', '3', '4', '5'].map((n) => ({ value: n, label: n }))} />
            ))}
            {result === 'no_go' ? <SelectField label="Reason" value={reason} onChange={setReason} placeholder="Choose" options={Object.entries(REASON_NAME).map(([value, label]) => ({ value, label }))} /> : null}
            <TextField label="Note (about the job only)" value={note} onChange={setNote} />
            <Button type="submit" disabled={record.isPending}>
              Save result
            </Button>
            <Button variant="secondary" onClick={() => setScoring(null)}>
              Cancel
            </Button>
          </form>
        </Card>
      ) : null}
      <DataTable caption="Interview rounds" columns={columns} rows={d?.rounds} rowKey={(r) => r.id} loading={query.isPending} emptyTitle="No rounds yet" emptyBody="Schedule the first round above." pageSize={20} />
    </div>
  );
}
