import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { StatusPill } from '../../../components/Badge';
import { ErrorState } from '../../../components/ErrorState';
import { useToast } from '../../../components/Toast';
import { api } from '../../../lib/api/client';
import { ApiError } from '../../../lib/api/errors';
import { monthName } from '../_kit/month';

const KEYS = ['registered', 'paid', 'businessesSignedUp', 'vacancies', 'interviewsDone', 'placed', 'repeatBusinesses', 'leftWithin30'] as const;
type Key = (typeof KEYS)[number];
type Values = Record<Key, number | null>;
const INPUT = { width: 68, padding: '7px 10px', border: '1px solid var(--line-strong, #c3ceea)', borderRadius: 8, font: 'inherit', fontSize: 13, background: 'var(--panel)', color: 'var(--text)' } as const;
const LABEL: Record<Key, string> = {
  registered: 'Registrations',
  paid: 'Paid (Rs 99 now + Rs 400 later)',
  businessesSignedUp: 'Businesses',
  vacancies: 'Vacancies',
  interviewsDone: 'Interviews',
  placed: 'Placements',
  repeatBusinesses: 'Repeat businesses',
  leftWithin30: 'Left in 30 days (at most)',
};
/**
 * C2-29 (CEO check 5 Dec 2026): who each number reaches (Master Guide rev 195, target-split.ts):
 * paid and vacancies are split on to call agents, placements and repeat businesses to field agents;
 * the other four stay team (and company) targets only — no agent carries them.
 */
export const REACHES: Record<Key, string> = {
  registered: 'teams only',
  paid: '→ call agents (activated)',
  businessesSignedUp: 'teams only',
  vacancies: '→ call agents',
  interviewsDone: 'teams only',
  placed: '→ field agents',
  repeatBusinesses: '→ field agents',
  leftWithin30: 'teams only',
};

export interface CompanyPlanBoard {
  year: number;
  month: number;
  plan: Values | null;
  setAt: string | null;
  teams: { teamLeadId: string; team: string; teamLead: string; manager: { id: string; name: string } | null; split: Values }[];
  total: Values;
  difference: Record<Key, number | null>;
}

/**
 * C-Team-Targets "Company plan": the CEO sets the month's totals
 * (GET/PUT /plans/company); each team's split by its Manager is shown
 * underneath, with whether the split adds up. Counts only.
 */
export function CompanyPlan({ month, editable }: { month: string; editable: boolean }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [year, mon] = month.split('-').map(Number);
  const q = useQuery({ queryKey: ['plans', 'company', month], queryFn: () => api.get<CompanyPlanBoard>('/plans/company', { query: { year: String(year), month: String(mon) } }) });
  const [draft, setDraft] = useState<Partial<Record<Key, string>>>({});
  useEffect(() => setDraft({}), [month]);
  const d = q.data;
  const value = (k: Key) => draft[k] ?? (d?.plan?.[k] === null || d?.plan?.[k] === undefined ? '' : String(d.plan[k]));
  const dirty = Object.keys(draft).length > 0;
  const save = useMutation({
    mutationFn: () => {
      const body: Record<string, unknown> = { year, month: mon };
      for (const [k, v] of Object.entries(draft)) body[k] = v === '' ? null : Number(v);
      return api.put<CompanyPlanBoard & { split: { teams: number; agents: number } | null }>('/plans/company', body);
    },
    onSuccess: (res) => {
      toast.success(res.split ? `Plan saved and split to ${res.split.teams} ${res.split.teams === 1 ? 'team' : 'teams'}` : `${monthName(month, false)} plan saved`);
      setDraft({});
      void qc.invalidateQueries({ queryKey: ['plans'] });
      // The agents' targets below changed too: the plan was split to them.
      void qc.invalidateQueries({ queryKey: ['ceo'] });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Could not save the plan. Try again.'),
  });

  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  return (
    <section className="panel" style={{ padding: '14px 18px' }} aria-labelledby="company-plan-title">
      <h2 id="company-plan-title" className="h2" style={{ marginTop: 0 }}>
        Company plan · {monthName(month, false)}
      </h2>
      <div className="scrollx">
        <table>
          <caption className="sr-only">Company plan and the teams' split</caption>
          <thead>
            <tr>
              <th />
              {KEYS.map((k) => (
                <th key={k}>
                  {LABEL[k]}
                  <div className="ceo-sub" style={{ fontWeight: 400, fontSize: 11 }} data-testid={`reaches-${k}`}>
                    {REACHES[k]}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                <b>Your plan · whole company</b>
              </td>
              {KEYS.map((k) => (
                <td key={k}>
                  <input
                    style={INPUT}
                    inputMode="numeric"
                    aria-label={`Plan: ${LABEL[k]}`}
                    value={value(k)}
                    disabled={!editable || q.isPending}
                    onChange={(e) => {
                      const v = e.target.value.replace(/[^\d]/g, '').slice(0, 6);
                      setDraft((prev) => ({ ...prev, [k]: v }));
                    }}
                  />
                </td>
              ))}
            </tr>
            {d?.teams.map((t) => (
              <tr key={t.teamLeadId}>
                <td>
                  <div style={{ fontWeight: 600 }}>{t.team}</div>
                  <div className="ceo-cell-sub">{t.manager ? `Manager: ${t.manager.name}` : 'No Manager yet'}</div>
                </td>
                {KEYS.map((k) => (
                  <td key={k}>{t.split[k] ?? '—'}</td>
                ))}
              </tr>
            ))}
            <tr>
              <td>
                <b>Total split to the teams</b>
              </td>
              {KEYS.map((k) => {
                const diff = d?.difference[k];
                return (
                  <td key={k}>
                    <b>{d?.total[k] ?? '—'}</b>
                    {diff !== null && diff !== undefined && (
                      <div>
                        <StatusPill tone={diff === 0 ? 'good' : 'danger'}>{diff === 0 ? 'Adds up' : diff > 0 ? `${diff} over` : `${-diff} not split`}</StatusPill>
                      </div>
                    )}
                  </td>
                );
              })}
            </tr>
          </tbody>
        </table>
      </div>
      <div className="ceo-note">You set the month's totals · they are split automatically to each Manager and team by the number of agents · only Paid (Rs 99 now + Rs 400 later) and Vacancies go on to call agents (Paid (Rs 99 now + Rs 400 later) is their "activated" target: paid and ID checked), and Placements and Repeat businesses to field agents · Registrations, Businesses, Interviews and Left in 30 days stay team targets only: no agent carries them · a Manager or Team Lead can change their own numbers · empty means no number for that one</div>
      {editable && (
        <div className="ceo-actions" style={{ marginTop: 12 }}>
          <Button variant="primary" onClick={() => save.mutate()} loading={save.isPending} disabled={!dirty}>
            Save plan
          </Button>
          <Button onClick={() => setDraft({})} disabled={!dirty || save.isPending}>
            Cancel
          </Button>
        </div>
      )}
    </section>
  );
}
