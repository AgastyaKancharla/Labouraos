import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { StatusPill } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api/client';
import { ApiError } from '../../lib/api/errors';
import { formatDateIST } from '../../lib/format/date';
import { formatINR } from '../../lib/format/money';
import { useBusinessJourney } from './BusinessJourneyCard';

/** GET /businesses/:id/first-hire (src/modules/first-hire). Managers get it with the money removed. */
export interface FirstHireStatus {
  required: boolean;
  agreementSigned: boolean;
  agreementVersion: string | null;
  plan: 'starter' | 'guarantee';
  planLocked: boolean;
  firstHireFeePaise?: number;
  laterHireFeePercent?: number;
  gstPercent?: number;
  paid: boolean;
  paidAt: string | null;
  paidOutside: boolean;
  payment: { code: string; status: string; amountPaise?: number; qrSvg?: string } | null;
  refund: { days: number; turnDowns: number; after: string | null };
  firstPlacement: {
    code: string;
    status: string;
    plan: 'starter' | 'guarantee' | null;
    upgradedAt: string | null;
    canUpgrade: boolean;
    cannotUpgradeReason: string | null;
    upgradeDuePaise?: number | null;
    upgradePayment: { code: string; status: string; amountPaise?: number; qrSvg?: string } | null;
  } | null;
}

type Viewer = 'agent' | 'ceo' | 'finance' | 'view';

const rupees = (paise: number | undefined | null) => (typeof paise === 'number' ? formatINR(paise) : '₹499');

/**
 * A business's first hire (owner, 1 Dec 2026): ₹499 by default (no replacement), or 15% with
 * the guarantee; every later hire is the percentage fee. Agents choose the plan, send the ₹499
 * link (with its QR for the owner's phone; the plan only where the business write rule lets them —
 * not a call agent on a verified business) and add the guarantee while the worker is still in
 * the job; Finance or the CEO record a ₹499 paid before the software asked. Shown only for
 * businesses on agreement 1.3 (or that the CEO marked as paid outside).
 */
