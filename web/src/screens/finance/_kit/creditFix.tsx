import { useQuery } from '@tanstack/react-query';
import { Card } from '../../../components/Card';
import { api } from '../../../lib/api/client';
import { formatINR } from '../../../lib/format/money';
import { istDateKey, formatTimeIST } from '../../../lib/format/date';
import { FormAction, maxChars, utrWarning } from './kit';

/**
 * M-1 (5 Dec 2026): a statement credit typed wrongly (₹4,990 for ₹499, the wrong day, a UTR typo)
 * is corrected — or voided when the line is not on the statement at all — instead of being
 * "returned" or "set aside". Finance and the CEO, with a reason, audited
 * (POST /finance/bank-credits/:id/correct and /void). A voided credit frees its UTR, so the right
 * line can then be added with "Add from statement". Matched credits are not corrected; only the
 * CEO can void one.
 */
export interface FixableCredit {
  id: string;
  amountPaise: number;
  at: string;
  utr: string | null;
  payerName?: string | null;
  remark?: string | null;
}

function closedNote(res: unknown): string {
  const days = (res as { closedDays?: string[] } | null)?.closedDays ?? [];
  return days.length ? ` · ${days.join(', ')} was already closed: check it on Bank (it shows as changed)` : '';
}

export function CorrectCredit({ c, size = 'compact' }: { c: FixableCredit; size?: 'compact' | 'regular' }) {
  const day = istDateKey(c.at);
  const today = istDateKey(new Date());
  return (
    <FormAction
      label="Typed wrongly? Correct"
      size={size}
      title={`Correct the credit of ${formatINR(c.amountPaise)}`}
      description={`Change only what was typed wrongly, exactly as the statement shows it. Now: ${formatINR(c.amountPaise)} on ${day} ${formatTimeIST(c.at)} · UTR ${c.utr ?? '—'}. It is logged with your name and reason; then match it as usual.`}
      fields={[
        { name: 'amountPaise', kind: 'money', label: 'Amount on the statement', initial: c.amountPaise },
        { name: 'day', kind: 'date', label: 'Date on the statement', initial: day, max: today },
        { name: 'utr', kind: 'text', label: 'UTR / reference', initial: c.utr ?? '', warn: utrWarning },
        { name: 'payerName', kind: 'text', label: 'Payer name (if shown)', initial: c.payerName ?? '' },
        { name: 'remark', kind: 'text', label: 'Narration / note', initial: c.remark ?? '' },
        { name: 'reason', kind: 'text', label: 'What was typed wrongly', required: true, check: maxChars(300), placeholder: 'e.g. typed ₹4,990 instead of ₹499' },
      ]}
      confirmLabel="Save the correction"
      run={(v) =>
        api.post(`/finance/bank-credits/${encodeURIComponent(c.id)}/correct`, {
          amountPaise: v.amountPaise !== c.amountPaise ? v.amountPaise : undefined,
          // A changed date is a date alone (the statement's day); an unchanged one keeps its time.
          receivedAt: v.day && v.day !== day ? v.day : undefined,
          bankUtr: String(v.utr ?? '').trim() && String(v.utr).replace(/\s+/g, '').toUpperCase() !== (c.utr ?? '') ? String(v.utr).trim() : undefined,
          payerName: String(v.payerName ?? '') !== (c.payerName ?? '') ? String(v.payerName ?? '') : undefined,
          remark: String(v.remark ?? '') !== (c.remark ?? '') ? String(v.remark ?? '') : undefined,
          reason: String(v.reason).trim(),
        })
      }
      success={(res) => `Credit corrected${(res as { match?: { status?: string } | null } | null)?.match?.status === 'succeeded' ? ' · matched by its reference' : ''}${closedNote(res)}`}
    />
  );
}

