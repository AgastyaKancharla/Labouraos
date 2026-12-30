import { useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { DayBars } from '../../../components/charts/DayBars';
import { GraphPanel, GraphStrip, useGraphStripState } from '../../../components/charts/GraphStrip';
import { ScrollBars } from '../../../components/charts/ScrollBars';
import { api as client } from '../../../lib/api/client';
import { formatINRCompact } from '../../../lib/format/money';
import { sectionQuery, type RecordSection } from '../_kit/assign';
import { useRecordsPortal } from '../_kit/records';

/**
 * The graph strip on top of the Job Seekers list (owner, 23 Dec 2026): new job seekers per day, job seekers by
 * trade right now, and the payments they made. Shared by the CEO, the Manager and the Team Lead; rupees are the
 * CEO's only and are shown as received, "before refunds". The list filters under it do not change it.
 * The answer is the one in `src/modules/list-graphs` (`GET <portal>/graphs/job-seekers`).
 */
export interface JobSeekerGraphsAnswer {
  generatedAt: string;
  days: 14 | 30;
  range: { fromDay: string; toDay: string };
  showsMoney: boolean;
  totals: { people: number; notPaid: number; paid: number; placed: number; ended: number; noTrade: number };
  inRange: { registered: number; paidPeople: number; joined: number; paymentsCount: number; receivedPaise?: number };
  daily: Array<{ day: string; registered: number; paidPeople: number; paymentsCount: number; receivedPaise?: number }>;
  byTrade: Array<{ trade: string; listed: boolean; people: number; notPaid: number; paid: number; placed: number; ended: number }>;
  otherTrades: { trades: number; people: number; notPaid: number; paid: number; placed: number; ended: number } | null;
  /** Every trade by name, biggest first (27 Dec 2026). A server that does not send it still gets the top 8 and "Other trades". */
  allTrades?: Array<{ trade: string; listed: boolean; people: number; notPaid: number; paid: number; placed: number; ended: number }>;
  /** The "No trade set" bar, split like the others (an addition by the server; null or absent when nobody is without a trade). */
  noTradeBar?: { people: number; notPaid: number; paid: number; placed: number; ended: number } | null;
  paymentKinds: Array<{ kind: 'first_part' | 'full' | 'balance' | 'again'; paymentsCount: number; receivedPaise?: number }>;
}

const KIND_LABEL: Record<JobSeekerGraphsAnswer['paymentKinds'][number]['kind'], string> = {
  first_part: 'First payment',
  full: 'Full fee',
  balance: 'Balance',
  again: 'Paid again',
};

const STAGES = [
  { name: 'Registered, not paid', tone: 'light', meaning: 'Registered, and the first payment has not been received.' },
  { name: 'Paid, not placed yet', tone: 'royal', meaning: 'Paid the first part, and not placed in a job yet.' },
  { name: 'Placed', tone: 'green', meaning: 'Has been placed in a job.' },
  { name: 'Ended', tone: 'grey', meaning: 'Switched off, closed or refunded.' },
] as const;

type Days = 14 | 30;

/** The strip's data: only fetched while the strip is open; one minute fresh. */
export function useJobSeekerGraphs(api: string, sections: boolean, section: RecordSection, days: Days, open: boolean) {
  return useQuery({
    queryKey: ['graphs', 'job-seekers', api, section, days],
    queryFn: () => client.get<JobSeekerGraphsAnswer>(`${api}/graphs/job-seekers`, { query: { days, ...sectionQuery(sections, section) } }),
    enabled: open,
    staleTime: 60_000,
  });
}

const parts = (x: { notPaid: number; paid: number; placed: number; ended: number }) => [x.notPaid, x.paid, x.placed, x.ended];

export function JobSeekerGraphs(props: { api: string; ceo: boolean; sections: boolean; section: RecordSection; onPickTrade: (trade: string) => void }) {
  const { api, ceo, sections, section, onPickTrade } = props;
  const { link } = useRecordsPortal();
  const { days, setDays, open, setOpen } = useGraphStripState('job-seekers');
  const [mode, setMode] = useState<'number' | 'rupees'>('number');
  const query = useJobSeekerGraphs(api, sections, section, days, open);
  const data = query.data;
  const loading = query.isPending;

  // Rupees: only for the CEO, only when the server says it sent them, and only the field that is really there.
  const money = ceo && data?.showsMoney === true;
  const rupees = (paise: number | undefined): string | null => (money && paise !== undefined ? formatINRCompact(paise) : null);
  const total = rupees(data?.inRange.receivedPaise);
  const showSwitch = money && data !== undefined && data.daily.every((d) => d.receivedPaise !== undefined);
  const rupeeMode = showSwitch && mode === 'rupees';

  let summary: ReactNode;
  if (data) {
    summary = (
      <>
        Last {days} days: <b>{data.inRange.registered}</b> registered · <b>{data.inRange.paidPeople}</b> paid · <b>{data.inRange.joined}</b> joined a job
        {total && (
          <>
            {' '}
            · <b>{total}</b> received (before refunds)
          </>
        )}
      </>
    );
  } else if (!open) {
    summary = 'The graphs are hidden. Show them to see the last few days.';
  } else if (loading) {
    summary = `Last ${days} days: loading…`;
  } else {
    summary = `Last ${days} days: not available right now.`;
  }

  const reports = ceo ? link('C-Reports') : null;
  const note = (
    <>
      All job seekers you can see. The filters below do not change these graphs. “Paid” means the first payment has been received.
      {money && ' Rupees are what came in, before refunds.'}
      {reports && (
        <>
          {' '}
          <Link to={reports}>Full registrations report →</Link>
        </>
      )}
    </>
  );

  const tradeRows = (() => {
    if (!data) return [];
    // Every trade by name; an older server that sends only the top 8 still gets its "Other trades" row.
    const rows: { name: string; parts: number[]; right?: string; onClick?: () => void }[] = (data.allTrades ?? data.byTrade).map((t) => ({
      name: t.trade,
      parts: parts(t),
      // A listed trade is a button: it sets the list's Trade filter. Anything else (not on the trade list) is plain.
      ...(t.listed ? { onClick: () => onPickTrade(t.trade) } : {}),
    }));
    if (!data.allTrades && data.otherTrades && data.otherTrades.people > 0) rows.push({ name: 'Other trades', parts: parts(data.otherTrades) });
    if (data.noTradeBar && data.noTradeBar.people > 0) rows.push({ name: 'No trade set', parts: parts(data.noTradeBar) });
    return rows;
  })();

  return (
    <GraphStrip
      storageKey="job-seekers"
      summary={summary}
      days={days}
      onDays={setDays}
      open={open}
      onOpen={setOpen}
      loading={loading}
      error={query.error}
      onRetry={() => void query.refetch()}
      note={note}
      asOf={data?.generatedAt}
    >
      <GraphPanel title="New job seekers per day">
        <DayBars
          days={data?.daily.map((d) => d.day) ?? []}
          series={[
            { name: 'Registered', values: data?.daily.map((d) => d.registered) ?? [], tone: 'light', meaning: 'Job seekers whose record was saved that day.' },
            { name: 'Paid that day', values: data?.daily.map((d) => d.paidPeople) ?? [], tone: 'royal', meaning: 'People whose first payment was received that day.' },
          ]}
          label="New job seekers per day"
          empty={`Nobody registered in the last ${days} days.`}
        />
      </GraphPanel>

      <GraphPanel title="Job seekers by trade" aside="right now">
        <ScrollBars
          rows={tradeRows}
          parts={STAGES}
          label="Job seekers by trade"
          empty="No job seekers yet."
          noun="trades"
          totalName="People"
          totalMeaning="Job seekers who have this trade. A person with two trades is counted in each."
        />
        {data && (
          <p className="gp-aside" style={{ margin: '6px 0 0' }}>
            A person with two trades is counted in each trade. Total people: {data.totals.people}.
          </p>
        )}
      </GraphPanel>

      <GraphPanel title="Payments from job seekers" aside={`last ${days} days`}>
        {showSwitch && (
          <div className="gs-seg" role="group" aria-label="Show payments as" style={{ marginBottom: 6 }}>
            <button type="button" className={mode === 'number' ? 'seg on' : 'seg'} aria-pressed={mode === 'number'} onClick={() => setMode('number')}>
              Number
            </button>
            <button type="button" className={mode === 'rupees' ? 'seg on' : 'seg'} aria-pressed={mode === 'rupees'} onClick={() => setMode('rupees')}>
              ₹
            </button>
          </div>
        )}
        <DayBars
          days={data?.daily.map((d) => d.day) ?? []}
          series={[
            rupeeMode
              ? { name: 'Received (before refunds)', values: data?.daily.map((d) => d.receivedPaise ?? 0) ?? [], tone: 'orange', meaning: 'Money received from job seekers that day, by the day it reached the bank, before refunds.' }
              : { name: 'Payments', values: data?.daily.map((d) => d.paymentsCount) ?? [], tone: 'orange', meaning: 'Payments received from job seekers that day, by the day the money reached the bank.' },
          ]}
          format={rupeeMode ? formatINRCompact : undefined}
          height={90}
          label="Payments from job seekers per day"
          empty={`No payments in the last ${days} days.`}
        />
        {data && data.inRange.paymentsCount > 0 && (
          <ul style={{ listStyle: 'none', margin: '6px 0 0', padding: 0, display: 'grid', gap: 2, fontSize: 13 }} aria-label="Payments by kind">
            {data.paymentKinds.map((k) => {
              const r = rupees(k.receivedPaise);
              return (
                <li key={k.kind}>
                  {KIND_LABEL[k.kind]} · <b>{k.paymentsCount}</b>
                  {r ? ` · ${r}` : ''}
                </li>
              );
            })}
          </ul>
        )}
      </GraphPanel>
    </GraphStrip>
  );
}
