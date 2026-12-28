import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Card } from '../components/Card';
import { DataTable, type Column } from '../components/DataTable';
import { StatusPill, type StatusTone } from '../components/Badge';
import { api } from '../lib/api/client';
import './scorecards.css';

/**
 * Agent scorecards. Call agents (owner, 20-21 Dec 2026): ONE card of 10 metrics against targets stored as data, the 4
 * Monday-Saturday probation weeks from the joining date, then calendar months ("measure only" until the CEO sets month
 * targets). Field agents: month by month, measure only. The server decides who is shown (an agent: himself and his team's
 * ranking by points; a Team Lead: his team; a Manager: his tree; the CEO: everyone). `GET /scorecards`. No figure is money.
 */
export type ScorecardKind = 'call_agent' | 'field';
export type Standing = 'behind' | 'on_target' | 'ahead' | 'measure_only' | 'no_data';
export type Rag = 'red' | 'amber' | 'green' | null;

export interface ScorecardMetric {
  key: string;
  label: string;
  unit: 'count' | 'percent' | 'minutes' | 'score';
  better: 'higher' | 'lower';
  value: number | null;
  basis?: number;
  n?: number;
  per?: 'day' | 'week' | 'period';
  gate?: boolean;
  target?: { min: number; max: number; storedMin: number | null; storedMax: number | null; leadCap: number | null; workingDays: number | null } | null;
  standing?: Standing;
  rag?: Rag;
}

export interface WeekColumn {
  period: string;
  index: number;
  label: string;
  startYmd: string;
  endYmd: string;
  finished: boolean;
  current: boolean;
  metrics: Array<{ key: string; value: number | null; target: { min: number; max: number } | null; standing: Standing; rag: Rag }>;
  points: number;
  pointsTarget: number | null;
  coaching: boolean;
}

export interface PassItem {
  key: string;
  label: string;
  value: number | null;
  needed: number | null;
  cleared: boolean | null;
}

export interface PassResult {
  status: 'in_progress' | 'passed' | 'not_passed' | 'measure_only';
  gates: PassItem[];
  gatesCleared: boolean | null;
  points: { value: number; needed: number | null; target: number | null; percentOfTarget: number | null; cleared: boolean | null };
  coachingWeeks: number[];
  others: PassItem[];
}

export interface AgentScorecard {
  staffId: string;
  code: string;
  name: string;
  kind: ScorecardKind;
  teamLeadId: string | null;
  metrics: ScorecardMetric[];
  rank: { position: number; of: number; metric: string };
  period?: string;
  periodLabel?: string;
  fromYmd?: string;
  toYmd?: string;
  probation?: { day: number; of: number; joinedOn: string; startsOn?: string; endsOn: string } | null;
  pointsDetail?: { value: number; target: number | null; onboardingCapped: boolean };
  weeks?: WeekColumn[];
  pass?: PassResult;
  today?: { date: string; jobSeekersOnboarded: number; jobSeekerPayments: number; businessPayments: number; interviewsHeld: number; perDayTarget: { min: number; max: number } | null };
}

export interface ScorecardAnswer {
  month: string;
  calendarWeek: { startYmd: string; endYmd: string };
  measureOnly: boolean;
  scope: 'self' | 'team' | 'tree' | 'all';
  agents: AgentScorecard[];
  ranking?: Array<{ position: number; name: string; value: number | null; me: boolean }>;
  rankingLabel?: string;
  totals?: Array<{ kind: ScorecardKind; agents: number; metrics: ScorecardMetric[] }>;
}

/**
 * A call agent's scorecard for his current period as other screens carry it on a table row (owner, 21 Dec 2026:
 * "the new metrics and target — update them in whole software"): the same card as the Scorecards page, cut down.
 */
export interface ScorecardBrief {
  staffId: string;
  period: string;
  periodLabel: string;
  fromYmd: string;
  toYmd: string;
  probation: AgentScorecard['probation'];
  points: number;
  pointsTarget: number | null;
  pointsPercent: number | null;
  rag: Rag;
  standing: Standing;
  withTarget: number;
  onTarget: number;
  behind: number;
}

