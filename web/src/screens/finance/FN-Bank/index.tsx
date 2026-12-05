import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateIST, formatDayMonthIST, formatTimeIST, istDateKey, istStartOfDay } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { periodFor, periodRangeLabel, periodToUtcRange, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { FilterPanel, SearchField, SelectFilter, useDebounced } from '../../ceo/_kit/kit';
import { FormAction, Note } from '../_kit/kit';
import { AddFromStatement, SetAside } from '../_kit/statement';
import { CorrectCredit, VoidCredit } from '../_kit/creditFix';
import '../_kit/fin.css';

/**
 * Bank — design FN-Bank.dc.html (guide: our own books, bank matching). The
 * bank account line by line against Laboura's books, and each day closed with
 * the statement's closing balance once every line matches. Until the bank
 * sends its statement automatically, each credit is typed in from the
 * statement ("Add from statement").
 */
interface Line {
  id: string;
  at: string;
  direction: 'credit' | 'debit';
  amountPaise: number;
  what: string;
  status: string;
  reference: string | null;
  source: string;
}
interface Day {
  day: string;
  openingPaise: number;
  inPaise: number;
  outPaise: number;
  booksClosingPaise: number;
  bankClosingPaise: number | null;
  differencePaise: number | null;
  unmatched: number;
  /** 5 Dec 2026: a day before the opening balance (the books start after it; never closed). */
  beforeOpening?: boolean;
  closed: { bankClosingPaise: number; differencePaise: number; note: string | null; closedBy: string | null; closedAt: string; stale?: boolean; differenceNowPaise?: number } | null;
}
interface OpeningBalance {
  day: string;
  amountPaise: number;
  note: string | null;
  setAt: string;
}
interface Response {
  lines: Line[];
  days: Day[];
  summary: { booksBalancePaise: number; lastClosedDay: string | null; lastBankClosingPaise: number | null; linesToSort: number; openingBalance?: OpeningBalance | null };
}

function statusOf(l: Line): { tone: 'good' | 'warn' | 'crit' | 'muted'; text: string } {
  if (l.status === 'unknown') return { tone: 'crit', text: 'Unknown · find it' };
  if (l.status === 'matched_tds') return { tone: 'warn', text: 'Matched · TDS recorded' };
  if (l.status === 'returned') return { tone: 'muted', text: 'Returned to payer' };
  if (l.status === 'ignored') return { tone: 'muted', text: 'Set aside' };
  return { tone: 'good', text: l.reference && l.direction === 'debit' ? `Matched · ${l.source === 'expense' ? 'ref' : 'UTR'} ${l.reference}` : 'Matched' };
}

function dayLabel(day: string): string {
  return formatDayMonthIST(istStartOfDay(day));
}

/**
 * S16 (5 Dec 2026): days are closed oldest first. Closing a newer day while earlier days are still
 * open locks them until this day is reopened, so the form lists them and asks; the server refuses
 * without the confirmation too (409 earlier_days_open, with every open day).
 */
function CloseDay({ d, earlierOpen }: { d: Day; earlierOpen: string[] }) {
  return (
    <FormAction
      label={`Close ${dayLabel(d.day)}`}
      variant="primary"
      size="compact"
      title={`Close ${formatDateIST(istStartOfDay(d.day))}`}
      description={
        <>
          Our books say the day ended at <strong>{formatINR(d.booksClosingPaise)}</strong> (opening {formatINR(d.openingPaise)} + in {formatINR(d.inPaise)} − out {formatINR(d.outPaise)}). Type the closing balance from the bank statement. If they differ, add the missing line first (for example bank charges as an expense) or write why.
          {earlierOpen.length > 0 && (
            <p className="fin-less" style={{ marginBottom: 0 }}>
              Earlier days are not closed yet: {earlierOpen.map(dayLabel).join(', ')}. Close them first, oldest first. If you close {dayLabel(d.day)} now, they can only be closed after {dayLabel(d.day)} is reopened.
            </p>
          )}
        </>
      }
      fields={[
        { name: 'bankClosingPaise', kind: 'money', label: 'Closing balance on the bank statement', required: true, initial: d.booksClosingPaise },
        { name: 'note', kind: 'text', label: 'Why they differ (only if they do)' },
        {
          name: 'earlier',
          kind: 'select',
          label: 'If earlier days are still open',
          options: [
            { value: '', label: 'Stop and tell me which' },
            { value: 'close', label: 'Close this day anyway (the earlier days stay open)' },
          ],
        },
      ]}
      confirmLabel="Close the day"
      run={(v) => api.post('/finance/bank/close-day', { day: d.day, bankClosingPaise: v.bankClosingPaise, note: v.note || undefined, confirmEarlierOpen: v.earlier === 'close' ? true : undefined })}
      success={`${dayLabel(d.day)} closed`}
      disabled={d.unmatched > 0}
    />
  );
}

/** M-6 (5 Dec 2026): reopen a closed day (newest first), with a reason; closing it again clears "Changed after closing". */
function ReopenDay({ d }: { d: Day }) {
  return (
    <FormAction
      label="Reopen"
      size="compact"
      title={`Reopen ${formatDateIST(istStartOfDay(d.day))}`}
      description="The day goes back to open so a late line can be added or corrected; then close it again with the statement's balance. Days are reopened newest first. It is logged with your name and reason."
      fields={[{ name: 'reason', kind: 'text', label: 'Why it is reopened', required: true, placeholder: 'e.g. bank charge of ₹59 missed' }]}
      confirmLabel="Reopen the day"
      run={(v) => api.post('/finance/bank/reopen-day', { day: d.day, reason: String(v.reason).trim() })}
      success={`${dayLabel(d.day)} reopened · close it again when it matches`}
    />
  );
}

/** M-5 (5 Dec 2026): the balance on the statement at the start of one day, typed once so the books do not start at ₹0. */
function OpeningBalanceCard({ ob, today }: { ob: OpeningBalance | null | undefined; today: string }) {
  if (ob) {
    return (
      <div className="rule" style={{ borderLeftColor: 'var(--line-strong)', fontSize: 12.5 }}>
        Our books start on <strong>{formatDateIST(istStartOfDay(ob.day))}</strong> with the statement&apos;s opening balance of <strong>{formatINR(ob.amountPaise)}</strong>
        {ob.note ? ` · ${ob.note}` : ''}. Only the CEO can change it.
      </div>
    );
  }
  return (
    <Card icon="bank" tone="orange" title="Opening balance not set yet">
      <p style={{ marginTop: 0 }}>The company account already holds money. Type the balance the bank statement shows at the start of the first day you use Laboura, so our books do not start at ₹0. It is set once; after that only the CEO can change it.</p>
      <FormAction
        label="Set the opening balance"
        variant="primary"
        title="Set the opening balance"
        description="Copy the opening balance from the statement for that day (the closing balance of the day before). It is logged with your name."
        fields={[
          { name: 'day', kind: 'date', label: 'Books start on', required: true, initial: today, max: today },
          { name: 'amountPaise', kind: 'money', label: 'Balance at the start of that day', required: true },
          { name: 'note', kind: 'text', label: 'Note (optional)', placeholder: 'e.g. from the 30 Nov statement' },
        ]}
        confirmLabel="Save the opening balance"
        run={(v) => api.put('/finance/bank/opening-balance', { day: v.day, amountPaise: v.amountPaise, note: String(v.note ?? '').trim() || undefined })}
        success="Opening balance saved"
      />
    </Card>
  );
}

export default function Bank() {
  const to = useScreenPath();
  const now = useNow(60_000);
  const [period, setPeriod] = useState<Period>(() => periodFor('week', now));
  const [type, setType] = useState('');
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search).trim().toLowerCase();
  const query = useQuery({
    queryKey: ['finance', 'bank', period],
    queryFn: () => api.get<Response>('/finance/bank', { query: periodToUtcRange(period) }),
    placeholderData: keepPreviousData,
  });
  const d = query.data;
  const loading = query.isPending;
  const lines = useMemo(
    () =>
      (d?.lines ?? []).filter((l) => {
        if (type && l.direction !== type) return false;
        if (status === 'matched' && !l.status.startsWith('matched')) return false;
        if (status === 'unknown' && l.status !== 'unknown') return false;
        if (q && !`${l.what} ${l.reference ?? ''} ${l.amountPaise / 100}`.toLowerCase().includes(q)) return false;
        return true;
      }),
    [d, type, status, q],
  );
  const lineColumns: Column<Line>[] = [
    { key: 'when', header: 'When', cell: (l) => `${formatDayMonthIST(l.at)} ${formatTimeIST(l.at)}`, csv: (l) => l.at, sortValue: (l) => l.at },
    { key: 'type', header: 'Type', cell: (l) => (l.direction === 'credit' ? 'Credit' : 'Debit'), csv: (l) => l.direction },
    { key: 'amount', header: 'Amount', cell: (l) => formatINR(l.amountPaise), csv: (l) => (l.direction === 'credit' ? 1 : -1) * (l.amountPaise / 100), sortValue: (l) => l.amountPaise },
    { key: 'what', header: 'What it is', cell: (l) => l.what, csv: (l) => l.what },
    {
      key: 'status',
      header: 'Status',
      cell: (l) => {
        const st = statusOf(l);
        return (
          <>
            <StatusPill tone={st.tone}>{st.text}</StatusPill>
            {l.status === 'unknown' && (
              <span className="fin-row-actions">
                <ButtonLink size="compact" to={`${to('FN-Match')}?credit=${encodeURIComponent(l.id.replace(/^bc-/, ''))}`}>
                  Match
                </ButtonLink>
                {l.direction === 'credit' && l.id.startsWith('bc-') && <SetAside id={l.id.replace(/^bc-/, '')} amountPaise={l.amountPaise} />}
                {l.direction === 'credit' && l.id.startsWith('bc-') && <CorrectCredit c={{ id: l.id.replace(/^bc-/, ''), amountPaise: l.amountPaise, at: l.at, utr: l.reference }} />}
                {l.direction === 'credit' && l.id.startsWith('bc-') && <VoidCredit c={{ id: l.id.replace(/^bc-/, ''), amountPaise: l.amountPaise, at: l.at, utr: l.reference }} />}
              </span>
            )}
          </>
        );
      },
      csv: (l) => statusOf(l).text,
    },
  ];
  // Only the newest closed day can be reopened (a later closed day carries its balance forward).
  const latestClosed = d?.summary.lastClosedDay ?? null;
  // Open days before a day in the period shown (the server checks every earlier day too).
  const earlierOpenOf = (day: string) => (d?.days ?? []).filter((x) => x.day < day && !x.closed && !x.beforeOpening && (!latestClosed || x.day > latestClosed)).map((x) => x.day).sort();
  const dayColumns: Column<Day>[] = [
    { key: 'day', header: 'Day', cell: (r) => dayLabel(r.day), csv: (r) => r.day },
    { key: 'opening', header: 'Opening', cell: (r) => formatINR(r.openingPaise), csv: (r) => r.openingPaise / 100, hideOnPhone: true },
    { key: 'in', header: 'In', cell: (r) => formatINR(r.inPaise), csv: (r) => r.inPaise / 100 },
    { key: 'out', header: 'Out', cell: (r) => formatINR(r.outPaise), csv: (r) => r.outPaise / 100 },
    { key: 'books', header: 'Closing (our books)', cell: (r) => formatINR(r.booksClosingPaise), csv: (r) => r.booksClosingPaise / 100 },
    {
      key: 'bank',
      header: 'Closing (bank)',
      cell: (r) =>
        r.closed ? (
          <>
            {formatINR(r.closed.bankClosingPaise)}
            {r.closed.differencePaise !== 0 && <span className="fin-sub fin-less">{formatINR(r.closed.differencePaise)} difference · {r.closed.note}</span>}
          </>
        ) : (
          '—'
        ),
      csv: (r) => (r.closed ? r.closed.bankClosingPaise / 100 : ''),
    },
    {
      key: 'state',
      header: 'Status',
      cell: (r) =>
        r.beforeOpening ? (
          <StatusPill tone="muted">Before the opening balance</StatusPill>
        ) : r.closed?.stale ? (
          <>
            <StatusPill tone="warn">Changed after closing</StatusPill>
            <span className="fin-sub fin-less">A line was added after the day was closed · difference now {formatINR(r.closed.differenceNowPaise ?? 0)} · reopen it and close it again</span>
            {r.day === latestClosed && <ReopenDay d={r} />}
          </>
        ) : r.closed ? (
          <>
            <StatusPill tone="good">Closed{r.closed.closedBy ? ` by ${r.closed.closedBy}` : ''}</StatusPill>
            {r.day === latestClosed && <ReopenDay d={r} />}
          </>
        ) : r.unmatched > 0 ? (
          <StatusPill tone="crit">{r.unmatched} to sort out</StatusPill>
        ) : (
          <CloseDay d={r} earlierOpen={earlierOpenOf(r.day)} />
        ),
      csv: (r) => (r.beforeOpening ? 'before the opening balance' : r.closed?.stale ? 'changed after closing' : r.closed ? 'closed' : r.unmatched ? 'lines to sort out' : 'open'),
    },
  ];
  const nextToClose = [...(d?.days ?? [])].reverse().find((x) => !x.closed && !x.beforeOpening && x.unmatched === 0 && (!d?.summary.lastClosedDay || x.day > d.summary.lastClosedDay));
  return (
    <div className="lb-page">
      <TopBar
        back={{ to: to('FN-Home'), label: 'Money today' }}
        title="Bank"
        subtitle={`The bank statement matched line by line to Laboura's own books. Showing ${periodRangeLabel(period)}.`}
        period={period}
        onPeriodChange={setPeriod}
        showSearch={false}
        actions={<AddFromStatement />}
      />
      <StatGrid>
        <StatTile label={d?.summary.lastClosedDay ? `Bank balance at close of ${dayLabel(d.summary.lastClosedDay)}` : 'Bank balance (no day closed yet)'} value={d?.summary.lastBankClosingPaise != null ? formatINR(d.summary.lastBankClosingPaise) : '—'} tone="royal" loading={loading} />
        <StatTile label="Balance in our books" value={d ? formatINR(d.summary.booksBalancePaise) : '—'} tone="good" loading={loading} />
        <StatTile label="Lines to sort out" value={d?.summary.linesToSort ?? '—'} tone="red" loading={loading} to={`${to('FN-MoneyIn')}?status=needs`} />
        <StatTile label="Last day fully matched" value={d?.summary.lastClosedDay ? dayLabel(d.summary.lastClosedDay) : '—'} tone="gold" loading={loading} />
      </StatGrid>
      {d && <OpeningBalanceCard ob={d.summary.openingBalance} today={istDateKey(now)} />}
      <FilterPanel>
        <SelectFilter
          label="Type"
          value={type}
          onChange={setType}
          options={[
            { value: '', label: 'All' },
            { value: 'credit', label: 'Credit' },
            { value: 'debit', label: 'Debit' },
          ]}
        />
        <SelectFilter
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'All' },
            { value: 'matched', label: 'Matched' },
            { value: 'unknown', label: 'Unknown' },
          ]}
        />
        <SearchField value={search} onChange={setSearch} placeholder="Amount, UTR or name" />
      </FilterPanel>
      <Card flush>
        <DataTable columns={lineColumns} rows={lines} rowKey={(l) => l.id} caption="Bank lines" loading={loading} error={query.error} onRetry={() => void query.refetch()} pageSize={50} download="bank-lines" emptyTitle="No rows match these filters. Change a filter to see more." />
      </Card>
      <Card title="Days" flush>
        <DataTable columns={dayColumns} rows={d?.days} rowKey={(r) => r.day} caption="Bank days" loading={loading} pageSize={31} download="bank-days" emptyTitle="No days in this period." />
      </Card>
      <Note>
        Until the bank sends its statement automatically, every line here is what Laboura recorded (credits added from the statement with “Add from statement”, payouts and refunds with their UTR, bills paid, money returned) · every line must match before the day is closed · type the statement's closing balance to close a day; a gap (such as bank charges) is added as an expense or explained
      </Note>
      <div className="fin-foot">
        <AddFromStatement variant="secondary" />
        <ButtonLink to={`${to('FN-Expenses')}?prefill=bank-charges`}>Add bank charges as an expense</ButtonLink>
        {nextToClose && <CloseDay d={nextToClose} earlierOpen={earlierOpenOf(nextToClose.day)} />}
      </div>
    </div>
  );
}
