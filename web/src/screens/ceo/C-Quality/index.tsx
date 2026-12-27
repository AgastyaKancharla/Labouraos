import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { ChartTip, useChartTip } from '../../../components/charts/ChartTip';
import { StatusPill } from '../../../components/Badge';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { CALL_COUNTS } from '../../../i18n/tileWords';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { formatDateIST, formatTimeIST } from '../../../lib/format/date';
import { CallPanel, Player } from '../../team-lead/T-Quality';
import '../_kit/ceo.css';
import './quality.css';

/**
 * CEO Quality (owner decision, 22 Dec 2026): this week's 5 call picks per agent, chosen by the software (2 long, 1 very
 * short, 1 "not interested", 1 that led to a payment link), with "x of 5 scored". Play the recording with the existing
 * play button (every play is audit-logged by the server) and score it in the existing audit panel (base '/ceo').
 * GET /ceo/quality/picks. Counts and calls only: no rupee amounts.
 */
interface Brief {
  id: string;
  code: string;
  name: string;
  role: string;
}
interface Pick {
  callId: string;
  code: string;
  kind: string;
  label: string;
  at: string;
  direction: string | null;
  durationSec: number | null;
  outcome: string | null;
  with: string | null;
  phoneLast4: string | null;
  scored: boolean;
  audits: Array<{ id: string; score: number; criticalFail: boolean; byMe: boolean; auditLabel: string | null }>;
}
interface AgentPicks {
  staff: Brief;
  teamLead: string | null;
  target: number;
  available: number;
  done: number;
  picks: Pick[];
}
interface PicksResponse {
  week: { from: string; to: string };
  target: number;
  summary: { agents: number; picks: number; done: number };
  agents: AgentPicks[];
}

const DAY_MS = 24 * 3600 * 1000;
function shiftDay(key: string, days: number): string {
  return new Date(new Date(`${key}T00:00:00.000Z`).getTime() + days * DAY_MS).toISOString().slice(0, 10);
}
export function talk(sec: number | null): string {
  if (sec === null) return '—';
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}
const words = (s: string) => s.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());

export function ProgressBar({ done, target, label, name }: { done: number; target: number; label: string; name?: string }) {
  const tip = useChartTip();
  const pct = target > 0 ? Math.min(100, Math.round((done / target) * 100)) : 0;
  return (
    <>
      <div
        className="cq-bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={target}
        aria-valuenow={done}
        {...tip.bind(label, { label: name ?? label, lines: [{ name: 'Calls scored', value: `${done} of ${target}`, meaning: 'Calls picked for scoring this week that someone has listened to and scored.' }] }, { at: 'pointer' })}
      >
        <div className="cq-bar__fill" style={{ width: `${pct}%` }} data-complete={done >= target ? 'true' : 'false'} />
      </div>
      <ChartTip tip={tip.shown} />
    </>
  );
}

export default function CeoQuality() {
  const [anyDay, setAnyDay] = useState<string | null>(null);
  const [scoring, setScoring] = useState<string | null>(null);
  const query = useQuery({
    queryKey: ['/ceo', 'quality', 'picks', anyDay ?? 'this-week'],
    queryFn: () => api.get<PicksResponse>('/ceo/quality/picks', anyDay ? { query: { week: anyDay } } : undefined),
  });
  const data = query.data;

  return (
    <div className="lb-page">
      <TopBar
        icon="listenToCalls"
        iconTone="orange"
        title="Quality"
        subtitle="Five calls per agent each week, picked by the system. Listen, score, and see how many are done."
      />
      <div className="cq-week">
        <Button variant="secondary" size="compact" onClick={() => setAnyDay(shiftDay(data?.week.from ?? '', -7))} disabled={!data}>
          ← Earlier week
        </Button>
        <strong data-testid="cq-week-label">{data ? `${formatDateIST(data.week.from)} to ${formatDateIST(data.week.to)}` : 'This week'}</strong>
        <Button variant="secondary" size="compact" onClick={() => setAnyDay(shiftDay(data?.week.from ?? '', 7))} disabled={!data}>
          Later week →
        </Button>
      </div>
      {query.error && (
        <div className="warn" role="alert">
          {query.error instanceof ApiError ? query.error.message : 'The picks did not load.'} <Button size="compact" variant="secondary" onClick={() => void query.refetch()}>Try again</Button>
        </div>
      )}
      <StatGrid>
        <StatTile label="Agents" value={data ? String(data.summary.agents) : '—'} tone="royal" counts={CALL_COUNTS.qAgents} loading={query.isPending} />
        <StatTile label="Scored" value={data ? `${data.summary.done} of ${data.summary.picks}` : '—'} tone="royal" counts={CALL_COUNTS.qScored} loading={query.isPending} />
      </StatGrid>
      {scoring && <CallPanel key={scoring} base="/ceo" flagGoesTo="you" callId={scoring} onClose={() => setScoring(null)} />}
      {data && !data.agents.length && <p className="ceo-sub">No agents to show.</p>}
      <div className="cq-grid">
        {data?.agents.map((a) => (
          <article key={a.staff.id} className="panel cq-card" aria-label={`Picks for ${a.staff.name}`}>
            <header className="cq-card__head">
              <div>
                <div className="cq-name">{a.staff.name}</div>
                <div className="ceo-cell-sub">
                  {a.staff.code}
                  {a.teamLead ? ` · ${a.teamLead}` : ''}
                </div>
              </div>
              <div className="cq-count">{a.done} of {a.target} scored</div>
            </header>
            <ProgressBar done={a.done} target={a.target} name={a.staff.name} label={`${a.staff.name}: ${a.done} of ${a.target} scored`} />
            {!a.picks.length && <p className="ceo-sub">No answered calls with a recording this week.</p>}
            {a.available > 0 && a.available < a.target && <p className="ceo-cell-sub">Only {a.available} recorded {a.available === 1 ? 'call' : 'calls'} fit this week.</p>}
            <ul className="cq-picks">
              {a.picks.map((p) => (
                <li key={p.callId} className="cq-pick" data-scored={p.scored ? 'true' : 'false'}>
                  <div className="cq-pick__top">
                    <StatusPill tone="muted">{p.label}</StatusPill>
                    {p.scored ? <StatusPill tone={p.audits.some((x) => x.criticalFail) ? 'danger' : 'good'}>Scored {p.audits[0]?.score}</StatusPill> : <StatusPill tone="warn">Not scored</StatusPill>}
                  </div>
                  <div className="cq-pick__line">
                    {formatDateIST(p.at)} {formatTimeIST(p.at)} · {p.direction === 'inbound' ? 'Incoming' : 'Outgoing'} · {talk(p.durationSec)}
                  </div>
                  <div className="cq-pick__line">
                    {p.with ?? 'Unknown'}
                    {p.phoneLast4 ? ` · ••••${p.phoneLast4}` : ''}
                    {p.outcome ? ` · ${words(p.outcome)}` : ''}
                  </div>
                  <div className="cq-pick__actions">
                    <Player callId={p.callId} compact label="▶ Play" />
                    <Button size="compact" variant={p.scored ? 'secondary' : 'primary'} onClick={() => setScoring(p.callId)}>
                      {p.scored ? 'Open score' : 'Score this call'}
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          </article>
        ))}
      </div>
    </div>
  );
}
