import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SendToOtherNumberButton } from './ExtraNumbers';
import { useState } from 'react';
import { StatusPill } from '../../components/Badge';
import { Button } from '../../components/Button';
import { Card } from '../../components/Card';
import { useToast } from '../../components/Toast';
import { api } from '../../lib/api/client';
import { ApiError } from '../../lib/api/errors';
import { formatDateIST } from '../../lib/format/date';
import { formatINR } from '../../lib/format/money';
import { useFeePlanAtSelection } from '../../lib/api/serverFeatures';
import { useBusinessJourney } from './BusinessJourneyCard';
import { CopyLinkButton } from '../call-agent/_lib/CopyLinkButton';

/** The three plans the agent picks (owner, 20 Dec 2026): ₹499 · 15% with ₹499 now · 15% at selection (nothing now). */
export type FirstHirePlan = 'starter' | 'guarantee' | 'full_at_selection';

/** GET /businesses/:id/first-hire (src/modules/first-hire). Managers get it with the money removed. */
export interface FirstHireStatus {
  required: boolean;
  agreementSigned: boolean;
  agreementVersion: string | null;
  plan: FirstHirePlan;
  /** The ₹499 is still due before candidates (false on "15% at selection", where nothing is paid now). Absent on an older server. */
  upfrontDue?: boolean;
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
    plan: FirstHirePlan | null;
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
  // 21 Dec 2026: the server switch FEE_PLAN_AT_SELECTION=off hides the third plan's button (GET /health).
  const atSelectionOffered = useFeePlanAtSelection();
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
    mutationFn: (p: FirstHirePlan) => api.post<FirstHireStatus>(`/businesses/${encodeURIComponent(businessId)}/first-hire/plan`, { plan: p }),
    onSuccess: (_r, p) => done(p === 'guarantee' ? 'First hire set to 15% with the guarantee (₹499 now)' : p === 'full_at_selection' ? 'First hire set to 15% at selection (nothing to pay now)' : 'First hire set to ₹499 (no replacement)'),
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
  const agent = viewer === 'agent' || viewer === 'ceo';
  // Owner, 20 Dec 2026: before the agreement is signed the agent already picks the plan (before sending the link).
  const preSign = !s.required && !s.paid && !s.agreementSigned;
  if (!s.required && !s.paid && viewer !== 'ceo' && viewer !== 'finance' && !(agent && preSign)) return null;
  const busy = plan.isPending || send.isPending || outside.isPending || upgrade.isPending;
  const pct = s.laterHireFeePercent ?? 15;
  const atSelection = s.plan === 'full_at_selection';
  // Nothing is asked now on the third plan; an older server without the field behaves as before.
  const upfrontDue = s.upfrontDue ?? (s.required && !s.paid);
  const fp = s.firstPlacement;
  const pendingQr = qr ?? (s.payment?.status === 'pending' ? s.payment.qrSvg ?? null : null);

  return (
    // CEO check 5 Dec 2026: a business on an earlier agreement is never asked for the ₹499, so the card
    // does not say "Not paid yet" next to its paid placement fees.
    <Card
      title="First hire"
      aside={
        <StatusPill tone={s.paid ? 'good' : preSign ? 'muted' : !s.required ? 'muted' : atSelection ? 'info' : 'warn'}>
          {s.paid ? (s.paidOutside ? 'Paid outside the software' : 'Paid') : preSign ? 'Agreement not signed yet' : !s.required ? 'Not asked · earlier agreement' : atSelection ? 'Pays at selection' : 'Not paid yet'}
        </StatusPill>
      }
    >
      <div className="kv" data-testid="first-hire-card">
        <span>Plan</span>
        <span>
          <b>
            {!s.required && !s.paid && !preSign
              ? `Earlier agreement: the usual fee with the guarantee`
              : atSelection
                ? showMoney ? `${pct}% at selection · with the guarantee` : 'Usual fee at selection · with the guarantee'
                : s.plan === 'guarantee'
                  ? showMoney ? `${pct}% with the guarantee` : 'With the guarantee'
                  : `${showMoney ? rupees(s.firstHireFeePaise) : 'Starter'} · no replacement`}
          </b>
          {s.planLocked && (s.required || s.paid) ? ' · fixed (first person selected)' : ''}
        </span>
        <span>Payment</span>
        <span>
          {s.paid
            ? `${showMoney ? rupees(s.firstHireFeePaise) : 'First-hire payment'} received ${s.paidAt ? formatDateIST(s.paidAt) : ''}`
            : atSelection && (s.required || preSign)
              ? showMoney
                ? `Nothing to pay now · ${pct}% of the selected person's first-month salary${s.gstPercent ? ` (+${s.gstPercent}% GST)` : ' (+GST when on)'} is asked automatically at selection`
                : "Nothing to pay now · the fee is asked automatically at selection"
            : preSign
              ? 'The owner signs the agreement first, then pays'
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
              {fp.code} · {fp.plan === 'starter' ? 'no replacement' : fp.upgradedAt ? `guarantee added ${formatDateIST(fp.upgradedAt)}` : fp.plan === 'guarantee' ? 'with the guarantee' : fp.plan === 'full_at_selection' ? 'with the guarantee (15% at selection)' : 'usual fee, with the guarantee'}
              {fp.plan === 'starter' && fp.cannotUpgradeReason ? <span className="sub" style={{ display: 'block' }}>{fp.cannotUpgradeReason}</span> : null}
            </span>
          </>
        ) : null}
      </div>

