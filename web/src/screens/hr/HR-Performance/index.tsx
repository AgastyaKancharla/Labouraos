import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { ErrorState } from '../../../components/ErrorState';
import { DateField, SelectField, TextField } from '../../../components/fields';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { DECISION_NAME, MONTH_NAMES, RATING_NAME, REVIEW_KIND_NAME, type PipRow, type ReviewRow, type Scorecard } from '../_kit/performance';

function CallScorecardCard({ card }: { card: NonNullable<Scorecard['callScorecard']> }) {
  return (
    <Card title={`Call agent scorecard · ${card.periodLabel}`}>
      <p className="sub" style={{ marginTop: 0 }}>
        {card.probation ? `Day ${card.probation.day} of ${card.probation.of} of probation · ` : ''}
        Points <b>{card.pointsTarget === null ? card.points : `${card.points} of ${card.pointsTarget}`}</b> · {card.withTarget ? `${card.onTarget} of ${card.withTarget} metrics on target` : 'measure only'}
      </p>
      <ul aria-label="Scorecard metrics">
        {card.metrics.map((m) => (
          <li key={m.key} data-rag={m.rag ?? undefined}>
            {`${m.label}: ${m.value === null ? '—' : m.unit === 'percent' ? `${m.value}%` : m.value}`}
            {m.target ? ` (target ${m.target.max > m.target.min ? `${m.target.min}-${m.target.max}` : m.target.min}${m.unit === 'percent' ? '%' : ''}${m.rag ? `, ${RAG_WORD[m.rag]}` : ''})` : ' (measure only)'}
          </li>
        ))}
      </ul>
    </Card>
  );
}

const RAG_WORD = { green: 'on target', amber: 'a little behind', red: 'behind' } as const;

