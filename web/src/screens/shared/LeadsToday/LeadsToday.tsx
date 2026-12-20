import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { DateField } from '../../../components/fields/DateField';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { api } from '../../../lib/api/client';
import { istDateKey } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { outcomeKeys } from '../ContactOutcome/api';

export interface LeadsReport {
  from: string;
  to: string;
  groupBy: 'agent' | 'source';
  totals: {
    chatsLanded: number;
    chatsReplied: number;
    callsAnswered: number;
    missedCalls: number;
    missedCallsCalledBack: number;
    withOutcome: number;
    handled: number;
    outcomePercent: number | null;
    untouched: number;
    noReply48h: number;
    callsWaitingForOutcome: number;
  };
  outcomes: Array<{ code: string; label: string; group: string; count: number }>;
  groups: Array<{ key: string; label: string; chatsLanded: number; callsAnswered: number; missedCalls: number; outcomes: Record<string, number> }>;
  funnel: { landed: number; replied: number; registered: number; linkOpened: number; done: number; paid: number };
  notInterestedReasons: Array<{ code: string; label: string; count: number }>;
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="card" style={{ minWidth: 130, flex: '1 1 130px' }}>
      <div className="sub">{label}</div>
      <div className="h1" style={{ fontSize: 26, fontWeight: 800 }}>{value}</div>
    </div>
  );
}

/**
 * Leads today (owner, 21 Dec 2026): how many chats and calls landed in the period and what came of them. The server scopes it
 * (agent: own; Team Lead: team; Manager: tree; CEO: everyone). Default today (IST). No rupee figure: "paid" is a count.
 */
export default function LeadsToday() {
  const t = useT();
  const now = useNow();
  const today = istDateKey(now);
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [groupBy, setGroupBy] = useState<'agent' | 'source'>('agent');
  const report = useQuery({
    queryKey: outcomeKeys.report(from, to, groupBy),
    queryFn: () => api.get<LeadsReport>('/reports/contact-outcomes', { query: { from, to, groupBy } }),
  });
  const r = report.data;
  const sourceLabel = (key: string) => {
    const k = `co.leads.source.${key}` as MessageKey;
    const label = t(k);
    return label === k ? key : label;
  };

  return (
    <div className="lb-page">
      <TopBar title={t('screen.CO-LeadsToday')} />
      <div className="fg" style={{ alignItems: 'end' }}>
        <DateField label={t('co.leads.from')} value={from} onChange={(v) => { setFrom(v); if (v > to) setTo(v); }} max={today} />
        <DateField label={t('co.leads.to')} value={to} onChange={setTo} min={from} max={today} />
        <div role="group" aria-label="Group by" style={{ display: 'flex', gap: 6 }}>
          <button type="button" className={`btn lb-btn ${groupBy === 'agent' ? 'bp' : 'bs'}`} aria-pressed={groupBy === 'agent'} onClick={() => setGroupBy('agent')}>{t('co.leads.byAgent')}</button>
          <button type="button" className={`btn lb-btn ${groupBy === 'source' ? 'bp' : 'bs'}`} aria-pressed={groupBy === 'source'} onClick={() => setGroupBy('source')}>{t('co.leads.bySource')}</button>
        </div>
      </div>
      {report.error && <ErrorState error={report.error} onRetry={() => void report.refetch()} />}
      {!r && !report.error && <SkeletonCard height={240} />}
      {r && (
        <>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, margin: '12px 0' }}>
            <Stat label={t('co.leads.chats')} value={r.totals.chatsLanded} />
            <Stat label={t('co.leads.replied')} value={r.totals.chatsReplied} />
            <Stat label={t('co.leads.calls')} value={r.totals.callsAnswered} />
            <Stat label={t('co.leads.missed')} value={r.totals.missedCalls} />
            <Stat label={t('co.leads.calledBack')} value={r.totals.missedCallsCalledBack} />
            <Stat label={t('co.leads.withOutcome')} value={r.totals.outcomePercent === null ? '—' : `${r.totals.outcomePercent}%`} />
            <Stat label={t('co.leads.untouched')} value={r.totals.untouched} />
            <Stat label={t('co.leads.noReply')} value={r.totals.noReply48h} />
            <Stat label={t('co.leads.waiting')} value={r.totals.callsWaitingForOutcome} />
          </div>
          <section className="card" aria-label={t('co.leads.funnel')}>
            <h2 className="h2">{t('co.leads.funnel')}</h2>
            <ol style={{ display: 'flex', gap: 14, flexWrap: 'wrap', listStyle: 'none', padding: 0, margin: 0 }}>
              {([
                ['co.leads.landed', r.funnel.landed],
                ['co.leads.repliedStep', r.funnel.replied],
                ['co.leads.registered', r.funnel.registered],
                ['co.leads.linkOpened', r.funnel.linkOpened],
                ['co.leads.done', r.funnel.done],
                ['co.leads.paid', r.funnel.paid],
              ] as const).map(([key, value]) => (
                <li key={key}><strong>{value}</strong> <span className="sub">{t(key)}</span></li>
              ))}
            </ol>
          </section>
          <section className="card" aria-label={t('co.leads.outcomes')} style={{ marginTop: 12 }}>
            <h2 className="h2">{t('co.leads.outcomes')}</h2>
            <ul style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 4 }}>
              {r.outcomes.map((o) => (
                <li key={o.code} style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{o.label}</span>
                  <strong>{o.count}</strong>
                </li>
              ))}
            </ul>
          </section>
          {r.notInterestedReasons.length > 0 && (
            <section className="card" aria-label={t('co.leads.reasons')} style={{ marginTop: 12 }}>
              <h2 className="h2">{t('co.leads.reasons')}</h2>
              <ol style={{ margin: 0, paddingLeft: 20 }}>
                {r.notInterestedReasons.map((x) => (
                  <li key={x.code}>{x.label} · <strong>{x.count}</strong></li>
                ))}
              </ol>
            </section>
          )}
          <section className="card" style={{ marginTop: 12, overflowX: 'auto' }}>
            {r.groups.length === 0 ? (
              <p className="sub">{t('co.leads.none')}</p>
            ) : (
              <table className="lb-table" style={{ width: '100%' }}>
                <thead>
                  <tr>
                    <th scope="col">{t('co.leads.who')}</th>
                    <th scope="col">{t('co.leads.chats')}</th>
                    <th scope="col">{t('co.leads.calls')}</th>
                    <th scope="col">{t('co.leads.missed')}</th>
                    {r.outcomes.map((o) => <th key={o.code} scope="col">{o.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {r.groups.map((g) => (
                    <tr key={g.key}>
                      <th scope="row">{r.groupBy === 'source' ? sourceLabel(g.key) : g.label}</th>
                      <td>{g.chatsLanded}</td>
                      <td>{g.callsAnswered}</td>
                      <td>{g.missedCalls}</td>
                      {r.outcomes.map((o) => <td key={o.code}>{g.outcomes[o.code] ?? 0}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </div>
  );
}
