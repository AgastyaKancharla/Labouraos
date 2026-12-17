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
import { formatDateTimeIST, istLocalInputToIso } from '../../../lib/format/date';
import { useScreenPath } from '../../../portals/PortalContext';
import { CALL_TRACK_NAME, HIRING_ROLE_NAME, KIND_NAME, KIT_STATUS_NAME, QUESTION_NAME, REASON_NAME, SOURCE_NAME, STAGE_NAME, type HrCandidateDetail, type HrInterviewersResponse, type HrRoundRow, type KitsResponse } from '../_kit/hiring';
import { KitScorecard } from './KitScorecard';
import type { HrPeopleResponse } from '../_kit/people';

/** HR-Candidate (HR wave 4): one candidate's interview rounds, with the scorecard of each. */
export default function HrCandidate() {
  const { id = '' } = useParams();
  const to = useScreenPath();
  const toast = useToast();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'candidate', id], queryFn: () => api.get<HrCandidateDetail>(`/hr/hiring/candidates/${id}`) });
  const people = useQuery({ queryKey: ['hr', 'people', { all: true }], queryFn: () => api.get<HrPeopleResponse>('/hr/people') });
  const interviewers = useQuery({ queryKey: ['hr', 'interviewers'], queryFn: () => api.get<HrInterviewersResponse>('/hr/hiring/interviewers') });
  const kitsQuery = useQuery({ queryKey: ['hr', 'kits'], queryFn: () => api.get<KitsResponse>('/hr/hiring/kits'), enabled: Boolean(query.data?.kit) });
  const [round, setRound] = useState({ kind: 'voice', roundNo: '', interviewerStaffId: '', scheduledAt: '' });
  const [scoring, setScoring] = useState<string | null>(null);
  const [result, setResult] = useState('go');
  const [reason, setReason] = useState('');
  const [scores, setScores] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [consentTicked, setConsentTicked] = useState(false);
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr'] });
  const schedule = useMutation({
    mutationFn: () => api.post(`/hr/hiring/candidates/${id}/rounds`, { ...(query.data?.kit ? { roundNo: Number(round.roundNo) } : { kind: round.kind }), interviewerStaffId: round.interviewerStaffId, scheduledAt: istLocalInputToIso(round.scheduledAt) }),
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
  const setTrack = useMutation({
    mutationFn: (track: string) => api.put(`/hr/hiring/candidates/${id}/track`, { track: track || null }),
    onSuccess: () => {
      toast.success('Track saved');
      refresh();
    },
    onError,
  });
  const moveToSelected = useMutation({
    mutationFn: () => api.put(`/hr/hiring/candidates/${id}/stage`, { stage: 'selected' }),
    onSuccess: () => {
      toast.success('Moved to Selected');
      refresh();
    },
    onError,
  });
  const recordConsent = useMutation({
    mutationFn: () => api.put(`/hr/hiring/candidates/${id}/consent`, { consent: true }),
    onSuccess: () => {
      toast.success('Consent recorded');
      setConsentTicked(false);
      refresh();
    },
    onError,
  });
  const nameOf = (staffId: string) => interviewers.data?.rows.find((p) => p.id === staffId)?.name ?? people.data?.rows.find((p) => p.id === staffId)?.name ?? 'Interviewer';
  const scoreText = (r: HrRoundRow) => {
    if (r.kitKey) {
      const percent = query.data?.kit?.rounds.find((k) => k.roundId === r.id)?.averagePercent;
      return percent === null || percent === undefined ? '—' : `${percent}%`;
    }
    return r.scores ? Object.entries(r.scores).map(([k, v]) => `${QUESTION_NAME[k] ?? k} ${v}`).join(' · ') : '—';
  };
  const columns: Column<HrRoundRow>[] = [
    { key: 'kind', header: 'Round', cell: (r) => (r.roundNo ? `Round ${r.roundNo} · ${KIND_NAME[r.kind] ?? r.kind}` : (KIND_NAME[r.kind] ?? r.kind)) },
    { key: 'who', header: 'Interviewer', cell: (r) => nameOf(r.interviewerStaffId) },
    { key: 'when', header: 'When (India time)', cell: (r) => formatDateTimeIST(r.scheduledAt) },
    { key: 'result', header: 'Result', cell: (r) => (r.result ? <StatusPill tone={r.result === 'go' ? 'good' : r.result === 'no_go' ? 'crit' : 'warn'}>{r.result === 'go' ? 'Go' : r.result === 'no_go' ? 'No go' : 'Hold'}</StatusPill> : <StatusPill tone="muted">Not recorded</StatusPill>) },
    { key: 'scores', header: 'Scores', cell: (r) => scoreText(r), hideOnPhone: true },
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
  const kit = d?.kit ?? null;
  const kitDef = kit ? kitsQuery.data?.kits.find((k) => k.key === kit.key) : undefined;
  const scoringRow = scoring ? d?.rounds.find((r) => r.id === scoring) : undefined;
  const scoringKitRound = scoringRow?.roundNo && kitDef ? kitDef.rounds.find((r) => r.roundNo === scoringRow.roundNo) : undefined;
  const waiting = kit ? kit.rounds.filter((r) => r.status !== 'go').map((r) => r.roundNo) : [];
  const hasKitRounds = Boolean(d?.rounds.some((r) => r.kitKey));
  const openRounds = kit ? kit.rounds.filter((r) => r.status === 'not_scheduled') : [];
  return (
    <div className="lb-page">
      <TopBar
        eyebrow="HR"
        title={d?.name ?? 'Candidate'}
        subtitle={d ? `${HIRING_ROLE_NAME[d.role] ?? d.role} · ${SOURCE_NAME[d.source] ?? d.source} · ${STAGE_NAME[d.stage] ?? d.stage}${d.phone ? ` · ${d.phone}` : d.phoneLast4 ? ` · phone ends ${d.phoneLast4}` : ''}${d.reasonCategory ? ` · ${REASON_NAME[d.reasonCategory]}` : ''}` : undefined}
        back={{ to: to('HR-Candidates'), label: 'Candidates' }}
        showSearch={false}
      />
      {d ? (
        <Card title="Consent">
          {d.consentGiven ? (
            <p>Consent recorded. The candidate agreed that Laboura may keep these details for hiring.</p>
          ) : ['rejected', 'withdrawn', 'joined'].includes(d.stage) ? (
            <p>Consent was not recorded, and this candidate is no longer in the process.</p>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                recordConsent.mutate();
              }}
            >
              <p>Consent is not recorded yet. Laboura cannot select this candidate until it is.</p>
              <label>
                <input type="checkbox" checked={consentTicked} onChange={(e) => setConsentTicked(e.target.checked)} /> The candidate agreed that Laboura may keep these details for hiring
              </label>
              <Button type="submit" disabled={!consentTicked || recordConsent.isPending}>
                Record consent
              </Button>
            </form>
          )}
        </Card>
      ) : null}
      {d?.role === 'call_agent' && !kit ? (
        <Card title="Call track">
          <p>Pick the track to use the role interview kit. Without a track the general rounds below are used.</p>
          <SelectField label="Track" value={d.track ?? ''} onChange={(v) => setTrack.mutate(v)} placeholder="Not set" options={Object.entries(CALL_TRACK_NAME).map(([value, label]) => ({ value, label }))} disabled={setTrack.isPending} />
        </Card>
      ) : null}
      {kit ? (
        <Card title={`Interview kit: ${kit.title}`}>
          <p>{kit.averagePercent === null ? 'No round scored yet.' : `Average so far: ${kit.averagePercent}%`}</p>
          {d?.role === 'call_agent' && !hasKitRounds ? (
            <SelectField label="Track" value={d.track ?? ''} onChange={(v) => setTrack.mutate(v)} placeholder="Not set" options={Object.entries(CALL_TRACK_NAME).map(([value, label]) => ({ value, label }))} disabled={setTrack.isPending} />
          ) : null}
          <ol style={{ listStyle: 'none', padding: 0, display: 'grid', gap: 8 }}>
            {kit.rounds.map((kr) => (
              <li key={kr.roundNo} aria-label={`Round ${kr.roundNo}`} style={{ border: '1px solid var(--lb-border, #ddd)', borderRadius: 8, padding: 12 }}>
                <strong>
                  Round {kr.roundNo}: {kr.title}
                </strong>{' '}
                <StatusPill tone={kr.status === 'go' ? 'good' : kr.status === 'no_go' ? 'crit' : kr.status === 'scheduled' ? 'warn' : 'muted'}>{KIT_STATUS_NAME[kr.status]}</StatusPill>
                <div>
                  {kr.interviewerStaffId ? `Interviewer: ${nameOf(kr.interviewerStaffId)}` : `Usually taken by: ${kr.interviewerRoles.map((r) => HIRING_ROLE_NAME[r] ?? (r === 'ceo' ? 'CEO' : r)).join(' or ')}`}
                  {kr.scheduledAt ? ` · ${formatDateTimeIST(kr.scheduledAt)} IST` : ''}
                  {kr.averagePercent !== null ? ` · ${kr.averagePercent}%` : ''}
                </div>
                {kr.roundId && kr.status !== 'not_scheduled' ? (
                  <Button variant="secondary" size="compact" aria-label={`Score round ${kr.roundNo}`} onClick={() => setScoring(kr.roundId)}>
                    {kr.status === 'scheduled' ? 'Score this round' : 'Change the score'}
                  </Button>
                ) : null}
              </li>
            ))}
          </ol>
          {d?.stage === 'interview' ? (
            <div>
              <Button disabled={!kit.allGo || moveToSelected.isPending} onClick={() => moveToSelected.mutate()}>
                Move to Selected
              </Button>
              {!kit.allGo ? <p role="status">{`Selected opens when all four rounds are Go. Still to do: round ${waiting.join(', round ')}.`}</p> : null}
            </div>
          ) : null}
        </Card>
      ) : null}
      <Card title="Schedule a round">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            schedule.mutate();
          }}
        >
          {kit ? (
            <SelectField label="Round" value={round.roundNo} onChange={(v) => setRound({ ...round, roundNo: v })} placeholder={openRounds.length ? 'Choose' : 'All four rounds are scheduled'} options={openRounds.map((r) => ({ value: String(r.roundNo), label: `Round ${r.roundNo}: ${r.title}` }))} />
          ) : (
            <SelectField label="Round" value={round.kind} onChange={(v) => setRound({ ...round, kind: v })} options={Object.entries(KIND_NAME).map(([value, label]) => ({ value, label }))} />
          )}
          <SelectField label="Interviewer" value={round.interviewerStaffId} onChange={(v) => setRound({ ...round, interviewerStaffId: v })} placeholder="Choose" options={(interviewers.data?.rows ?? []).map((p) => ({ value: p.id, label: `${p.name} · ${HIRING_ROLE_NAME[p.role] ?? (p.role === 'ceo' ? 'CEO' : p.role)}` }))} />
          <TextField label="Date and time (India time)" type="datetime-local" value={round.scheduledAt} onChange={(v) => setRound({ ...round, scheduledAt: v })} />
          <Button type="submit" disabled={schedule.isPending || (Boolean(kit) && !round.roundNo)}>
            Schedule
          </Button>
        </form>
      </Card>
      {scoring && scoringKitRound && kitsQuery.data ? (
        <KitScorecard
          key={scoring}
          roundId={scoring}
          round={scoringKitRound}
          noteMin={kitsQuery.data.noteMin}
          noteMax={kitsQuery.data.noteMax}
          onCancel={() => setScoring(null)}
          onDone={() => {
            setScoring(null);
            refresh();
          }}
        />
      ) : null}
      {scoring && !scoringRow?.kitKey ? (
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
