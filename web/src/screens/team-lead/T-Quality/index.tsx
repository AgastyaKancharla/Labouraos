import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ms } from '../../ceo/_kit/format';
import { humanize } from '../../ceo/_kit/kit';
import type { Brief } from '../_kit/api';

/**
 * Call quality (T-Quality), rebuilt 9 Dec 2026 from the quality plan: the team's call counts per agent, then one
 * agent's full call list with filters, then one call with the weighted audit form (16 questions, 100 points, 9
 * critical items). A recording's link is asked for only when ▶ is pressed, so "listened" is logged only for a real
 * play (every play and every audit is written to the audit log by the server).
 */
type Answer = 'yes' | 'partly' | 'no' | 'na';
interface Question { key: string; group: string; label: string; help: string; points: number; partlyAllowed: boolean }
interface Form {
  version: number;
  passMark: number;
  weeklyTarget: number;
  groups: Array<{ key: string; label: string; points: number }>;
  questions: Question[];
  criticalItems: Array<{ key: string; label: string; help: string }>;
  coachingActions: string[];
}
interface AgentRow {
  staff: Brief;
  calls: number;
  in: number;
  out: number;
  notAnswered: number;
  avgTalkSec: number | null;
  audited: number;
  target: number;
  score: number | null;
  criticalFails: number;
  openFlags: number;
  dialpad: { total: number; made: number; notMade: number } | null;
}
interface Board {
  form: Form;
  range: { from: string; to: string };
  summary: { toListen: number; agents: number; calls: number; in: number; out: number; audited: number; target: number; teamScore: number | null; criticalFails: number };
  agents: AgentRow[];
  picked: Array<{ id: string; code: string; agent: Brief | null; with: string | null; at: string; durationSec: number | null; direction: string | null; result: string | null }>;
}
interface CallListRow {
  id: string;
  code: string;
  at: string;
  direction: string | null;
  with: string | null;
  phoneLast4: string | null;
  durationSec: number | null;
  answered: boolean;
  outcome: string | null;
  hasRecording: boolean;
  noRecordingReason: string | null;
  audit: { score: number; criticalFail: boolean } | null;
}
interface CallList {
  staff: Brief;
  total: number;
  page: number;
  pageSize: number;
  rows: CallListRow[];
  dialpad: Array<{ id: string; at: string; madeCall: boolean | null; outcome: string | null; note: string | null }> | null;
}
interface Detail {
  form: Form;
  call: {
    id: string;
    code: string;
    agent: Brief;
    at: string;
    direction: string | null;
    purpose: string | null;
    callType: string | null;
    with: string | null;
    phoneLast4: string | null;
    durationSec: number | null;
    outcome: string | null;
    agentNote: string | null;
    hasRecording: boolean;
    noticePlayedByPhone: boolean;
    agentMustSayNotice: boolean;
  };
  canAudit: boolean;
  cannotAuditReason: string | null;
  audit: {
    formVersion: number | null;
    score: number;
    answers: Record<string, Answer> | null;
    criticalFails: string[];
    criticalNotes: Record<string, string> | null;
    note: string | null;
    strengths: string | null;
    coachingAction: string | null;
    followUpOn: string | null;
    flagged: boolean;
    oldChecks: boolean[] | null;
  } | null;
}

const DAY = 24 * 3600 * 1000;
const dayOf = (key: string) => new Date(`${key}T00:00:00.000Z`);
const keyOf = (d: Date) => d.toISOString().slice(0, 10);
const OPTIONS: Array<[Answer, string]> = [['yes', 'Yes'], ['partly', 'Partly'], ['no', 'No'], ['na', 'Not needed']];
const COACHING: Record<string, string> = { none: 'Nothing more', one_to_one: 'Talk 1:1', listen_together: 'Listen to a good call together', training: 'Training', verbal_reminder: 'Verbal reminder' };

/** Score as the server works it out: Yes full, Partly half, No 0, Not needed left out; a critical fail is 0. */
function liveScore(form: Form, answers: Record<string, Answer | ''>, fails: string[]): { score: number | null; fail: boolean } {
  let earned = 0;
  let possible = 0;
  for (const q of form.questions) {
    const a = answers[q.key];
    if (!a || a === 'na') continue;
    possible += q.points * 2;
    earned += a === 'yes' ? q.points * 2 : a === 'partly' ? q.points : 0;
  }
  if (possible === 0) return { score: null, fail: fails.length > 0 };
  return { score: fails.length > 0 ? 0 : Math.round((earned / possible) * 100), fail: fails.length > 0 };
}

