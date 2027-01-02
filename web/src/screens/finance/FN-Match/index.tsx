import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { api } from '../../../lib/api/client';
import { formatDateTimeIST, formatTimeIST, istDateKey } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { ApiError } from '../../../lib/api/errors';
import { useScreenPath } from '../../../portals/PortalContext';
import { periodFor, periodToUtcRange } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { FormAction, maxChars } from '../_kit/kit';
import { BANK_WORDS } from '../../../i18n/tileWords';
import { ProbablyCountedLink, type ProbablyCounted } from '../_kit/probablyCounted';
import { ReturnMoney } from '../_kit/ReturnMoney';
import { SetAside } from '../_kit/statement';
import { CorrectCredit, VoidCredit, VoidedPaymentsCard } from '../_kit/creditFix';
import '../_kit/fin.css';

/**
 * Match a payment — design FN-Match.dc.html. Finds what an unclaimed bank
 * credit was for: waiting payments of the same amount, best first, with why
 * each might be it. Matching confirms the payment with this credit (POST
 * /payments/:id/confirm); nothing matches → the money goes back, or, when
 * it is not Laboura's money at all, it is set aside with a reason.
 */
interface Candidate {
  paymentId: string;
  paymentCode: string;
  type: string;
  who: { code: string; name: string } | null;
  invoiceCode: string | null;
  placementCode: string | null;
  linkSentAt: string;
  expectedPaise: number;
  reference: string | null;
  score: number;
  reasons: string[];
  shortByPaise: number;
}
/** A ₹499 already recorded as paid outside the app, same amount, not linked to any bank credit yet. */
interface PaidOutside {
  paymentId: string;
  paymentCode: string;
  type: string;
  who: { code: string; name: string } | null;
  invoiceCode: string | null;
  method: string;
  note: string | null;
  recordedAt: string;
  amountPaise: number;
}
/** The payer typed this credit's UTR, but paid another amount than was asked. */
interface TypedUtr {
  paymentId: string;
  paymentCode: string;
  type: string;
  who: { code: string; name: string } | null;
  expectedPaise: number;
  receivedPaise: number;
}
/** One of the three people a credit most likely came from, with why (server rules, nothing is linked by itself). */
interface Suggestion {
  subjectType: 'job_seeker' | 'business';
  subjectId: string;
  code: string;
  name: string;
  kind: 'first' | 'full' | 'balance' | 'first_hire' | 'next_vacancy' | 'open_request';
  amountPaise: number;
  askedPaise: number[];
  differsFromRequest: boolean;
  score: number;
  reasons: string[];
  needsReason: boolean;
}
interface Response {
  suggestions?: Suggestion[];
  credit: { id: string; utr: string; voidReason?: string | null; amountPaise: number; at: string; payerName: string | null; payerVpaMasked: string | null; remark: string | null; status: string; returnedUtr: string | null };
  candidates: Candidate[];
  typedThisUtr?: TypedUtr[];
  paidOutside?: PaidOutside[];
}

const PAID_BY: Record<string, string> = { cash: 'Cash', upi_direct: 'UPI to the company account', bank_transfer: 'Bank transfer', other: 'Other' };

/**
 * Codex on #272: the ₹499 recorded as paid outside the app is already counted as money in, so its
 * statement line is linked to it (POST /finance/bank-credits/:id/link-paid-outside). No second
 * payment is made; the credit only counts as matched, so the bank day can be closed.
 */
function LinkPaidOutsideButton({ p, creditId, onDone }: { p: PaidOutside; creditId: string; onDone: () => void }) {
  return (
    <FormAction
      label="Link to this"
      variant="success"
      size="compact"
      title={`Link to ${p.paymentCode}${p.who ? ` · ${p.who.code} · ${p.who.name}` : ''}`}
      confirmLabel="Link the credit"
      description="This ₹499 is already counted as money in. Linking only marks the bank credit as that payment's money: nothing is counted twice. It is logged with your name."
      fields={[{ name: 'note', kind: 'text', label: 'Note (optional)', placeholder: 'e.g. NEFT from the owner' }]}
      run={async (v) => {
        await api.post(`/finance/bank-credits/${encodeURIComponent(creditId)}/link-paid-outside`, { paymentId: p.paymentId, note: String(v.note ?? '').trim() || undefined });
        onDone();
      }}
      success={`Linked to ${p.paymentCode}`}
    />
  );
}

