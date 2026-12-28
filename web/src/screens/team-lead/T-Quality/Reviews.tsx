import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, formatTimeIST } from '../../../lib/format/date';
import { AuditThread } from '../../call-agent/_quality/AuditThread';
import type { Thread } from '../../call-agent/_quality/api';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/**
 * Reviews of audits (audit feedback to agents, 9 Dec 2026), shared by the Team Lead, the Manager and the Quality
 * Auditor consoles: the agent asked "I think this score is wrong"; the person who decides keeps or changes the score
 * with a reason; the agent's Team Lead agrees or asks the Manager to look again (2 working days); the Manager (the CEO
 * when the Manager decided first) breaks the tie. Who may do what comes from the server in `can`: the screen only
 * shows the buttons the server says are his, and the server refuses everything else.
 */
type Answer = 'yes' | 'partly' | 'no' | 'na';
export interface ReviewRow {
  id: string;
  auditId: string;
  status: string;
  callCode: string | null;
  agent: { id: string; name: string | null };
  auditor: { id: string; name: string | null; type: string | null; label: string | null };
  decider: { id: string; name: string | null } | null;
  score: number;
  originalScore: number | null;
  criticalFail: boolean;
  decision: string | null;
  createdAt: string;
  decidedAt: string | null;
  mineToDecide: boolean;
}
interface ReviewList {
  status: string;
  counts: Record<string, number>;
  rows: ReviewRow[];
}
interface FormQ { key: string; group: string; label: string; points: number; partlyAllowed: boolean }
interface ReviewDetail {
  id: string;
  auditId: string;
  status: string;
  reason: string | null;
  createdAt: string;
  call: { code: string; direction: string | null; at: string } | null;
  agent: { id: string; name: string | null } | null;
  auditor: { id: string; name: string | null; role: string; label: string | null } | null;
  decider: { name: string | null; role: string } | null;
  tieBreaker: { name: string | null; role: string } | null;
  audit: { score: number; originalScore: number | null; band: string; criticalFails: string[]; criticalNotes: Record<string, string> | null; answers: Record<string, Answer> | null; note: string | null; strengths: string | null };
  outcome: { auditorDecision: string | null; auditorReason: string | null; teamLeadAgrees: boolean | null; escalatedAt: string | null; managerDecision: string | null; managerReason: string | null };
  revisions: Array<{ revision: number; score: number; source: string; reason: string | null; by: { name: string | null; role: string }; at: string }>;
  form: { questions: FormQ[]; groups: Array<{ key: string; label: string }>; criticalItems: Array<{ key: string; label: string }> };
  can: { decide: boolean; tieBreak: boolean; escalate: boolean; agree: boolean; escalateUntil: string | null };
  thread: Thread;
}

const STATUS_WORDS: Record<string, string> = { open: 'Waiting for a decision', with_manager: 'With the Manager', decided: 'Decided', closed: 'Closed' };
const SOURCE_WORDS: Record<string, string> = { edit: 'Audit', review_auditor: 'Review decision', review_manager: 'Manager’s decision' };
const when = (iso: string) => `${formatDateIST(iso)} ${formatTimeIST(iso)}`;
export const reviewKeys = { list: (status: string) => ['quality-reviews', 'list', status] as const, detail: (id: string) => ['quality-reviews', 'detail', id] as const };

export function useOpenReviewCount() {
  const q = useQuery({ queryKey: reviewKeys.list('open'), queryFn: () => api.get<ReviewList>('/quality/reviews?status=open'), retry: false });
  return { count: q.data?.rows.length ?? 0, mine: q.data?.rows.filter((r) => r.mineToDecide).length ?? 0 };
}

export function ReviewsPanel({ initialId }: { initialId?: string | null }) {
  const [status, setStatus] = useState('open');
  const [openId, setOpenId] = useState<string | null>(initialId ?? null);
  const list = useQuery({ queryKey: reviewKeys.list(status), queryFn: () => api.get<ReviewList>(`/quality/reviews?status=${status}`) });
  const columns: Column<ReviewRow>[] = [
    { key: 'agent', header: 'Agent', cell: (r) => r.agent.name ?? '—' },
    { key: 'call', header: 'Call', cell: (r) => r.callCode ?? '—' },
    { key: 'by', header: 'Audit by', cell: (r) => `${r.auditor.name ?? '—'}${r.auditor.label ? ` · ${r.auditor.label}` : ''}` },
    { key: 'score', header: 'Score', cell: (r) => (r.originalScore !== null && r.originalScore !== r.score ? `${r.originalScore} → ${r.score}` : r.criticalFail ? 'FAIL' : `${r.score}`) },
    { key: 'status', header: 'Status', cell: (r) => `${STATUS_WORDS[r.status] ?? r.status}${r.mineToDecide ? ' · yours to decide' : ''}` },
    { key: 'asked', header: 'Asked', cell: (r) => formatDateIST(r.createdAt) },
    { key: 'open', header: '', cell: (r) => <Button size="compact" onClick={() => setOpenId(r.id)}>Open</Button> },
  ];
  return (
    <div data-testid="reviews-panel">
      <Card title="Reviews of audits" aside={<span className="sub">{list.data ? `${list.data.counts.open + list.data.counts.with_manager} waiting` : ''}</span>}>
        <label>
          Show{' '}
          <SearchSelect value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Show reviews">
            <option value="open">Waiting</option>
            <option value="decided">Decided (Team Lead may still ask the Manager)</option>
            <option value="closed">Closed</option>
            <option value="all">All</option>
          </SearchSelect>
        </label>
        <DataTable columns={columns} rows={list.data?.rows} rowKey={(r) => r.id} caption="Reviews" loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} emptyTitle="No reviews here." />
      </Card>
      {openId && <ReviewDetailCard key={openId} id={openId} onClose={() => setOpenId(null)} />}
    </div>
  );
}