function bandText(score: number | null, fail: boolean, passMark: number): string {
  if (fail) return 'FAIL (critical)';
  if (score === null) return '—';
  const band = score >= 90 ? 'Excellent' : score >= passMark ? 'Good' : score >= 70 ? 'Needs coaching' : 'Below standard';
  return `${score} / 100 · ${band}`;
}

export default function TeamLeadQuality() {
  const to = useScreenPath();
  const now = useNow();
  const today = istDateKey(now);
  const [preset, setPreset] = useState<'week' | 'last_week' | 'month' | 'custom'>('week');
  const [custom, setCustom] = useState<{ from: string; to: string }>({ from: today, to: today });
  const [agentId, setAgentId] = useState<string | null>(null);
  const [callId, setCallId] = useState<string | null>(null);

  const range = (() => {
    if (preset === 'custom') return custom;
    if (preset === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
    const weekday = (dayOf(today).getUTCDay() + 6) % 7;
    const monday = new Date(dayOf(today).getTime() - weekday * DAY);
    if (preset === 'last_week') return { from: keyOf(new Date(monday.getTime() - 7 * DAY)), to: keyOf(new Date(monday.getTime() - DAY)) };
    return { from: keyOf(monday), to: today };
  })();
  const board = useQuery({ queryKey: ['team-lead', 'quality', range.from, range.to], queryFn: () => api.get<Board>(`/team-lead/quality?from=${range.from}&to=${range.to}`) });
  const b = board.data;

  return (
    <div className="lb-page">
      <TopBar showSearch={false} back={{ to: to('T-Home'), label: 'My team' }} title="Call quality" subtitle="Your agents' calls, and the audit of each call you listen to." />
      <Card flush>
        <div className="tq-filters">
          <label>
            Dates
            <select value={preset} onChange={(e) => setPreset(e.target.value as typeof preset)} aria-label="Dates">
              <option value="week">This week</option>
              <option value="last_week">Last week</option>
              <option value="month">This month</option>
              <option value="custom">Pick dates</option>
            </select>
          </label>
          {preset === 'custom' && (
            <>
              <label>
                From
                <input type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} aria-label="From" />
              </label>
              <label>
                To
                <input type="date" value={custom.to} min={custom.from} max={today} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} aria-label="To" />
              </label>
            </>
          )}
        </div>
      </Card>
      <StatGrid>
        <StatTile label="Agents in team" value={b?.summary.agents ?? '—'} tone="royal" loading={board.isPending} />
        <StatTile label="Calls" value={b ? `${b.summary.calls}` : '—'} detail={b ? `in ${b.summary.in} · out ${b.summary.out}` : undefined} tone="royal" loading={board.isPending} />
        <StatTile label="Audited" value={b ? `${b.summary.audited} of ${b.summary.target}` : '—'} tone="gold" loading={board.isPending} />
        <StatTile label="Team score" value={b?.summary.teamScore == null ? '—' : `${b.summary.teamScore} / 100`} tone="good" loading={board.isPending} />
        <StatTile label="Critical fails" value={b?.summary.criticalFails ?? '—'} tone="red" loading={board.isPending} />
      </StatGrid>
      {board.error && !b ? <AgentsTable b={undefined} error={board.error} onRetry={() => void board.refetch()} open={() => undefined} /> : <AgentsTable b={b} open={(id) => { setAgentId(id); setCallId(null); }} />}
      {b && b.picked.length > 0 && (
        <Card title="Picked for you today">
          <ul className="tl-note" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
            {b.picked.map((c) => (
              <li key={c.id}>
                {c.agent?.name ?? '—'} · {c.with ?? 'the caller'} · {formatTimeIST(c.at)} · {ms(c.durationSec)}{' '}
                <Button size="compact" onClick={() => { setAgentId(c.agent?.id ?? null); setCallId(c.id); }}>
                  Open
                </Button>
              </li>
            ))}
          </ul>
          <div className="tl-note">The system picks 3 calls a day for you · the target is {b.form.weeklyTarget} audited calls per agent each week · pass mark {b.form.passMark}</div>
        </Card>
      )}
      {agentId && b && <AgentPage key={agentId} agentId={agentId} range={range} form={b.form} onOpen={setCallId} onClose={() => { setAgentId(null); setCallId(null); }} />}
      {callId && b && <CallPanel key={callId} callId={callId} onClose={() => setCallId(null)} />}
    </div>
  );
}

