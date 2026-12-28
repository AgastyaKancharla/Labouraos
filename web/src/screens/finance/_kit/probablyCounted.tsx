import { api } from '../../../lib/api/client';
import { formatINR } from '../../../lib/format/money';
import { FormAction } from './kit';

/** An unlinked bank line that is probably money already counted: a payment recorded as paid outside the app, same amount. */
export interface ProbablyCounted {
  paymentId: string;
  paymentCode: string;
  businessCode: string | null;
}

/**
 * "Probably already counted: PAY-00030 (BZ-00019), link it" (owner, 28 Dec 2026: each rupee once). One click links the line to
 * that payment (POST /finance/bank-credits/:id/link-paid-outside): no second payment is made.
 */
export function ProbablyCountedLink({ creditId, amountPaise, p }: { creditId: string; amountPaise: number; p: ProbablyCounted }) {
  const what = `${p.paymentCode}${p.businessCode ? ` (${p.businessCode})` : ''}`;
  return (
    <span className="fin-row-actions">
      <span className="fin-sub">Probably already counted: {what}</span>
      <FormAction
        label="Link it"
        variant="success"
        size="compact"
        title={`Link ${formatINR(amountPaise)} to ${what}`}
        confirmLabel="Link the credit"
        description="This money is already in Money received, recorded as paid outside the app. Linking marks this bank line as that payment's money: nothing is counted twice. Check it is the same money first. It is logged with your name."
        run={() => api.post(`/finance/bank-credits/${encodeURIComponent(creditId)}/link-paid-outside`, { paymentId: p.paymentId })}
        success={`Linked to ${p.paymentCode}`}
      />
    </span>
  );
}
