import { ButtonLink } from '../../../components/Button';
import { CopyLinkButton } from '../../call-agent/_lib/CopyLinkButton';
import { api } from '../../../lib/api/client';
import { formatINR } from '../../../lib/format/money';
import { useScreenPath } from '../../../portals/PortalContext';
import { FormAction } from './kit';
import { ReturnMoney } from './ReturnMoney';
import { SetAside } from './statement';
import { CorrectCredit, VoidCredit } from './creditFix';

/** The parts of a Money in row these actions need. */
export interface WrongAmountRow {
  id: string;
  kind: 'bank_credit' | 'card';
  at: string;
  utr: string | null;
  payerName: string | null;
  payerVpaMasked: string | null;
  remark: string | null;
  for: { paymentId: string; paymentCode: string; type: string } | null;
  expectedPaise: number | null;
  receivedPaise: number;
}

const BUSINESS_TYPES = ['placement_fee', 'replacement_upgrade', 'bypass_charge', 'first_hire_fee', 'guarantee_upgrade', 'position_fee'];

/** "the business" or "the job seeker", from what the payment was for. */
export function payerWord(type: string | null | undefined): string {
  return type && BUSINESS_TYPES.includes(type) ? 'the business' : 'the job seeker';
}

/**
 * S11 (5 Dec 2026): a "Wrong amount" credit on Money in. It is never matched by guess: Finance
 * corrects it if it was typed wrongly, matches it to the right request (Match), returns it to the
 * payer, or sets it aside if it is not Laboura's money. When the payer paid less, the link can be
 * sent again for the full amount (this credit is then returned); when they paid more, it is
 * returned and they pay the exact amount. The words say who paid (business or job seeker).
 * Matching it with the difference kept as paid or owed is an owner decision (not built).
 */
export function WrongAmountActions({ r }: { r: WrongAmountRow }) {
  const to = useScreenPath();
  const who = payerWord(r.for?.type);
  const expected = r.expectedPaise ?? 0;
  const short = r.for !== null && expected > r.receivedPaise;
  return (
    <span className="fin-row-actions">
      {r.kind === 'bank_credit' && (
        <ButtonLink size="compact" to={`${to('FN-Match')}?credit=${encodeURIComponent(r.id)}`}>
          Match
        </ButtonLink>
      )}
      {r.kind === 'bank_credit' && <CorrectCredit c={{ ...r, amountPaise: r.receivedPaise }} />}
      {short && r.for && (
        <FormAction
          label={`Ask ${who} to pay again`}
          size="compact"
          title={`Ask ${who} to pay the full ${formatINR(expected)}`}
          description={`${who === 'the business' ? 'The business' : 'The job seeker'} paid ${formatINR(r.receivedPaise)}, ${formatINR(expected - r.receivedPaise)} less than the ${formatINR(expected)} owed for ${r.for.paymentCode}. The payment link is sent again by SMS and WhatsApp for the full ${formatINR(expected)}; return this ${formatINR(r.receivedPaise)} to the payer.`}
          run={() => api.post(`/payments/${r.for!.paymentId}/resend`)}
          success="Payment link sent again"
        />
      )}
      {short && r.for && (
        <CopyLinkButton quiet copyPath={`/payments/${r.for.paymentId}/resend/copy`} testId="finance-copy-wrong-amount" />
      )}
      {r.kind === 'bank_credit' && <ReturnMoney id={r.id} amountPaise={r.receivedPaise} to={r.payerVpaMasked} />}
      {r.kind === 'bank_credit' && <SetAside id={r.id} amountPaise={r.receivedPaise} />}
      {r.kind === 'bank_credit' && <VoidCredit c={{ ...r, amountPaise: r.receivedPaise }} />}
      {r.for && !short && expected > 0 && (
        <span className="fin-sub">
          Paid {formatINR(r.receivedPaise - expected)} more than the {formatINR(expected)} owed: return it, and {who} pays the exact amount by the link.
        </span>
      )}
    </span>
  );
}