function AgentsTable({ b, open, error, onRetry }: { b: Board | undefined; open: (id: string) => void; error?: unknown; onRetry?: () => void }) {
  const columns: Column<AgentRow>[] = [
    { key: 'agent', header: 'Agent', cell: (a) => a.staff.name, sortValue: (a) => a.staff.name },
    { key: 'calls', header: 'Calls', cell: (a) => a.calls, sortValue: (a) => a.calls, align: 'right' },
    { key: 'in', header: 'In', cell: (a) => a.in, align: 'right', hideOnPhone: true },
    { key: 'out', header: 'Out', cell: (a) => a.out, align: 'right', hideOnPhone: true },
    { key: 'na', header: 'Not answered', cell: (a) => a.notAnswered, align: 'right', hideOnPhone: true },
    { key: 'talk', header: 'Avg talk', cell: (a) => ms(a.avgTalkSec), hideOnPhone: true },
    { key: 'audited', header: 'Audited', cell: (a) => `${a.audited}/${a.target}`, sortValue: (a) => a.audited },
    { key: 'score', header: 'Score', cell: (a) => (a.score === null ? '—' : a.score), sortValue: (a) => a.score, align: 'right' },
    { key: 'crit', header: 'Auto-fails', cell: (a) => (a.criticalFails ? <StatusPill tone="danger">{a.criticalFails}</StatusPill> : 0), sortValue: (a) => a.criticalFails, align: 'right' },
    { key: 'open', header: '', cell: (a) => <Button size="compact" onClick={() => open(a.staff.id)}>Open calls</Button> },
  ];
  return (
    <Card flush>
      <DataTable columns={columns} rows={b?.agents} rowKey={(a) => a.staff.id} caption="Agents" loading={!b && !error} error={error} onRetry={onRetry} emptyTitle="No agents in your team." />
      {b?.agents.some((a) => a.dialpad) && (
        <div className="tl-note" style={{ padding: '0 18px 14px' }}>
          Field agents call from the phone's own dial pad: not recorded, so no audit. {b.agents.filter((a) => a.dialpad).map((a) => `${a.staff.name}: ${a.dialpad!.made} made, ${a.dialpad!.notMade} not made`).join(' · ')}
        </div>
      )}
    </Card>
  );
}

const FILTERS: Array<{ key: string; label: string; options: Array<[string, string]> }> = [
  { key: 'direction', label: 'Direction', options: [['inbound', 'In'], ['outbound', 'Out']] },
  { key: 'answered', label: 'Answered', options: [['yes', 'Answered'], ['no', 'Not answered']] },
  { key: 'outcome', label: 'Outcome', options: ['interested', 'accepted_offer', 'rejected_offer', 'callback_requested', 'not_interested', 'working_now', 'wrong_number', 'do_not_call', 'busy', 'switched_off', 'other'].map((o) => [o, humanize(o)] as [string, string]) },
  { key: 'len', label: 'Length', options: [['under30', 'Under 30 s'], ['30to180', '30 s to 3 min'], ['180to600', '3 to 10 min'], ['over600', 'Over 10 min']] },
  { key: 'type', label: 'Call type', options: [['job_seeker', 'Job seeker'], ['business', 'Business'], ['referral', 'Partner']] },
  { key: 'audited', label: 'Audit', options: [['audited', 'Audited'], ['not_audited', 'Not audited'], ['critical_fail', 'Critical fail']] },
  { key: 'recording', label: 'Recording', options: [['yes', 'Has recording'], ['no', 'No recording']] },
];

