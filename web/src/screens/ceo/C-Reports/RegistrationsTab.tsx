import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { periodFor, periodRangeLabel, periodToUtcRange, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { REPORT_COUNTS } from '../../../i18n/tileWords';
import { useScreenPath } from '../../../portals/PortalContext';
import { Kv } from '../_kit/kit';

type Channel = 'call' | 'whatsapp' | 'field_agent' | 'referral_partner' | 'app' | 'other';
export interface RegistrationsReportData {
  granularity: 'day' | 'week';
  totals: { registered: number; openedLink: number; finishedConsent: number; paid99: number };
  medianMinutesToConsent: number | null;
  medianMinutesToPaid99: number | null;
  byChannel: { channel: Channel; count: number }[];
  periods: { period: string; registered: number; byChannel: Record<Channel, number> }[];
  topTrades: { name: string; count: number }[];
  topAreas: { name: string; count: number }[];
  topTradeAreas: { trade: string; area: string; count: number }[];
}

const CHANNEL_LABEL: Record<Channel, string> = {
  call: 'Call',
  whatsapp: 'WhatsApp',
  field_agent: 'Field agent',
  referral_partner: 'Referral partner',
  app: 'App',
  other: 'Not recorded',
};

/** "45 min", "3 h 10 min", "2 days"; null is a dash. */
export function formatMinutes(minutes: number | null): string {
  if (minutes === null) return '—';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 60 * 48) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.round(minutes / 1440)} days`;
}

/** Registrations report (owner, 21 Dec 2026): how many registered, how, how long it took, what they do and where. Counts only. */
export function RegistrationsTab({ tabs }: { tabs: ReactNode }) {
  const to = useScreenPath();
  const now = useNow(60_000);
  const [period, setPeriod] = useState<Period>(() => periodFor('month', now));
  const [by, setBy] = useState<'day' | 'week'>('day');
  const query = useQuery({
    queryKey: ['ceo', 'reports', 'registrations', period.from, period.to, by],
    queryFn: () => api.get<RegistrationsReportData>('/ceo/reports/registrations', { query: { ...periodToUtcRange(period), by } }),
  });
  const d = query.data;
  const t = d?.totals;
  return (
    <div className="lb-page">
      <TopBar
        back={{ to: to('Main'), label: 'Command Center' }}
        title="Reports"
        subtitle={`Who registered, how they came in and how long it took. Counts only. Showing ${periodRangeLabel(period)}.`}
        period={period}
        onPeriodChange={setPeriod}
      />
      {tabs}
      <div className="ceo-actions" role="group" aria-label="Group by">
        <button type="button" className={by === 'day' ? 'tab on' : 'tab'} onClick={() => setBy('day')}>Per day</button>
        <button type="button" className={by === 'week' ? 'tab on' : 'tab'} onClick={() => setBy('week')}>Per week</button>
      </div>
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <StatGrid>
            <StatTile label="People registered" value={t ? String(t.registered) : '—'} tone="royal" loading={query.isPending} counts={REPORT_COUNTS.registered} />
            <StatTile label="Opened the link" value={t ? String(t.openedLink) : '—'} tone="cyan" loading={query.isPending} counts={REPORT_COUNTS.openedLink} />
            <StatTile label="Agreed to terms" value={t ? String(t.finishedConsent) : '—'} tone="good" loading={query.isPending} counts={REPORT_COUNTS.agreedToTerms} />
            <StatTile label="Paid first ₹99" value={t ? String(t.paid99) : '—'} tone="gold" loading={query.isPending} counts={REPORT_COUNTS.paidFirst} />
            <StatTile label="First contact to agreeing to terms (middle time)" value={d ? formatMinutes(d.medianMinutesToConsent) : '—'} tone="navy" loading={query.isPending} counts={REPORT_COUNTS.medianConsent} />
            <StatTile label="First contact to first ₹99 paid (middle time)" value={d ? formatMinutes(d.medianMinutesToPaid99) : '—'} tone="orange" loading={query.isPending} counts={REPORT_COUNTS.medianPaid} />
          </StatGrid>
          {!d ? (
            <SkeletonCard height={220} />
          ) : (
            <>
              <Card flush>
                <div className="scrollx">
                  <table>
                    <caption className="sr-only">Registrations by {by === 'week' ? 'week' : 'day'} and channel</caption>
                    <thead>
                      <tr>
                        <th scope="col">{by === 'week' ? 'Week starting' : 'Day'}</th>
                        <th scope="col">Registered</th>
                        {d.byChannel.map((c) => (
                          <th scope="col" key={c.channel}>{CHANNEL_LABEL[c.channel]}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {d.periods.map((p) => (
                        <tr key={p.period}>
                          <td>{p.period}</td>
                          <td>{p.registered}</td>
                          {d.byChannel.map((c) => (
                            <td key={c.channel}>{p.byChannel[c.channel]}</td>
                          ))}
                        </tr>
                      ))}
                      {d.periods.length === 0 && (
                        <tr>
                          <td colSpan={2 + d.byChannel.length} className="ceo-sub">Nobody registered in this period.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="ceo-note" style={{ padding: '8px 16px' }}>
                  Channel: referral partner if a partner brought them, field agent if a field agent registered them, app if they signed up in the app, WhatsApp if their first contact was a WhatsApp message, otherwise call.
                </div>
              </Card>
              <div className="three-col">
                <Card title="How they registered">
                  <Kv rows={d.byChannel.map((c) => [CHANNEL_LABEL[c.channel], String(c.count)] as [string, string])} />
                </Card>
                <Card title="Top trades">
                  <Kv rows={d.topTrades.map((x) => [x.name, String(x.count)] as [string, string])} />
                  {d.topTrades.length === 0 && <p className="ceo-sub">No trades yet.</p>}
                </Card>
                <Card title="Top areas">
                  <Kv rows={d.topAreas.map((x) => [x.name, String(x.count)] as [string, string])} />
                  {d.topAreas.length === 0 && <p className="ceo-sub">No areas yet.</p>}
                </Card>
              </div>
              <Card title="Trade and area together">
                <Kv rows={d.topTradeAreas.map((x) => [`${x.trade} · ${x.area}`, String(x.count)] as [string, string])} />
                {d.topTradeAreas.length === 0 && <p className="ceo-sub">Nothing yet.</p>}
              </Card>
            </>
          )}
        </>
      )}
    </div>
  );
}