/** "Week 1" out of "Week 1 · 2026-12-21 to 2026-12-26" (a month stays "2027-02"). */
export function shortPeriod(label: string): string {
  return label.split(' · ')[0];
}

/** One cell: "12 of 80 points · Week 1", coloured like the Scorecards page (measure only: plain). */
export function ScorecardPoints({ card }: { card: Pick<ScorecardBrief, 'points' | 'pointsTarget' | 'rag' | 'standing' | 'periodLabel'> | null | undefined }) {
  if (!card) return <span className="sub">No scorecard yet</span>;
  const text = card.pointsTarget === null ? `${card.points} points` : `${card.points} of ${card.pointsTarget} points`;
  return (
    <span data-testid="scorecard-points">
      <RagValue m={{ unit: 'count', value: null, rag: card.rag, standing: card.standing, target: null }} text={text} /> <span className="sub">{shortPeriod(card.periodLabel)}{card.pointsTarget === null ? ' · measure only' : ''}</span>
    </span>
  );
}

/** The plain text of `ScorecardPoints`, for CSV files. */
export function scorecardPointsText(card: Pick<ScorecardBrief, 'points' | 'pointsTarget' | 'rag' | 'periodLabel'> | null | undefined): string {
  if (!card) return 'No scorecard yet';
  const word = card.rag === 'green' ? 'green' : card.rag === 'amber' ? 'amber' : card.rag === 'red' ? 'red' : 'measure only';
  return `${card.pointsTarget === null ? `${card.points} points` : `${card.points} of ${card.pointsTarget} points`} · ${shortPeriod(card.periodLabel)} · ${word}`;
}

export const KIND_LABEL: Record<ScorecardKind, string> = {
  call_agent: 'Call agents',
  field: 'Field agents',
};

export function useScorecards(params: { week?: string; month?: string; staffId?: string } = {}) {
  const qs = new URLSearchParams();
  if (params.week) qs.set('week', params.week);
  if (params.month) qs.set('month', params.month);
  if (params.staffId) qs.set('staffId', params.staffId);
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return useQuery({
    queryKey: ['scorecards', params.week ?? '', params.month ?? '', params.staffId ?? ''],
    queryFn: () => api.get<ScorecardAnswer>(`/scorecards${suffix}`),
  });
}

export function shownValue(m: Pick<ScorecardMetric, 'unit' | 'value'>): string {
  if (m.value === null) return '—';
  if (m.unit === 'percent') return `${m.value}%`;
  if (m.unit === 'minutes') return `${m.value} min`;
  return String(m.value);
}

/** "20-25" or "70%" for a target (nothing when measure only). */
export function shownTarget(m: Pick<ScorecardMetric, 'unit' | 'target'>): string {
  const t = m.target;
  if (!t) return '';
  const suffix = m.unit === 'percent' ? '%' : '';
  return t.max > t.min ? `${t.min}-${t.max}${suffix}` : `${t.min}${suffix}`;
}

const RAG_TONE: Record<'red' | 'amber' | 'green', StatusTone> = { red: 'danger', amber: 'warn', green: 'good' };
const RAG_WORD: Record<'red' | 'amber' | 'green', string> = { red: 'Red', amber: 'Amber', green: 'Green' };
const STANDING_WORD: Record<Standing, string> = { behind: 'Behind', on_target: 'On target', ahead: 'Ahead', measure_only: 'Measure only', no_data: 'No data yet' };

/** A figure coloured by how it stands against its target (measure only: plain). `text` replaces the shown figure. */
export function RagValue({ m, text: shown }: { m: Pick<ScorecardMetric, 'unit' | 'value' | 'rag' | 'standing' | 'target'>; text?: string }) {
  const text = shown ?? shownValue(m);
  if (!m.rag) return <span>{text}</span>;
  return (
    <span data-rag={m.rag} title={`${STANDING_WORD[m.standing ?? 'on_target']}${m.target ? ` (target ${shownTarget(m)})` : ''}`}>
      <StatusPill tone={RAG_TONE[m.rag]}>
        {text} <span className="sr-only">{RAG_WORD[m.rag]}</span>
      </StatusPill>
    </span>
  );
}