function ReviewDetailCard({ id, onClose }: { id: string; onClose: () => void }) {
  const detail = useQuery({ queryKey: reviewKeys.detail(id), queryFn: () => api.get<ReviewDetail>(`/quality/reviews/${encodeURIComponent(id)}`) });
  const d = detail.data;
  if (detail.error) {
    const missing = detail.error instanceof ApiError && detail.error.status === 404;
    return (
      <Card title="Review" aside={<Button size="compact" onClick={onClose}>Close</Button>}>
        <p className="sub" role="alert">{missing ? 'This review is not available to you.' : 'The review could not be loaded.'}</p>
      </Card>
    );
  }
  if (!d) return <Card title="Review"><p className="sub">Loading…</p></Card>;
  const a = d.audit;
  return (
    <Card title={`Review · ${d.agent?.name ?? 'agent'} · ${d.call?.code ?? ''}`} aside={<Button size="compact" onClick={onClose}>Close</Button>} aria-label="Review">
      <p data-testid="review-status"><b>{STATUS_WORDS[d.status] ?? d.status}</b> · asked {when(d.createdAt)}</p>
      <p className="sub">Audit by {d.auditor?.name ?? '—'}{d.auditor?.label ? ` (${d.auditor.label})` : ''} · score {a.criticalFails.length > 0 ? 'FAIL' : `${a.score} / 100`}{a.originalScore !== null && a.originalScore !== a.score ? ` (first score ${a.originalScore})` : ''}</p>
      <p className="sub">Decided by {d.decider?.name ?? '—'}{d.tieBreaker ? ` · if the Team Lead asks again: ${d.tieBreaker.name ?? d.tieBreaker.role}` : ' · final'}</p>
      <div className="lbl">The agent says</div>
      <p data-testid="review-reason">{d.reason}</p>
      {a.note && (<><div className="lbl">The audit’s comment</div><p>{a.note}</p></>)}
      {d.outcome.auditorDecision && (
        <p data-testid="review-outcome">Decision: score {d.outcome.auditorDecision === 'kept' ? 'kept' : 'changed'}. {d.outcome.auditorReason}
          {d.outcome.managerDecision ? ` Manager: ${d.outcome.managerDecision === 'kept' ? 'the earlier result stands' : 'score changed'}. ${d.outcome.managerReason ?? ''}` : ''}</p>
      )}
      {d.revisions.length > 1 && (
        <div data-testid="review-history">
          <div className="lbl">History of the score</div>
          {d.revisions.map((r) => (
            <p key={r.revision} className="sub">{SOURCE_WORDS[r.source] ?? r.source} · {r.score} / 100 · {r.by.name ?? r.by.role} · {when(r.at)}{r.reason ? ` · ${r.reason}` : ''}</p>
          ))}
        </div>
      )}
      {d.can.decide && <DecideForm d={d} route={`/quality/reviews/${encodeURIComponent(d.id)}/decide`} label="Decide the review" />}
      {d.can.tieBreak && <DecideForm d={d} route={`/manager/quality/reviews/${encodeURIComponent(d.id)}/decide`} label="Decide (the Team Lead asked the Manager to look again)" />}
      {(d.can.agree || d.can.escalate) && <TeamLeadStep d={d} />}
      <AuditThread auditId={d.auditId} thread={d.thread} note={null} noteBy={null} postPath={`/quality/audits/${encodeURIComponent(d.auditId)}/messages`} invalidateKey={reviewKeys.detail(d.id)} />
    </Card>
  );
}

function useAfter(id: string) {
  const queryClient = useQueryClient();
  return () => {
    void queryClient.invalidateQueries({ queryKey: reviewKeys.detail(id) });
    void queryClient.invalidateQueries({ queryKey: ['quality-reviews'] });
  };
}