/** HR-Performance (HR waves 5 and 6): one person's month card, reviews (with the probation decision) and improvement plans. */
export default function HrPerformance() {
  const { id = '' } = useParams();
  const to = useScreenPath();
  const toast = useToast();
  const queryClient = useQueryClient();
  const now = new Date(Date.now() + 5.5 * 3600_000);
  const [year] = useState(now.getUTCFullYear());
  const [month, setMonth] = useState(String(now.getUTCMonth() + 1));
  const card = useQuery({ queryKey: ['hr', 'scorecard', id, year, month], queryFn: () => api.get<Scorecard>(`/hr/performance/people/${id}/scorecard`, { query: { year: String(year), month } }) });
  const reviews = useQuery({ queryKey: ['hr', 'reviews', id], queryFn: () => api.get<{ rows: ReviewRow[] }>(`/hr/performance/people/${id}/reviews`) });
  const pips = useQuery({ queryKey: ['hr', 'pips', id], queryFn: () => api.get<{ rows: PipRow[] }>(`/hr/performance/people/${id}/pips`) });
  const [review, setReview] = useState({ kind: 'yearly', period: String(year), decision: 'confirm', extendedTo: '', strengths: '', improve: '' });
  const [ratings, setRatings] = useState<Record<string, string>>({});
  const [pip, setPip] = useState({ startsOn: '', endsOn: '', goals: '' });
  const onError = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Could not save');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['hr'] });
  const saveReview = useMutation({
    mutationFn: () => {
      const r: Record<string, number> = {};
      for (const [k, v] of Object.entries(ratings)) if (v) r[k] = Number(v);
      const body: Record<string, unknown> = { kind: review.kind, period: review.period, ratings: r, strengths: review.strengths || null, improve: review.improve || null };
      if (review.kind === 'probation') {
        body.decision = review.decision;
        if (review.decision === 'extend') body.extendedTo = review.extendedTo;
      }
      return api.post(`/hr/performance/people/${id}/reviews`, body);
    },
    onSuccess: () => {
      toast.success('Review saved');
      setRatings({});
      refresh();
    },
    onError,
  });
  const share = useMutation({ mutationFn: (rid: string) => api.post(`/hr/performance/reviews/${rid}/share`, {}), onSuccess: refresh, onError });
  const startPip = useMutation({
    mutationFn: () => api.post(`/hr/performance/people/${id}/pips`, { startsOn: pip.startsOn, endsOn: pip.endsOn, goals: pip.goals.split('\n').map((g) => g.trim()).filter(Boolean) }),
    onSuccess: () => {
      toast.success('Plan started');
      setPip({ startsOn: '', endsOn: '', goals: '' });
      refresh();
    },
    onError,
  });
  const checkIn = useMutation({
    mutationFn: ({ pid, onTrack }: { pid: string; onTrack: boolean }) => api.post(`/hr/performance/pips/${pid}/check-ins`, { onTrack }),
    onSuccess: refresh,
    onError,
  });
  const closePip = useMutation({
    mutationFn: ({ pid, outcome }: { pid: string; outcome: string }) => api.put(`/hr/performance/pips/${pid}/close`, { outcome }),
    onSuccess: refresh,
    onError,
  });
  const reviewColumns: Column<ReviewRow>[] = [
    { key: 'kind', header: 'Review', cell: (r) => `${REVIEW_KIND_NAME[r.kind] ?? r.kind} · ${r.period}` },
    { key: 'ratings', header: 'Ratings', cell: (r) => Object.entries(r.ratings).map(([k, v]) => `${RATING_NAME[k] ?? k} ${v}`).join(' · '), hideOnPhone: true },
    { key: 'decision', header: 'Decision', cell: (r) => (r.decision ? `${DECISION_NAME[r.decision]}${r.extendedTo ? ` to ${r.extendedTo}` : ''}` : '—') },
    { key: 'shared', header: 'Shared', cell: (r) => (r.sharedAt ? 'Yes' : <Button variant="secondary" size="compact" aria-label={`Share ${r.period} review`} disabled={share.isPending} onClick={() => share.mutate(r.id)}>Share</Button>) },
  ];
  const pipColumns: Column<PipRow>[] = [
    { key: 'dates', header: 'Plan', cell: (r) => `${r.startsOn} to ${r.endsOn}` },
    { key: 'goals', header: 'Goals', cell: (r) => r.goals.map((g) => g.text).join(' · ') },
    { key: 'checks', header: 'Check-ins', cell: (r) => (r.checkIns.length ? r.checkIns.map((c) => `${c.on} ${c.onTrack ? 'on track' : 'behind'}`).join(', ') : 'None yet') },
    { key: 'outcome', header: 'Outcome', cell: (r) => r.outcome ?? 'Running' },
    {
      key: 'act',
      header: 'Act',
      cell: (r) =>
        r.outcome ? null : (
          <span style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
            <Button variant="secondary" size="compact" aria-label="Check-in on track" onClick={() => checkIn.mutate({ pid: r.id, onTrack: true })}>On track</Button>
            <Button variant="secondary" size="compact" aria-label="Check-in behind" onClick={() => checkIn.mutate({ pid: r.id, onTrack: false })}>Behind</Button>
            <Button variant="secondary" size="compact" aria-label="Close plan passed" onClick={() => closePip.mutate({ pid: r.id, outcome: 'passed' })}>Passed</Button>
          </span>
        ),
    },
  ];
  if (card.isError) {
    return (
      <div className="lb-page">
        <TopBar eyebrow="HR" title="Performance" back={{ to: to('HR-Reviews'), label: 'Reviews' }} showSearch={false} />
        <ErrorState error={card.error} onRetry={() => void card.refetch()} />
      </div>
    );
  }
  const c = card.data;
  return (
    <div className="lb-page">
      <TopBar eyebrow="HR" title={c?.person.name ?? 'Performance'} subtitle={c ? `${c.person.code} · scorecard, reviews and improvement plans` : undefined} back={{ to: to('HR-Reviews'), label: 'Reviews' }} showSearch={false} />
      <Card title={`Scorecard · ${MONTH_NAMES[Number(month) - 1]} ${year}`}>
        <SelectField label="Month" value={month} onChange={setMonth} options={MONTH_NAMES.map((label, i) => ({ value: String(i + 1), label }))} />
        {c ? (
          <ul>
            <li>{`Attendance: ${c.attendance.full} full days, ${c.attendance.half} half days, ${c.attendance.absent} absent, ${c.attendance.leave} on leave`}</li>
            <li>{`Late: ${c.attendance.lateDays} days, ${c.attendance.lateMinutes} minutes`}</li>
            <li>{c.quality.audits ? `Call quality: average ${c.quality.average} over ${c.quality.audits} audits, ${c.quality.criticalFails} critical fails` : 'Call quality: no audits this month'}</li>
            {c.person.role !== 'call_agent' && <li>{c.targetsSet ? 'Targets are set for this month (actual against target is on the manager screens)' : 'No targets set for this month'}</li>}
            {c.person.role === 'call_agent' && !c.callScorecard && <li>Scorecard: nothing to show for this month yet</li>}
          </ul>
        ) : null}
      </Card>
      {/* Owner, 21 Dec 2026: a call agent's targets are his scorecard (set by the CEO); counts and points only. */}
      {c?.callScorecard && <CallScorecardCard card={c.callScorecard} />}
      <Card title="Write a review">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveReview.mutate();
          }}
        >
          <SelectField label="Kind" value={review.kind} onChange={(v) => setReview({ ...review, kind: v })} options={Object.entries(REVIEW_KIND_NAME).map(([value, label]) => ({ value, label }))} />
          <TextField label="Period" value={review.period} onChange={(v) => setReview({ ...review, period: v })} />
          {Object.entries(RATING_NAME).map(([key, label]) => (
            <SelectField key={key} label={`${label} (1 to 5)`} value={ratings[key] ?? ''} onChange={(v) => setRatings({ ...ratings, [key]: v })} placeholder="Not rated" options={['1', '2', '3', '4', '5'].map((n) => ({ value: n, label: n }))} />
          ))}
          {review.kind === 'probation' ? <SelectField label="Decision" value={review.decision} onChange={(v) => setReview({ ...review, decision: v })} options={Object.entries(DECISION_NAME).map(([value, label]) => ({ value, label }))} /> : null}
          {review.kind === 'probation' && review.decision === 'extend' ? <DateField label="New probation end date" value={review.extendedTo} onChange={(v) => setReview({ ...review, extendedTo: v })} /> : null}
          <TextField label="Strengths" value={review.strengths} onChange={(v) => setReview({ ...review, strengths: v })} />
          <TextField label="What to improve" value={review.improve} onChange={(v) => setReview({ ...review, improve: v })} />
          <Button type="submit" disabled={saveReview.isPending}>
            Save review
          </Button>
        </form>
      </Card>
      <DataTable caption="Reviews" columns={reviewColumns} rows={reviews.data?.rows} rowKey={(r) => r.id} loading={reviews.isPending} emptyTitle="No reviews yet" emptyBody="Write the first one above." pageSize={10} />
      <Card title="Start an improvement plan">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            startPip.mutate();
          }}
        >
          <DateField label="Starts on" value={pip.startsOn} onChange={(v) => setPip({ ...pip, startsOn: v })} />
          <DateField label="Ends on (30 to 60 days)" value={pip.endsOn} onChange={(v) => setPip({ ...pip, endsOn: v })} />
          <label>
            Goals (one per line, up to 5)
            <textarea value={pip.goals} onChange={(e) => setPip({ ...pip, goals: e.target.value })} rows={4} />
          </label>
          <Button type="submit" disabled={startPip.isPending}>
            Start plan
          </Button>
        </form>
      </Card>
      <DataTable caption="Improvement plans" columns={pipColumns} rows={pips.data?.rows} rowKey={(r) => r.id} loading={pips.isPending} emptyTitle="No plans" emptyBody="Plans run 30 to 60 days with weekly check-ins." pageSize={10} />
    </div>
  );
}
