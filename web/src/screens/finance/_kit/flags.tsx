import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { DataTable, type Column } from '../../../components/DataTable';
import { StatusPill } from '../../../components/Badge';
import { api } from '../../../lib/api/client';
import { formatDateTimeIST } from '../../../lib/format/date';
import { FormAction } from './kit';

/**
 * Payment and payout flags Finance may close (GET /payments/review-flags,
 * POST /payments/review-flags/:id/resolve — Finance and CEO, a written
 * resolution is required, audited). The CEO closes the same flags from Flags
 * (C-Audit-Flags).
 */
export interface MoneyFlag {
  id: string;
  code: string;
  kind: string;
  subjectType: string;
  subjectId: string;
  details: unknown;
  status: string;
  raisedAt: string;
  raisedForStaff: { name: string } | null;
}

export const PAYMENT_FLAG_KINDS = ['payment_mismatch'];
export const PAYOUT_FLAG_KINDS = ['payout_shared_account', 'payout_matches_staff', 'payout_name_mismatch', 'payout_self_referral'];

const KIND: Record<string, string> = {
  payment_mismatch: 'Payment does not match',
  payout_shared_account: 'Payout account used by someone else too',
  payout_matches_staff: 'Payout UPI ID is a staff member’s number',
  payout_name_mismatch: 'Name in the UPI app did not match',
  payout_self_referral: 'Possible self-referral: the referred person matches the partner',
};

const SUBJECT: Record<string, string> = { bank_credit: 'Bank credit', payment: 'Payment', job_seeker: 'Job seeker', business: 'Business', referral: 'Referral partner' };