function AgentPage({ agentId, range, form, onOpen, onClose }: { agentId: string; range: { from: string; to: string }; form: Form; onOpen: (id: string) => void; onClose: () => void }) {
  const now = useNow();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ from: range.from, to: range.to, page: String(page) });
  for (const [k, v] of Object.entries(filters)) if (v) query.set(k, v);
  const list = useQuery({ queryKey: ['team-lead', 'quality', 'agent', agentId, query.toString()], queryFn: () => api.get<CallList>(`/team-lead/quality/agents/${agentId}/calls?${query.toString()}`) });
  const d = list.data;
  const when = (iso: string) => (istDateKey(iso) === istDateKey(now) ? `Today ${formatTimeIST(iso)}` : `${formatDateIST(iso)} ${formatTimeIST(iso)}`);
  const columns: Column<CallListRow>[] = [
    {
      key: 'play',
      header: '▶',
      cell: (c) => (c.hasRecording ? <Button size="compact" onClick={() => onOpen(c.id)} aria-label={`Open call ${c.code}`}>▶</Button> : <span className="tl-sub" title={c.noRecordingReason ?? ''}>—</span>),
    },
    { key: 'time', header: 'Time (IST)', cell: (c) => when(c.at), sortValue: (c) => c.at },
    { key: 'dir', header: 'In/Out', cell: (c) => (c.direction === 'inbound' ? 'In' : 'Out') },
    { key: 'with', header: 'With', cell: (c) => c.with ?? '—', hideOnPhone: true },
    { key: 'phone', header: 'Phone', cell: (c) => (c.phoneLast4 ? `••${c.phoneLast4}` : '—'), hideOnPhone: true },
    { key: 'len', header: 'Length', cell: (c) => ms(c.durationSec) },
    { key: 'outcome', header: 'Outcome', cell: (c) => (c.outcome ? humanize(c.outcome) : '—'), hideOnPhone: true },
    {
      key: 'audit',
      header: 'Audit',
      cell: (c) =>
        c.audit ? (
          <Button size="compact" onClick={() => onOpen(c.id)}>{c.audit.criticalFail ? 'FAIL' : `${c.audit.score} / 100`}</Button>
        ) : c.hasRecording ? (
          <Button size="compact" variant="primary" onClick={() => onOpen(c.id)}>Listen and audit</Button>
        ) : (
          <span className="tl-sub">{c.noRecordingReason ?? 'No recording'}</span>
        ),
    },
  ];
  return (
    <Card title={`${d?.staff.name ?? 'Agent'} · calls`} aside={<Button onClick={onClose}>Close</Button>} flush>
      <div className="tq-filters" role="group" aria-label="Filters">
        {FILTERS.map((f) => (
          <label key={f.key}>
            {f.label}
            <select value={filters[f.key] ?? ''} onChange={(e) => { setFilters({ ...filters, [f.key]: e.target.value }); setPage(1); }} aria-label={f.label}>
              <option value="">All</option>
              {f.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        ))}
      </div>
      <DataTable columns={columns} rows={d?.rows} rowKey={(c) => c.id} caption="Calls" loading={list.isPending} error={list.error} onRetry={() => void list.refetch()} pageSize={50} emptyTitle="No calls match these filters." />
      {d && d.total > d.pageSize && (
        <div className="tl-actions" style={{ padding: '0 18px 14px' }}>
          <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>Newer</Button>
          <span className="tl-sub">Page {page} of {Math.ceil(d.total / d.pageSize)}</span>
          <Button disabled={page * d.pageSize >= d.total} onClick={() => setPage(page + 1)}>Older</Button>
        </div>
      )}
      {d?.dialpad && d.dialpad.length > 0 && (
        <div style={{ padding: '0 18px 14px' }}>
          <h4>Dial-pad calls (not recorded: only his note)</h4>
          <ul className="tl-sub" style={{ margin: 0, paddingLeft: 18 }}>
            {d.dialpad.map((p) => (
              <li key={p.id}>{when(p.at)} · {p.madeCall === null ? 'not answered yet' : p.madeCall ? `made${p.outcome ? ` · ${humanize(p.outcome)}` : ''}` : 'not made'}{p.note ? ` · "${p.note}"` : ''}</li>
            ))}
          </ul>
        </div>
      )}
      <div className="tl-note" style={{ padding: '0 18px 14px' }}>Passing is {form.passMark} and above. Recordings play only when you press ▶ in the call.</div>
    </Card>
  );
}

