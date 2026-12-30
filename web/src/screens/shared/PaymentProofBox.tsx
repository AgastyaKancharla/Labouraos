import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthProvider';
import { Button } from '../../components/Button';
import { MoneyField, TextField } from '../../components/fields';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api/client';
import { isApiError } from '../../lib/api/errors';
import { formatDateTimeIST } from '../../lib/format/date';
import { formatINR } from '../../lib/format/money';

/**
 * "Payment proof" on a job seeker's or a business's page (owner, 27 Dec 2026, money build 1).
 *
 * The bank line carries only the 12-digit UPI number, so when a customer says "I paid" (or sends a screenshot) the agent writes
 * down what the screenshot shows: the name on the payer's app, the 12 digits (or only the last 4), the amount and the time.
 * It is ONLY a note. It never marks anyone paid: the payment counts when the bank line with that number and the same amount is
 * in the books, whichever came first. The server says in words what happened; this box shows no bank figure and no total.
 */
export type ProofSubject = 'job_seeker' | 'business';

/** Roles that may write a proof down (the server checks the same list). A Manager sees no money at all. */
export const PAYMENT_PROOF_ROLES = ['call_agent', 'team_lead', 'ceo', 'finance'] as const;

export interface PaymentProofRow {
  id: string;
  status: 'hint' | 'linked' | 'conflict';
  utr: string | null;
  utrLast4: string | null;
  payerNameShown: string | null;
  amountPaise: number | null;
  paidAtShown: string | null;
  source: string;
  capturedAt: string;
}

interface SaveAnswer {
  proof: PaymentProofRow;
  message: string;
  alreadySaved: boolean;
}

const path = (subject: ProofSubject, id: string) => `/${subject === 'business' ? 'businesses' : 'job-seekers'}/${encodeURIComponent(id)}/payment-proofs`;
export const paymentProofKey = (subject: ProofSubject, id: string) => ['payment-proofs', subject, id] as const;
const errorText = (e: unknown) => (isApiError(e) ? e.message : 'Something went wrong. Try again.');

const STATUS_WORDS: Record<PaymentProofRow['status'], string> = {
  hint: 'Waiting for the bank',
  linked: 'Found in the bank. Paid',
  conflict: 'Finance will look at it',
};
const SOURCE_WORDS: Record<string, string> = {
  agent_form: 'Written by staff',
  chat_text: 'Typed by the customer in the chat',
  chat_photo: 'Read by Inyora from a photo in the chat',
  pay_page: 'Typed by the customer on the pay page',
  customer_app: 'Typed by the customer in the app',
};

/** What was typed, as "431212008877" or "ending 8877". */
const numberWords = (p: PaymentProofRow) => (p.utr ? p.utr : p.utrLast4 ? `ending ${p.utrLast4}` : '—');

/** A "date and time" box value (yyyy-mm-ddThh:mm, read as India time) as an instant. */
const istInstant = (local: string): string | null => {
  if (!local) return null;
  const at = new Date(`${local}:00+05:30`);
  return Number.isNaN(at.getTime()) ? null : at.toISOString();
};

