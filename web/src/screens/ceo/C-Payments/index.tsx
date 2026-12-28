import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Card } from '../../../components/Card';
import type { Column } from '../../../components/DataTable';
import { StatGrid, StatTile } from '../../../components/StatTile';
import { BANK_WORDS, MONEY_COUNTS } from '../../../i18n/tileWords';
import { StatusPill } from '../../../components/Badge';
import { TopBar } from '../../../components/TopBar';
import { formatDateTimeIST } from '../../../lib/format/date';
import { formatINR, formatINRCompact } from '../../../lib/format/money';
import { periodFor, periodRangeLabel, type Period } from '../../../lib/period';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { FilterPanel, Kv, PagedTable, SearchField, SelectFilter, rangeQuery, useCeoList, useDebounced } from '../_kit/kit';
import { PAYMENT_TYPE, paidByLabel } from '../_kit/labels';
import { PaymentTabs } from '../_kit/tabs';
import { ActionButton } from '../_kit/actions';
import { AddFromStatement, UploadStatement, UndoSetAside } from '../../finance/_kit/statement';
import { VoidMatchedCredit } from '../../finance/_kit/creditFix';
import { api } from '../../../lib/api/client';

/** Payments · money in — design C-Payments.dc.html. */
interface Row {
  id: string;
  code: string;
  at: string;
  amountPaise: number;
  type: string;
  method: string;
  reference: string | null;
  confirmedBy: string | null;
  jobSeeker: { id: string; code: string; name: string } | null;
  business: { id: string; code: string; name: string } | null;
  placement: { id: string; code: string } | null;
}
interface Totals {
  activationPaise: number;
  activationCount: number;
  placementFeePaise: number;
  placementCount: number;
  gstPaise: number;
  refundsPaidPaise: number;
  netPaise: number;
  bypassChargePaise?: number;
  bypassChargeCount?: number;
}
interface Extra {
  byType: Totals;
  unmatched: { id: string; utr: string; amountPaise: number; at: string; payerName: string | null }[];
  setAside?: { id: string; utr: string; amountPaise: number; at: string; payerName: string | null; reason: string | null; setAsideAt: string | null; setAsideBy: string | null }[];
  unpaidFees: { withinDue: { id: string; code: string; business: string; amountPaise: number }[]; overdue: { id: string; code: string; business: string; amountPaise: number }[] };
}
interface Summary {
  receivedInclGstPaise: number;
  matched: number;
  unmatchedCredits: number;
  /** Rupees of the unmatched credits (27 Dec 2026); older APIs leave it out. */
  unmatchedPaise?: number;
  /** 28 Dec 2026: the part of it probably received already (paid outside), and the bank total. */
  probablyCountedPaise?: number;
  probablyCountedCount?: number;
  linkedPaise?: number;
  bankTotalPaise?: number;
  amountMismatches: number;
  duplicatesToRefund: number;
}

function bankDetail(s: Summary): string {
  const count = s.unmatchedCredits - (s.probablyCountedCount ?? 0);
  const counted = s.probablyCountedPaise ?? 0;
  return [
    `${count} bank credit${count === 1 ? '' : 's'} not linked to a person or business.`,
    counted > 0 ? BANK_WORDS.probably(formatINR(counted)) : null,
    s.bankTotalPaise !== undefined ? BANK_WORDS.split(formatINR(s.bankTotalPaise), formatINR(s.linkedPaise ?? 0), formatINR(counted), formatINR((s.unmatchedPaise ?? 0) - counted)) : null,
  ]
    .filter(Boolean)
    .join(' ');
}

const MATCH: Record<string, string> = { bank_feed: 'Matched automatically', gateway: 'Card · gateway', finance_manual: 'Matched by Finance', recorded_outside: 'Paid outside the app · recorded' };

function forWhom(r: Row) {
  if (r.placement && r.business) return `${r.business.name} · ${r.placement.code}`;
  if (r.jobSeeker) return `${r.jobSeeker.name} · ${r.jobSeeker.code}`;
  return r.business?.name ?? '—';
}