function CallPanel({ callId, onClose }: { callId: string; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: ['team-lead', 'quality', 'call', callId], queryFn: () => api.get<Detail>(`/team-lead/quality/calls/${callId}`) });
  const d = detail.data;
  if (detail.error) {
    return <Card title="Call"><p className="tl-sub">{detail.error instanceof ApiError ? detail.error.message : 'Could not open the call.'}</p><Button onClick={onClose}>Close</Button></Card>;
  }
  if (!d) return <Card title="Call"><p className="tl-sub">Loading…</p></Card>;
  return <CallAudit d={d} toast={toast} onSaved={() => { void qc.invalidateQueries({ queryKey: ['team-lead'] }); onClose(); }} onClose={onClose} />;
}

/** The recording: nothing is fetched until the Team Lead presses play; an expired link asks again on the next press. */
function Player({ callId }: { callId: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const play = useMutation({
    mutationFn: () => api.get<{ url: string }>(`/calls/${callId}/recording`),
    onSuccess: (r) => { setUrl(r.url); setError(null); },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'The recording is not available.'),
  });
  if (error) return <p className="tl-sub">{error}</p>;
  if (!url) return <Button variant="primary" onClick={() => play.mutate()} loading={play.isPending}>▶ Play the recording</Button>;
  return <audio controls autoPlay src={url} style={{ width: '100%' }} aria-label="Call recording" onError={() => { setUrl(null); setError(null); }} />;
}