export function FirstHireCard({ businessId, viewer, showMoney = true, canChoosePlan = true }: { businessId: string; viewer: Viewer; showMoney?: boolean; canChoosePlan?: boolean }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const key = ['first-hire', businessId];
  const q = useQuery({ queryKey: key, queryFn: () => api.get<FirstHireStatus>(`/businesses/${encodeURIComponent(businessId)}/first-hire`) });
  // One link (16 Dec 2026): while the owner is on his link, the ₹499 is paid there, so no separate send button here.
  const journey = useBusinessJourney(businessId);
  const onOwnerLink = journey.data?.hidesFirstHireLink === true;
  // Owner, 20 Dec 2026: the office's business link has no payment; this is "the payment link", sent by hand.
  const separatePayment = journey.data?.onboardingOnly === true;
  const [qr, setQr] = useState<string | null>(null);
  const [note, setNote] = useState('');
  // How a ₹499 paid outside the app was paid (owner, 4 Dec 2026): it is recorded as a payment with it.
  const [method, setMethod] = useState('');
  const done = (message: string) => {
    toast.success(message);
    void queryClient.invalidateQueries({ queryKey: key });
  };
  const fail = (e: unknown) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
  const plan = useMutation({
    mutationFn: (p: 'starter' | 'guarantee') => api.post<FirstHireStatus>(`/businesses/${encodeURIComponent(businessId)}/first-hire/plan`, { plan: p }),
    onSuccess: (_r, p) => done(p === 'guarantee' ? 'First hire set to 15% with the guarantee' : 'First hire set to ₹499 (no replacement)'),
    onError: fail,
  });
  const send = useMutation({
    mutationFn: (channel: 'whatsapp' | 'sms') => api.post<{ sentBy: string | null; qrSvg?: string }>(`/businesses/${encodeURIComponent(businessId)}/first-hire/payment-request`, { channel }),
    onSuccess: (r) => {
      if (r.qrSvg) setQr(r.qrSvg);
      done(r.sentBy === 'sms' ? '₹499 link sent by SMS' : r.sentBy === 'whatsapp' ? '₹499 link sent on WhatsApp' : '₹499 request ready · show the QR');
    },
    onError: fail,
  });
  const outside = useMutation({
    mutationFn: () => api.post<FirstHireStatus>(`/businesses/${encodeURIComponent(businessId)}/first-hire/paid-outside`, { note, method }),
    onSuccess: () => {
      setNote('');
      setMethod('');
      done('Recorded: ₹499 paid outside the software · counted in the money totals and the books');
    },
    onError: fail,
  });
  const s = q.data;
  const upgrade = useMutation({
    mutationFn: (channel: 'whatsapp' | 'sms') => api.post<FirstHireStatus>(`/placements/${encodeURIComponent(s?.firstPlacement?.code ?? '')}/guarantee-upgrade`, { channel }),
    onSuccess: () => done('Guarantee request sent to the owner'),
    onError: fail,
  });

  if (!s) return null;
  // Businesses that signed before 1.3 and were never marked paid: the old terms. Only Finance and
  // the CEO see the card then, to record a ₹499 paid before the software asked.
  if (!s.required && !s.paid && viewer !== 'ceo' && viewer !== 'finance') return null;
  const busy = plan.isPending || send.isPending || outside.isPending || upgrade.isPending;
  const agent = viewer === 'agent' || viewer === 'ceo';
  const fp = s.firstPlacement;
  const pendingQr = qr ?? (s.payment?.status === 'pending' ? s.payment.qrSvg ?? null : null);

  return (
    // CEO check 5 Dec 2026: a business on an earlier agreement is never asked for the ₹499, so the card
    // does not say "Not paid yet" next to its paid placement fees.
    <Card
      title="First hire"
      aside={
        <StatusPill tone={s.paid ? 'good' : !s.required ? 'muted' : 'warn'}>
          {s.paid ? (s.paidOutside ? 'Paid outside the software' : 'Paid') : !s.required ? 'Not asked · earlier agreement' : 'Not paid yet'}
        </StatusPill>
      }
    >
      <div className="kv" data-testid="first-hire-card">
        <span>Plan</span>
        <span>
          <b>
            {!s.required && !s.paid
              ? `Earlier agreement: the usual fee with the guarantee`
              : s.plan === 'guarantee'
                ? showMoney ? `${s.laterHireFeePercent ?? 15}% with the guarantee` : 'With the guarantee'
                : `${showMoney ? rupees(s.firstHireFeePaise) : 'Starter'} · no replacement`}
          </b>
          {s.planLocked && (s.required || s.paid) ? ' · fixed (first person selected)' : ''}
        </span>
        <span>Payment</span>
        <span>
          {s.paid
            ? `${showMoney ? rupees(s.firstHireFeePaise) : 'First-hire payment'} received ${s.paidAt ? formatDateIST(s.paidAt) : ''}`
            : !s.required
              ? `Earlier agreement${s.agreementVersion ? ` (${s.agreementVersion})` : ''}: the ₹499 is not asked. Record it below only if they paid it.`
              : s.agreementSigned
              ? 'Not paid · no candidate is shown and no interview is booked until it is'
              : 'The owner signs the agreement first, then pays'}
        </span>
        {s.paid && !s.paidOutside && !fp && s.refund.after ? (
          <>
            <span>Refund</span>
            <span>{`Refunded in full if no one is selected by ${formatDateIST(s.refund.after)} (unless ${s.refund.turnDowns} people were turned down)`}</span>
          </>
        ) : null}
        <span>Later hires</span>
        {/* A Manager sees no pricing (4 Dec 2026: no fee percentages, as no rupees). */}
        <span>{showMoney ? `${s.laterHireFeePercent ?? 15}% of the first month's salary${s.gstPercent ? ` + ${s.gstPercent}% GST` : ''}, with the guarantee` : 'The usual fee, with the guarantee'}</span>
        {fp ? (
          <>
            <span>First person</span>
            <span>
              {/* A first person hired before the ₹499 plan (no first-hire plan on the placement) has the usual guarantee. */}
              {fp.code} · {fp.plan === 'starter' ? 'no replacement' : fp.upgradedAt ? `guarantee added ${formatDateIST(fp.upgradedAt)}` : fp.plan === 'guarantee' ? 'with the guarantee' : 'usual fee, with the guarantee'}
              {fp.plan === 'starter' && fp.cannotUpgradeReason ? <span className="sub" style={{ display: 'block' }}>{fp.cannotUpgradeReason}</span> : null}
            </span>
          </>
        ) : null}
      </div>

      {agent && canChoosePlan && s.required && !s.planLocked && s.agreementSigned ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          <Button size="compact" variant={s.plan === 'starter' ? 'primary' : 'secondary'} disabled={busy || s.plan === 'starter'} onClick={() => plan.mutate('starter')}>
            {showMoney ? rupees(s.firstHireFeePaise) : 'Starter'} · no replacement
          </Button>
          <Button size="compact" variant={s.plan === 'guarantee' ? 'primary' : 'secondary'} disabled={busy || s.plan === 'guarantee'} onClick={() => plan.mutate('guarantee')}>
            {s.laterHireFeePercent ?? 15}% · with guarantee
          </Button>
        </div>
      ) : null}

      {agent && s.required && s.agreementSigned && !s.paid && onOwnerLink ? (
        <p className="sub" style={{ marginTop: 12 }} data-testid="first-hire-on-link">The owner pays the ₹499 on his one link. Use “Resend link” above to send it again.</p>
      ) : null}
      {agent && s.required && s.agreementSigned && !s.paid && !onOwnerLink ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
          <Button size="compact" variant="primary" loading={send.isPending} disabled={busy} onClick={() => send.mutate('whatsapp')}>
            {separatePayment ? `Send payment link (${showMoney ? rupees(s.firstHireFeePaise) : 'first hire'})` : 'Send ₹499 link'}
          </Button>
          <Button size="compact" disabled={busy} onClick={() => send.mutate('sms')}>
            Send by SMS
          </Button>
        </div>
      ) : null}
      {agent && pendingQr && !s.paid && !onOwnerLink ? (
        <div style={{ marginTop: 12 }}>
          <p className="sub">The owner can scan this with any UPI app (exact amount and reference inside).</p>
          <div style={{ width: 180 }} dangerouslySetInnerHTML={{ __html: pendingQr }} data-testid="first-hire-qr" />
        </div>
      ) : null}

      {agent && fp?.canUpgrade ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
          <Button size="compact" variant="primary" loading={upgrade.isPending} disabled={busy} onClick={() => upgrade.mutate('whatsapp')}>
            Add the guarantee{showMoney && typeof fp.upgradeDuePaise === 'number' ? ` · ${formatINR(fp.upgradeDuePaise)}` : ''}
          </Button>
          <span className="sub">15% of the salary less the ₹499 already paid · replacements for 60 days from joining</span>
        </div>
      ) : null}

      {(viewer === 'ceo' || viewer === 'finance') && !s.paid ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
          <input
            className="input"
            style={{ flex: '1 1 220px' }}
            placeholder="How and when it was paid (e.g. cash to Sanket, 26 Nov)"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            aria-label="How the ₹499 was paid"
          />
          <select className="input" style={{ flex: '0 1 200px' }} value={method} onChange={(e) => setMethod(e.target.value)} aria-label="Paid by">
            <option value="">Paid by…</option>
            <option value="cash">Cash</option>
            <option value="upi_direct">UPI to the company account</option>
            <option value="bank_transfer">Bank transfer</option>
            <option value="other">Other</option>
          </select>
          <Button size="compact" disabled={busy || note.trim().length < 3 || !method} loading={outside.isPending} onClick={() => outside.mutate()}>
            Record ₹499 paid outside
          </Button>
        </div>
      ) : null}
    </Card>
  );
}