const PASS_WORD: Record<PassResult['status'], string> = {
  in_progress: 'In progress',
  passed: 'Passed',
  not_passed: 'Not passed',
  measure_only: 'Measure only',
};
const PASS_TONE: Record<PassResult['status'], StatusTone> = { in_progress: 'info', passed: 'good', not_passed: 'danger', measure_only: 'muted' };

function targetNote(m: ScorecardMetric): string {
  const t = shownTarget(m);
  if (!t) return 'measure only';
  const parts = [`target ${t}`];
  if (m.per === 'day' && m.target?.workingDays) parts.push(`${m.target.storedMin}-${m.target.storedMax} a day x ${m.target.workingDays} days`);
  if (m.target?.leadCap !== null && m.target?.leadCap !== undefined) parts.push(`or ${m.target.leadCap} (share of leads)`);
  return parts.join(', ');
}

/** "My week" on the call agent's Home: this period's 10 metrics against target and the day of probation. */
export function MyWeekCard() {
  const q = useScorecards();
  const me = q.data?.agents[0];
  if (q.isError || (q.data && me?.kind !== 'call_agent')) return null; // Home still works without it
  const metrics = me?.metrics ?? [];
  return (
    <Card icon="targets" tone="gold" title="My week" aria-label="My week">
      {!q.data && <p className="sub">Loading…</p>}
      {me && (
        <>
          <p className="sub" style={{ marginTop: 0 }}>
            {me.probation ? `Day ${me.probation.day} of ${me.probation.of} of probation · ` : ''}
            {me.periodLabel}
          </p>
          {metrics.map((m) => (
            <div className="row" key={m.key}>
              <span>
                {m.n ? `${m.n}. ` : ''}
                {m.label}
                {shownTarget(m) && <span className="sub"> · target {shownTarget(m)}</span>}
              </span>
              <b><RagValue m={m} /></b>
            </div>
          ))}
        </>
      )}
    </Card>
  );
}

/**
 * "My points" on the call agent's Home (owner, 21 Dec 2026): his points against the points target of his current period
 * and how many of the 10 metrics are on target, with a link to My targets. Replaces the old month block (activated,
 * vacancies, refund rate against the old monthly targets). Counts and points only.
 */
export function MyPointsCard({ targetsHref }: { targetsHref: string }) {
  const q = useScorecards();
  const me = q.data?.agents[0];
  if (q.isError || (q.data && me?.kind !== 'call_agent')) return null;
  const ten = (me?.metrics ?? []).filter((m) => m.key !== 'points');
  const withTarget = ten.filter((m) => m.target);
  const onTarget = withTarget.filter((m) => m.standing === 'on_target' || m.standing === 'ahead').length;
  const pointsCell = me?.metrics.find((m) => m.key === 'points');
  return (
    <Card icon="targets" tone="gold" title="My points" aria-label="My points">
      {!me && <p className="sub">Loading…</p>}
      {me && pointsCell && (
        <>
          <div className="row">
            <span>
              Points · {shortPeriod(me.periodLabel ?? '')}
              {me.probation ? <span className="sub"> · day {me.probation.day} of {me.probation.of} of probation</span> : null}
            </span>
            <b>
              <RagValue m={pointsCell} text={me.pointsDetail?.target ? `${me.pointsDetail.value} of ${me.pointsDetail.target}` : String(me.pointsDetail?.value ?? 0)} />
            </b>
          </div>
          <div className="row">
            <span>Metrics on target</span>
            <b>{withTarget.length ? `${onTarget} of ${withTarget.length}` : 'Measure only'}</b>
          </div>
        </>
      )}
      <Link to={targetsHref} style={{ fontSize: 13, fontWeight: 600 }}>See my scorecard →</Link>
    </Card>
  );
}

