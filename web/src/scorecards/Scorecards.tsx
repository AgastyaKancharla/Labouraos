import { useQuery } from '@tanstack/react-query';
import { Card } from '../components/Card';
import { DataTable, type Column } from '../components/DataTable';
import { api } from '../lib/api/client';

/**
 * Agent scorecards (owner, 19 Dec 2026: the metrics finalised on 11 Dec). Month 1 is measure only: no target, no pass or
 * fail. The server decides who is shown (an agent: himself and his team's ranking; a Team Lead: his team; a Manager: his
 * tree; the CEO: everyone). `GET /scorecards`.
 */
export type ScorecardKind = 'call_supply' | 'call_matchmaker' | 'field';

export interface ScorecardMetric {
  key: string;
  label: string;
  unit: 'count' | 'percent' | 'minutes' | 'score';
  better: 'higher' | 'lower';
  value: number | null;
  basis?: number;
}

export interface AgentScorecard {
  staffId: string;
  code: string;
  name: string;
  kind: ScorecardKind;
  teamLeadId: string | null;
  metrics: ScorecardMetric[];
  rank: { position: number; of: number; metric: string };
}

export interface ScorecardAnswer {
  month: string;
  measureOnly: true;
  scope: 'self' | 'team' | 'tree' | 'all';
  agents: AgentScorecard[];
  ranking?: Array<{ position: number; name: string; value: number | null; me: boolean }>;
  totals?: Array<{ kind: ScorecardKind; agents: number; metrics: ScorecardMetric[] }>;
}

export const KIND_LABEL: Record<ScorecardKind, string> = {
  call_supply: 'Call agent 1 · job seeker calls',
  call_matchmaker: 'Call agent 2 · matchmaker',
  field: 'Field agents',
};

export function useScorecards(month?: string) {
  return useQuery({
    queryKey: ['scorecards', month ?? 'now'],
    queryFn: () => api.get<ScorecardAnswer>(month ? `/scorecards?month=${encodeURIComponent(month)}` : '/scorecards'),
  });
}

export function shownValue(m: Pick<ScorecardMetric, 'unit' | 'value'>): string {
  if (m.value === null) return '—';
  if (m.unit === 'percent') return `${m.value}%`;
  if (m.unit === 'minutes') return `${m.value} min`;
  return String(m.value);
}

const NOTE = 'Month 1 is measure only: no targets, nothing here changes pay. Every figure comes from records.';

/** An agent's own scorecard and his team's ranking on the main figure. */
export function MyScorecard() {
  const q = useScorecards();
  const d = q.data;
  if (q.isError) return null; // the targets page still works without it
  const me = d?.agents[0];
  return (
    <Card icon="reports" tone="navy" title={me ? `My scorecard · ${KIND_LABEL[me.kind]}` : 'My scorecard'}>
      {!d && <p className="sub">Loading…</p>}
      {d && !me && <p className="sub">No scorecard yet.</p>}
      {me && (
        <>
          {me.metrics.map((m) => (
            <div className="row" key={m.key}>
              <span>
                {m.label}
                {m.basis !== undefined && m.value !== null && <span className="sub"> · from {m.basis}</span>}
              </span>
              <b>{shownValue(m)}</b>
            </div>
          ))}
          {d.ranking && d.ranking.length > 1 && (
            <>
              <h3 className="h3" style={{ marginTop: 14 }}>
                Team ranking · {me.metrics.find((m) => m.key === me.rank.metric)?.label}
              </h3>
              {d.ranking.map((r) => (
                <div className="row" key={`${r.position}-${r.name}`}>
                  <span>
                    {r.position}. {r.name} {r.me && <span className="sub">(you)</span>}
                  </span>
                  <b>{r.value ?? '—'}</b>
                </div>
              ))}
            </>
          )}
          <p className="sub" style={{ marginTop: 8 }}>{NOTE}</p>
        </>
      )}
    </Card>
  );
}

/** Team Lead, Manager and CEO: one table per kind of agent, with a team total row. */
export function TeamScorecards({ title = 'Agent scorecards' }: { title?: string }) {
  const q = useScorecards();
  const d = q.data;
  const kinds: ScorecardKind[] = ['call_supply', 'call_matchmaker', 'field'];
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
      {d && d.agents.length === 0 && (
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
            { key: 'name', header: 'Agent', cell: (r) => `${r.name} (${r.code})`, sortValue: (r) => r.name },
            ...rows[0].metrics.map<Column<AgentScorecard>>((m) => ({
              key: m.key,
              header: m.label,
              align: 'right',
              cell: (r) => shownValue(r.metrics.find((x) => x.key === m.key) ?? { unit: m.unit, value: null }),
              sortValue: (r) => r.metrics.find((x) => x.key === m.key)?.value ?? null,
            })),
          ];
          return (
            <Card key={kind} icon="reports" tone="navy" title={`${title} · ${KIND_LABEL[kind]} · ${d.month}`} flush>
              <DataTable columns={columns} rows={rows} rowKey={(r) => r.staffId} caption={`${KIND_LABEL[kind]} scorecards`} />
              {total && (
                <div className="tl-note" style={{ padding: '8px 18px' }}>
                  Team ({total.agents}): {total.metrics.map((m) => `${m.label} ${shownValue(m)}`).join(' · ')}
                </div>
              )}
              <div className="tl-note" style={{ padding: '0 18px 14px' }}>
                {NOTE} Rank is inside each Team Lead's team. Totals add counts and average the rest.
              </div>
            </Card>
          );
        })}
    </>
  );
}
