import { useQueryClient } from '@tanstack/react-query';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { api } from '../../../lib/api/client';

/**
 * NB-03 (5 Dec 2026): "Payout details link" (WhatsApp, SMS as backup) wherever Finance meets a refund
 * with no payout details — Refunds and the refund page, not only Payouts. Same endpoint as Payouts.
 */
export function PayoutDetailsLink({ owner }: { owner: { ownerType: string; ownerId: string } }) {
  const queryClient = useQueryClient();
  return (
    <SendLinkButtons
      label="Payout details link"
      run={(channel) => api.post('/payout-accounts/links', { ownerType: owner.ownerType, ownerId: owner.ownerId, channel })}
      onSent={() => void queryClient.invalidateQueries()}
      testId={`payout-link-${owner.ownerId}`}
    />
  );
}
