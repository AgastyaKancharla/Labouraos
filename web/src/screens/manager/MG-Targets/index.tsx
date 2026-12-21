import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { StatusPill } from '../../../components/Badge';
import { Tabs } from '../../../components/Tabs';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { monthLong, roleTeam } from '../_kit/kit';
import { PlanSplitCard, type PlanSplit } from './Split';
import { ResetLink, SplitTag, TransferDialog, type TransferPerson } from '../../../components/TargetSplit';
import { ScorecardPoints, TeamScorecards, type ScorecardBrief } from '../../../scorecards/Scorecards';
import { Link } from 'react-router-dom';

type Key = 'candidatesActivated' | 'vacanciesCaptured' | 'placementsClosed' | 'repeatBusinesses';
// Owner, 21 Dec 2026: call agents are judged on the scorecard targets (set by the CEO, shown here read-only), so the
// monthly numbers a Manager types are for field agents only.
const COLUMNS: { key: Key; label: string; roles: string[] }[] = [
  { key: 'placementsClosed', label: 'Placements', roles: ['field_agent'] },
  { key: 'repeatBusinesses', label: 'Repeat businesses', roles: ['field_agent'] },
];

type Sums = Record<Key, number | null>;
interface AgentRow {
  staff: { id: string; code: string; name: string; role: string; isIntern: boolean };
  team: string | null;
  teamLeadId: string | null;
  targetId: string | null;
  target: Sums;
  main: { metric: string; done: number; target: number | null; percent: number | null };
  pace: string;
  /** Fields set by hand; the rest come from the automatic split. */
  handSet?: string[];
  /** Call agents: the scorecard for their current period (owner, 21 Dec 2026). */
  scorecard?: ScorecardBrief | null;
}
interface LeftRow {
  staff: { id: string; code: string; name: string; role: string };
  target: Sums;
}
interface Board {
  year: number;
  month: number;
  editable: boolean;
  previous: { year: number; month: number; targets: number };
  whole: Sums;
  teams: (Sums & { teamLeadId: string; team: string })[];
  plan: PlanSplit;
  agents: AgentRow[];
  left?: LeftRow[];
  leaderboard: { position: number; staff: AgentRow['staff']; team: string | null; main: AgentRow['main']; scorecard?: ScorecardBrief | null }[];
}

type Draft = Record<string, Partial<Record<Key, string>>>;

function months(now: Date): { key: string; year: number; month: number }[] {
  const [y, m] = istDateKey(now).split('-').map(Number);
  const next = m === 12 ? { year: y + 1, month: 1 } : { year: y, month: m + 1 };
  return [
    { key: 'this', year: y, month: m },
    { key: 'next', ...next },
  ];
}

/**
 * Targets — design MG-Targets.dc.html, on GET /manager/targets: the CEO's
 * plan split into the Manager's teams (PUT /manager/targets/split, with
 * whether it adds up and each team's agents' targets under its split), agent
 * targets for the Manager's teams (this month and next), "Copy
 * from last month" (POST /manager/targets/copy, own agents only), Save
 * (PUT /manager/targets) and the leaderboard. Ranked on placements and paid
 * registrations, never on calls dialled.
 */
