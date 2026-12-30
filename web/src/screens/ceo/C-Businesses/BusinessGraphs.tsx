import { useState, type CSSProperties } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { DayBars } from '../../../components/charts/DayBars';
import { GraphPanel, GraphStrip, useGraphStripState } from '../../../components/charts/GraphStrip';
import { ScrollBars } from '../../../components/charts/ScrollBars';
import { api as http } from '../../../lib/api/client';
import { formatINR, formatINRCompact } from '../../../lib/format/money';
import { useRecordsPortal } from '../_kit/records';
import { sectionQuery, type RecordSection } from '../_kit/assign';

/**
 * Graph strip on top of the Businesses list (owner, 23 Dec 2026): how many businesses were added and signed each
 * day, the vacancies they bring, and the payments they make. Answer: GET {api}/graphs/businesses (the shape of
 * plan section 4.4). Rupees only for the CEO, as received (before refunds); a Manager or Team Lead gets counts.
 */
type PaymentKind = 'first_hire' | 'placement' | 'guarantee' | 'other';

interface TradeRow {
  vacancies: number;
  openings: number;
  openOpenings: number;
  waitingOpenings: number;
}

export interface BusinessGraphsAnswer {
  generatedAt: string;
  days: 14 | 30;
  range: { fromDay: string; toDay: string };
  showsMoney: boolean;
  inRange: { added: number; signed: number; vacancies: number; openings: number; paymentsCount: number; businessesPaid: number; receivedPaise?: number };
  daily: Array<{ day: string; added: number; signed: number; vacancies: number; openings: number; paymentsCount: number; receivedPaise?: number }>;
  vacanciesByTrade: Array<TradeRow & { trade: string }>;
  otherTrades: (TradeRow & { trades: number }) | null;
  /** Every trade that has a live vacancy, by name, biggest first (27 Dec 2026). A server that does not send it still gets the top 8 and "Other trades". */
  allVacanciesByTrade?: Array<TradeRow & { trade: string }>;
  paymentKinds: Array<{ kind: PaymentKind; paymentsCount: number; receivedPaise?: number }>;
}

const KIND_LABEL: Record<PaymentKind, string> = {
  first_hire: 'First-hire fee',
  placement: 'Placement fee',
  guarantee: 'Guarantee added',
  other: 'Other',
};

const SUB: CSSProperties = { margin: '6px 0 2px', fontSize: 11.5, color: 'var(--text-soft)' };
const KINDS: CSSProperties = { margin: '8px 0 0', padding: 0, listStyle: 'none', fontSize: 12.5, color: 'var(--text)', display: 'grid', gap: 2 };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** "People needed" is the dictionary word for a vacancy's headcount (27 Dec 2026); one person reads "1 person needed". */
const needed = (n: number) => (n === 1 ? '1 person needed' : `${n} people needed`);