const CREDIT_STATUS_WORDS: Record<string, string> = { matched: 'matched', returned: 'returned to the payer', ignored: "set aside (not Laboura's)" };

const TYPE: Record<string, string> = { placement_fee: 'Placement fee', first_hire_fee: '₹499 first hire (business)', position_fee: 'Position fee (Laboura app)', guarantee_upgrade: 'Guarantee added (business)', bypass_charge: 'No-bypass charge', activation: 'Registration fee', reactivation: 'Registration fee (again)', activation_balance: 'Registration fee · balance' };

function MatchButton({ c, creditId, onDone }: { c: Candidate; creditId: string; onDone: () => void }) {
  if (c.shortByPaise > 0) {
    return (
      <FormAction
        label="Match as TDS short"
        variant="success"
        size="compact"
        title={`Match and record ${formatINR(c.shortByPaise)} as TDS`}
        description="The business paid less than the invoice, by the TDS it deducted. The certificate is then collected (shown on Invoices)."
        fields={[{ name: 'tdsNote', kind: 'text', label: 'TDS section or note', required: true }]}
        run={async (v) => {
          await api.post(`/payments/${c.paymentId}/confirm`, { bankCreditId: creditId, tdsDeductedPaise: c.shortByPaise, tdsNote: v.tdsNote });
          onDone();
        }}
        success={`Matched to ${c.paymentCode}`}
      />
    );
  }
  return (
    <FormAction
      label="Match to this"
      variant="success"
      size="compact"
      title={`Match to ${c.who ? `${c.who.code} · ${c.who.name}` : c.paymentCode}`}
      description="The payment is confirmed with this bank credit, as if it had been matched automatically. It is logged with your name."
      run={async () => {
        await api.post(`/payments/${c.paymentId}/confirm`, { bankCreditId: creditId });
        onDone();
      }}
      success={`Matched to ${c.paymentCode}`}
    />
  );
}

const KIND_WORDS: Record<Suggestion['kind'], string> = {
  first: 'first payment',
  full: 'full registration fee',
  balance: 'balance of the registration fee',
  first_hire: 'first-hire fee',
  next_vacancy: 'upfront payment for another vacancy (it comes off the 15%)',
  open_request: 'waiting payment',
};

function LinkPersonButton({ s, creditId, onDone }: { s: Suggestion; creditId: string; onDone: () => void }) {
  const asked = s.askedPaise.map((p) => formatINR(p)).join(' and ');
  return (
    <FormAction
      label={`Link to ${s.name}`}
      variant="success"
      size="compact"
      title={`Link ${formatINR(s.amountPaise)} to ${s.code} · ${s.name}`}
      confirmLabel="Link the money"
      description={`${formatINR(s.amountPaise)} is recorded as their ${KIND_WORDS[s.kind]}.${s.differsFromRequest && asked ? ` They were asked for ${asked}: that waiting request is closed.` : ''} It is logged with your name.`}
      fields={[{ name: 'reason', kind: 'text', label: s.needsReason ? 'Why this is their money' : 'Note (optional)', required: s.needsReason, check: maxChars(300), placeholder: 'e.g. they sent the screenshot' }]}
      run={async (v) => {
        await api.post(`/finance/bank-credits/${encodeURIComponent(creditId)}/link-person`, {
          ...(s.subjectType === 'job_seeker' ? { jobSeekerId: s.subjectId } : { businessId: s.subjectId }),
          kind: s.kind,
          reason: String(v.reason ?? '').trim() || undefined,
        });
        onDone();
      }}
      success={`Linked to ${s.code}`}
    />
  );
}

function Suggestions({ rows, creditId, onDone }: { rows: Suggestion[]; creditId: string; onDone: () => void }) {
  return (
    <Card icon="flags" tone="royal" title="Most likely whose money this is">
      <p style={{ marginTop: 0 }}>Guesses from what we know, best first. Check before you link: nothing is linked by itself.</p>
      {rows.map((s) => (
        <div key={`${s.subjectType}-${s.subjectId}`} className="fin-row-actions" style={{ marginBottom: 10 }}>
          <span>
            <span className="fin-strong">
              {s.code} · {s.name}
            </span>
            <span className="fin-sub">{s.reasons.length ? s.reasons.join(' · ') : `Can pay ${formatINR(s.amountPaise)}`}</span>
          </span>
          <LinkPersonButton s={s} creditId={creditId} onDone={onDone} />
        </div>
      ))}
    </Card>
  );
}