function CallAudit({ d, toast, onSaved, onClose }: { d: Detail; toast: ReturnType<typeof useToast>; onSaved: () => void; onClose: () => void }) {
  const { form, call, audit } = d;
  const v2 = audit?.formVersion === form.version;
  const [answers, setAnswers] = useState<Record<string, Answer | ''>>(() => (v2 && audit?.answers ? { ...audit.answers } : {}));
  const [fails, setFails] = useState<string[]>(() => (v2 ? audit?.criticalFails ?? [] : []));
  const [failNotes, setFailNotes] = useState<Record<string, string>>(() => (v2 ? audit?.criticalNotes ?? {} : {}));
  const [note, setNote] = useState(audit?.note ?? '');
  const [strengths, setStrengths] = useState(audit?.strengths ?? '');
  const [coaching, setCoaching] = useState(audit?.coachingAction ?? 'none');
  const [followUp, setFollowUp] = useState(audit?.followUpOn ? istDateKey(audit.followUpOn) : '');
  const [reason, setReason] = useState('');
  const live = liveScore(form, answers, fails);
  const answered = form.questions.every((q) => answers[q.key]);
  const needsNote = live.fail || (live.score !== null && live.score < form.passMark);
  const save = useMutation({
    mutationFn: () =>
      api.post<{ score: number; criticalFail: boolean }>(`/team-lead/quality/calls/${call.id}/audit`, {
        answers,
        criticalFails: fails,
        criticalNotes: Object.fromEntries(fails.map((k) => [k, failNotes[k] ?? ''])),
        note: note.trim() || undefined,
        strengths: strengths.trim() || undefined,
        coachingAction: coaching,
        followUpOn: followUp || undefined,
        reason: reason.trim() || undefined,
      }),
    onSuccess: (r) => {
      toast.success(r.criticalFail ? 'Audit saved: critical fail, flagged to your Manager' : `Audit saved · ${r.score} / 100`);
      onSaved();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save the audit'),
  });
  const he = call.agent.name.split(' ')[0];
  const blocked = !answered || live.score === null || (needsNote && !note.trim()) || fails.some((k) => !failNotes[k]?.trim()) || (audit !== null && !reason.trim());
  const groups = form.groups.map((g) => ({ ...g, questions: form.questions.filter((q) => q.group === g.key) }));
  return (
    <div id="tl-score-panel">
      <Card title={`Audit this call · ${call.agent.name} with ${call.with ?? 'the caller'}`} aside={audit?.flagged ? <StatusPill tone="danger">Flagged</StatusPill> : undefined}>
        <p className="tl-sub">
          {call.code} · {formatDateIST(call.at)} {formatTimeIST(call.at)} · {call.direction === 'inbound' ? 'In' : 'Out'} · {ms(call.durationSec)} · {call.callType ? humanize(call.callType) : 'call'}
          {call.phoneLast4 ? ` · ••${call.phoneLast4}` : ''} · outcome {call.outcome ? humanize(call.outcome) : 'not set'}
        </p>
        {call.agentMustSayNotice && (
          <div className="tq-notice" role="note">
            Notice played by the phone system: {call.noticePlayedByPhone ? 'Yes' : 'No. The agent must say "This call is recorded" first.'} Listen for it before anything else.
          </div>
        )}
        {call.hasRecording && d.canAudit ? <Player callId={call.id} /> : <p className="tl-sub">{d.cannotAuditReason ?? 'No recording.'}</p>}
        {call.agentNote && <p><strong>{he}'s note:</strong> {call.agentNote}</p>}
        {audit && !v2 && <p className="tl-sub">Scored with the old six-tick checklist: {audit.score} / 100. The new form replaces it.</p>}
        {d.canAudit && (
          <div className="tq-form">
            {groups.map((g) => (
              <div key={g.key} className="tq-group" role="group" aria-label={g.label}>
                <h4>{g.label} · {g.points} points</h4>
                {g.questions.map((q) => (
                  <div key={q.key} className="tq-q">
                    <span>
                      {q.key} · {q.label} <em>({q.points})</em>
                      <span className="tq-help">{q.help}</span>
                    </span>
                    <span className="tq-opts" role="radiogroup" aria-label={`${q.key} ${q.label}`}>
                      {OPTIONS.filter(([value]) => value !== 'partly' || q.partlyAllowed).map(([value, label]) => (
                        <label key={value}>
                          <input type="radio" name={`q-${q.key}`} checked={answers[q.key] === value} onChange={() => setAnswers({ ...answers, [q.key]: value })} aria-label={`${q.key} ${label}`} />
                          {label}
                        </label>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            ))}
            <div className="tq-group">
              <h4>Critical fails (any one fails the call)</h4>
              {form.criticalItems.filter((item) => item.key !== 'X1' || call.agentMustSayNotice).map((item) => (
                <div key={item.key} className="tq-crit">
                  <label className="tl-checklist" style={{ margin: 0 }}>
                    <span style={{ display: 'flex', gap: 10 }}>
                      <input type="checkbox" checked={fails.includes(item.key)} onChange={(e) => setFails(e.target.checked ? [...fails, item.key] : fails.filter((k) => k !== item.key))} aria-label={`${item.key} ${item.label}`} />
                      <span>{item.key} · {item.label}<span className="tq-help tl-sub" style={{ display: 'block' }}>{item.help}</span></span>
                    </span>
                  </label>
                  {fails.includes(item.key) && (
                    <textarea rows={2} placeholder="What happened (no phone numbers)" value={failNotes[item.key] ?? ''} onChange={(e) => setFailNotes({ ...failNotes, [item.key]: e.target.value })} aria-label={`What happened for ${item.key}`} />
                  )}
                </div>
              ))}
            </div>
            <label className="field">
              What went well (optional)
              <input value={strengths} onChange={(e) => setStrengths(e.target.value)} maxLength={300} />
            </label>
            <label className="field">
              What {he} should do differently{needsNote ? ' (required)' : ''}
              <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} />
            </label>
            <div className="tl-actions">
              <label className="field">
                Coaching action
                <select value={coaching} onChange={(e) => setCoaching(e.target.value)} aria-label="Coaching action">
                  {form.coachingActions.map((a) => <option key={a} value={a}>{COACHING[a] ?? humanize(a)}</option>)}
                </select>
              </label>
              <label className="field">
                Check again on
                <input type="date" value={followUp} onChange={(e) => setFollowUp(e.target.value)} aria-label="Check again on" />
              </label>
            </div>
            <p className="tl-sub">Do not write phone numbers, Aadhaar, religion, caste or health details in a comment.</p>
            {audit && (
              <label className="field">
                Why are you changing this audit?
                <input value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Reason for the change" />
              </label>
            )}
            <div className="tl-actions">
              <span className={`tl-score ${live.fail ? 'tq-fail' : ''}`} aria-live="polite">{bandText(live.score, live.fail, form.passMark)}</span>
              <Button variant="primary" onClick={() => save.mutate()} disabled={blocked} loading={save.isPending}>Save audit</Button>
              <Button onClick={onClose}>Close</Button>
            </div>
          </div>
        )}
        {!d.canAudit && <div className="tl-actions"><Button onClick={onClose}>Close</Button></div>}
      </Card>
    </div>
  );
}