export function PaymentProofBox({ subjectType, subjectId }: { subjectType: ProofSubject; subjectId: string }) {
  const { session } = useAuth();
  const role = session?.staff.role;
  const allowed = Boolean(role && (PAYMENT_PROOF_ROLES as readonly string[]).includes(role));
  const toast = useToast();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [utr, setUtr] = useState('');
  const [last4Only, setLast4Only] = useState(false);
  const [amountPaise, setAmountPaise] = useState<number | null>(null);
  const [shownAt, setShownAt] = useState('');
  const [error, setError] = useState<string | null>(null);

  const list = useQuery({
    queryKey: paymentProofKey(subjectType, subjectId),
    queryFn: () => api.get<{ proofs: PaymentProofRow[] }>(path(subjectType, subjectId)),
    enabled: allowed && open && Boolean(subjectId),
    retry: false,
  });

  const digits = utr.replace(/\D/g, '');
  const ready = last4Only ? digits.length === 4 : digits.length === 12;

  const save = useMutation({
    mutationFn: () =>
      api.post<SaveAnswer>(path(subjectType, subjectId), {
        ...(last4Only ? { utrLast4: digits } : { utr: digits }),
        payerNameShown: name.trim() || undefined,
        amountPaise: amountPaise ?? undefined,
        paidAtShown: istInstant(shownAt) ?? undefined,
      }),
    onSuccess: (answer) => {
      toast.success(answer.message);
      setName('');
      setUtr('');
      setAmountPaise(null);
      setShownAt('');
      setError(null);
      void qc.invalidateQueries({ queryKey: paymentProofKey(subjectType, subjectId) });
      // A proof can link a payment: the page behind it may now say "Paid".
      if (answer.proof.status === 'linked') void qc.invalidateQueries();
    },
    onError: (e) => setError(errorText(e)),
  });

  if (!allowed || !subjectId) return null;
  const rows = list.data?.proofs ?? [];

  return (
    <section className="lb-payment-proof" data-testid="payment-proof">
      <div className="row" style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        <b>Payment proof</b>
        <Button size="compact" aria-expanded={open} onClick={() => setOpen((v) => !v)} data-testid="payment-proof-toggle">
          {open ? 'Close' : 'Customer says they paid'}
        </Button>
      </div>
      {open && (
        <div data-testid="payment-proof-panel" style={{ display: 'grid', gap: 10, marginTop: 8, maxWidth: 520 }}>
          <p className="sub">
            Write down what the screenshot shows. This is only a note: it does not mark anyone paid. The payment counts when the bank line with the same
            number and the same amount arrives.
          </p>
          <TextField label="Name shown on the payer's app" value={name} onChange={setName} maxLength={80} />
          <TextField
            label={last4Only ? 'Last 4 digits of the UPI transaction number' : 'UPI transaction number (12 digits)'}
            value={utr}
            onChange={(v) => setUtr(v.replace(/[^\d\s]/g, ''))}
            inputMode="numeric"
            autoComplete="off"
            maxLength={last4Only ? 4 : 16}
            hint={last4Only ? 'With only 4 digits the software cannot find the bank line by itself. Ask for the full number if you can.' : 'Paste the 12 digits from the screenshot. Spaces are ignored.'}
          />
          <label style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <input
              type="checkbox"
              checked={last4Only}
              onChange={(e) => {
                setLast4Only(e.target.checked);
                setUtr('');
              }}
            />
            I can read only the last 4 digits
          </label>
          <MoneyField label="Amount on the screenshot (optional)" value={amountPaise} onChange={setAmountPaise} mustBePositive />
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {[9900, 49900, 40000].map((p) => (
              <Button key={p} size="compact" variant={amountPaise === p ? 'primary' : 'secondary'} aria-pressed={amountPaise === p} onClick={() => setAmountPaise(p)}>
                {formatINR(p)}
              </Button>
            ))}
          </div>
          <TextField label="Time shown on the screenshot (optional)" type="datetime-local" value={shownAt} onChange={setShownAt} />
          {error && <span className="vno" role="alert">{error}</span>}
          <div style={{ display: 'flex', gap: 8 }}>
            <Button variant="primary" loading={save.isPending} disabled={!ready || save.isPending} onClick={() => save.mutate()}>
              Save proof
            </Button>
          </div>
          {list.isError && <p className="sub" role="alert">The saved proofs could not be loaded.</p>}
          {list.data && rows.length === 0 && <p className="sub">No payment proof saved yet.</p>}
          {rows.length > 0 && (
            <ul data-testid="payment-proof-list" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'grid', gap: 6 }}>
              {rows.map((p) => (
                <li key={p.id} data-testid="payment-proof-row">
                  <b>{numberWords(p)}</b>
                  {p.amountPaise !== null && ` · ${formatINR(p.amountPaise)}`}
                  {p.payerNameShown && ` · ${p.payerNameShown}`}
                  {' · '}
                  {STATUS_WORDS[p.status]}
                  <br />
                  <span className="sub">
                    {SOURCE_WORDS[p.source] ?? p.source} · {formatDateTimeIST(p.capturedAt)}
                    {p.paidAtShown ? ` · shown ${formatDateTimeIST(p.paidAtShown)}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
