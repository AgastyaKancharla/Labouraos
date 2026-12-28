import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { KeptWeekStrip, SavedReportsLink, TeamWeeks, WeekTable, useKeptReport, type WeeklyResponse } from '../../manager/_kit/weekly';
import { Button } from '../../../components/Button';
import { RowMenu } from '../../../components/RowMenu';
import { Tabs } from '../../../components/Tabs';
import { RegistrationsTab } from './RegistrationsTab';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { useToast } from '../../../components/Toast';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { downloadTextFile, rowsText, toCsv, type CsvColumn } from '../../../lib/csv';
import { formatDays, formatMonthIST, istStartOfDay } from '../../../lib/format/date';
import { formatINR, formatINRCompact } from '../../../lib/format/money';
import { periodFor, periodRangeLabel, periodToUtcRange, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { REPORT_COUNTS } from '../../../i18n/tileWords';
import { scoreboardText as sb, type ScoreboardKey } from '../../../i18n/scoreboard';
import { useScreenPath } from '../../../portals/PortalContext';
import { Bars, Kv, htmlTable, humanize, printDocument } from '../_kit/kit';
import { CountsLine } from '../_kit/CountsLine';
import type { ScoreboardData } from '../Main/scoreboardTypes';

/** One row of the government placement export (GET /placements/export). */
interface GovRow {
  placementCode: string;
  joinedDate: string;
  dropoutDate: string;
  tradeSkill: string;
  candidateCode: string;
  employerCode: string;
  employerName: string;
  monthlySalaryINR: number;
  placementFeeINR: number;
  status: string;
  locality: string | null;
  city: string;
}
const GOV_STATUS: Record<string, string> = {
  awaiting_payment: 'Waiting for fee',
  confirmed: 'Fee paid, joining confirmed',
  active: 'Working',
  completed: 'Guarantee completed',
  dropped_out: 'Left the job',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};
export const GOV_COLUMNS: CsvColumn<GovRow>[] = [
  { header: 'Placement', value: (r) => r.placementCode },
  { header: 'Joined on', value: (r) => r.joinedDate },
  { header: 'Left on', value: (r) => r.dropoutDate },
  { header: 'Trade', value: (r) => r.tradeSkill },
  { header: 'Candidate', value: (r) => r.candidateCode },
  { header: 'Employer code', value: (r) => r.employerCode },
  { header: 'Employer', value: (r) => r.employerName },
  { header: 'Monthly salary (₹)', value: (r) => r.monthlySalaryINR },
  { header: 'Placement fee (₹)', value: (r) => r.placementFeeINR },
  { header: 'Status', value: (r) => GOV_STATUS[r.status] ?? humanize(r.status) },
  { header: 'Area', value: (r) => r.locality },
  { header: 'City', value: (r) => r.city },
];

/** A tile shows whole rupees like the others ("₹1,232.67" per agent read odd; browser test 5 Dec, NB-09). Display only. */
/** A tile that needs placements shows this when there are none, not a dash (27 Dec 2026). */
const NO_JOININGS = 'No joinings yet';
const wholeRupees = (paise: number) => Math.round(paise / 100) * 100;

/**
 * Reports — design C-Reports.dc.html. Every number comes from real records.
 * With ?week= it shows the company report kept that Monday (the bell's link).
 */
interface Reports {
  kpis: { netPaise: number; changePercent: number | null; averageFeePaise: number | null; revenuePerAgentPaise: number | null; fillRatePercent: number; averageDaysToFill: number | null; refundsPercentOfRevenue: number };
  totals: { grossPaise: number; refundsPaidPaise: number; placementCount: number };
  monthly: { month: string; netPaise: number }[];
  funnel: { registered: number; paid: number; offered: number; accepted: number; joined: number; paidPercent: number; offeredPercent: number; acceptedPercent: number; joinedPercent: number; stillWorkingDay60Percent: number };
  sources: { source: string; registered: number; paid: number; placed: number; revenuePaise: number }[];
  bestAreas: { area: string; revenuePaise: number; placements: number }[];
  tradesToRecruit: { trade: string; open: number; pool: number }[];
  cohort: { month: string; size: number; placedWithinGuaranteePercent: number; refundedPercent: number; deactivatedPercent: number; stillLookingPercent: number };
}
interface Guarantee {
  range: { total: { couldGoBackPaise: number; safelyEarnedPaise: number; receivedPaise: number } } | null;
}
/** The company report kept each Monday (GET /weekly-reports/:week for the CEO). */
type KeptCompany = WeeklyResponse & { reports: Reports; guarantee: Guarantee | null };

const monthName = (key: string) => formatMonthIST(istStartOfDay(`${key}-01`)).split(' ')[0];

type ReportsTab = 'money' | 'registrations';

/** Reports: the money and funnel report, and (23 Dec 2026) the Registrations tab. The tab is in the address (?tab=). */
export default function ReportsScreen() {
  const [params, setParams] = useSearchParams();
  const tab: ReportsTab = params.get('tab') === 'registrations' ? 'registrations' : 'money';
  const tabs = (
    <Tabs<ReportsTab>
      label="Reports"
      value={tab}
      onChange={(next) => setParams(next === 'registrations' ? { tab: 'registrations' } : {})}
      items={[
        { key: 'money', label: 'Money and funnel' },
        { key: 'registrations', label: 'Registrations' },
      ]}
    />
  );
  return tab === 'registrations' ? <RegistrationsTab tabs={tabs} /> : <MoneyReports tabs={tabs} />;
}

function MoneyReports({ tabs }: { tabs: ReactNode }) {
  const to = useScreenPath();
  const now = useNow(60_000);
  const toast = useToast();
  const [period, setPeriod] = useState<Period>(() => periodFor('month', now));
  // ?week=yyyy-mm-dd (the Monday bell's link): the company report kept that Monday, as it was sent.
  const [params, setParams] = useSearchParams();
  const week = params.get('week');
  const openWeek = (w: string | null) => setParams(w ? { week: w } : {});
  const kept = useKeptReport<KeptCompany>(week);
  const liveQuery = useQuery({ queryKey: ['ceo', 'reports', period.from, period.to], queryFn: () => api.get<Reports>('/ceo/reports', { query: periodToUtcRange(period) }), enabled: !week });
  const liveGuarantee = useQuery({ queryKey: ['payments', 'money-under-guarantee', period.from, period.to], queryFn: () => api.get<Guarantee>('/growth/money-under-guarantee', { query: { from: period.from, to: period.to } }), enabled: !week });
  // Profit / loss and cost per placement come from Finance's own figures (GET /finance/reports, CEO and Finance).
  const pnl = useQuery({
    queryKey: ['finance', 'reports', period.from, period.to],
    queryFn: () => api.get<{ profit: { profitPaise: number; costPerPlacementPaise: number | null } }>('/finance/reports', { query: periodToUtcRange(period) }),
    enabled: !week,
  });
  // 27 Dec 2026 (B09): how the people who contacted us in this period FIRST reached us, measured; the same split Home shows.
  const contacts = useQuery({
    queryKey: ['ceo-scoreboard', period.from, period.to],
    queryFn: () => api.get<ScoreboardData>('/ceo/scoreboard', { query: { from: period.from, to: period.to } }),
    enabled: !week,
  });
  const firstReached = contacts.data?.contactSplit;
  const listPath = (filter: string) => `${to('C-Contacted')}?from=${period.from}&to=${period.to}${filter}`;
  const query = week ? kept : liveQuery;
  const d: Reports | undefined = week ? kept.data?.content.reports : liveQuery.data;
  const guarantee = { data: week ? (kept.data?.content.guarantee ?? undefined) : liveGuarantee.data, isPending: week ? kept.isPending : liveGuarantee.isPending };
  const loading = query.isPending;
  const label = week && kept.data ? `the week of ${kept.data.label}` : periodRangeLabel(period);

  const funnelRows: [string, string][] = d
    ? [
        ['Registered → paid first ₹99', `${d.funnel.paidPercent}%`],
        ['Paid → meeting fixed', `${d.funnel.offeredPercent}%`],
        ['Meeting fixed → selected', `${d.funnel.acceptedPercent}%`],
        ['Selected → joined', `${d.funnel.joinedPercent}%`],
        ['Joined → still working at day 60', `${d.funnel.stillWorkingDay60Percent}%`],
      ]
    : [];

  const downloadExcel = () => {
    if (!d) return;
    const kpis = [
      ['Money earned', d.kpis.netPaise / 100],
      ['Average fee per placement', (d.kpis.averageFeePaise ?? 0) / 100],
      ['Money earned per agent', (d.kpis.revenuePerAgentPaise ?? 0) / 100],
      ['Vacancies filled of those that ended %', d.kpis.fillRatePercent],
      ['Time to fill (days)', d.kpis.averageDaysToFill ?? ''],
      ['Refunds as % of money received', d.kpis.refundsPercentOfRevenue],
    ];
    const csv = [
      `Laboura report,${label}`,
      toCsv(kpis, [
        { header: 'Number', value: (r) => r[0] },
        { header: 'Value', value: (r) => r[1] },
      ]),
      ...(firstReached
        ? [
            toCsv(firstReached.firstReached, [
              { header: sb('sb9.colFirstWay'), value: (r) => sb(`sb9.reach.${r.reach}` as ScoreboardKey) },
              { header: sb('sb9.colContacted'), value: (r) => r.contacted },
              { header: sb('sb9.colRegistered'), value: (r) => r.registered },
              { header: sb('sb9.colPaidFirst'), value: (r) => r.paid },
            ]),
          ]
        : []),
      toCsv(d.sources, [
        { header: 'What they told the agent (the answer the agent picked)', value: (r) => humanize(r.source) },
        { header: 'Registered', value: (r) => r.registered },
        { header: 'Paid first ₹99', value: (r) => r.paid },
        { header: 'Joined', value: (r) => r.placed },
        { header: 'Money (₹)', value: (r) => r.revenuePaise / 100 },
      ]),
    ].join('\r\n');
    downloadTextFile(`laboura-report-${period.from}-to-${period.to}.csv`, csv);
    toast.success('Report downloaded');
  };

  const downloadPdf = () => {
    if (!d) return;
    const ok = printDocument(
      `Laboura report ${label}`,
      `<h1>Laboura report · ${label}</h1>` +
        htmlTable(['Number', 'Value'], [
          ['Money earned', formatINR(d.kpis.netPaise)],
          ['Average fee per placement', d.kpis.averageFeePaise !== null ? formatINR(d.kpis.averageFeePaise) : '—'],
          ['Money earned per agent', d.kpis.revenuePerAgentPaise !== null ? formatINR(wholeRupees(d.kpis.revenuePerAgentPaise)) : '—'],
          ['Vacancies filled of those that ended', `${d.kpis.fillRatePercent}%`],
          ['Time to fill', d.kpis.averageDaysToFill !== null ? formatDays(d.kpis.averageDaysToFill) : '—'],
          ['Refunds as % of money received', `${d.kpis.refundsPercentOfRevenue}%`],
        ]) +
        htmlTable(['From registered to joined', ''], funnelRows) +
        (firstReached
          ? htmlTable(
              [sb('sb9.firstReachedTitle'), sb('sb9.colContacted'), sb('sb9.colRegistered'), sb('sb9.colPaidFirst')],
              firstReached.firstReached.map((r) => [sb(`sb9.reach.${r.reach}` as ScoreboardKey), r.contacted, r.registered, r.paid]),
            )
          : '') +
        htmlTable(['What they told the agent (the answer the agent picked)', 'Registered', 'Paid first ₹99', 'Joined', 'Money'], d.sources.map((s) => [humanize(s.source), s.registered, s.paid, s.placed, formatINR(s.revenuePaise)])),
    );
    if (ok) toast.success('Report ready — choose "Save as PDF"');
    else toast.error('Allow pop-ups for this site to save the PDF.');
  };

  const governmentExport = async () => {
    try {
      // Placements that joined in the period (the server filters by joining date), with readable headers (export check 5 Dec, D2).
      const range = periodToUtcRange(period);
      const rows = await api.get<GovRow[]>('/placements/export', { query: { from: range.fromDate, to: range.toDate } });
      const list = Array.isArray(rows) ? rows : [];
      downloadTextFile(`placements-export-${period.from}-to-${period.to}.csv`, toCsv(list, GOV_COLUMNS), undefined, { serverLogged: true } /* GET /placements/export is audit-logged by the server */);
      toast.success(`Placement export downloaded · ${rowsText(list.length)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Export failed');
    }
  };

  const k = d?.kpis;
  const gt = guarantee.data?.range?.total;
  return (
    <div className="lb-page">
      <TopBar
        back={{ to: to('Main'), label: 'Command Center' }}
        title="Reports"
        subtitle={`How the business is growing and where to put effort next. Every number comes from real records. Showing ${label}.`}
        period={period}
        onPeriodChange={(p) => {
          setPeriod(p);
          if (week) openWeek(null);
        }}
        actions={
          <div className="ceo-actions">
            <SavedReportsLink week={week} onWeek={openWeek} />
            <RowMenu label="Download" name="Reports" testId="reports-download">
              <Button onClick={downloadPdf} disabled={!d}>
                PDF
              </Button>
              <Button onClick={downloadExcel} disabled={!d}>
                Excel
              </Button>
              <Button onClick={() => void governmentExport()}>Government placement export</Button>
            </RowMenu>
          </div>
        }
      />
      {tabs}
      <KeptWeekStrip week={week} onWeek={openWeek} sentAt={kept.data?.sentAt} />
      {query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          {week && kept.data && (
            <>
              <WeekTable rows={kept.data.content.rows} note="The whole company that week · sent to you every Monday at 9 AM · weekly target = a week's share of the month's placement plan" />
              <TeamWeeks teams={kept.data.content.teams} when={kept.data.label} />
            </>
          )}
          <StatGrid>
            <StatTile label={`Money earned${k?.changePercent !== null && k?.changePercent !== undefined ? ` · ${k.changePercent >= 0 ? '↑' : '↓'}${Math.abs(k.changePercent)}%` : ''}`} value={k ? formatINRCompact(k.netPaise) : '—'} tone="good" loading={loading} to={to('C-Payments')} counts={REPORT_COUNTS.moneyEarned} />
            <StatTile label="May have to give back" value={gt ? formatINR(gt.couldGoBackPaise) : '—'} tone="gold" loading={guarantee.isPending} counts={REPORT_COUNTS.mayGiveBack} />
            <StatTile label="Safe now: promise period over" value={gt ? formatINR(gt.safelyEarnedPaise) : '—'} tone="cyan" loading={guarantee.isPending} counts={REPORT_COUNTS.safeNow} />
            <StatTile label="Average fee per placement" value={k?.averageFeePaise !== null && k?.averageFeePaise !== undefined ? formatINR(k.averageFeePaise) : NO_JOININGS} tone="royal" loading={loading} counts={REPORT_COUNTS.averageFee} />
            <StatTile label="Money earned per agent" value={k?.revenuePerAgentPaise !== null && k?.revenuePerAgentPaise !== undefined ? formatINR(wholeRupees(k.revenuePerAgentPaise)) : '—'} tone="navy" loading={loading} counts={REPORT_COUNTS.revenuePerAgent} />
            <StatTile label="Vacancies filled of those that ended" value={k ? `${k.fillRatePercent}%` : '—'} tone="good" loading={loading} to={to('C-Vacancies')} counts={REPORT_COUNTS.filledOfEnded} />
            <StatTile label="Time to fill" value={k?.averageDaysToFill !== null && k?.averageDaysToFill !== undefined ? formatDays(k.averageDaysToFill) : NO_JOININGS} tone="gold" loading={loading} counts={REPORT_COUNTS.timeToFill} />
 <StatTile
              label={pnl.data && pnl.data.profit.profitPaise < 0 ? 'Loss (see Expenses)' : 'Profit / loss (see Expenses)'}
              value={pnl.data ? formatINR(pnl.data.profit.profitPaise) : '—'}
              tone={pnl.data && pnl.data.profit.profitPaise < 0 ? 'red' : 'good'}
              loading={!week && pnl.isPending}
              to={to('C-Expenses')}
              counts={REPORT_COUNTS.profit}
            />
            <StatTile label="Cost per placement" value={pnl.data?.profit.costPerPlacementPaise !== null && pnl.data?.profit.costPerPlacementPaise !== undefined ? formatINR(pnl.data.profit.costPerPlacementPaise) : NO_JOININGS} tone="orange" loading={!week && pnl.isPending} to={to('C-Expenses')} counts={REPORT_COUNTS.costPerPlacement} />
            <StatTile label="Refunds as % of money received" value={k ? `${k.refundsPercentOfRevenue}%` : '—'} tone="red" loading={loading} to={to('C-Payments-Out')} counts={REPORT_COUNTS.refundsPercent} />
          </StatGrid>
          {loading || !d ? (
            <div className="two-col">
              <SkeletonCard height={220} />
              <SkeletonCard height={220} />
            </div>
          ) : (
            <>
              <div className="two-col">
                {/* Rupees (₹3,698, ₹1.2L): "₹ lakh" with one decimal read 0.0 for a month of ₹3,698 (browser test 5 Dec, NB-08). */}
                <Card title="Money earned, by month">
                  <Bars
                    items={d.monthly.map((m) => ({ label: monthName(m.month), tipLabel: formatMonthIST(istStartOfDay(`${m.month}-01`)), value: m.netPaise }))}
                    format={(n) => formatINRCompact(n)}
                    name="Money earned"
                    meaning="Money received without GST, minus refunds paid, in this month."
                  />
                </Card>
                <Card title={`From registered to joined · ${label}`}>
                  {/* C2-34: the same people at every step, as on the Command Center. */}
                  <div className="eyebrow">Job seekers who registered in this period · each step counts the same people, as on Home</div>
                  <Kv rows={funnelRows} />
                </Card>
              </div>
              {!week && firstReached && (
                <Card flush title={sb('sb9.firstReachedTitle')}>
                  <div className="scrollx">
                    <table data-testid="first-reached">
                      <caption className="sr-only">{sb('sb9.firstReachedCaption')}</caption>
                      <thead>
                        <tr>
                          <th scope="col">{sb('sb9.colFirstWay')}</th>
                          <th scope="col">{sb('sb9.colContacted')}</th>
                          <th scope="col">{sb('sb9.colRegistered')}</th>
                          <th scope="col">{sb('sb9.colPaidFirst')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {firstReached.firstReached.map((r) => (
                          <tr key={r.reach} data-reach={r.reach}>
                            <td>{sb(`sb9.reach.${r.reach}` as ScoreboardKey)}</td>
                            <td>
                              <Link to={listPath(`&reach=${r.reach}`)}>{r.contacted}</Link>
                            </td>
                            <td>
                              <Link to={listPath(`&reach=${r.reach}&step=registered`)}>{r.registered}</Link>
                            </td>
                            <td>
                              <Link to={listPath(`&reach=${r.reach}&step=paid`)}>{r.paid}</Link>
                            </td>
                          </tr>
                        ))}
                        {firstReached.contacted === 0 && (
                          <tr>
                            <td colSpan={4} className="ceo-sub">
                              {sb('sb9.firstReachedNone')}
                            </td>
                          </tr>
                        )}
                      </tbody>
                      <tfoot>
                        <tr data-testid="first-reached-total">
                          <th scope="row">{sb('sb9.listTitleAll')}</th>
                          <td>
                            <Link to={listPath('')}>{firstReached.contacted}</Link>
                          </td>
                          <td>
                            <Link to={listPath('&step=registered')}>{firstReached.firstReached.reduce((n, r) => n + r.registered, 0)}</Link>
                          </td>
                          <td>
                            <Link to={listPath('&step=paid')}>{firstReached.firstReached.reduce((n, r) => n + r.paid, 0)}</Link>
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <div className="ceo-note" style={{ padding: '8px 16px' }}>
                    <CountsLine>{REPORT_COUNTS.firstReached}</CountsLine>
                    <br />
                    {sb('sb9.firstReachedNote')}
                  </div>
                </Card>
              )}
              <Card flush title="What they told the agent">
                <div className="scrollx">
                  <table>
                    <caption className="sr-only">What they told the agent: where people came from, as the agent picked it</caption>
                    <thead>
                      <tr>
                        <th scope="col">What they told the agent</th>
                        <th scope="col">Registered</th>
                        <th scope="col">Paid first ₹99</th>
                        <th scope="col">Joined</th>
                        <th scope="col">Money</th>
                      </tr>
                    </thead>
                    <tbody>
                      {d.sources.map((s) => (
                        <tr key={s.source}>
                          <td>{s.source === 'unknown' ? 'Not recorded' : humanize(s.source)}</td>
                          <td>{s.registered}</td>
                          <td>{s.paid}</td>
                          <td>{s.placed}</td>
                          <td>{formatINR(s.revenuePaise)}</td>
                        </tr>
                      ))}
                      {d.sources.length === 0 && (
                        <tr>
                          <td colSpan={5} className="ceo-sub">
                            Nobody registered in this period.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="ceo-note" style={{ padding: '8px 16px' }}>
                  This is the answer the agent picked in “How did they hear about Laboura?” on the registration form, for job seekers who registered in this period. It is what they told the agent, not measured: the table above is measured.
                </div>
              </Card>
              <div className="three-col">
                <Card title="Best areas">
                  <Kv rows={d.bestAreas.map((a, i) => [a.area === 'unknown' ? 'Not recorded' : a.area, `${formatINRCompact(a.revenuePaise)} · ${a.placements}${i === 0 ? (a.placements === 1 ? ' placement' : ' placements') : ''}`] as [string, string])} />
                  {d.bestAreas.length === 0 && <p className="ceo-sub">No placement fees in this period.</p>}
                </Card>
                <Card title="Trades to recruit">
                  <Kv rows={d.tradesToRecruit.map((t) => [t.trade, `${t.open} to fill now · ${t.pool} in pool`] as [string, string])} />
                  {d.tradesToRecruit.length === 0 && <p className="ceo-sub">No vacancies to fill now.</p>}
                </Card>
                <Card title={`People who paid in ${monthName(d.cohort.month)}: what happened to them (${d.cohort.size})`}>
                  <Kv
                    rows={[
                      ['Placed within 30 days', `${d.cohort.placedWithinGuaranteePercent}%`],
                      ['Refunded', `${d.cohort.refundedPercent}%`],
                      ['Still looking', `${d.cohort.stillLookingPercent}%`],
                      ['Switched off (3 no-shows)', `${d.cohort.deactivatedPercent}%`],
                    ]}
                  />
                </Card>
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
