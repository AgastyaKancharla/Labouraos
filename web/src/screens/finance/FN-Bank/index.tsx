import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateIST, formatDayMonthIST, formatTimeIST, istDateKey, istStartOfDay } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { customPeriod, periodFor, periodRangeLabel, periodToUtcRange, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { FilterPanel, SearchField, SelectFilter, useDebounced } from '../../ceo/_kit/kit';
import { FormAction, maxChars, Note } from '../_kit/kit';
import { AddFromStatement, UploadStatement, SetAside } from '../_kit/statement';
import { CorrectCredit, VoidCredit } from '../_kit/creditFix';
import { ProbablyCountedLink, type ProbablyCounted } from '../_kit/probablyCounted';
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
  /** 28 Dec 2026: an unknown line that is probably money already counted (paid outside the app). */
  probablyCounted?: ProbablyCounted;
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
  summary: {
    booksBalancePaise: number;
    lastClosedDay: string | null;
    lastBankClosingPaise: number | null;
    linesToSort: number;
    openingBalance?: OpeningBalance | null;
    /** NB-02: the one day that can be closed next (oldest open day overall). */
    nextDayToClose?: string | null;
    /** P2-01: where the books start (opening balance day, else the first money in the books). */
    booksStartDay?: string | null;
    /** NB-05: a period over 62 days shows the newest 62, from this day. */
    cutBeforeDay?: string | null;
  };
}

/** One statement upload (GET /finance/bank/statements): the days it covers, its own balances, the balance check and what the matching did. */
interface StatementUpload {
  id: string;
  at: string;
  by: string | null;
  fileKind: string;
  fromDay: string | null;
  toDay: string | null;
  openingPaise: number | null;
  closingPaise: number | null;
  balanceStatus: 'ok' | 'differs' | 'not_checked';
  balanceDifferencePaise: number | null;
  lineCount: number;
  newCredits: number;
  newDebits: number;
  alreadyInBooks: number;
  linkedByThemselves: number;
  stillWaiting: number;
}
interface StatementUploads {
  uploads: StatementUpload[];
  missingDays: string[];
  missingDaysWords: string | null;
}

/**
 * 28 Dec 2026 (B08): the bank statements uploaded so far, newest first, and the days no statement covers yet. A statement that did
 * not add up (opening + money in - money out is not its closing balance) is shown in red.
 */
function StatementUploadsCard() {
  const query = useQuery({ queryKey: ['finance', 'bank', 'statements'], queryFn: () => api.get<StatementUploads>('/finance/bank/statements') });
  const data = query.data;
  if (!data || data.uploads.length === 0) return null;
  const columns: Column<StatementUpload>[] = [
    { key: 'at', header: 'Uploaded', cell: (u) => `${formatDayMonthIST(u.at)} ${formatTimeIST(u.at)}${u.by ? ` · ${u.by}` : ''}`, csv: (u) => u.at },
    { key: 'covers', header: 'Covers', cell: (u) => (u.fromDay && u.toDay ? `${dayLabel(u.fromDay)} to ${dayLabel(u.toDay)}` : '—'), csv: (u) => `${u.fromDay ?? ''} ${u.toDay ?? ''}` },
    { key: 'opening', header: 'Opening', cell: (u) => (u.openingPaise === null ? '—' : formatINR(u.openingPaise)), csv: (u) => (u.openingPaise === null ? '' : u.openingPaise / 100), hideOnPhone: true },
    { key: 'closing', header: 'Closing', cell: (u) => (u.closingPaise === null ? '—' : formatINR(u.closingPaise)), csv: (u) => (u.closingPaise === null ? '' : u.closingPaise / 100) },
    {
      key: 'check',
      header: 'Adds up?',
      cell: (u) =>
        u.balanceStatus === 'ok' ? (
          <StatusPill tone="good">Adds up</StatusPill>
        ) : u.balanceStatus === 'differs' ? (
          <StatusPill tone="crit">Does not add up{u.balanceDifferencePaise ? ` · ${formatINR(Math.abs(u.balanceDifferencePaise))} apart` : ''}</StatusPill>
        ) : (
          <StatusPill tone="muted">Not checked</StatusPill>
        ),
      csv: (u) => u.balanceStatus,
    },
    { key: 'lines', header: 'Lines', cell: (u) => `${u.lineCount} · ${u.newCredits} new · ${u.linkedByThemselves} linked by themselves · ${u.stillWaiting} still waiting`, csv: (u) => u.lineCount, hideOnPhone: true },
  ];
  return (
    <>
      {data.missingDaysWords && (
        <div className="rule" role="alert" style={{ borderLeftColor: 'var(--amber, #b7791f)', fontSize: 12.5 }} data-testid="bank-missing-days">
          <strong>{data.missingDaysWords}.</strong> No uploaded statement covers {data.missingDays.length === 1 ? 'that day' : 'those days'}, so money may be missing from our books. Download the statement for {data.missingDays.length === 1 ? 'it' : 'them'} and upload it.
        </div>
      )}
      <Card title="Bank statements uploaded" flush>
        <DataTable columns={columns} rows={data.uploads.slice(0, 8)} rowKey={(u) => u.id} caption="Bank statements uploaded" pageSize={8} emptyTitle="No statement uploaded yet." />
      </Card>
    </>
  );
}