export default function BusinessGraphs(props: { api: string; ceo: boolean; sections: boolean; section: RecordSection }) {
  const { api, ceo, sections, section } = props;
  const { link } = useRecordsPortal();
  const { days, setDays, open, setOpen } = useGraphStripState('businesses');
  const [unit, setUnit] = useState<'number' | 'rupees'>('number');

  const query = useQuery({
    queryKey: ['graphs', 'businesses', api, section, days],
    queryFn: () => http.get<BusinessGraphsAnswer>(`${api}/graphs/businesses`, { query: { days, ...sectionQuery(sections, section) } }),
    enabled: open,
    staleTime: 60_000,
  });
  const d = query.data;

  // Rupees are shown only to the CEO, only when the answer itself carries them.
  const money = ceo && d?.showsMoney === true;
  const receivedTotal = money ? d?.inRange.receivedPaise : undefined;
  const showRupees = money && unit === 'rupees' && d !== undefined && d.daily.every((x) => x.receivedPaise !== undefined);

  const summary = d ? (
    <>
      Last {d.days} days: <b>{d.inRange.added}</b> {d.inRange.added === 1 ? 'business' : 'businesses'} added · <b>{d.inRange.signed}</b> signed · <b>{d.inRange.openings}</b> {d.inRange.openings === 1 ? 'person' : 'people'} needed on new vacancies · <b>{d.inRange.paymentsCount}</b> {d.inRange.paymentsCount === 1 ? 'payment' : 'payments'}
      {receivedTotal !== undefined && (
        <>
          {' '}
          · <b>{formatINR(receivedTotal)}</b> received (before refunds)
        </>
      )}
    </>
  ) : query.isPending && open ? (
    'Loading the numbers…'
  ) : (
    `Last ${days} days. Show the graphs to see the numbers.`
  );

  const payments = link('C-Payments');
  const note = (
    <>
      All businesses you can see. The filters below do not change these graphs. “Signed” is the first time a business signed the agreement, and a business that
      was added and signed the same day counts in both.
      {money && ' Rupees are what was received, before refunds, with GST where there is any. Payments > Money in shows money earned (without GST, after refunds), so its figures differ.'}
      {ceo && payments && (
        <>
          {' '}
          <Link to={payments}>Payments →</Link>
        </>
      )}
    </>
  );

  // Every trade by name; an older server that sends only the top 8 still gets its "Other trades" row.
  const other = d?.allVacanciesByTrade ? null : (d?.otherTrades ?? null);
  const tradeRows = d
    ? [
        ...(d.allVacanciesByTrade ?? d.vacanciesByTrade).map((t) => ({ name: t.trade, ...t })),
        ...(other ? [{ name: 'Other trades', ...other }] : []),
      ].map((t) => ({
        name: t.name,
        parts: [t.openOpenings, t.waitingOpenings],
        right: `${plural(t.vacancies, 'vacancy', 'vacancies')} · ${needed(t.openings)}`,
        lines: [{ name: 'Vacancies', value: String(t.vacancies), meaning: 'One vacancy is one job at one business.' }],
      }))
    : [];

  return (
    <GraphStrip
      storageKey="businesses"
      summary={summary}
      days={days}
      onDays={setDays}
      open={open}
      onOpen={setOpen}
      loading={query.isPending}
      error={query.error}
      onRetry={() => void query.refetch()}
      note={note}
      asOf={d?.generatedAt}
    >
      <GraphPanel title="New businesses per day">
        {d && (
          <DayBars
            days={d.daily.map((x) => x.day)}
            series={[
              { name: 'Added', values: d.daily.map((x) => x.added), tone: 'light', meaning: 'Businesses saved that day.' },
              { name: 'Signed the agreement', values: d.daily.map((x) => x.signed), tone: 'royal', meaning: 'Businesses that signed the agreement for the first time that day.' },
            ]}
            label="New businesses per day"
            empty={`No business was added in the last ${d.days} days.`}
          />
        )}
      </GraphPanel>

      <GraphPanel title="Vacancies" aside="people needed">
        {d && (
          <>
            <p style={SUB}>Added per day</p>
            <DayBars
              days={d.daily.map((x) => x.day)}
              series={[{ name: 'People needed (new vacancies)', values: d.daily.map((x) => x.openings), tone: 'cyan', meaning: 'People needed on the vacancies added that day. Replacements and cancelled vacancies are left out.' }]}
              height={90}
              label="People needed on new vacancies per day"
              empty={`No vacancies were added in the last ${d.days} days.`}
            />
            <p style={SUB}>
              Last {d.days} days: {plural(d.inRange.vacancies, 'vacancy', 'vacancies')} · {needed(d.inRange.openings)}.
            </p>
            <p style={SUB}>By trade, right now</p>
            <ScrollBars
              rows={tradeRows}
              parts={[
                { name: 'Open', tone: 'royal', meaning: 'People needed on vacancies the owner has confirmed.' },
                { name: 'Waiting for the owner or a check', tone: 'grey', meaning: 'People needed on vacancies not confirmed yet.' },
              ]}
              label="Vacancies by trade"
              empty="No vacancies yet."
              noun="trades"
              totalName="People needed"
              totalMeaning="People needed on the vacancies in this trade right now."
              maxHeight={200}
            />
          </>
        )}
      </GraphPanel>

      <GraphPanel title="Payments from businesses" aside={`last ${d?.days ?? days} days`}>
        {d && (
          <>
            {money && (
              <div className="gs-seg" role="group" aria-label="Show payments as">
                <button type="button" className={unit === 'number' ? 'seg on' : 'seg'} aria-pressed={unit === 'number'} onClick={() => setUnit('number')}>
                  Number
                </button>
                <button type="button" className={unit === 'rupees' ? 'seg on' : 'seg'} aria-pressed={unit === 'rupees'} onClick={() => setUnit('rupees')}>
                  ₹
                </button>
              </div>
            )}
            {showRupees ? (
              <DayBars
                days={d.daily.map((x) => x.day)}
                series={[{ name: 'Received before refunds', values: d.daily.map((x) => x.receivedPaise ?? 0), tone: 'orange', meaning: 'Money received from businesses that day, before refunds.' }]}
                format={formatINRCompact}
                height={90}
                label="Rupees received per day, before refunds"
                empty={`No payments in the last ${d.days} days.`}
              />
            ) : (
              <DayBars
                days={d.daily.map((x) => x.day)}
                series={[{ name: 'Payments', values: d.daily.map((x) => x.paymentsCount), tone: 'orange', meaning: 'Payments received from businesses that day, by the day the money reached the bank.' }]}
                height={90}
                label="Payments per day"
                empty={`No payments in the last ${d.days} days.`}
              />
            )}
            {d.inRange.paymentsCount > 0 && (
              <>
                <ul style={KINDS}>
                  {d.paymentKinds.map((k) => (
                    <li key={k.kind}>
                      {KIND_LABEL[k.kind]} · {k.paymentsCount}
                      {money && k.receivedPaise !== undefined && <> · {formatINR(k.receivedPaise)}</>}
                    </li>
                  ))}
                </ul>
                <p style={{ ...SUB, fontWeight: 600, color: 'var(--text)' }}>Businesses that paid: {d.inRange.businessesPaid}</p>
              </>
            )}
          </>
        )}
      </GraphPanel>
    </GraphStrip>
  );
}
