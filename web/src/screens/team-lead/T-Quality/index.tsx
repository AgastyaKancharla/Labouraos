import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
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
import { ByAuditType } from './ByAuditType';
import { ReviewsPanel, useOpenReviewCount } from './Reviews';
import { SearchSelect } from '../../../components/fields/SearchSelect';

/**
 * Call quality (T-Quality), rebuilt 9 Dec 2026 from the quality plan: the team's call counts per agent, then one
 * agent's full call list with filters, then one call with the weighted audit form (16 questions, 100 points, 9
 * critical items). A recording's link is asked for only when ▶ is pressed, so "listened" is logged only for a real
 * play (every play and every audit is written to the audit log by the server).
 *
 * Nothing is picked for the auditor: he chooses calls from the list with filters (9 Dec 2026). The same console
 * serves the Manager (MG-Quality, `/manager/quality`, his whole tree incl. Team Leads); only the API base differs.
 */
export type QualityBase = '/team-lead' | '/manager' | '/quality' | '/ceo';
/** The quality routes under a base: the Team Lead's and Manager's are `<base>/quality/...`, the Auditor's are `/quality/...`. */
export const qualityRoot = (base: string): string => (base === '/quality' ? '/quality' : `${base}/quality`);
const boardUrl = (base: string): string => (base === '/quality' ? '/quality/board' : `${base}/quality`);
export interface QualityConsoleProps {
  /** API base: `/team-lead` or `/manager` (their `/quality` routes), or `/quality` for the Quality Auditor (9 Dec 2026). */
  base: QualityBase;
  /** The Quality Auditor's board is the console's home, so there is no back link. */
  homeScreen?: string;
  homeLabel?: string;
  title: string;
  subtitle: string;
  /** Who gets a critical fail: shown in the saved message. */
  flagGoesTo: string;
  /** The Team Lead's Coaching page only (21 Dec 2026): show "Not coached yet" and each agent's last coaching. */
  coaching?: boolean;
}
type Answer = 'yes' | 'partly' | 'no' | 'na';
interface Question { key: string; group: string; label: string; help: string; points: number; partlyAllowed: boolean }
interface Form {
  version: number;
  passMark: number;
  targets: Record<string, { perPerson: number; period: 'week' | 'month' }>;
  groups: Array<{ key: string; label: string; points: number }>;
  questions: Question[];
  criticalItems: Array<{ key: string; label: string; help: string }>;
  coachingActions: string[];
}
interface AgentRow {
  staff: Brief;
  /** A Manager sees each agent's Team Lead. */
  teamLead: string | null;
  calls: number;
  in: number;
  out: number;
  notAnswered: number;
  unanswered: number;
  answered: number;
  dead: number;
  short: number;
  medium: number;
  long: number;
  avgTalkSec: number | null;
  audited: number;
  /** Audits this person received this IST week, from anyone, against the weekly target. */
  auditsDone: number;
  auditsTarget: number;
  auditsLeft: number;
  score: number | null;
  criticalFails: number;
  openFlags: number;
  dialpad: { total: number; made: number; notMade: number } | null;
}
interface Board {
  form: Form;
  range: { from: string; to: string };
  summary: { auditsLeft: number; auditsTarget: number; auditsDone: number; perAgentTarget: number; targetPeriod: 'week' | 'month'; auditKind: string; agents: number; calls: number; in: number; out: number; audited: number; teamScore: number | null; criticalFails: number };
  agents: AgentRow[];
  criticalFailList: Array<{ callId: string; callCode: string | null; agent: string | null; score: number; criticalFails: string[]; at: string }>;
  /** Team Lead only (21 Dec 2026). */
  coaching?: CoachingBlock;
}
interface CoachingBlock {
  notCoachedYet: Array<{ auditId: string; callId: string; callCode: string | null; agent: { id: string; name: string } | null; score: number; criticalFail: boolean; at: string }>;
  notCoachedCount: number;
  agents: Array<{ staff: Brief; lastCoachedAt: string | null; lastCoachedDaysAgo: number | null; auditsNotCoached: number }>;
}
interface CallListRow {
  id: string;
  code: string;
  at: string;
  direction: string | null;
  with: string | null;
  phoneLast4: string | null;
  phone?: string | null;
  durationSec: number | null;
  answered: boolean;
  outcome: string | null;
  hasRecording: boolean;
  noRecordingReason: string | null;
  /** The "Audited" badge: one entry per audit (who, which kind, when), oldest first. Each person audits a call at most once. */
  audits: AuditBadge[];
  auditedByMe: boolean;
}
interface AuditBadge {
  id: string;
  score: number;
  criticalFail: boolean;
  by: string | null;
  byRole: string | null;
  auditType: string | null;
  auditLabel: string | null;
  at: string;
  byMe: boolean;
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
    agent: Brief | null;
    at: string;
    direction: string | null;
    purpose: string | null;
    callType: string | null;
    with: string | null;
    phoneLast4: string | null;
    phone?: string | null;
    durationSec: number | null;
    outcome: string | null;
    agentNote: string | null;
    hasRecording: boolean;
    noticePlayedByPhone: boolean;
    agentMustSayNotice: boolean;
  };
  canAudit: boolean;
  cannotAuditReason: string | null;
  /** Every audit of this call; only the viewer's own (`audit`) can be edited, the rest are read-only. */
  audits: Array<NonNullable<Detail['audit']>>;
  audit: {
    id: string;
    auditLabel: string | null;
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
    auditedBy: { id: string; name: string; role: string } | null;
    byMe: boolean;
    createdAt: string;
    reviewOpen: boolean;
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

/**
 * Coaching additions (Team Lead redesign, owner 21 Dec 2026): audits that have no coaching note yet, each with a box
 * to write the note (saved linked to the audit, so it leaves the list and clears the "coaching due" to-do), and when
 * each agent was last coached.
 */
function CoachingPanel({ coaching, open, onSaved }: { coaching: CoachingBlock; open: (agentId: string, callId: string) => void; onSaved: () => void }) {
  const toast = useToast();
  const [writing, setWriting] = useState<string | null>(null);
  const [text, setText] = useState('');
  const save = useMutation({
    mutationFn: (row: CoachingBlock['notCoachedYet'][number]) => api.post(`/team-lead/agents/${row.agent!.id}/notes`, { text, callQualityScoreId: row.auditId }),
    onSuccess: () => {
      toast.success('Coaching note saved');
      setWriting(null);
      setText('');
      onSaved();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save the note'),
  });
  const days = (n: number | null) => (n === null ? 'Not coached yet' : n === 0 ? 'Coached today' : `Last coached ${n} ${n === 1 ? 'day' : 'days'} ago`);
  return (
    <div className="two-col">
      <Card title={`Not coached yet (${coaching.notCoachedCount})`}>
        {coaching.notCoachedYet.length === 0 ? (
          <p className="tl-sub">Every audit of the last 30 days has a coaching note.</p>
        ) : (
          <div className="tl-act" role="list" aria-label="Audits not coached yet">
            {coaching.notCoachedYet.map((row) => (
              <div key={row.auditId} role="listitem" className={row.criticalFail ? 'tl-act__row is-red' : 'tl-act__row'}>
                <span className="tl-act__bar" aria-hidden="true" />
                <div>
                  <div className="tl-act__title">
                    {row.agent?.name ?? 'Agent'} · {row.criticalFail ? 'Critical fail' : `${row.score} / 100`}
                  </div>
                  <div className="tl-act__meta">
                    {row.callCode ?? 'Call'} · audited {formatDateIST(row.at)}
                  </div>
                  {writing === row.auditId && (
                    <label className="field" style={{ marginTop: 8 }}>
                      What you agreed with {row.agent?.name.split(' ')[0] ?? 'the agent'}
                      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3} maxLength={500} />
                    </label>
                  )}
                </div>
                <div className="tl-act__btns">
                  {writing === row.auditId ? (
                    <>
                      <Button size="compact" variant="primary" disabled={!text.trim()} loading={save.isPending} onClick={() => save.mutate(row)}>
                        Save note
                      </Button>
                      <Button size="compact" onClick={() => setWriting(null)}>
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <>
                      {row.agent && (
                        <Button size="compact" variant="primary" onClick={() => { setWriting(row.auditId); setText(''); }} aria-label={`Write coaching note for ${row.agent.name}, ${row.callCode ?? 'call'}`}>
                          Write coaching note
                        </Button>
                      )}
                      {row.agent && (
                        <Button size="compact" onClick={() => open(row.agent!.id, row.callId)}>
                          Open call
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
      <Card title="Last coached">
        <div className="tl-chain">
          {coaching.agents.map((a) => (
            <div key={a.staff.id} className="tl-attn" style={{ gridTemplateColumns: '1fr auto' }}>
              <span>{a.staff.name}</span>
              <span className={a.lastCoachedDaysAgo === null || a.lastCoachedDaysAgo > 7 ? 'tl-alert' : 'tl-sub'}>{days(a.lastCoachedDaysAgo)}</span>
            </div>
          ))}
          {coaching.agents.length === 0 && <p className="tl-sub">Nobody reports to you yet.</p>}
        </div>
      </Card>
    </div>
  );
}

export default function TeamLeadQuality() {
  return <CallQualityConsole base="/team-lead" homeScreen="T-Home" homeLabel="Today" title="Coaching" subtitle="Listen to your agents' calls, audit them, and coach on what you heard." flagGoesTo="your Manager" coaching />;
}

export function CallQualityConsole({ base, homeScreen, homeLabel, title, subtitle, flagGoesTo, coaching = false }: QualityConsoleProps) {
  const to = useScreenPath();
  const now = useNow();
  const today = istDateKey(now);
  const [preset, setPreset] = useState<'week' | 'last_week' | 'month' | 'custom'>('week');
  const [custom, setCustom] = useState<{ from: string; to: string }>({ from: today, to: today });
  const [params] = useSearchParams();
  // Team Lead redesign (21 Dec 2026): "Audit this call" on an agent's page opens here on that agent and call (?agent=&call=).
  const [agentId, setAgentId] = useState<string | null>(params.get('agent'));
  const [callId, setCallId] = useState<string | null>(params.get('call'));
  const reviewParam = params.get('review');
  const [view, setView] = useState<'calls' | 'reviews' | 'by_type'>(reviewParam ? 'reviews' : 'calls');
  const openReviews = useOpenReviewCount();
  const key = base === '/manager' ? 'manager' : base === '/quality' ? 'quality' : 'team-lead';
  const wide = base !== '/team-lead';

  const range = (() => {
    if (preset === 'custom') return custom;
    if (preset === 'month') return { from: `${today.slice(0, 8)}01`, to: today };
    const weekday = (dayOf(today).getUTCDay() + 6) % 7;
    const monday = new Date(dayOf(today).getTime() - weekday * DAY);
    if (preset === 'last_week') return { from: keyOf(new Date(monday.getTime() - 7 * DAY)), to: keyOf(new Date(monday.getTime() - DAY)) };
    return { from: keyOf(monday), to: today };
  })();
  const board = useQuery({ queryKey: [key, 'quality', range.from, range.to], queryFn: () => api.get<Board>(`${boardUrl(base)}?from=${range.from}&to=${range.to}`) });
  const b = board.data;

  return (
    <div className="lb-page">
      <TopBar showSearch={false} back={homeScreen ? { to: to(homeScreen), label: homeLabel ?? '' } : undefined} title={title} subtitle={subtitle} />
      <div role="tablist" aria-label="Call quality" style={{ display: 'flex', gap: 8, margin: '8px 0' }}>
        <Button role="tab" aria-selected={view === 'calls'} variant={view === 'calls' ? 'primary' : 'secondary'} onClick={() => setView('calls')}>Calls</Button>
        <Button role="tab" aria-selected={view === 'reviews'} variant={view === 'reviews' ? 'primary' : 'secondary'} onClick={() => setView('reviews')}>
          {openReviews.count > 0 ? `Reviews (${openReviews.count})` : 'Reviews'}
        </Button>
        {base === '/manager' && <Button role="tab" aria-selected={view === 'by_type'} variant={view === 'by_type' ? 'primary' : 'secondary'} onClick={() => setView('by_type')}>By audit type</Button>}
      </div>
      {view === 'by_type' && <ByAuditType url="/manager/quality/by-type" from={range.from} to={range.to} />}
      {view === 'reviews' && <ReviewsPanel initialId={reviewParam} />}
      {view === 'calls' && <>
      <Card flush>
        <div className="tq-filters">
          <label>
            Dates
            <SearchSelect value={preset} onChange={(e) => setPreset(e.target.value as typeof preset)} aria-label="Dates">
              <option value="week">This week</option>
              <option value="last_week">Last week</option>
              <option value="month">This month</option>
              <option value="custom">Pick dates</option>
            </SearchSelect>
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
        <StatTile label={wide ? 'People in your teams' : 'Agents in team'} value={b?.summary.agents ?? '—'} tone="royal" loading={board.isPending} />
        <StatTile label="Calls" value={b ? `${b.summary.calls}` : '—'} detail={b ? `in ${b.summary.in} · out ${b.summary.out}` : undefined} tone="royal" loading={board.isPending} />
        <StatTile label={`Your audits this ${b?.summary.targetPeriod ?? 'week'}`} value={b ? `${b.summary.auditsDone} of ${b.summary.auditsTarget}` : '—'} detail={b ? `${b.summary.auditsLeft} left · ${b.summary.perAgentTarget} per person each ${b.summary.targetPeriod}` : undefined} tone="gold" loading={board.isPending} />
        <StatTile label="Score" value={b?.summary.teamScore == null ? '—' : `${b.summary.teamScore} / 100`} tone="good" loading={board.isPending} />
        <StatTile label="Critical fails" value={b?.summary.criticalFails ?? '—'} tone="red" loading={board.isPending} />
      </StatGrid>
      {coaching && b?.coaching && <CoachingPanel coaching={b.coaching} open={(agent, call) => { setAgentId(agent); setCallId(call); }} onSaved={() => void board.refetch()} />}
      {board.error && !b ? <AgentsTable b={undefined} manager={wide} error={board.error} onRetry={() => void board.refetch()} open={() => undefined} /> : <AgentsTable b={b} manager={wide} open={(id) => { setAgentId(id); setCallId(null); }} />}
      {b && b.criticalFailList.length > 0 && (
        <Card title="Critical fails this month">
          <ul className="tl-note" style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
            {b.criticalFailList.map((c) => (
              <li key={c.callId}>
                {c.agent ?? '—'} · {c.callCode ?? 'call'} · {c.criticalFails.join(', ')} · {formatDateIST(c.at)}{' '}
                <Button size="compact" onClick={() => setCallId(c.callId)}>Open</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      {agentId && b && <AgentPage key={agentId} base={base} agentId={agentId} range={range} form={b.form} onOpen={setCallId} onClose={() => { setAgentId(null); setCallId(null); }} />}
      {callId && b && <CallPanel key={callId} base={base} flagGoesTo={flagGoesTo} callId={callId} onClose={() => setCallId(null)} />}
      </>}
    </div>
  );
}

function AgentsTable({ b, manager, open, error, onRetry }: { b: Board | undefined; manager: boolean; open: (id: string) => void; error?: unknown; onRetry?: () => void }) {
  const columns: Column<AgentRow>[] = [
    { key: 'agent', header: manager ? 'Person' : 'Agent', cell: (a) => (manager && a.staff.role === 'team_lead' ? `${a.staff.name} (Team Lead)` : a.staff.name), sortValue: (a) => a.staff.name },
    ...(manager ? [{ key: 'team', header: 'Team Lead', cell: (a: AgentRow) => a.teamLead ?? '—', sortValue: (a: AgentRow) => a.teamLead ?? '', hideOnPhone: true }] : []),
    { key: 'calls', header: 'Calls', cell: (a) => a.calls, sortValue: (a) => a.calls, align: 'right' },
    { key: 'in', header: 'In', cell: (a) => a.in, align: 'right', hideOnPhone: true },
    { key: 'out', header: 'Out', cell: (a) => a.out, align: 'right', hideOnPhone: true },
    { key: 'na', header: 'Not answered', cell: (a) => a.unanswered, align: 'right', hideOnPhone: true },
    { key: 'dead', header: 'Dead', cell: (a) => a.dead, align: 'right', hideOnPhone: true },
    { key: 'short', header: 'Short', cell: (a) => a.short, align: 'right', hideOnPhone: true },
    { key: 'medium', header: 'Medium', cell: (a) => a.medium, align: 'right', hideOnPhone: true },
    { key: 'long', header: 'Long', cell: (a) => a.long, align: 'right', hideOnPhone: true },
    { key: 'talk', header: 'Avg talk', cell: (a) => ms(a.avgTalkSec), hideOnPhone: true },
    { key: 'audited', header: `Your audits this ${b?.summary.targetPeriod ?? 'week'}`, cell: (a) => `${a.auditsDone}/${a.auditsTarget}`, sortValue: (a) => a.auditsDone },
    { key: 'score', header: 'Score', cell: (a) => (a.score === null ? '—' : a.score), sortValue: (a) => a.score, align: 'right' },
    { key: 'crit', header: 'Auto-fails', cell: (a) => (a.criticalFails ? <StatusPill tone="danger">{a.criticalFails}</StatusPill> : 0), sortValue: (a) => a.criticalFails, align: 'right' },
    { key: 'open', header: '', cell: (a) => <Button size="compact" onClick={() => open(a.staff.id)}>Open calls</Button> },
  ];
  return (
    <Card flush>
      <DataTable columns={columns} rows={b?.agents} rowKey={(a) => a.staff.id} caption="Agents" loading={!b && !error} error={error} onRetry={onRetry} emptyTitle={manager ? 'Nobody in your teams yet.' : 'No agents in your team.'} />
      {b?.agents.some((a) => a.dialpad) && (
        <div className="tl-note" style={{ padding: '0 18px 14px' }}>
          Field agents call from the phone's own dial pad: not recorded, so no audit. {b.agents.filter((a) => a.dialpad).map((a) => `${a.staff.name}: ${a.dialpad!.made} made, ${a.dialpad!.notMade} not made`).join(' · ')}
        </div>
      )}
    </Card>
  );
}

export const FILTERS: Array<{ key: string; label: string; options: Array<[string, string]> }> = [
  { key: 'direction', label: 'Direction', options: [['inbound', 'In'], ['outbound', 'Out']] },
  { key: 'answered', label: 'Answered', options: [['yes', 'Answered'], ['no', 'Unanswered']] },
  { key: 'outcome', label: 'Outcome', options: ['interested', 'accepted_offer', 'rejected_offer', 'callback_requested', 'not_interested', 'working_now', 'wrong_number', 'do_not_call', 'busy', 'switched_off', 'other'].map((o) => [o, humanize(o)] as [string, string]) },
  { key: 'len', label: 'Length', options: [['dead', 'Dead (answered, under 10 s)'], ['short', 'Short (10 s to 1 min)'], ['medium', 'Medium (1 to 5 min)'], ['long', 'Long (over 5 min)']] },
  { key: 'type', label: 'Call type', options: [['job_seeker', 'Job seeker'], ['business', 'Business'], ['referral', 'Partner']] },
  { key: 'audited', label: 'Audit', options: [['audited', 'Audited'], ['not_audited', 'Not audited'], ['critical_fail', 'Critical fail'], ['by_me', 'Audited by me'], ['not_by_me', 'Not audited by me']] },
  { key: 'recording', label: 'Recording', options: [['yes', 'Has recording'], ['no', 'No recording']] },
];

function AgentPage({ base, agentId, range, form, onOpen, onClose }: { base: string; agentId: string; range: { from: string; to: string }; form: Form; onOpen: (id: string) => void; onClose: () => void }) {
  const now = useNow();
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const query = new URLSearchParams({ from: range.from, to: range.to, page: String(page) });
  for (const [k, v] of Object.entries(filters)) if (v) query.set(k, v);
  const list = useQuery({ queryKey: [base, 'quality', 'agent', agentId, query.toString()], queryFn: () => api.get<CallList>(`${qualityRoot(base)}/agents/${agentId}/calls?${query.toString()}`) });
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
    { key: 'phone', header: 'Phone', cell: (c) => c.phone ?? (c.phoneLast4 ? `••${c.phoneLast4}` : '—'), hideOnPhone: true },
    { key: 'len', header: 'Length', cell: (c) => ms(c.durationSec) },
    { key: 'outcome', header: 'Outcome', cell: (c) => (c.outcome ? humanize(c.outcome) : '—'), hideOnPhone: true },
    {
      key: 'audit',
      header: 'Audit',
      cell: (c) =>
        c.audits.length > 0 ? (
          <span className="tq-badges">
            {c.audits.map((a) => (
              <Button key={a.id} size="compact" onClick={() => onOpen(c.id)} title={`Audited by ${a.byMe ? 'you' : (a.by ?? 'someone else')} (${a.auditLabel ?? 'audit'}) on ${formatDateIST(a.at)}`}>Audited · {a.auditLabel ?? humanize(a.byRole ?? 'staff')} · {formatDateIST(a.at)} · {a.criticalFail ? 'FAIL' : `${a.score} / 100`}</Button>
            ))}
            {c.hasRecording && !c.auditedByMe && <Button size="compact" variant="primary" onClick={() => onOpen(c.id)}>Add my audit</Button>}
          </span>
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
            <SearchSelect value={filters[f.key] ?? ''} onChange={(e) => { setFilters({ ...filters, [f.key]: e.target.value }); setPage(1); }} aria-label={f.label}>
              <option value="">All</option>
              {f.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </SearchSelect>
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

export function CallPanel({ base, flagGoesTo, callId, onClose }: { base: string; flagGoesTo: string; callId: string; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const detail = useQuery({ queryKey: [base, 'quality', 'call', callId], queryFn: () => api.get<Detail>(`${qualityRoot(base)}/calls/${callId}`) });
  const d = detail.data;
  if (detail.error) {
    return <Card title="Call"><p className="tl-sub">{detail.error instanceof ApiError ? detail.error.message : 'Could not open the call.'}</p><Button onClick={onClose}>Close</Button></Card>;
  }
  if (!d) return <Card title="Call"><p className="tl-sub">Loading…</p></Card>;
  return <CallAudit d={d} base={base} flagGoesTo={flagGoesTo} toast={toast} onSaved={() => { void qc.invalidateQueries({ queryKey: [base === '/manager' ? 'manager' : base === '/quality' ? 'quality' : 'team-lead'] }); void qc.invalidateQueries({ queryKey: [base] }); void qc.invalidateQueries({ queryKey: ['quality'] }); onClose(); }} onClose={onClose} />;
}

/** The recording: nothing is fetched until the Team Lead presses play; an expired link asks again on the next press. */
export function Player({ callId, label = '▶ Play the recording', compact = false }: { callId: string; label?: string; compact?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const play = useMutation({
    mutationFn: () => api.get<{ url: string }>(`/calls/${callId}/recording`),
    onSuccess: (r) => { setUrl(r.url); setError(null); },
    onError: (e) => setError(e instanceof ApiError ? e.message : 'The recording is not available.'),
  });
  if (error) return <p className="tl-sub">{error}</p>;
  if (!url) return <Button variant={compact ? 'secondary' : 'primary'} size={compact ? 'compact' : undefined} onClick={() => play.mutate()} loading={play.isPending}>{label}</Button>;
  return <audio controls autoPlay src={url} style={{ width: '100%' }} aria-label="Call recording" onError={() => { setUrl(null); setError(null); }} />;
}

function CallAudit({ d, base, flagGoesTo, toast, onSaved, onClose }: { d: Detail; base: string; flagGoesTo: string; toast: ReturnType<typeof useToast>; onSaved: () => void; onClose: () => void }) {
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
      api.post<{ score: number; criticalFail: boolean }>(`${qualityRoot(base)}/calls/${call.id}/audit`, {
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
      toast.success(r.criticalFail ? `Audit saved: critical fail, flagged to ${flagGoesTo}` : `Audit saved · ${r.score} / 100`);
      onSaved();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save the audit'),
  });
  const he = (call.agent?.name ?? 'the agent').split(' ')[0];
  const blocked = !answered || live.score === null || (needsNote && !note.trim()) || fails.some((k) => !failNotes[k]?.trim()) || (audit !== null && !reason.trim());
  const groups = form.groups.map((g) => ({ ...g, questions: form.questions.filter((q) => q.group === g.key) }));
  return (
    <div id="tl-score-panel">
      <Card title={`Audit this call · ${call.agent?.name ?? 'Agent'} with ${call.with ?? 'the caller'}`} aside={audit?.flagged ? <StatusPill tone="danger">Flagged</StatusPill> : undefined}>
        <p className="tl-sub">
          {call.code} · {formatDateIST(call.at)} {formatTimeIST(call.at)} · {call.direction === 'inbound' ? 'In' : 'Out'} · {ms(call.durationSec)} · {call.callType ? humanize(call.callType) : 'call'}
          {call.phone ? ` · ${call.phone}` : call.phoneLast4 ? ` · ••${call.phoneLast4}` : ''} · outcome {call.outcome ? humanize(call.outcome) : 'not set'}
        </p>
        {call.agentMustSayNotice && (
          <div className="tq-notice" role="note">
            Notice played by the phone system: {call.noticePlayedByPhone ? 'Yes' : 'No. The agent must say "This call is recorded" first.'} Listen for it before anything else.
          </div>
        )}
        {call.hasRecording && d.canAudit ? <Player callId={call.id} /> : <p className="tl-sub">{d.cannotAuditReason ?? 'No recording.'}</p>}
        {call.agentNote && <p><strong>{he}'s note:</strong> {call.agentNote}</p>}
        {audit?.auditedBy && <p className="tl-sub">Audited by you ({audit.auditLabel ?? 'audit'}). Only you can change your audit.</p>}
        {d.audits.filter((a) => !a.byMe).map((a) => (
          <p key={a.id} className="tl-sub">
            {a.auditLabel ?? 'Audit'} by {a.auditedBy?.name ?? 'someone else'} on {formatDateIST(a.createdAt)}: {a.criticalFails.length > 0 ? 'FAIL' : `${a.score} / 100`}
            {a.note ? ` · ${a.note}` : ''} (read only; only they can change it)
          </p>
        ))}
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
                <SearchSelect value={coaching} onChange={(e) => setCoaching(e.target.value)} aria-label="Coaching action">
                  {form.coachingActions.map((a) => <option key={a} value={a}>{COACHING[a] ?? humanize(a)}</option>)}
                </SearchSelect>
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