      {agent && canChoosePlan && !s.planLocked && (s.required || !s.agreementSigned) ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12 }}>
          <Button size="compact" variant={s.plan === 'starter' ? 'primary' : 'secondary'} disabled={busy || s.plan === 'starter'} onClick={() => plan.mutate('starter')}>
            {showMoney ? `${rupees(s.firstHireFeePaise)} first hire (no guarantee)` : 'Starter first hire (no guarantee)'}
          </Button>
          <Button size="compact" variant={s.plan === 'guarantee' ? 'primary' : 'secondary'} disabled={busy || s.plan === 'guarantee'} onClick={() => plan.mutate('guarantee')}>
            {showMoney ? `${pct}% — ${rupees(s.firstHireFeePaise)} now, rest at selection` : 'Usual fee — part now, rest at selection'}
          </Button>
          {atSelectionOffered || atSelection ? (
            <Button size="compact" variant={atSelection ? 'primary' : 'secondary'} disabled={busy || atSelection} onClick={() => plan.mutate('full_at_selection')}>
              {showMoney ? `${pct}% at selection (nothing now)` : 'Usual fee at selection (nothing now)'}
            </Button>
          ) : null}
        </div>
      ) : null}

      {agent && s.required && s.agreementSigned && !s.paid && upfrontDue && onOwnerLink ? (
        <p className="sub" style={{ marginTop: 12 }} data-testid="first-hire-on-link">The owner pays the ₹499 on his one link. Use “Resend link” above to send it again.</p>
      ) : null}
      {agent && s.required && s.agreementSigned && !s.paid && upfrontDue && !onOwnerLink ? (
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 12, alignItems: 'center' }}>
          <Button size="compact" variant="primary" loading={send.isPending} disabled={busy} onClick={() => send.mutate('whatsapp')}>
            {separatePayment ? `Send payment link (${showMoney ? rupees(s.firstHireFeePaise) : 'first hire'})` : 'Send ₹499 link'}
          </Button>
          <Button size="compact" disabled={busy} onClick={() => send.mutate('sms')}>
            Send by SMS
          </Button>
          <CopyLinkButton copyPath={`/businesses/${encodeURIComponent(businessId)}/first-hire/payment-request/copy`} disabled={busy} testId="first-hire-copy-link" />
          {/* Owner, 21 Dec 2026: once, to another number (a manager or partner); the business's own numbers stay. */}
          <SendToOtherNumberButton subjectType="business" subjectId={businessId} purpose="payment" label="Send to another number" disabled={busy} onSent={() => void queryClient.invalidateQueries({ queryKey: key })} />
        </div>
      ) : null}
      {agent && pendingQr && !s.paid && upfrontDue && !onOwnerLink ? (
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
          <CopyLinkButton copyPath={`/placements/${encodeURIComponent(fp.code)}/guarantee-upgrade/copy`} disabled={busy} testId="guarantee-copy-link" />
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