export function VoidCredit({ c, matched = false, size = 'compact' }: { c: FixableCredit; matched?: boolean; size?: 'compact' | 'regular' }) {
  return (
    <FormAction
      label={matched ? 'Void (CEO)' : 'Not on the statement? Void'}
      variant="danger"
      size={size}
      title={`Void the credit of ${formatINR(c.amountPaise)}`}
      description={
        matched
          ? 'Only for a line that is not on the bank statement at all. The payment it was matched to keeps its confirmation and gets a flag, so check which bank line really paid it. Logged with your name and reason.'
          : 'Only for a line that is not on the bank statement at all (typed twice, or from another account). It leaves Money in, Bank and the books, and its UTR is freed so the right line can be added. Logged with your name and reason.'
      }
      fields={[{ name: 'reason', kind: 'text', label: 'Why it is voided', required: true, check: maxChars(300), placeholder: 'e.g. typed twice, the real line is UTR …' }]}
      confirmLabel="Void the credit"
      run={(v) => api.post(`/finance/bank-credits/${encodeURIComponent(c.id)}/void`, { reason: String(v.reason).trim() })}
      success={(res) => `Credit voided · its UTR is free to add again${closedNote(res)}`}
    />
  );
}

/**
 * The CEO on C-Payments: void the statement credit a payment was matched to, when that line is not
 * on the statement at all (POST /finance/payments/:id/void-bank-credit; the CEO only, with a reason).
 */
export function VoidMatchedCredit({ paymentId, amountPaise }: { paymentId: string; amountPaise: number }) {
  return (
    <FormAction
      label="Void its bank credit"
      variant="danger"
      size="compact"
      title={`Void the statement credit of ${formatINR(amountPaise)}`}
      description="Only when the credit Finance typed for this payment is not on the bank statement at all. The payment keeps its confirmation and gets a flag, so check which bank line really paid it. Logged with your name and reason."
      fields={[{ name: 'reason', kind: 'text', label: 'Why it is voided', required: true }]}
      confirmLabel="Void the credit"
      run={(v) => api.post(`/finance/payments/${encodeURIComponent(paymentId)}/void-bank-credit`, { reason: String(v.reason).trim() })}
      success={(res) => `Credit voided · the payment is flagged to check${closedNote(res)}`}
    />
  );
}

interface VoidedPayment {
  paymentId: string;
  paymentCode: string;
  type: string;
  who: { code: string; name: string } | null;
  amountPaise: number;
  voidedAt: string | null;
  voidedUtr: string | null;
}

/**
 * Codex on #276 (P1): on Match, a payment whose matched credit was voided (wrong UTR) and that waits
 * for its real bank line, with the same amount: "Link the real line" (POST …/relink-voided). No
 * second payment and no duplicate refund.
 */
export function VoidedPaymentsCard({ creditId, onDone }: { creditId: string; onDone: () => void }) {
  const q = useQuery({ queryKey: ['finance', 'voided-payments', creditId], queryFn: () => api.get<{ rows: VoidedPayment[] }>(`/finance/bank-credits/${encodeURIComponent(creditId)}/voided-payments`) });
  const rows = q.data?.rows ?? [];
  if (!rows.length) return null;
  return (
    <Card icon="bank" tone="royal" title="Waiting for its real bank line">
      <p style={{ marginTop: 0 }}>These payments are already counted as paid, but the credit they were matched to was voided (typed wrongly). If this credit is that payment&apos;s real line, link it: nothing is counted twice.</p>
      {rows.map((r) => (
        <div key={r.paymentId} className="fin-row-actions" style={{ marginBottom: 8 }}>
          <span>
            <span className="fin-strong">{r.paymentCode}{r.who ? ` · ${r.who.code} · ${r.who.name}` : ''}</span> · {formatINR(r.amountPaise)}
            {r.voidedUtr ? <span className="fin-sub">Voided credit UTR {r.voidedUtr}</span> : null}
          </span>
          <FormAction
            label="Link the real line"
            variant="success"
            size="compact"
            title={`Link this credit to ${r.paymentCode}`}
            description="The payment keeps its confirmation; this credit becomes its bank line and the payment carries this UTR. Logged with your name."
            confirmLabel="Link the credit"
            run={async () => {
              await api.post(`/finance/bank-credits/${encodeURIComponent(creditId)}/relink-voided`, { paymentId: r.paymentId });
              onDone();
            }}
            success={`Linked to ${r.paymentCode}`}
          />
        </div>
      ))}
    </Card>
  );
}
