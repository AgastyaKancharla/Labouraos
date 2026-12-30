import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { DataTable, type Column } from '../../../components/DataTable';
import { Modal } from '../../../components/Modal';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { ChartTip, useChartTip } from '../../../components/charts/ChartTip';
import { ActionButton } from '../_kit/actions';
import { MonthPicker, monthName, shiftMonth } from '../_kit/month';
import { TargetTabs } from '../_kit/tabs';
import { PACE_LABEL, useTargetsBoard, type TargetRow } from '../_kit/targets';
import { CompanyPlan } from './CompanyPlan';
import { ScorecardPoints, TeamScorecards, scorecardPointsText } from '../../../scorecards/Scorecards';

/** Targets — design C-Team-Targets.dc.html, with the CEO's monthly company plan on top (GET/PUT /plans/company). */
/** The progress bar of one agent in the Targets table, with the shared hover and tap box. */
function TargetProgress({ name, percent, behind }: { name: string; percent: number; behind: boolean }) {
  const tip = useChartTip();
  return (
    <>
      <div
        className="hbar-row"
        style={{ gridTemplateColumns: '1fr 40px', minWidth: 120 }}
        {...tip.bind(name, { label: name, lines: [{ name: 'Progress', value: `${percent}%`, meaning: 'How much of this month\'s main target is done so far.' }], note: behind ? 'Behind the pace for this point in the month.' : undefined }, { at: 'pointer' })}
      >
        <div className="track">
          <div className={behind ? 'fill warm' : 'fill'} style={{ width: `${Math.min(100, percent)}%` }} />
        </div>
        <b>{percent}%</b>
      </div>
      <ChartTip tip={tip.shown} />
    </>
  );
}

export default function Targets() {
  const to = useScreenPath();
  const thisMonth = istDateKey(useNow()).slice(0, 7);
  const [month, setMonth] = useState(thisMonth);
  const [editing, setEditing] = useState<string | null>(null);
  const board = useTargetsBoard(month);
  const next = shiftMonth(thisMonth, 1);
  const call = (r: TargetRow) => r.staff.role === 'call_agent';

  const columns: Column<TargetRow>[] = [
    { key: 'agent', header: 'Agent', cell: (r) => <div><div style={{ fontWeight: 600 }}>{r.staff.name}</div><div className="ceo-cell-sub">{r.team ?? r.staff.code}</div></div>, filter: 'text', filterValue: (r) => `${r.staff.name} ${r.staff.code}`, sortValue: (r) => r.staff.name, csv: (r) => r.staff.name },
    { key: 'role', header: 'Role', cell: (r) => (call(r) ? 'Call' : 'Field'), filter: 'select', filterValue: (r) => (call(r) ? 'Call' : 'Field'), csv: (r) => (call(r) ? 'Call' : 'Field') },
    {
      key: 'main',
      header: 'Main target',
      // Call agents (owner, 21 Dec 2026): scorecard points against the points target of their probation week or month.
      cell: (r) => (call(r) ? <ScorecardPoints card={r.scorecard} /> : `${r.main.achieved} / ${r.main.target ?? '—'} placements`),
      sortValue: (r) => r.main.achieved,
      csv: (r) => (call(r) ? scorecardPointsText(r.scorecard) : `${r.main.achieved}/${r.main.target ?? ''}`),
    },
    {
      key: 'progress',
      header: 'Progress',
      cell: (r) =>
        r.progressPercent === null ? '—' : (
          <TargetProgress name={r.staff.name} percent={r.progressPercent} behind={r.pace === 'behind'} />
        ),
      sortValue: (r) => r.progressPercent ?? -1,
      csv: (r) => r.progressPercent,
    },
    {
      key: 'second',
      header: 'Second target',
      cell: (r) => (call(r) ? (r.scorecard ? `${r.scorecard.onTarget} / ${r.scorecard.withTarget} metrics on target` : '—') : `${r.second.achieved} / ${r.second.target ?? '—'} repeat`),
      csv: (r) => (call(r) ? (r.scorecard ? `${r.scorecard.onTarget}/${r.scorecard.withTarget} metrics on target` : '') : `${r.second.achieved}/${r.second.target ?? ''}`),
      hideOnPhone: true,
    },
    { key: 'pace', header: 'Pace', cell: (r) => <StatusPill tone={PACE_LABEL[r.pace].tone}>{PACE_LABEL[r.pace].label}</StatusPill>, filter: 'select', filterValue: (r) => PACE_LABEL[r.pace].label, csv: (r) => PACE_LABEL[r.pace].label },
  ];

  return (
    <div className="lb-page">
      <TopBar icon="targets" iconTone="gold" back={{ to: to('Main'), label: 'Command Center' }} title="Targets" subtitle="Every agent's monthly targets and how far along they are." actions={<MonthPicker value={month} onChange={setMonth} />} />
      <TargetTabs />
      <CompanyPlan month={month} editable={month >= thisMonth} />
      <div className="panel" style={{ padding: '6px 18px 14px' }}>
        <DataTable columns={columns} rows={board.data?.rows} rowKey={(r) => r.staff.id} caption={`Targets ${month}`} loading={board.isPending} error={board.error} onRetry={() => void board.refetch()} download={`targets-${month}`} emptyTitle="No agents yet." />
        <div className="ceo-note">
          Call agents: their scorecard for their own probation week (or the month after probation), against the{' '}
          <Link to={to('C-ScorecardTargets')}>call agent targets</Link> · field agents: targets set per agent each month by the CEO or a Manager · after the 10th, a field agent under 80% of pace is flagged to their Team Lead and Manager
        </div>
        <div className="ceo-actions" style={{ marginTop: 12 }}>
          {month >= thisMonth && (
            <Button variant="primary" onClick={() => setEditing(month)}>
              Set {monthName(month, false)} targets
            </Button>
          )}
          <Button variant="primary" onClick={() => setEditing(next)}>
            Set {monthName(next, false)} targets
          </Button>
          <ActionButton
            label={`Copy from ${monthName(thisMonth, false)}`}
            title={`Copy ${monthName(thisMonth, false)}'s targets to ${monthName(next, false)}`}
            description="Every agent with no target yet for next month gets the same numbers. Targets already set are left alone."
            run={() => {
              const [fy, fm] = thisMonth.split('-').map(Number);
              const [ty, tm] = next.split('-').map(Number);
              return api.post<{ copied: number }>('/ceo/targets/copy', { fromYear: fy, fromMonth: fm, toYear: ty, toMonth: tm });
            }}
            success={(res) => `${(res as { copied: number }).copied} targets copied`}
          />
        </div>
      </div>
      {editing && <SetTargets monthKey={editing} onClose={() => setEditing(null)} />}
      <p className="sub">
        <Link to={to('C-ScorecardTargets')}>Call agent scorecard targets (view and change) →</Link>
      </p>
      <TeamScorecards />
    </div>
  );
}

