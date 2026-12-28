import { useMemo, useState } from 'react';
import { CopyLinkButton } from '../../call-agent/_lib/CopyLinkButton';
import { ProbablyCountedLink, type ProbablyCounted } from '../_kit/probablyCounted';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDayMonthIST, formatTimeIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { periodFor, periodRangeLabel, periodToUtcRange, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { FilterPanel, SearchField, SelectFilter, useDebounced } from '../../ceo/_kit/kit';
import { FormAction, Note } from '../_kit/kit';
import { ReturnMoney } from '../_kit/ReturnMoney';
import { MoneyFlagsCard, PAYMENT_FLAG_KINDS } from '../_kit/flags';
import { AddFromStatement, UploadStatement, SetAside } from '../_kit/statement';
import { WrongAmountActions } from '../_kit/wrongAmount';
import { CorrectCredit, VoidCredit } from '../_kit/creditFix';
import '../_kit/fin.css';

/**
 * Money in — design FN-MoneyIn.dc.html (guide: How money is collected; tax
 * handling). Every payment into the bank, matched to what it was for. A
 * placement fee short by the business's TDS is recorded as TDS, not a
 * mismatch (POST /payments/:id/confirm with tdsDeductedPaise). A credit
 * from the statement is added by hand ("Add from statement"); one that is not
 * Laboura's money is set aside with a reason; open payment flags are resolved
 * here (these three were the old Admin Dashboard's, retired 14 Nov).
 */
export interface MoneyInRow {
  id: string;
  kind: 'bank_credit' | 'card';
  at: string;
  utr: string | null;
  payerName: string | null;
  payerVpaMasked: string | null;
  /** 28 Dec 2026 (B08): the app the customer paid with, read from the AU line ("Paid via PhonePe"). Not the payer. */
  paidViaApp?: string | null;
  remark: string | null;
  for: { paymentId: string; paymentCode: string; type: string; invoiceCode: string | null; placementCode: string | null; who: { code: string; name: string } | null } | null;
  expectedPaise: number | null;
  receivedPaise: number;
  status: 'matched_auto' | 'matched_finance' | 'tds_recorded' | 'less' | 'wrong_amount' | 'not_matched' | 'duplicate' | 'returned' | 'ignored';
  /** 3 Dec: added from the statement and matched by the reference in its note (still confirmed by Finance). */
  matchedByReference?: boolean;
  /** Codex on #272: linked by Finance to a ₹499 already recorded as paid outside the app. */
  linkedPaidOutside?: boolean;
  shortByPaise: number | null;
  tds: { id: string; amountPaise: number; status: string } | null;
  returnedUtr: string | null;
  ignoredReason?: string | null;
  duplicateRefund: { paymentId: string; status: string } | null;
  probablyCounted?: ProbablyCounted | null;
}
interface Response {
  rows: MoneyInRow[];
  summary: { receivedPaise: number; receivedCount: number; matchedAutoCount: number; needYouCount: number; tdsThisMonthPaise: number; statementLinesCount?: number; statementMoneyOutCount?: number; statementMoneyOutPaise?: number; setAsidePaise?: number; setAsideCount?: number; returnedPaise?: number; returnedCount?: number };
}

const TYPE: Record<string, string> = { duplicate_refund: 'Paid twice · refund owed', placement_fee: 'Placement fee', first_hire_fee: '₹499 first hire (business)', position_fee: 'Position fee (Laboura app)', guarantee_upgrade: 'Guarantee added (business)', bypass_charge: 'No-bypass charge', activation: 'Registration fee', reactivation: 'Registration fee (again)', activation_balance: 'Registration fee · balance' };

function statusText(r: MoneyInRow): { tone: 'good' | 'warn' | 'crit' | 'info' | 'muted'; text: string } {
  switch (r.status) {
    case 'matched_auto':
      return { tone: 'good', text: 'Matched automatically' };
    case 'matched_finance':
      // 3 Dec: a credit added from the statement that matched by its reference is still Finance's
      // confirmation (it is not counted as automatic), but it was not matched by hand either.
      if (r.linkedPaidOutside) return { tone: 'good', text: 'Linked to ₹499 recorded outside the app' };
      return { tone: 'good', text: r.matchedByReference ? 'Matched by reference (added by Finance)' : 'Matched by Finance' };
    case 'tds_recorded':
      return { tone: 'good', text: `TDS ${r.tds ? formatINR(r.tds.amountPaise) : ''} recorded` };
    case 'less':
      return { tone: 'warn', text: `${r.shortByPaise ? formatINR(r.shortByPaise) : ''} less · TDS by the business?` };
    case 'wrong_amount':
      return { tone: 'crit', text: `Wrong amount${r.shortByPaise ? ` · ${formatINR(r.shortByPaise)} less` : ''}` };
    case 'not_matched':
      return { tone: 'crit', text: 'Not matched' };
    case 'duplicate':
      return { tone: 'warn', text: `Duplicate · refund ${formatINR(r.receivedPaise)}` };
    case 'returned':
      return { tone: 'muted', text: `Returned · UTR ${r.returnedUtr ?? ''}` };
    default:
      return { tone: 'muted', text: `Set aside${r.ignoredReason ? ` · ${r.ignoredReason}` : ''}` };
  }
}

function fromText(r: MoneyInRow): string {
  if (r.for?.who && r.status !== 'not_matched') return r.for.type === 'placement_fee' || r.for.type === 'bypass_charge' ? r.for.who.name : `${r.for.who.code} · ${r.for.who.name}`;
  if (r.kind === 'card') return 'Card payment';
  if (r.payerName) return `${r.payerName}${r.payerVpaMasked ? ` · ${r.payerVpaMasked}` : ''}${r.paidViaApp ? ` · via ${r.paidViaApp}` : ''}`;
  // The AU line carries no payer at all: say so, and name the app the customer paid with.
  return r.paidViaApp ? `Payer not on the bank line · paid via ${r.paidViaApp}` : `Unknown UPI ID${r.payerVpaMasked ? ` · ${r.payerVpaMasked}` : ''}`;
}

function forText(r: MoneyInRow): string {
  if (!r.for) return r.remark ? `Note: ${r.remark}` : 'No reference';
  return `${TYPE[r.for.type] ?? r.for.type}${r.for.invoiceCode ? ` · ${r.for.invoiceCode}` : r.for.placementCode ? ` · ${r.for.placementCode}` : ''}`;
}

function Actions({ r }: { r: MoneyInRow }) {
  const to = useScreenPath();
  const ask =
    r.for && r.status === 'less' ? (
      <FormAction
        label="Ask the business"
        size="compact"
        title="Ask the business for the rest"
        description={`The payment link for ${r.for.paymentCode} is sent again by SMS and WhatsApp, with the full amount.`}
        run={() => api.post(`/payments/${r.for!.paymentId}/resend`)}
        success="Payment link sent again"
      />
    ) : null;
  const askCopy = r.for && r.status === 'less' ? <CopyLinkButton quiet copyPath={`/payments/${r.for.paymentId}/resend/copy`} testId="finance-copy-ask" /> : null;
  if (r.status === 'less' && r.for) {
    return (
      <span className="fin-row-actions">
        <FormAction
          label="Record as TDS"
          variant="success"
          size="compact"
          title={`Record ${formatINR(r.shortByPaise ?? 0)} as TDS deducted`}
          description="The fee is counted as paid in full; the TDS certificate is then collected from the business (shown on Invoices). The TDS rate is confirmed with the CA."
          fields={[{ name: 'tdsNote', kind: 'text', label: 'TDS section or note from the business', required: true, placeholder: 'e.g. 194J, certificate to follow' }]}
          run={(v) => api.post(`/payments/${r.for!.paymentId}/confirm`, { bankCreditId: r.id, tdsDeductedPaise: r.shortByPaise, tdsNote: v.tdsNote })}
          success="Recorded as TDS deducted"
        />
        {ask}
        {askCopy}
      </span>
    );
  }
  // S11 (5 Dec 2026): Match, Correct, Return, Set aside, Void — not only "Ask the business".
  if (r.status === 'wrong_amount') return <WrongAmountActions r={r} />;
  if (r.status === 'not_matched') {
    return (
      <span className="fin-row-actions">
        <ButtonLink size="compact" to={`${to('FN-Match')}?credit=${encodeURIComponent(r.id)}`}>
          Match
        </ButtonLink>
        <ReturnMoney id={r.id} amountPaise={r.receivedPaise} to={r.payerVpaMasked} />
        {r.kind === 'bank_credit' && <SetAside id={r.id} amountPaise={r.receivedPaise} />}
        {r.kind === 'bank_credit' && <CorrectCredit c={{ ...r, amountPaise: r.receivedPaise }} />}
        {r.kind === 'bank_credit' && <VoidCredit c={{ ...r, amountPaise: r.receivedPaise }} />}
      </span>
    );
  }
  if (r.status === 'duplicate' && r.duplicateRefund && r.duplicateRefund.status !== 'succeeded') {
    return (
      <span className="fin-row-actions">
        <ButtonLink size="compact" variant="primary" to={`${to('FN-Payouts')}?who=refunds`}>
          Refund the extra {formatINR(r.receivedPaise)}
        </ButtonLink>
      </span>
    );
  }
  return null;
}


/**
 * "₹499 paid outside the app" (owner, 4 Dec 2026; AGENTS.md §6): Finance or the CEO records a
 * business's first-hire ₹499 paid before the software asked (cash, UPI or bank straight to us).
 * The CEO does it on the business (FirstHireCard); Finance has no business page, so it is here.
 * The server records it once as a payment with its own invoice and refuses a second record (409).
 */
function RecordFirstHireOutside() {
  return (
    <FormAction
      label="Record ₹499 paid outside"
      title="Record a business ₹499 paid outside the app"
      description="Only for a business's first-hire ₹499 paid before the software asked for it. It is counted once as money in, with its own invoice. If it went into the bank, press Match on that statement credit afterwards and link it to this ₹499 — it is not counted twice."
      confirmLabel="Record the ₹499"
      fields={[
        { name: 'code', kind: 'text', label: 'Business code', required: true, placeholder: 'BZ-00001' },
        {
          name: 'method',
          kind: 'select',
          label: 'Paid by',
          required: true,
          options: [
            { value: '', label: 'Choose how it was paid' },
            { value: 'cash', label: 'Cash' },
            { value: 'upi_direct', label: 'UPI to the company account' },
            { value: 'bank_transfer', label: 'Bank transfer' },
            { value: 'other', label: 'Other' },
          ],
        },
        { name: 'note', kind: 'text', label: 'How and when it was paid', required: true, placeholder: 'Cash to Sanket, 26 Nov' },
      ]}
      run={(v) =>
        api.post(`/businesses/${encodeURIComponent(String(v.code).trim().toUpperCase())}/first-hire/paid-outside`, {
          method: v.method,
          note: String(v.note ?? '').trim(),
        })
      }
      success="₹499 recorded as paid outside the app"
    />
  );
}

export default function MoneyIn() {
  const to = useScreenPath();
  const now = useNow(60_000);
  const [params] = useSearchParams();
  const [period, setPeriod] = useState<Period>(() => periodFor('month', now));
  const [status, setStatus] = useState(params.get('status') ?? '');
  const [type, setType] = useState('');
  // 28 Dec 2026: the tile "Lines in the statement" shows only the bank lines of the period (the same rows it counts).
  const [lines, setLines] = useState('');
  const [search, setSearch] = useState('');
  const q = useDebounced(search);
  const query = useQuery({
    queryKey: ['finance', 'money-in', period, status, type, q, lines],
    queryFn: () => api.get<Response>('/finance/money-in', { query: { ...periodToUtcRange(period), status, type, search: q, lines } }),
    placeholderData: keepPreviousData,
  });
  const s = query.data?.summary;
  const loading = query.isPending;
  const columns = useMemo<Column<MoneyInRow>[]>(
    () => [
      { key: 'when', header: 'When', cell: (r) => `${formatDayMonthIST(r.at)} ${formatTimeIST(r.at)}`, csv: (r) => r.at, sortValue: (r) => r.at },
      { key: 'from', header: 'From', cell: fromText, csv: fromText },
      { key: 'for', header: 'For', cell: forText, csv: forText, hideOnPhone: true },
      { key: 'expected', header: 'Expected', cell: (r) => (r.expectedPaise === null ? '—' : formatINR(r.expectedPaise)), csv: (r) => (r.expectedPaise === null ? '' : r.expectedPaise / 100), hideOnPhone: true },
      { key: 'received', header: 'Received', cell: (r) => formatINR(r.receivedPaise), csv: (r) => r.receivedPaise / 100, sortValue: (r) => r.receivedPaise },
      {
        key: 'status',
        header: 'Status',
        cell: (r) => {
          const st = statusText(r);
          return (
            <>
              <StatusPill tone={st.tone}>{st.text}</StatusPill>
              {r.probablyCounted && <ProbablyCountedLink creditId={r.id} amountPaise={r.receivedPaise} p={r.probablyCounted} />}
              <Actions r={r} />
            </>
          );
        },
        csv: (r) => statusText(r).text,
      },
    ],
    [],
  );
  return (
    <div className="lb-page">
      <TopBar
        back={{ to: to('FN-Home'), label: 'Money today' }}
        title="Money in"
        subtitle={`Every payment into the bank, matched to what it was for. Showing ${periodRangeLabel(period)}.`}
        period={period}
        onPeriodChange={setPeriod}
        showSearch={false}
        actions={
          <>
            <><AddFromStatement /><UploadStatement /></>
            <RecordFirstHireOutside />
          </>
        }
      />
      <StatGrid>
        {/* BUG-FIN-09 (14 Dec 2026): this counts a bank credit the moment it lands, even before it is
            matched to anything — on purpose, it is bank cash received. "Money today" and "Reports" count
            only matched/confirmed revenue, so the label says so here too, to stop the two looking like
            the same number. */}
        <StatTile label="Received into the bank (incl. not yet matched)" value={s ? formatINR(s.receivedPaise) : '—'} tone="good" loading={loading} detail={s ? `${s.receivedCount} payment${s.receivedCount === 1 ? '' : 's'}${s.returnedCount ? ` · ${formatINR(s.returnedPaise ?? 0)} returned (${s.returnedCount})` : ''}` : undefined} />
        <StatTile
          label="Lines in the statement"
          value={s ? (s.statementLinesCount ?? 0) : '—'}
          tone="navy"
          loading={loading}
          counts="Every bank line of this period, matched or not. Tap to see only these lines."
          detail={s && (s.statementMoneyOutCount ?? 0) > 0 ? `${s.statementMoneyOutCount} money out kept · ${formatINR(s.statementMoneyOutPaise ?? 0)}` : undefined}
          onClick={() => setLines(lines === 'statement' ? '' : 'statement')}
          active={lines === 'statement'}
        />
        <StatTile label="Matched automatically" value={s?.matchedAutoCount ?? '—'} tone="royal" loading={loading} detail="Bank feed and card only; credits added from the statement count as Finance's" />
        <StatTile label="Need you" value={s?.needYouCount ?? '—'} tone="red" loading={loading} />
        <StatTile label="TDS taken by businesses (this month)" value={s ? formatINR(s.tdsThisMonthPaise) : '—'} tone="gold" loading={loading} to={`${to('FN-Invoices')}?status=tds_due`} />
      </StatGrid>
      {s && (s.setAsideCount ?? 0) > 0 && (
        <div className="rule" style={{ borderLeftColor: 'var(--line-strong)', fontSize: 12.5 }}>
          Set aside, not ours: <strong>{formatINR(s.setAsidePaise ?? 0)}</strong> in {s.setAsideCount} credit{s.setAsideCount === 1 ? '' : 's'} — in the bank but not Laboura's money, so not counted as received.
        </div>
      )}
      <FilterPanel>
        <SelectFilter
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: '', label: 'All' },
            { value: 'matched_auto', label: 'Matched automatically' },
            { value: 'matched', label: 'Matched (any)' },
            { value: 'needs', label: 'Need you' },
            { value: 'less', label: 'Less' },
            { value: 'not_matched', label: 'Not matched' },
            { value: 'duplicate', label: 'Duplicate' },
            { value: 'returned', label: 'Returned' },
            { value: 'ignored', label: 'Set aside' },
          ]}
        />
        <SelectFilter
          label="Type"
          value={type}
          onChange={setType}
          options={[
            { value: '', label: 'All types' },
            { value: 'placement_fee', label: 'Placement fee' },
            { value: 'first_hire_fee', label: '₹499 first hire (business)' },
            { value: 'position_fee', label: 'Position fee (Laboura app)' },
            { value: 'guarantee_upgrade', label: 'Guarantee added (business)' },
            { value: 'bypass_charge', label: 'No-bypass charge' },
            { value: 'activation', label: 'Registration fee' },
          ]}
        />
        <SearchField value={search} onChange={setSearch} placeholder="Name, invoice, UTR or UPI ID" />
      </FilterPanel>
      <Card flush>
        <DataTable
          columns={columns}
          rows={query.data?.rows}
          rowKey={(r) => `${r.kind}-${r.id}`}
          caption="Money in"
          loading={loading}
          error={query.error}
          onRetry={() => void query.refetch()}
          pageSize={50}
          download="money-in"
          emptyTitle="No rows match these filters. Change a filter to see more."
        />
      </Card>
      <MoneyFlagsCard kinds={PAYMENT_FLAG_KINDS} title="Payment flags to resolve" />
      <Note>
        The bank tells us about every payment the moment it lands (until its feed is connected, add each credit with “Add from statement”) · matching by reference is automatic · money only counts when it is in the bank, never by screenshot · a placement fee that arrives short is offered as TDS, not a mismatch
      </Note>
    </div>
  );
}