export default function PaymentsIn() {
  const to = useScreenPath();
  const now = useNow(60_000);
  const [period, setPeriod] = useState<Period>(() => periodFor('month', now));
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const q = useDebounced(search);
  const list = useCeoList<Row, Extra, Summary>('/ceo/payments/in', { search: q, type, ...rangeQuery(period) });
  const d = list.query.data;
  const s = d?.summary;
  const loading = list.query.isPending;
  const t = d?.byType;
  const sum = (rows: { amountPaise: number }[]) => rows.reduce((a, r) => a + r.amountPaise, 0);

  const columns: Column<Row>[] = [
    { key: 'at', header: 'When', cell: (r) => formatDateTimeIST(r.at), csv: (r) => r.at },
    { key: 'amount', header: 'Amount', cell: (r) => formatINR(r.amountPaise), csv: (r) => r.amountPaise / 100, align: 'right' },
    { key: 'type', header: 'What', cell: (r) => PAYMENT_TYPE[r.type] ?? r.type, csv: (r) => PAYMENT_TYPE[r.type] ?? r.type, hideOnPhone: true },
    { key: 'how', header: 'How', cell: (r) => `${paidByLabel(r.method)}${r.reference ? ` · ref ${r.reference.slice(0, 6)}…` : ''}`, csv: (r) => [paidByLabel(r.method), r.reference].filter(Boolean).join(' · '), hideOnPhone: true },
    {
      key: 'for',
      header: 'For',
      cell: (r) =>
        r.placement ? (
          <Link to={to('C-Placement', { id: r.placement.id })}>{forWhom(r)}</Link>
        ) : r.jobSeeker ? (
          <Link to={to('C-JobSeeker', { id: r.jobSeeker.id })}>{forWhom(r)}</Link>
        ) : (
          forWhom(r)
        ),
      csv: forWhom,
    },
    {
      key: 'match',
      header: 'Match',
      cell: (r) => (
        <>
          <StatusPill tone="good">{MATCH[r.confirmedBy ?? ''] ?? 'Matched'}</StatusPill>
          {/* M-1 (5 Dec 2026): only the CEO voids a matched statement credit (there is no undo of a match). */}
          {r.confirmedBy === 'finance_manual' && <VoidMatchedCredit paymentId={r.id} amountPaise={r.amountPaise} />}
        </>
      ),
      csv: (r) => r.confirmedBy,
    },
  ];

  return (
    <div className="lb-page">
      <TopBar
        back={{ to: to('Main'), label: 'Command Center' }}
        title="Payments"
        subtitle={`Every rupee in and out, matched to the person or placement it belongs to. Showing ${periodRangeLabel(period)}.`}
        period={period}
        onPeriodChange={setPeriod}
        // 29 Nov (owner testing): the CEO can type a credit from the bank statement too, as the API allows,
        // so money is recorded on days Finance is not there.
        actions={<><AddFromStatement /><UploadStatement /></>}
      />
      <PaymentTabs />
      <StatGrid>
        <StatTile label="Received incl. GST" value={s ? formatINRCompact(s.receivedInclGstPaise) : '—'} tone="gold" loading={loading} counts={MONEY_COUNTS.received} />
        <StatTile label="Matched to a record" value={s?.matched ?? '—'} tone="good" loading={loading} counts={MONEY_COUNTS.matched} />
        {/* 27 Dec 2026: count and rupees, all days (the same figure Home and Finance's Money today show). */}
        <StatTile label="Bank money not linked yet" value={s ? formatINR((s.unmatchedPaise ?? 0) - (s.probablyCountedPaise ?? 0)) : '—'} tone="orange" loading={loading} detail={s ? bankDetail(s) : undefined} counts={MONEY_COUNTS.bankNotLinked} />
        <StatTile label="Amount mismatch" value={s?.amountMismatches ?? '—'} tone="red" loading={loading} counts={MONEY_COUNTS.amountMismatch} />
        <StatTile label="Duplicate to refund" value={s?.duplicatesToRefund ?? '—'} tone="royal" loading={loading} to={to('C-Payments-Out')} counts={MONEY_COUNTS.duplicate} />
      </StatGrid>
      <FilterPanel>
        <SearchField value={search} onChange={setSearch} placeholder="Name, PAY- code, UTR or UPI ref" />
        <SelectFilter
          label="What"
          value={type}
          onChange={setType}
          options={[
            { value: '', label: 'All money in' },
            { value: 'activation', label: 'Registration (Rs 99 now + Rs 400 later)' },
            { value: 'reactivation', label: 'Re-registration (Rs 99 now + Rs 400 later)' },
            { value: 'activation_balance', label: 'Registration balance (Rs 400)' },
            { value: 'placement_fee', label: 'Placement fee' },
            { value: 'first_hire_fee', label: '₹499 first hire (business)' },
            { value: 'position_fee', label: 'Fee per person needed (Laboura app)' },
            { value: 'guarantee_upgrade', label: 'Guarantee added (business)' },
            { value: 'bypass_charge', label: 'No-bypass charge' },
          ]}
        />
      </FilterPanel>
      <PagedTable
        list={list}
        columns={columns}
        rowKey={(r) => r.id}
        caption="Money in"
        download="payments-money-in"
        emptyTitle="No money received in this period."
        note="Money comes straight to Laboura's UPI and bank account. Finance matches anything the bank feed couldn't match on its own; nobody can mark a payment as paid by hand."
      />
      <div className="two-col">
        <Card title={`By type · ${periodRangeLabel(period)}`}>
          <Kv
            rows={[
              [`Activation fees (${t?.activationCount ?? 0})`, t ? formatINR(t.activationPaise) : '—'],
              [`Placement fees (${t?.placementCount ?? 0})`, t ? formatINR(t.placementFeePaise) : '—'],
              ...((t?.bypassChargeCount ?? 0) > 0 ? [[`No-bypass charges (${t?.bypassChargeCount ?? 0})`, formatINR(t?.bypassChargePaise ?? 0)] as [string, string]] : []),
              [(t?.bypassChargeCount ?? 0) > 0 ? 'GST on fees and charges' : 'GST on placement fees', t ? formatINR(t.gstPaise) : '—'],
              ['Refunds paid', t ? `− ${formatINR(t.refundsPaidPaise)}` : '—'],
              ['Money earned (without GST, after refunds)', t ? <b>{formatINR(t.netPaise)}</b> : '—'],
            ]}
          />
        </Card>
        <Card title="Unpaid fees (selected, not yet paid)">
          <Kv
            rows={[
              ['Within 24 hours', d ? `${d.unpaidFees.withinDue.length} · ${formatINR(sum(d.unpaidFees.withinDue))}` : '—'],
              [
                'Overdue',
                d && d.unpaidFees.overdue.length ? (
                  <StatusPill tone="crit">{`${d.unpaidFees.overdue.length} · ${d.unpaidFees.overdue.map((o) => o.business).slice(0, 2).join(', ')} · ${formatINR(sum(d.unpaidFees.overdue))}`}</StatusPill>
                ) : (
                  'None'
                ),
              ],
              ['Joining dates held back', 'Until paid'],
              ['Unmatched bank credits', d ? (d.unmatched.length ? `${d.unmatched.length} · ${formatINR(sum(d.unmatched))} — Finance matches them` : 'None') : '—'],
            ]}
          />
          {d && d.unmatched.length > 0 && (
            <div className="ceo-note" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {d.unmatched.slice(0, 5).map((c) => (
                <div key={c.id} className="ceo-actions" style={{ justifyContent: 'space-between' }}>
                  <span>
                    {formatINR(c.amountPaise)} · UTR {c.utr} · {c.payerName ?? 'unknown payer'} · {formatDateTimeIST(c.at)}
                  </span>
                  <ActionButton
                    label="Set aside"
                    title={`Set ${formatINR(c.amountPaise)} aside`}
                    description="Only for money that is not Laboura's (a personal transfer, meant for another account). Someone who paid Laboura by mistake gets it back from Finance instead. This can't be undone and is logged with your reason."
                    reason={{ label: 'Why this is not Laboura’s money', required: true }}
                    confirmLabel="Set it aside"
                    run={({ reason }) => api.post(`/payments/bank-credits/${encodeURIComponent(c.id)}/ignore`, { reason })}
                    success="Set aside — not Laboura's money"
                  />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
      {d?.setAside && d.setAside.length > 0 && (
        <Card title={`Set aside, not ours · ${d.setAside.length} · ${formatINR(sum(d.setAside))}`}>
          <div className="ceo-note" style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {d.setAside.map((c) => (
              <div key={c.id} className="ceo-actions" style={{ justifyContent: 'space-between' }}>
                <span>
                  {formatINR(c.amountPaise)} · UTR {c.utr} · {c.payerName ?? 'unknown payer'} · “{c.reason ?? ''}”
                  {c.setAsideBy ? ` · set aside by ${c.setAsideBy}` : ''}
                  {c.setAsideAt ? ` on ${formatDateTimeIST(c.setAsideAt)}` : ''}
                </span>
                <UndoSetAside id={c.id} amountPaise={c.amountPaise} />
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
