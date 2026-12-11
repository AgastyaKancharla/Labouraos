import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { StatusPill } from '../../../components/Badge';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { PHASE_NAME, TRACK_NAME, type CertificationDetail } from '../_kit/certification';

/** HR-Certification (/hr/training/week1/:id): the evidence for one person's week 1, then Pass or Fail. */
export default function HrCertification() {
  const { id = '' } = useParams<{ id: string }>();
  const to = useScreenPath();
  const toast = useToast();
  const client = useQueryClient();
  const query = useQuery({ queryKey: ['hr', 'certifications', id], queryFn: () => api.get<CertificationDetail>(`/hr/certifications/${id}`) });
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState('');
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const decide = useMutation({
    mutationFn: (decision: 'passed' | 'failed') => {
      const d = query.data as CertificationDetail;
      const body: Record<string, unknown> = { decision, note: note.trim() || undefined };
      if (decision === 'passed') body[d.evidence.kind === 'audits' ? 'auditIds' : 'visitIds'] = picked;
      return api.post<CertificationDetail>(`/hr/certifications/${id}/decide`, body);
    },
    onSuccess: (next) => {
      client.setQueryData(['hr', 'certifications', id], next);
      void client.invalidateQueries({ queryKey: ['hr'] });
      toast.success('Saved');
    },
    onError,
  });
  if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const d = query.data;
  if (!d) return <div className="lb-page"><TopBar eyebrow="HR" title="Week 1" showSearch={false} /></div>;
  const items = d.evidence.kind === 'audits' ? d.evidence.audits.map((a) => ({ id: a.id, label: `Call scored ${a.score} on ${a.on}${a.auditType ? ` (${a.auditType.replace('_', ' ')})` : ''}` })) : d.evidence.visits.map((v) => ({ id: v.id, label: `Visit on ${v.on}` }));
  const toggle = (k: string) => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const kindText = d.evidence.kind === 'audits' ? 'scored calls' : 'checked visits';
  const quizOk = d.quiz?.completed && d.quiz.passed;
  const hours = Math.floor(d.trainingStatusSeconds / 3600);
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title={`Week 1: ${d.staffName ?? ''}`} subtitle={`${TRACK_NAME[d.track] ?? d.track}, attempt ${d.attempt}. Training ${d.trainingStartsOn} to ${d.trainingEndsOn}.`} showSearch={false} />
      <Card title="Where it stands">
        <p>
          <StatusPill tone={d.status === 'passed' ? 'good' : d.status === 'failed' ? 'danger' : 'warn'}>{PHASE_NAME[d.phase] ?? d.phase}</StatusPill>
        </p>
        <p>
          Quiz: {d.quiz?.completed ? `${d.quiz.scorePercent ?? '—'}%${quizOk ? ' (passed)' : ' (not passed)'}` : 'not done yet'}.{' '}
          {!d.quiz?.completed ? <Link to={to('HR-Training')}>Record the quiz result on the Training screen</Link> : null}
        </p>
        <p>Time in training status: about {hours} hours (for information only).</p>
        {d.note ? <p>Note: {d.note}</p> : null}
      </Card>
      {d.status === 'open' ? (
        <Card title={`Pick exactly ${d.evidence.needed} ${kindText}`}>
          {items.length === 0 ? <p>No {kindText} count yet.</p> : null}
          <ul aria-label={`Eligible ${kindText}`}>
            {items.map((i) => (
              <li key={i.id}>
                <label>
                  <input type="checkbox" checked={picked.includes(i.id)} onChange={() => toggle(i.id)} /> {i.label}
                </label>
              </li>
            ))}
          </ul>
          <TextField label="Note (needed to fail; 10 to 300 characters)" value={note} onChange={setNote} />
          <Button variant="primary" disabled={decide.isPending || !quizOk || picked.length !== d.evidence.needed} onClick={() => decide.mutate('passed')}>
            Pass
          </Button>{' '}
          <Button variant="secondary" disabled={decide.isPending || note.trim().length < 10} onClick={() => decide.mutate('failed')}>
            Fail
          </Button>
          {!quizOk ? <p>Pass needs the quiz completed with at least 80 percent.</p> : null}
        </Card>
      ) : null}
    </div>
  );
}