function DecideForm({ d, route, label }: { d: ReviewDetail; route: string; label: string }) {
  const toast = useToast();
  const after = useAfter(d.id);
  const [decision, setDecision] = useState<'kept' | 'changed'>('kept');
  const [reason, setReason] = useState('');
  const [answers, setAnswers] = useState<Record<string, Answer>>(() => ({ ...(d.audit.answers ?? {}) }));
  const [fails, setFails] = useState<string[]>(d.audit.criticalFails);
  const [error, setError] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: () => api.post(route, decision === 'kept' ? { decision, reason: reason.trim() } : { decision, reason: reason.trim(), answers, criticalFails: fails, criticalNotes: d.audit.criticalNotes ?? {} }),
    onSuccess: () => {
      toast.success('The review is decided.');
      after();
    },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'The decision could not be saved.'),
  });
  const ready = reason.trim().length >= 10 && (decision === 'kept' || d.form.questions.every((q) => answers[q.key]));
  return (
    <form
      aria-label={label}
      data-testid="decide-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) save.mutate();
      }}
    >
      <div className="lbl">{label}</div>
      <label><input type="radio" name="decision" checked={decision === 'kept'} onChange={() => setDecision('kept')} /> Keep the score</label>{' '}
      <label><input type="radio" name="decision" checked={decision === 'changed'} onChange={() => setDecision('changed')} /> Change the score</label>
      {decision === 'changed' && (
        <div>
          {d.form.questions.map((q) => (
            <label key={q.key} style={{ display: 'block' }}>
              {q.key} · {q.label} ({q.points}){' '}
              <SearchSelect value={answers[q.key] ?? ''} aria-label={`${q.key} ${q.label}`} onChange={(e) => setAnswers({ ...answers, [q.key]: e.target.value as Answer })}>
                <option value="">Choose</option>
                <option value="yes">Yes</option>
                {q.partlyAllowed && <option value="partly">Partly</option>}
                <option value="no">No</option>
                <option value="na">Not applicable</option>
              </SearchSelect>
            </label>
          ))}
          <div className="lbl">Critical items that failed</div>
          {d.form.criticalItems.map((c) => (
            <label key={c.key} style={{ display: 'block' }}>
              <input type="checkbox" checked={fails.includes(c.key)} onChange={(e) => setFails(e.target.checked ? [...fails, c.key] : fails.filter((k) => k !== c.key))} /> {c.key} {c.label}
            </label>
          ))}
        </div>
      )}
      <label className="lbl" htmlFor={`reason-${d.id}`}>Why (at least 10 characters, no phone numbers)</label>
      <textarea id={`reason-${d.id}`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
      {error && <p className="sub" role="alert" style={{ color: 'var(--bad, #b3261e)' }}>{error}</p>}
      <Button variant="primary" type="submit" disabled={!ready} loading={save.isPending}>Save decision</Button>
    </form>
  );
}

function TeamLeadStep({ d }: { d: ReviewDetail }) {
  const toast = useToast();
  const after = useAfter(d.id);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const agree = useMutation({ mutationFn: () => api.post(`/quality/reviews/${encodeURIComponent(d.id)}/agree`), onSuccess: () => { toast.success('Thank you. The review is closed.'); after(); }, onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not save.') });
  const escalate = useMutation({ mutationFn: () => api.post(`/quality/reviews/${encodeURIComponent(d.id)}/escalate`, { reason: reason.trim() }), onSuccess: () => { toast.success('The Manager was asked to look again.'); after(); }, onError: (e) => setError(e instanceof ApiError ? e.message : 'Could not save.') });
  return (
    <div data-testid="team-lead-step">
      <div className="lbl">Your answer to the decision</div>
      {d.can.escalateUntil && d.can.escalate && <p className="sub">You can ask the Manager to look again until {when(d.can.escalateUntil)}.</p>}
      <Button variant="primary" onClick={() => agree.mutate()} loading={agree.isPending}>I agree</Button>{' '}
      {d.can.escalate && !asking && <Button onClick={() => setAsking(true)}>Ask the Manager to look again</Button>}
      {asking && (
        <form onSubmit={(e) => { e.preventDefault(); if (reason.trim().length >= 10) escalate.mutate(); }} aria-label="Ask the Manager">
          <label className="lbl" htmlFor={`esc-${d.id}`}>Why do you disagree?</label>
          <textarea id={`esc-${d.id}`} value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
          <Button variant="primary" type="submit" disabled={reason.trim().length < 10} loading={escalate.isPending}>Send to the Manager</Button>
        </form>
      )}
      {error && <p className="sub" role="alert" style={{ color: 'var(--bad, #b3261e)' }}>{error}</p>}
    </div>
  );
}