interface UnlinkedRow {
  id: string;
  kind: 'bank_credit' | 'card';
  at: string;
  utr: string | null;
  payerName: string | null;
  payerVpaMasked: string | null;
  remark: string | null;
  receivedPaise: number;
  status: string;
  probablyCounted?: ProbablyCounted | null;
}

/** Statuses of a bank credit that is not linked to anybody (money in, FN-MoneyIn): not matched, short, wrong amount. */
const UNLINKED = ['not_matched', 'less', 'wrong_amount'];

/**
 * "Bank money not linked yet" (owner, 27 Dec 2026): the Money today tile opens here. Every bank credit Finance typed in that is not
 * tied to a person or business yet, every day (Money in lists them whatever the period), each with its own Match button.
 */
function UnlinkedCredits() {
  const to = useScreenPath();
  const now = useNow(60_000);
  const query = useQuery({
    queryKey: ['finance', 'money-in', 'unlinked'],
    queryFn: () => api.get<{ rows: UnlinkedRow[] }>('/finance/money-in', { query: periodToUtcRange(periodFor('month', now)) }),
  });
  const rows = (query.data?.rows ?? []).filter((r) => r.kind === 'bank_credit' && UNLINKED.includes(r.status));
  const total = rows.reduce((sum, r) => sum + r.receivedPaise, 0);
  const counted = rows.filter((r) => r.probablyCounted).reduce((sum, r) => sum + r.receivedPaise, 0);
  const columns: Column<UnlinkedRow>[] = [
    { key: 'when', header: 'Received', cell: (r) => formatDateTimeIST(r.at), sortValue: (r) => r.at, csv: (r) => r.at },
    { key: 'from', header: 'From', cell: (r) => (r.payerName ? `${r.payerName}${r.payerVpaMasked ? ` · ${r.payerVpaMasked}` : ''}` : `Unknown UPI ID${r.payerVpaMasked ? ` · ${r.payerVpaMasked}` : ''}`), csv: (r) => r.payerName },
    { key: 'utr', header: 'UTR', cell: (r) => r.utr ?? '—', hideOnPhone: true, csv: (r) => r.utr },
    { key: 'note', header: 'Note', cell: (r) => r.remark ?? 'No reference in the note', hideOnPhone: true, csv: (r) => r.remark },
    { key: 'amount', header: 'Amount', align: 'right', cell: (r) => formatINR(r.receivedPaise), sortValue: (r) => r.receivedPaise, csv: (r) => r.receivedPaise / 100 },
    {
      key: 'match',
      header: '',
      align: 'right',
      cell: (r) => (
        <>
          {r.probablyCounted && <ProbablyCountedLink creditId={r.id} amountPaise={r.receivedPaise} p={r.probablyCounted} />}
          <ButtonLink size="compact" to={`${to('FN-Match')}?credit=${encodeURIComponent(r.id)}`}>
            Match
          </ButtonLink>
        </>
      ),
    },
  ];
  return (
    <>
      <div className="rule" style={{ borderLeftColor: 'var(--gold-raw)', fontSize: 13 }} data-testid="unlinked-total">
        {query.data ? (
          <>
            <strong>Bank money not linked yet: {formatINR(total)}</strong> in {rows.length} bank credit{rows.length === 1 ? '' : 's'}, every day. It is real money in the bank, but it is not in Revenue until each credit is matched to a person or business.
            {counted > 0 ? ` Of this, ${BANK_WORDS.probably(formatINR(counted))}` : ''}
          </>
        ) : (
          'Bank money not linked yet'
        )}
      </div>
      <Card flush>
        <DataTable
          columns={columns}
          rows={query.data ? rows : undefined}
          rowKey={(r) => r.id}
          caption="Bank money not linked yet"
          loading={query.isPending}
          error={query.error}
          onRetry={() => void query.refetch()}
          pageSize={50}
          emptyTitle="Every bank credit is linked."
        />
      </Card>
      <ButtonLink to={`${to('FN-MoneyIn')}?status=not_matched`}>See credits not matched in Money in</ButtonLink>
    </>
  );
}