function statusOf(l: Line): { tone: 'good' | 'warn' | 'crit' | 'muted'; text: string } {
  if (l.status === 'unknown') return { tone: 'crit', text: 'Unknown · find it' };
  if (l.status === 'matched_tds') return { tone: 'warn', text: 'Matched · TDS recorded' };
  if (l.status === 'returned') return { tone: 'muted', text: 'Returned to payer' };
  if (l.status === 'ignored') return { tone: 'muted', text: 'Set aside' };
  if (l.status === 'duplicate') return { tone: 'warn', text: 'Paid twice · refund owed' };
  return { tone: 'good', text: l.reference && l.direction === 'debit' ? `Matched · ${l.source === 'expense' ? 'ref' : 'UTR'} ${l.reference}` : 'Matched' };
}

function dayLabel(day: string): string {
  return formatDayMonthIST(istStartOfDay(day));
}

/**
 * NB-02 (5 Dec 2026): bank days are closed strictly oldest first — the server refuses any other day.
 * Only the next day to close gets the button. NB-04: the statement's closing balance starts empty:
 * Finance types it from the statement (it is never pre-filled with our books' figure).
 */
function CloseDay({ d }: { d: Day }) {
  return (
    <FormAction
      label={`Close ${dayLabel(d.day)}`}
      variant="primary"
      size="compact"
      title={`Close ${formatDateIST(istStartOfDay(d.day))}`}
      description={
        <>
          Type the closing balance printed on the bank statement for this day. Our books say <strong>{formatINR(d.booksClosingPaise)}</strong> (opening {formatINR(d.openingPaise)} + in {formatINR(d.inPaise)} − out {formatINR(d.outPaise)}). If they differ, add the missing line first (for example bank charges as an expense) or write why.
        </>
      }
      fields={[
        { name: 'bankClosingPaise', kind: 'money', label: 'Closing balance on the bank statement', required: true, initial: null, hint: 'From the statement, not from our books' },
        { name: 'note', kind: 'text', label: 'Why they differ (only if they do)' },
      ]}
      confirmLabel="Close the day"
      run={(v) => api.post('/finance/bank/close-day', { day: d.day, bankClosingPaise: v.bankClosingPaise, note: v.note || undefined })}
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
      fields={[{ name: 'reason', kind: 'text', label: 'Why it is reopened', required: true, check: maxChars(300), placeholder: 'e.g. bank charge of ₹59 missed' }]}
      confirmLabel="Reopen the day"
      run={(v) => api.post('/finance/bank/reopen-day', { day: d.day, reason: String(v.reason).trim() })}
      success={`${dayLabel(d.day)} reopened · close it again when it matches`}
    />
  );
}

