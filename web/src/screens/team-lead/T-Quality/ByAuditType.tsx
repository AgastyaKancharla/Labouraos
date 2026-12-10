import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { api } from '../../../lib/api/client';

interface Avg {
  n: number;
  avg: number | null;
}
interface Averages {
  teamLead: Avg;
  auditor: Avg;
  manager: Avg;
  overall: Avg;
}
interface ByTypeAnswer {
  range: { from: string; to: string };
  teams: { teamLead: ({ id: string; name: string } & Averages) | null; agents: ({ staff: { id: string; name: string; role: string } } & Averages)[]; team: Averages }[];
}
export interface ByTypeRow extends Averages {
  key: string;
  kind: 'lead' | 'agent' | 'team';
  name: string;
}

/** Flat rows for the table: the Team Lead (own audits), each of his agents, then "Team total". */
export function byTypeRows(a: ByTypeAnswer): ByTypeRow[] {
  return a.teams.flatMap((t, i) => {
    const who = t.teamLead?.name ?? 'No Team Lead';
    return [
      ...(t.teamLead ? [{ key: `lead-${t.teamLead.id}`, kind: 'lead' as const, name: `${t.teamLead.name} (Team Lead)`, teamLead: t.teamLead.teamLead, auditor: t.teamLead.auditor, manager: t.teamLead.manager, overall: t.teamLead.overall }] : []),
      ...t.agents.map((p) => ({ key: `agent-${p.staff.id}`, kind: 'agent' as const, name: `${p.staff.name} · ${who}`, teamLead: p.teamLead, auditor: p.auditor, manager: p.manager, overall: p.overall })),
      { key: `team-${i}`, kind: 'team' as const, name: `${who}'s team, total`, ...t.team },
    ];
  });
}

const cell = (a: Avg) => (a.n === 0 || a.avg === null ? '—' : `${a.avg} (${a.n})`);

/** "By audit type" (read-only): the average score of the audits each person got from a Team Lead, a Quality Auditor and a Manager. */
export function ByAuditType({ url, from, to }: { url: string; from: string; to: string }) {
  const q = useQuery({ queryKey: ['quality-by-type', url, from, to], queryFn: () => api.get<ByTypeAnswer>(`${url}?from=${from}&to=${to}`) });
  const columns: Column<ByTypeRow>[] = [
    { key: 'name', header: 'Person', cell: (r) => (r.kind === 'team' ? <strong>{r.name}</strong> : r.name), csv: (r) => r.name },
    { key: 'tl', header: 'Team Lead avg (n)', cell: (r) => cell(r.teamLead), align: 'right', csv: (r) => cell(r.teamLead) },
    { key: 'qa', header: 'Auditor avg (n)', cell: (r) => cell(r.auditor), align: 'right', csv: (r) => cell(r.auditor) },
    { key: 'mg', header: 'Manager avg (n)', cell: (r) => cell(r.manager), align: 'right', csv: (r) => cell(r.manager) },
    { key: 'all', header: 'Overall', cell: (r) => cell(r.overall), align: 'right', csv: (r) => cell(r.overall) },
  ];
  return (
    <div data-testid="by-audit-type">
      <Card title="Scores by who audited" aside={<span className="sub">{from} to {to}</span>}>
        <DataTable columns={columns} rows={q.data ? byTypeRows(q.data) : undefined} rowKey={(r) => r.key} caption="Scores by audit type" loading={q.isPending} error={q.error} onRetry={() => void q.refetch()} emptyTitle="No audits in these dates." />
        <p className="sub">Average score of the audits in these dates. A critical fail counts as 0. A CEO audit is shown with the Manager's. n is the number of audits.</p>
      </Card>
    </div>
  );
}