export default function MatchPayment() {
  const to = useScreenPath();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const creditId = params.get('credit') ?? '';
  const query = useQuery({
    queryKey: ['finance', 'match', creditId],
    queryFn: () => api.get<Response>(`/finance/bank-credits/${encodeURIComponent(creditId)}/matches`),
    enabled: Boolean(creditId),
  });
  const d = query.data;
  const back = { to: to('FN-MoneyIn'), label: 'Money in' };
  const columns: Column<Candidate>[] = [
    {
      key: 'who',
      header: 'Waiting for',
      cell: (c) => (
        <>
          <span className="fin-strong">{c.who ? `${c.who.code} · ${c.who.name}` : c.paymentCode}</span>
          <span className="fin-sub">
            {TYPE[c.type] ?? c.type}
            {c.invoiceCode ? ` · ${c.invoiceCode}` : c.placementCode ? ` · ${c.placementCode}` : ''} · link sent {istDateKey(c.linkSentAt) === istDateKey(new Date()) ? formatTimeIST(c.linkSentAt) : formatDateTimeIST(c.linkSentAt)}
          </span>
        </>
      ),
    },
    { key: 'expected', header: 'Expected', cell: (c) => formatINR(c.expectedPaise) },
    { key: 'ref', header: 'Reference', cell: (c) => c.reference ?? '—', hideOnPhone: true },
    { key: 'why', header: 'Why it might be this', cell: (c) => c.reasons.join(' · ') },
    { key: 'act', header: '', cell: (c) => <MatchButton c={c} creditId={creditId} onDone={() => navigate(to('FN-MoneyIn'))} /> },
  ];
  const outsideColumns: Column<PaidOutside>[] = [
    {
      key: 'who',
      header: 'Recorded as paid outside',
      cell: (p) => (
        <>
          <span className="fin-strong">{p.who ? `${p.who.code} · ${p.who.name}` : p.paymentCode}</span>
          <span className="fin-sub">
            {TYPE[p.type] ?? p.type}
            {p.invoiceCode ? ` · ${p.invoiceCode}` : ''} · recorded {formatDateTimeIST(p.recordedAt)}
          </span>
        </>
      ),
    },
    { key: 'amount', header: 'Amount', cell: (p) => formatINR(p.amountPaise) },
    { key: 'how', header: 'Paid by', cell: (p) => `${PAID_BY[p.method] ?? p.method}${p.note ? ` · ${p.note}` : ''}` },
    { key: 'act', header: '', cell: (p) => <LinkPaidOutsideButton p={p} creditId={creditId} onDone={() => navigate(to('FN-MoneyIn'))} /> },
  ];
  if (!creditId) {
    return (
      <div className="lb-page">
        <TopBar icon="moneyIn" iconTone="cyan" back={back} title="Match a payment" subtitle="Find what an unclaimed bank credit was for." showSearch={false} />
        <UnlinkedCredits />
      </div>
    );
  }
  return (
    <div className="lb-page">
      <TopBar icon="moneyIn" iconTone="cyan" back={back} title="Match a payment" subtitle="Find what an unclaimed bank credit was for." showSearch={false} />
      {query.isPending ? (
        <SkeletonCard height={240} />
      ) : query.isError ? (
        // NB-10 (5 Dec 2026): say what was not found, with the way back (Try again cannot help).
        query.error instanceof ApiError && (query.error.status === 404 || query.error.status === 400) ? (
          <EmptyState title="Bank credit not found" action={<ButtonLink to={to('FN-MoneyIn')}>Back to Money in</ButtonLink>}>
            No statement credit has this reference. Open it from Money in.
          </EmptyState>
        ) : (
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        )
      ) : d ? (
        <>
          <div className="rule" style={{ borderLeftColor: 'var(--gold-raw)', fontSize: 13 }}>
            <strong>Bank credit: {formatINR(d.credit.amountPaise)}</strong> · {formatDateTimeIST(d.credit.at)} · {d.credit.payerVpaMasked ? `UPI ${d.credit.payerVpaMasked}` : (d.credit.payerName ?? 'unknown payer')} · UTR {d.credit.utr} ·{' '}
            {d.credit.remark ? `note: “${d.credit.remark}”` : 'no reference in the note'}
          </div>
          {d.credit.status === 'unmatched' && d.suggestions && d.suggestions.length > 0 && <Suggestions rows={d.suggestions} creditId={creditId} onDone={() => navigate(to('FN-MoneyIn'))} />}
          {d.credit.status !== 'unmatched' ? (
            <Card>
              {d.credit.status === 'void' ? (
                // P2-13 (5 Dec 2026): a voided credit shows the UTR as typed, struck through, and why.
                <EmptyState title="Voided (not on the statement)">
                  <s>UTR {d.credit.utr}</s>
                  {d.credit.voidReason ? ` · ${d.credit.voidReason}` : ''}
                </EmptyState>
              ) : (
                <EmptyState emoji="✅" title={`This credit is already ${CREDIT_STATUS_WORDS[d.credit.status] ?? d.credit.status}.`}>{d.credit.returnedUtr ? `Returned with UTR ${d.credit.returnedUtr}.` : 'Nothing more to do here.'}</EmptyState>
              )}
            </Card>
          ) : (
            <>
              <Card icon="bank" tone="royal" title="Possible matches" flush>
                <DataTable columns={columns} rows={d.candidates} rowKey={(c) => c.paymentId} caption="Possible matches" pageSize={10} emptyTitle="No waiting payment has this amount." />
              </Card>
              {d.typedThisUtr && d.typedThisUtr.length > 0 && (
                <Card icon="flags" tone="orange" title="Paid a different amount">
                  {d.typedThisUtr.map((p) => (
                    <p key={p.paymentId} style={{ marginTop: 0 }}>
                      <strong>{p.who ? `${p.who.code} · ${p.who.name}` : p.paymentCode}</strong> typed this UTR for {TYPE[p.type] ?? p.type} ({p.paymentCode}): asked {formatINR(p.expectedPaise)}, received {formatINR(p.receivedPaise)}. It is never matched by itself. If it is one of their payments, link it under “Most likely whose money this is”; if not, return the money below and have the person called.
                    </p>
                  ))}
                </Card>
              )}
              {d.paidOutside && d.paidOutside.length > 0 && (
                <Card icon="bank" tone="royal" title="Already recorded as paid outside the app" flush>
                  <p style={{ margin: '0 16px 8px' }}>A ₹499 recorded by hand that went into the bank: link this credit to it. It is already counted once as money in.</p>
                  <DataTable columns={outsideColumns} rows={d.paidOutside} rowKey={(p) => p.paymentId} caption="Recorded as paid outside the app" pageSize={10} emptyTitle="Nothing recorded outside the app with this amount." />
                </Card>
              )}
              <Card icon="flags" tone="orange" title="Nothing matches?">
                <p style={{ marginTop: 0 }}>Return the money to the same UPI ID. Unclaimed money is never kept or matched by guess. If it is not Laboura’s money at all (a personal transfer, meant for another account), set it aside with the reason.</p>
                <span className="fin-row-actions">
                  <ReturnMoney id={d.credit.id} amountPaise={d.credit.amountPaise} to={d.credit.payerVpaMasked} size="regular" />
                  <SetAside id={d.credit.id} amountPaise={d.credit.amountPaise} size="regular" />
                  {/* M-1 (5 Dec 2026): typed wrongly? Correct it, or void a line that is not on the statement. */}
                  <CorrectCredit c={{ id: d.credit.id, amountPaise: d.credit.amountPaise, at: d.credit.at, utr: d.credit.utr, payerName: d.credit.payerName, remark: d.credit.remark }} size="regular" />
                  <VoidCredit c={{ id: d.credit.id, amountPaise: d.credit.amountPaise, at: d.credit.at, utr: d.credit.utr }} size="regular" />
                </span>
              </Card>
              <VoidedPaymentsCard creditId={d.credit.id} onDone={() => navigate(to('FN-MoneyIn'))} />
            </>
          )}
        </>
      ) : null}
    </div>
  );
}