/** Monthly targets set here are for field agents only; call agents are on the scorecard targets (owner, 21 Dec 2026). */
const FIELDS = {
  field_agent: [
    ['placementsClosed', 'Placements'],
    ['repeatBusinesses', 'Repeat businesses'],
    ['replacementsInside15Days', 'Replacements in 15 days'],
  ],
} as const;

function SetTargets({ monthKey, onClose }: { monthKey: string; onClose: () => void }) {
  const board = useTargetsBoard(monthKey);
  const [values, setValues] = useState<Record<string, Record<string, string>>>({});
  const toast = useToast();
  const qc = useQueryClient();
  const to = useScreenPath();
  const rows = (board.data?.rows ?? []).filter((r) => r.staff.role !== 'call_agent');
  const valueOf = (r: TargetRow, field: string) => values[r.staff.id]?.[field] ?? String((r.target as Record<string, number | null> | null)?.[field] ?? '');
  const save = useMutation({
    mutationFn: async () => {
      const [year, month] = monthKey.split('-').map(Number);
      let saved = 0;
      for (const r of rows) {
        const changed = values[r.staff.id];
        if (!changed) continue;
        const body: Record<string, number | null> = {};
        for (const [k, v] of Object.entries(changed)) body[k] = v.trim() === '' ? null : Number(v);
        if (r.targetId) await api.patch(`/targets/${r.targetId}`, body);
        else await api.post('/targets', { staffId: r.staff.id, year, month, ...body });
        saved += 1;
      }
      return saved;
    },
    onSuccess: (saved) => {
      toast.success(`${saved} target${saved === 1 ? '' : 's'} saved`);
      void qc.invalidateQueries({ queryKey: ['ceo'] });
      onClose();
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save. Try again.'),
  });
  return (
    <Modal
      open
      onClose={onClose}
      title={`${monthName(monthKey)} targets`}
      width={760}
      dismissible={!save.isPending}
      footer={
        <>
          <Button onClick={onClose} disabled={save.isPending}>
            Cancel
          </Button>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!Object.keys(values).length}>
            Save targets
          </Button>
        </>
      }
    >
      <p className="ceo-sub" style={{ marginTop: 0 }}>
        Field agents only. Call agents are judged on their scorecard: <Link to={to('C-ScorecardTargets')}>change the call agent targets</Link>.
      </p>
      {board.isPending ? (
        <p className="ceo-sub">Loading…</p>
      ) : (
        <div className="scrollx">
          <table>
            <thead>
              <tr>
                <th>Agent</th>
                <th>Targets for the month</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.staff.id}>
                  <td>
                    {r.staff.name}
                    <div className="ceo-cell-sub">{r.staff.role === 'call_agent' ? 'Call' : 'Field'}</div>
                  </td>
                  <td>
                    <div className="ceo-inline-form">
                      {FIELDS[r.staff.role as keyof typeof FIELDS]?.map(([field, label]) => (
                        <label key={field} className="field" style={{ maxWidth: 140 }}>
                          {label}
                          <input
                            type="number"
                            min={0}
                            inputMode="numeric"
                            aria-label={`${r.staff.name} ${label}`}
                            value={valueOf(r, field)}
                            onChange={(e) => setValues((v) => ({ ...v, [r.staff.id]: { ...v[r.staff.id], [field]: e.target.value.replace(/\D/g, '') } }))}
                          />
                        </label>
                      ))}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Modal>
  );
}