/** M-5 (5 Dec 2026): the balance on the statement at the start of one day, typed once so the books do not start at ₹0. */
function OpeningBalanceCard({ ob, today, startDay }: { ob: OpeningBalance | null | undefined; today: string; startDay?: string | null }) {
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
          { name: 'day', kind: 'date', label: 'Books start on', required: true, initial: startDay ?? today, max: today, hint: startDay ? 'The first day with money in our books (change it if the account was used earlier)' : undefined },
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
            {l.status === 'unknown' && l.probablyCounted && <ProbablyCountedLink creditId={l.id.replace(/^bc-/, '')} amountPaise={l.amountPaise} p={l.probablyCounted} />}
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
  // NB-02: the server's next day to close (oldest open day overall); older servers: the oldest open day shown.
  const nextDay = d?.summary.nextDayToClose ?? null;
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
          <StatusPill tone="muted">{d?.summary.openingBalance ? 'Before the opening balance' : 'Before the books start'}</StatusPill>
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
        ) : nextDay && r.day !== nextDay ? (
          <span className="fin-sub">Close {dayLabel(nextDay)} first</span>
        ) : (
          <CloseDay d={r} />
        ),
      csv: (r) => (r.beforeOpening ? 'before the opening balance' : r.closed?.stale ? 'changed after closing' : r.closed ? 'closed' : r.unmatched ? 'lines to sort out' : 'open'),
    },
  ];
  const nextToClose = nextDay
    ? (d?.days ?? []).find((x) => x.day === nextDay && !x.closed)
    : [...(d?.days ?? [])].reverse().find((x) => !x.closed && !x.beforeOpening && x.unmatched === 0 && (!d?.summary.lastClosedDay || x.day > d.summary.lastClosedDay));
  const nextOutOfView = Boolean(nextDay && !(d?.days ?? []).some((x) => x.day === nextDay));
  return (
    <div className="lb-page">
      <TopBar
        back={{ to: to('FN-Home'), label: 'Money today' }}
        title="Bank"
        subtitle={`The bank statement matched line by line to Laboura's own books. Showing ${periodRangeLabel(period)}.`}
        period={period}
        onPeriodChange={setPeriod}
        showSearch={false}
        actions={<><AddFromStatement /><UploadStatement /></>}
      />
      <StatGrid>
        <StatTile label={d?.summary.lastClosedDay ? `Bank balance at close of ${dayLabel(d.summary.lastClosedDay)}` : 'Bank balance (no day closed yet)'} value={d?.summary.lastBankClosingPaise != null ? formatINR(d.summary.lastBankClosingPaise) : '—'} tone="royal" loading={loading} />
        <StatTile label="Balance in our books" value={d ? formatINR(d.summary.booksBalancePaise) : '—'} tone="good" loading={loading} />
        <StatTile label="Lines to sort out" value={d?.summary.linesToSort ?? '—'} tone="red" loading={loading} to={`${to('FN-MoneyIn')}?status=needs`} />
        <StatTile label="Last day fully matched" value={d?.summary.lastClosedDay ? dayLabel(d.summary.lastClosedDay) : '—'} tone="gold" loading={loading} />
      </StatGrid>
      {d && <OpeningBalanceCard ob={d.summary.openingBalance} today={istDateKey(now)} startDay={d.summary.booksStartDay} />}
      <StatementUploadsCard />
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
      {d?.summary.cutBeforeDay && (
        <div className="rule" style={{ borderLeftColor: 'var(--line-strong)', fontSize: 12.5 }}>
          This period is longer than 62 days: showing the newest 62, from {formatDateIST(istStartOfDay(d.summary.cutBeforeDay))}. Pick a shorter period to see earlier days.
        </div>
      )}
      <Card title="Days" flush>
        <DataTable columns={dayColumns} rows={d?.days} rowKey={(r) => r.day} caption="Bank days" loading={loading} pageSize={31} download="bank-days" emptyTitle="No days in this period." />
      </Card>
      <Note>
        Until the bank sends its statement automatically, every line here is what Laboura recorded (credits added from the statement with “Add from statement”, payouts and refunds with their UTR, bills paid, money returned) · every line must match before the day is closed · type the statement's closing balance to close a day; a gap (such as bank charges) is added as an expense or explained
      </Note>
      <div className="fin-foot">
        <><AddFromStatement variant="secondary" /><UploadStatement /></>
        <ButtonLink to={`${to('FN-Expenses')}?prefill=bank-charges`}>Add bank charges as an expense</ButtonLink>
        {nextToClose && nextToClose.unmatched === 0 && <CloseDay d={nextToClose} />}
        {nextOutOfView && nextDay && (
          <Button onClick={() => setPeriod(customPeriod(nextDay, nextDay))}>Next day to close: {dayLabel(nextDay)} — show it</Button>
        )}
      </div>
    </div>
  );
}