export default function ManagerTargets() {
  const to = useScreenPath();
  const now = useNow();
  const toast = useToast();
  const qc = useQueryClient();
  const options = months(now);
  const [tab, setTab] = useState('this');
  const sel = options.find((o) => o.key === tab) ?? options[0];
  const q = useQuery({ queryKey: ['manager', 'targets', sel.year, sel.month], queryFn: () => api.get<Board>('/manager/targets', { query: { year: String(sel.year), month: String(sel.month) } }) });
  const d = q.data;
  const [draft, setDraft] = useState<Draft>({});
  useEffect(() => setDraft({}), [sel.year, sel.month]);

  const value = (r: AgentRow, key: Key): string => draft[r.staff.id]?.[key] ?? (r.target[key] === null ? '' : String(r.target[key]));
  const dirty = Object.keys(draft).length > 0;

  const teamTotals = useMemo(() => {
    if (!d) return [];
    return d.teams.map((t) => {
      const mine = d.agents.filter((a) => a.teamLeadId === t.teamLeadId);
      const sum = (key: Key) => {
        const vals = mine.map((a) => value(a, key)).filter((v) => v !== '').map(Number);
        return vals.length ? vals.reduce((x, y) => x + y, 0) : null;
      };
      return { ...t, candidatesActivated: sum('candidatesActivated'), vacanciesCaptured: sum('vacanciesCaptured'), placementsClosed: sum('placementsClosed'), repeatBusinesses: sum('repeatBusinesses') };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, draft]);
  // The agents' targets per team (as typed), shown under each team's split.
  const agentSums = useMemo(
    () => Object.fromEntries(teamTotals.map((t) => [t.teamLeadId, { paid: t.candidatesActivated, vacancies: t.vacanciesCaptured, placed: t.placementsClosed, repeatBusinesses: t.repeatBusinesses }])),
    [teamTotals],
  );

  const save = useMutation({
    mutationFn: () => {
      const rows = Object.entries(draft).map(([staffId, vals]) => {
        const out: Record<string, unknown> = { staffId };
        for (const [k, v] of Object.entries(vals)) out[k] = v === '' ? null : Number(v);
        return out;
      });
      return api.put<{ created: number; updated: number; skipped: number }>('/manager/targets', { year: sel.year, month: sel.month, rows });
    },
    onSuccess: (res) => {
      toast.success(`Targets saved · ${res.created} new, ${res.updated} changed`);
      setDraft({});
      void qc.invalidateQueries({ queryKey: ['manager'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save the targets. Try again.'),
  });

  const copy = useMutation({
    mutationFn: () => api.post<{ copied: number; skipped: unknown[] }>('/manager/targets/copy', { fromYear: d?.previous.year, fromMonth: d?.previous.month, toYear: sel.year, toMonth: sel.month }),
    onSuccess: (res) => {
      toast.success(res.copied ? `Copied ${res.copied} agent target${res.copied === 1 ? '' : 's'}` : 'Nothing to copy — everyone already has a target');
      void qc.invalidateQueries({ queryKey: ['manager'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not copy. Try again.'),
  });

  const [transferFrom, setTransferFrom] = useState<(TransferPerson & { role: string }) | null>(null);
  const transfer = useMutation({
    mutationFn: (toStaffId: string) => api.post<{ moved: Record<string, number> }>('/manager/targets/transfer', { year: sel.year, month: sel.month, fromStaffId: transferFrom?.id, toStaffId }),
    onSuccess: (res) => {
      const total = Object.values(res.moved).reduce((a, b) => a + b, 0);
      toast.success(`Target transferred · ${total} moved`);
      setTransferFrom(null);
      void qc.invalidateQueries({ queryKey: ['manager'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not transfer the target. Try again.'),
  });
  const reset = useMutation({
    mutationFn: (v: { staffId: string; key: Key }) => api.post('/manager/targets/reset', { year: sel.year, month: sel.month, kind: 'agent', id: v.staffId, key: v.key }),
    onSuccess: () => {
      toast.success('Back to automatic');
      void qc.invalidateQueries({ queryKey: ['manager'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not reset. Try again.'),
  });
  const automatic = Boolean(d?.plan.automatic);
  const candidates = (role: string, except: string): TransferPerson[] => (d?.agents ?? []).filter((a) => a.staff.role === role && a.staff.id !== except).map((a) => ({ id: a.staff.id, name: a.staff.name }));

  const badChars = Object.values(draft).some((vals) => Object.values(vals).some((v) => v !== '' && v !== undefined && !/^\d{1,6}$/.test(v)));

  return (
    <div className="lb-page">
      <TopBar icon="targets" iconTone="gold" back={{ to: to('MG-Home'), label: 'Command Center' }} title="Targets" subtitle="Split the CEO's monthly plan into teams and agents, and see who is delivering." />
      {/* 5 Dec (browser test S17): typed numbers are not dropped silently when the month changes. */}
      <Tabs
        label="Month"
        value={tab}
        onChange={(next) => {
          if (next !== tab && dirty && !window.confirm('You have typed targets that are not saved. Change the month and lose them?')) return;
          setTab(next);
        }}
        items={options.map((o) => ({ key: o.key, label: monthLong(o.month) }))}
      />
      {dirty && <p className="ceo-sub" role="status">Not saved yet · press Save before changing the month.</p>}
      {q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <>
          <PlanSplitCard plan={d?.plan} year={sel.year} month={sel.month} editable={Boolean(d?.editable)} agentSums={agentSums} />

          <Card icon="targets" tone="royal"
            title="Agent targets"
            aside={
              d?.editable ? (
                <Button onClick={() => copy.mutate()} loading={copy.isPending} disabled={!d || !d.previous.targets}>
                  {`Copy from ${d ? monthLong(d.previous.month) : 'last month'}`}
                </Button>
              ) : undefined
            }
          >
            <div className="scrollx">
              <table>
                <thead>
                  <tr>
                    <th>Agent</th>
                    <th className="hide-phone">Team</th>
                    <th>Call agent scorecard</th>
                    {COLUMNS.map((c) => (
                      <th key={c.key}>{c.label}</th>
                    ))}
                    {d?.editable && <th>Move</th>}
                  </tr>
                </thead>
                <tbody>
                  {d?.agents.map((r) => (
                    <tr key={r.staff.id}>
                      <td>
                        <b>{r.staff.name}</b>
                      </td>
                      <td className="hide-phone">{roleTeam(r.staff.role, r.team, r.staff.isIntern)}</td>
                      <td>{r.staff.role === 'call_agent' ? <ScorecardPoints card={r.scorecard} /> : '—'}</td>
                      {COLUMNS.map((c) => (
                        <td key={c.key}>
                          {c.roles.includes(r.staff.role) ? (
                            <div className="lb-split-cell">
                              <input
                                className="mg-target-input"
                                inputMode="numeric"
                                aria-label={`${c.label} for ${r.staff.name}`}
                                value={value(r, c.key)}
                                disabled={!d.editable}
                                onChange={(e) => {
                                  const v = e.target.value.replace(/[^\d]/g, '').slice(0, 6);
                                  setDraft((prev) => ({ ...prev, [r.staff.id]: { ...prev[r.staff.id], [c.key]: v } }));
                                }}
                              />
                              {automatic && r.target[c.key] !== null && (
                                <span className="lb-split-cell__meta">
                                  <SplitTag hand={Boolean(r.handSet?.includes(c.key))} />
                                  {r.handSet?.includes(c.key) && d.editable && (
                                    <ResetLink label={`Reset ${c.label} for ${r.staff.name} to automatic`} disabled={reset.isPending} onClick={() => reset.mutate({ staffId: r.staff.id, key: c.key })} />
                                  )}
                                </span>
                              )}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      ))}
                      {d.editable && (
                        <td>
                          {r.staff.role === 'call_agent' ? '—' : <Button onClick={() => setTransferFrom({ id: r.staff.id, name: r.staff.name, role: r.staff.role })}>Transfer target</Button>}
                        </td>
                      )}
                    </tr>
                  ))}
                  {d?.left?.filter((l) => l.staff.role !== 'call_agent').map((l) => (
                    <tr key={l.staff.id}>
                      <td>
                        <b>{l.staff.name}</b>
                        <div className="mg-agents-sum">Left this month</div>
                      </td>
                      <td className="hide-phone">{roleTeam(l.staff.role, null, false)}</td>
                      <td>—</td>
                      {COLUMNS.map((c) => (
                        <td key={c.key}>{c.roles.includes(l.staff.role) ? (l.target[c.key] ?? '—') : '—'}</td>
                      ))}
                      {d.editable && (
                        <td>
                          <Button onClick={() => setTransferFrom({ id: l.staff.id, name: l.staff.name, role: l.staff.role })}>Transfer target</Button>
                        </td>
                      )}
                    </tr>
                  ))}
                  {d && !d.agents.length && (
                    <tr>
                      <td colSpan={COLUMNS.length + 4}>No agents in your teams yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="mg-note">
              Call agents are judged on their scorecard for their own probation week (or the month after probation), against the{' '}
              <Link to={to('C-ScorecardTargets')}>call agent targets</Link> the CEO sets · the numbers here are field agents' monthly targets ·{' '}
              {automatic ? "split automatically from each team's number: placements and repeat businesses to field agents · a number you change is kept (Set by hand) · " : ''}
              Interns carry the same numbers as paid agents · Team Leads can change their own agents' numbers · past months can't be changed
            </div>
          </Card>
          <TransferDialog
            open={Boolean(transferFrom)}
            from={transferFrom}
            candidates={transferFrom ? candidates(transferFrom.role, transferFrom.id) : []}
            onClose={() => setTransferFrom(null)}
            onConfirm={(toId) => transfer.mutate(toId)}
            saving={transfer.isPending}
          />
          {d?.editable && (
            <div className="ceo-actions">
              <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty || badChars}>
                Save targets
              </Button>
              <Button onClick={() => setDraft({})} disabled={!dirty || save.isPending}>
                Cancel
              </Button>
            </div>
          )}

          <Card icon="reports" tone="orange" title={`Leaderboard · ${d ? monthLong(d.month) : ''}`}>
            <div className="scrollx">
              <table>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Agent</th>
                    <th className="hide-phone">Team</th>
                    <th>Main result</th>
                    <th>Of target</th>
                  </tr>
                </thead>
                <tbody>
                  {d?.leaderboard.map((l) => (
                    <tr key={l.staff.id}>
                      <td>{l.position}</td>
                      <td>{l.staff.name}</td>
                      <td className="hide-phone">{roleTeam(l.staff.role, l.team, l.staff.isIntern)}</td>
                      <td>{l.main.metric === 'points' ? <ScorecardPoints card={l.scorecard} /> : `${l.main.done} ${l.main.metric === 'placed' ? (l.main.done === 1 ? 'placement' : 'placements') : 'paid'}`}</td>
                      <td>
                        {l.main.percent === null ? (
                          '—'
                        ) : l.main.metric === 'points' ? (
                          <StatusPill tone={l.scorecard?.rag === 'green' ? 'good' : l.scorecard?.rag === 'amber' ? 'warn' : 'danger'}>{`${l.main.percent}%`}</StatusPill>
                        ) : (
                          <StatusPill tone={l.main.percent >= 60 ? 'good' : l.main.percent >= 40 ? 'warn' : 'danger'}>{`${l.main.percent}%`}</StatusPill>
                        )}
                      </td>
                    </tr>
                  ))}
                  {d && !d.leaderboard.length && (
                    <tr>
                      <td colSpan={5}>No results yet this month.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="mg-note">Call agents first, on their scorecard points (percent of their points target) · then field agents on placements · never on calls dialled</div>
          </Card>
        </>
      )}
      <TeamScorecards />
    </div>
  );
}
