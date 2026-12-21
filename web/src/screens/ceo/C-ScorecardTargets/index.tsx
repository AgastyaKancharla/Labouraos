import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { Modal } from '../../../components/Modal';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';

interface TargetView {
  periods: string[];
  metrics: Array<{ key: string; n: number; label: string; unit: string; per: string; leadCapped: boolean }>;
  rows: Array<{ period: string; metric: string; min: number | null; max: number | null; leadPercent: number | null; updatedAt: string }>;
}

const PERIOD_LABEL: Record<string, string> = {
  probation_w1: 'Week 1',
  probation_w2: 'Week 2',
  probation_w3: 'Week 3',
  probation_w4: 'Week 4',
  probation_pass: 'To pass',
  month: 'Month (after probation)',
};

function shown(r: { min: number | null; max: number | null; leadPercent: number | null } | undefined, per: string): string {
  if (!r || (r.min === null && r.max === null)) return '—';
  const range = r.max !== null && r.min !== null && r.max > r.min ? `${r.min}-${r.max}` : String(r.min ?? r.max);
  return `${range}${per === 'day' ? ' a day' : ''}${r.leadPercent !== null ? ` · or ${r.leadPercent}% of leads` : ''}`;
}

/**
 * Scorecard targets (owner, 21 Dec 2026): the call agent targets per probation week, the "to pass" figures and the
 * month targets, kept as data. The CEO changes them here (audited); the Manager and the Team Lead open the same page
 * read-only from their Targets screens (owner, 21 Dec 2026: everyone sees the new targets; the server refuses a change
 * from anyone but the CEO). "—" means no target: that metric is measure only.
 */
export default function ScorecardTargets() {
  const to = useScreenPath();
  const portal = usePortal();
  const editable = portal.key === 'ceo';
  const backTo = portal.key === 'manager' ? to('MG-Targets') : portal.key === 'team-lead' ? to('T-Targets') : to('C-Team-Targets');
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['scorecard-targets'], queryFn: () => api.get<TargetView>('/scorecard-targets') });
  const [edit, setEdit] = useState<{ period: string; metric: string } | null>(null);
  const [form, setForm] = useState({ min: '', max: '', leadPercent: '', reason: '' });

  const save = useMutation({
    mutationFn: () =>
      api.put('/scorecard-targets', {
        role: 'call_agent',
        period: edit!.period,
        metric: edit!.metric,
        min: form.min === '' ? null : Number(form.min),
        max: form.max === '' ? (form.min === '' ? null : Number(form.min)) : Number(form.max),
        leadPercent: form.leadPercent === '' ? null : Number(form.leadPercent),
        reason: form.reason,
      }),
    onSuccess: async () => {
      toast.success('Target saved');
      setEdit(null);
      await qc.invalidateQueries({ queryKey: ['scorecard-targets'] });
      await qc.invalidateQueries({ queryKey: ['scorecards'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save. Try again.'),
  });

  const d = q.data;
  const open = (period: string, metric: string) => {
    const r = d?.rows.find((x) => x.period === period && x.metric === metric);
    setForm({ min: r?.min?.toString() ?? '', max: r?.max?.toString() ?? '', leadPercent: r?.leadPercent?.toString() ?? '', reason: '' });
    setEdit({ period, metric });
  };
  const metricDef = edit ? d?.metrics.find((m) => m.key === edit.metric) : undefined;

  return (
    <div className="lb-page">
      <TopBar
        icon="targets"
        iconTone="gold"
        back={{ to: backTo, label: 'Targets' }}
        title="Call agent targets"
        subtitle={editable ? 'Probation weeks, the pass figures and month targets. Changes show on every scorecard at once.' : 'Probation weeks, the pass figures and month targets, set by the CEO. Every call agent is judged on these.'}
      />
      {q.isPending && <p className="sub">Loading…</p>}
      {q.isError && <p className="sub">Could not load the targets. Try again in a minute.</p>}
      {d && (
        <Card icon="targets" tone="gold" title="Targets" flush>
          <div style={{ overflowX: 'auto' }}>
            <table className="lb-table" aria-label="Scorecard targets">
              <thead>
                <tr>
                  <th scope="col">Metric</th>
                  {d.periods.map((p) => (
                    <th scope="col" key={p}>{PERIOD_LABEL[p] ?? p}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {d.metrics.map((m) => (
                  <tr key={m.key}>
                    <th scope="row">{m.n}. {m.label}</th>
                    {d.periods.map((p) => {
                      const r = d.rows.find((x) => x.period === p && x.metric === m.key);
                      return (
                        <td key={p}>
                          {editable ? (
                            <button type="button" className="sc-link" aria-label={`Edit ${m.label} ${PERIOD_LABEL[p] ?? p}`} onClick={() => open(p, m.key)}>
                              {shown(r, p === 'probation_pass' ? 'week' : m.per)}
                            </button>
                          ) : (
                            shown(r, p === 'probation_pass' ? 'week' : m.per)
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="sub" style={{ padding: '8px 18px 14px' }}>
            A range such as 20-25 means: below 20 is behind, 20 to 24 on target, 25 or more ahead. A single number is on target when met.
            "To pass" is the average of weeks 3-4 (points: the percent of the points target). Nothing here is money.
            {!editable && ' Only the CEO changes these targets.'}
          </p>
        </Card>
      )}
      <Modal
        open={edit !== null}
        onClose={() => setEdit(null)}
        title={edit && metricDef ? `${metricDef.label} · ${PERIOD_LABEL[edit.period] ?? edit.period}` : 'Target'}
        dismissible={!save.isPending}
        footer={
          <>
            <Button onClick={() => setEdit(null)} disabled={save.isPending}>Cancel</Button>
            <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={form.reason.trim().length < 3}>Save target</Button>
          </>
        }
      >
        <label>Lowest figure <input aria-label="Lowest figure" inputMode="numeric" value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} /></label>
        <label>Highest figure (same number for a single target) <input aria-label="Highest figure" inputMode="numeric" value={form.max} onChange={(e) => setForm({ ...form, max: e.target.value })} /></label>
        {metricDef?.leadCapped && (
          <label>Or this percent of the leads received, whichever is lower <input aria-label="Percent of leads" inputMode="numeric" value={form.leadPercent} onChange={(e) => setForm({ ...form, leadPercent: e.target.value })} /></label>
        )}
        <label>Why are you changing it? <input aria-label="Reason" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></label>
        <p className="sub">Leave both figures empty for no target (measure only).</p>
      </Modal>
    </div>
  );
}