function words(key: string): string {
  const s = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').toLowerCase();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** A short line from the flag's details: its readable text and number fields (ids left out). */
/** "₹1,234.50" for an amount in paise. */
function rupeesOf(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
}

/** Plain words for the reasons a payment flag is raised. */
const REASON_WORDS: Record<string, string> = {
  amount_mismatch: 'amount does not match',
  short_possible_tds: 'less than owed (TDS?)',
  unknown_reference: 'no request has this reference',
  no_reference: 'no reference in the note',
  already_succeeded: 'already paid',
  switched_to_card: 'paid by card instead',
  set_aside_undone: 'set-aside undone',
  matched_credit_voided: 'its bank credit was voided',
};

/**
 * P2-10 (5 Dec 2026): a flag's evidence in plain words and rupees — never "amount paise: 49900".
 * An amount paid over what was owed says "₹101 more", not "short by 0".
 */
export function flagEvidence(details: unknown): string {
  if (!details || typeof details !== 'object') return '—';
  const d = details as Record<string, unknown>;
  const num = (k: string) => (typeof d[k] === 'number' ? (d[k] as number) : null);
  const parts: string[] = [];
  if (typeof d.reason === 'string') parts.push(REASON_WORDS[d.reason] ?? words(d.reason).toLowerCase());
  const received = num('amountPaise') ?? num('receivedAmountPaise');
  const expected = num('expectedAmountPaise');
  if (received !== null) parts.push(`received ${rupeesOf(received)}`);
  if (expected !== null) parts.push(`owed ${rupeesOf(expected)}`);
  if (received !== null && expected !== null && received !== expected) parts.push(received > expected ? `${rupeesOf(received - expected)} more` : `${rupeesOf(expected - received)} less`);
  else if (num('shortByPaise')) parts.push(`${rupeesOf(num('shortByPaise')!)} less`);
  for (const [k, v] of Object.entries(d)) {
    if (parts.length >= 4) break;
    if (k === 'reason' || /paise$/i.test(k) || /id$/i.test(k)) continue;
    if (typeof v === 'string' || typeof v === 'number') parts.push(`${words(k).toLowerCase()}: ${String(v)}`);
  }
  return parts.length ? parts.slice(0, 4).join(' · ') : '—';
}

export function useMoneyFlags(kinds: string[]) {
  const query = useQuery({
    queryKey: ['payments', 'review-flags', 'open'],
    queryFn: () => api.get<MoneyFlag[]>('/payments/review-flags', { query: { status: 'open' } }),
  });
  const rows = (query.data ?? []).filter((f) => kinds.includes(f.kind));
  return { query, rows };
}

/**
 * Resolve one flag. A payout flag needs what was found: "Checked, genuine"
 * (the person's payout details go back to waiting — any 48-hour wait still
 * applies — once no other payout flag is open for them) or "Fraud confirmed"
 * (the details stay blocked; ask for new ones).
 */
export function ResolveFlag({ flag, label = 'Resolve' }: { flag: MoneyFlag; label?: string }) {
  const payout = PAYOUT_FLAG_KINDS.includes(flag.kind);
  return (
    <FormAction
      label={label}
      variant="success"
      size="compact"
      title={`Resolve ${flag.code}`}
      description={
        <>
          <strong>{KIND[flag.kind] ?? words(flag.kind)}</strong> · {flagEvidence(flag.details)}
          <br />
          {payout
            ? 'Checked and genuine: the payout details go back to waiting (the 48-hour wait still applies) once no other flag is open for this person. Fraud confirmed: the details stay blocked — send a link for new details. It is logged with your name.'
            : 'Write what you checked and what was done. It is logged with your name.'}
        </>
      }
      fields={[
        ...(payout
          ? [
              {
                name: 'outcome',
                kind: 'select' as const,
                label: 'What you found',
                required: true,
                // nothing chosen until Finance picks one
                initial: '',
                options: [
                  { value: 'genuine', label: 'Checked, genuine — release the details' },
                  { value: 'fraud', label: 'Fraud confirmed — keep them blocked' },
                ],
              },
            ]
          : []),
        { name: 'resolution', kind: 'text' as const, label: 'What you found and did', required: true },
      ]}
      confirmLabel="Resolve the flag"
      run={(v) =>
        api.post(`/payments/review-flags/${encodeURIComponent(flag.id)}/resolve`, { resolution: String(v.resolution).trim(), ...(payout ? { outcome: v.outcome } : {}) })
      }
      success={(r) => {
        const res = r as { outcome?: string | null; payoutDetailsReleased?: number } | undefined;
        if (res?.outcome === 'genuine') return res.payoutDetailsReleased ? `${flag.code} closed · payout details released (48-hour wait applies)` : `${flag.code} closed · details stay blocked while another flag is open`;
        if (res?.outcome === 'fraud') return `${flag.code} resolved as fraud · details stay blocked`;
        return `${flag.code} resolved`;
      }}
    />
  );
}

/** The open flags of these kinds, each with Resolve. Hidden when there are none. */
export function MoneyFlagsCard({ kinds, title }: { kinds: string[]; title: string }) {
  const { query, rows } = useMoneyFlags(kinds);
  if (!rows.length && !query.isError) return null;
  const columns: Column<MoneyFlag>[] = [
    {
      key: 'flag',
      header: 'Flag',
      cell: (f) => (
        <>
          <span className="fin-strong">{KIND[f.kind] ?? words(f.kind)}</span>
          <span className="fin-sub">
            {f.code} · {formatDateTimeIST(f.raisedAt)}
          </span>
        </>
      ),
      csv: (f) => `${f.code} ${f.kind}`,
    },
    { key: 'about', header: 'About', cell: (f) => [SUBJECT[f.subjectType] ?? words(f.subjectType), f.raisedForStaff?.name].filter(Boolean).join(' · '), csv: (f) => f.subjectType, hideOnPhone: true },
    { key: 'evidence', header: 'Evidence', cell: (f) => flagEvidence(f.details), csv: (f) => flagEvidence(f.details) },
    {
      key: 'act',
      header: 'Status',
      cell: (f) => (
        <>
          <StatusPill tone="warn">Open</StatusPill>
          <span className="fin-row-actions">
            <ResolveFlag flag={f} />
          </span>
        </>
      ),
      csv: () => 'open',
    },
  ];
  return (
    <Card title={`${title} · ${rows.length}`} flush>
      <DataTable columns={columns} rows={rows} rowKey={(f) => f.id} caption={title} error={query.error} onRetry={() => void query.refetch()} pageSize={20} emptyTitle="No open flags." />
    </Card>
  );
}