/** One agent's full card: probation weeks, pass status, today, and the 10 metrics now. Own card, or a senior opening one agent. */
export function FullScorecard({ card, title }: { card: AgentScorecard; title?: string }) {
  if (card.kind === 'field') return <MetricList card={card} title={title} />;
  const weeks = card.weeks ?? [];
  const labelOf = (key: string) => card.metrics.find((m) => m.key === key)?.label ?? key;
  const keys = card.metrics.filter((m) => m.key !== 'points').map((m) => m.key);
  const unitOf = (key: string) => card.metrics.find((m) => m.key === key)?.unit ?? 'count';
  return (
    <>
      <Card icon="reports" tone="navy" title={title ?? `Scorecard · ${card.name}`}>
        <p className="sub" style={{ marginTop: 0 }}>
          {card.probation ? `Day ${card.probation.day} of ${card.probation.of} of probation (ends ${card.probation.endsOn}) · ` : 'After probation · '}
          {card.periodLabel}
        </p>
        {card.today && (
          <p className="sub" data-testid="today">
            Today: {card.today.jobSeekersOnboarded} job seekers onboarded
            {card.today.perDayTarget ? ` (target ${card.today.perDayTarget.min === card.today.perDayTarget.max ? card.today.perDayTarget.min : `${card.today.perDayTarget.min}-${card.today.perDayTarget.max}`} a day)` : ''}, {card.today.jobSeekerPayments} job seeker payments,{' '}
            {card.today.businessPayments} business payments, {card.today.interviewsHeld} interviews held.
          </p>
        )}
        <MetricRows metrics={card.metrics} />
      </Card>
      {weeks.length > 0 && (
        <Card icon="targets" tone="gold" title="Probation, week by week" flush>
          <div style={{ overflowX: 'auto' }}>
            <table className="lb-table" aria-label="Probation weeks">
              <thead>
                <tr>
                  <th scope="col">Metric</th>
                  {weeks.map((w) => (
                    <th scope="col" key={w.index} aria-current={w.current ? 'true' : undefined}>
                      {w.label}
                      <div className="sub">{w.startYmd.slice(5)} to {w.endYmd.slice(5)}</div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {keys.map((key) => (
                  <tr key={key}>
                    <th scope="row">{labelOf(key)}</th>
                    {weeks.map((w) => {
                      const m = w.metrics.find((x) => x.key === key);
                      const t = m?.target;
                      return (
                        <td key={w.index}>
                          <RagValue m={{ unit: unitOf(key), value: m?.value ?? null, rag: m?.rag ?? null, standing: m?.standing, target: t ? { ...t, storedMin: null, storedMax: null, leadCap: null, workingDays: null } : null }} />
                          {t && <div className="sub">target {t.max > t.min ? `${t.min}-${t.max}` : t.min}</div>}
                        </td>
                      );
                    })}
                  </tr>
                ))}
                <tr>
                  <th scope="row">Points</th>
                  {weeks.map((w) => (
                    <td key={w.index}>
                      <b>{w.points}</b>
                      {w.pointsTarget !== null && <div className="sub">target {w.pointsTarget}{w.coaching ? ' · coaching' : ''}</div>}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </Card>
      )}
      {card.pass && (
        <Card icon="reports" tone="orange" title="Probation total and pass status">
          <p style={{ marginTop: 0 }} data-testid="pass-status">
            <StatusPill tone={PASS_TONE[card.pass.status]}>{PASS_WORD[card.pass.status]}</StatusPill>{' '}
            <span className="sub">All 4 gates cleared across weeks 3-4 and 75% of the points target. Shown for you; nothing here changes by itself.</span>
          </p>
          {card.pass.gates.map((g) => (
            <div className="row" key={g.key}>
              <span>{g.label} <span className="sub">(gate, average of weeks 3-4{g.needed !== null ? `, to pass ${g.needed}` : ''})</span></span>
              <b>{g.value ?? '—'}{g.cleared === null ? '' : g.cleared ? ' ✓' : ' ✗'}</b>
            </div>
          ))}
          <div className="row">
            <span>Points, weeks 3-4 <span className="sub">{card.pass.points.needed !== null ? `(to pass ${card.pass.points.needed} of ${card.pass.points.target})` : ''}</span></span>
            <b>{card.pass.points.value}{card.pass.points.cleared === null ? '' : card.pass.points.cleared ? ' ✓' : ' ✗'}</b>
          </div>
          {card.pass.others.map((g) => (
            <div className="row" key={g.key}>
              <span>{g.label} <span className="sub">{g.needed !== null ? `(to pass ${g.needed})` : ''}</span></span>
              <b>{g.value ?? '—'}</b>
            </div>
          ))}
          {card.pass.coachingWeeks.length > 0 && <p className="sub">Coaching: week {card.pass.coachingWeeks.join(', ')} finished under the points target.</p>}
        </Card>
      )}
    </>
  );
}

function MetricRows({ metrics }: { metrics: ScorecardMetric[] }) {
  return (
    <>
      {metrics.map((m) => (
        <div className="row" key={m.key}>
          <span>
            {m.n ? `${m.n}. ` : ''}
            {m.label}
            {m.basis !== undefined && m.value !== null && m.unit !== 'count' && <span className="sub"> · from {m.basis}</span>}
            {m.target !== undefined && <span className="sub"> · {targetNote(m)}</span>}
          </span>
          <b><RagValue m={m} /></b>
        </div>
      ))}
    </>
  );
}

function MetricList({ card, title }: { card: AgentScorecard; title?: string }) {
  return (
    <Card icon="reports" tone="navy" title={title ?? `Scorecard · ${card.name}`}>
      <MetricRows metrics={card.metrics} />
    </Card>
  );
}

/**
 * One call agent's full scorecard on a senior's agent page (Team Lead T-Agent, Manager MG-Agent; owner, 21 Dec 2026):
 * his targets are the scorecard's, set by the CEO. `GET /scorecards?staffId=` (the server keeps it to the viewer's people).
 */
export function CallAgentScorecardCard({ staffId, targetsHref }: { staffId: string; targetsHref?: string }) {
  const q = useScorecards({ staffId });
  const card = q.data?.agents[0];
  return (
    <>
      {q.isPending && (
        <Card icon="targets" tone="gold" title="Scorecard">
          <p className="sub">Loading…</p>
        </Card>
      )}
      {q.isError && (
        <Card icon="targets" tone="gold" title="Scorecard">
          <p className="sub">Could not load the scorecard. Try again in a minute.</p>
        </Card>
      )}
      {card && <FullScorecard card={card} title={`Scorecard · ${card.name}`} />}
      {targetsHref && (
        <p className="sub">
          <Link to={targetsHref}>Call agent targets (set by the CEO) →</Link>
        </p>
      )}
    </>
  );
}

/** An agent's own scorecard and his team's ranking by points (names and points only). */
export function MyScorecard() {
  const q = useScorecards();
  const d = q.data;
  if (q.isError) return null; // the targets page still works without it
  const me = d?.agents[0];
  return (
    <>
      {!d && (
        <Card icon="reports" tone="navy" title="My scorecard">
          <p className="sub">Loading…</p>
        </Card>
      )}
      {d && !me && (
        <Card icon="reports" tone="navy" title="My scorecard">
          <p className="sub">No scorecard yet.</p>
        </Card>
      )}
      {me && <FullScorecard card={me} title={`My scorecard · ${me.kind === 'field' ? 'Field agent' : 'Call agent'}`} />}
      {d?.ranking && d.ranking.length > 1 && (
        <Card icon="reports" tone="navy" title={`Team ranking · ${d.rankingLabel ?? ''}`}>
          {d.ranking.map((r) => (
            <div className="row" key={`${r.position}-${r.name}`}>
              <span>
                {r.position}. {r.name} {r.me && <span className="sub">(you)</span>}
              </span>
              <b>{r.value ?? '—'}</b>
            </div>
          ))}
        </Card>
      )}
    </>
  );
}

function shiftWeek(ymd: string, weeks: number): string {
  return new Date(Date.parse(`${ymd}T00:00:00Z`) + weeks * 7 * 86_400_000).toISOString().slice(0, 10);
}

/** Team Lead, Manager and CEO: agents x 10 metrics for the chosen week, then field agents by month; click an agent for his full card. */
export function TeamScorecards({ title = 'Agent scorecards', only }: { title?: string; /** One kind only (the Team Lead's Team page has a tab each, 21 Dec 2026). */ only?: ScorecardKind }) {
  const [week, setWeek] = useState<string | undefined>(undefined);
  const [open, setOpen] = useState<string | null>(null);
  const q = useScorecards({ week });
  const d = q.data;
  const detail = useScorecards({ week, staffId: open ?? undefined });
  const kinds: ScorecardKind[] = only ? [only] : ['call_agent', 'field'];
  const current = d?.calendarWeek.startYmd;
  return (
    <>
      {q.isPending && (
        <Card icon="reports" tone="navy" title={title}>
          <p className="sub">Loading…</p>
        </Card>
      )}
      {q.isError && (
        <Card icon="reports" tone="navy" title={title}>
          <p className="sub">Could not load the scorecards. Try again in a minute.</p>
        </Card>
      )}
      {d && d.agents.filter((a) => !only || a.kind === only).length === 0 && (
        <Card icon="reports" tone="navy" title={title}>
          <p className="sub">No agents to show yet.</p>
        </Card>
      )}
      {d &&
        kinds.map((kind) => {
          const rows = d.agents.filter((a) => a.kind === kind);
          if (rows.length === 0) return null;
          const total = d.totals?.find((t) => t.kind === kind);
          const columns: Column<AgentScorecard>[] = [
            { key: 'rank', header: '#', cell: (r) => r.rank.position, sortValue: (r) => r.rank.position, align: 'right' },
            {
              key: 'name',
              header: 'Agent',
              cell: (r) => (
                <button type="button" className="sc-link" onClick={() => setOpen(r.staffId)} aria-label={`Open scorecard of ${r.name}`}>
                  {r.name} ({r.code})
                </button>
              ),
              sortValue: (r) => r.name,
            },
            ...(kind === 'call_agent' ? [{ key: 'period', header: 'Period', cell: (r: AgentScorecard) => r.periodLabel ?? '', sortValue: (r: AgentScorecard) => r.periodLabel ?? '' } as Column<AgentScorecard>] : []),
            ...rows[0].metrics.map<Column<AgentScorecard>>((m) => ({
              key: m.key,
              header: m.n ? `${m.n}. ${m.label}` : m.label,
              align: 'right',
              cell: (r) => {
                const x = r.metrics.find((y) => y.key === m.key) ?? { unit: m.unit, value: null };
                return <RagValue m={x} />;
              },
              sortValue: (r) => r.metrics.find((x) => x.key === m.key)?.value ?? null,
            })),
          ];
          const heading = kind === 'call_agent' ? `${title} · ${KIND_LABEL[kind]} · week of ${d.calendarWeek.startYmd}` : `${title} · ${KIND_LABEL[kind]} · ${d.month}`;
          return (
            <Card
              key={kind}
              icon="reports"
              tone="navy"
              title={heading}
              flush
              aside={
                kind === 'call_agent' && current ? (
                  <span>
                    <button type="button" className="sc-link" onClick={() => setWeek(shiftWeek(current, -1))}>← Previous week</button>{' '}
                    <button type="button" className="sc-link" onClick={() => setWeek(shiftWeek(current, 1))}>Next week →</button>
                  </span>
                ) : undefined
              }
            >
              <div className="sc-team">
                <DataTable columns={columns} rows={rows} rowKey={(r) => r.staffId} caption={`${KIND_LABEL[kind]} scorecards`} />
              </div>
              {total && (
                <div className="tl-note" style={{ padding: '8px 18px' }}>
                  Team ({total.agents}): {total.metrics.map((m) => `${m.label} ${shownValue(m)}`).join(' · ')}
                </div>
              )}
              <div className="tl-note" style={{ padding: '0 18px 14px' }}>
                {kind === 'call_agent'
                  ? 'Each agent is shown for his own probation week (or calendar month once probation is over). Green: on target, amber: a little behind, red: far behind; "measure only" has no target. Click a name for the full card.'
                  : 'Field agents are measured by month, with no target.'}{' '}
                Rank is inside each Team Lead's team. Totals add counts and average the rest.
              </div>
            </Card>
          );
        })}
      {open && detail.data?.agents[0] && (
        <>
          <p>
            <button type="button" className="sc-link" onClick={() => setOpen(null)}>Close this scorecard</button>
          </p>
          <FullScorecard card={detail.data.agents[0]} />
        </>
      )}
    </>
  );
}
