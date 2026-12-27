import { useQueryClient } from '@tanstack/react-query';
import { BusinessSteps } from '../../screens/shared/BusinessSteps';
import { businessJourneyKey, useBusinessJourney } from '../../screens/shared/BusinessJourneyCard';
import { BusinessPayLinks } from '../../screens/shared/PayLinks/BusinessPayLinks';

/**
 * The business owner's onboarding steps (owner, 20 Dec 2026), on the profile in the call agent's console and in
 * the CEO, Manager and Team Lead portals, with the one "Resend link" under them for the roles that have it
 * (the journey answer says: `canResend`; the route accepts call agents, Team Leads, Managers and the CEO).
 * It replaces the old "Owner's one link" card. A Manager's tracker has no rupee figure.
 */
export function BusinessTracker({ businessId, showMoney = true }: { businessId: string; showMoney?: boolean }) {
  const queryClient = useQueryClient();
  const q = useBusinessJourney(businessId);
  const v = q.data;
  const footer = v?.canResend ? (
    <BusinessPayLinks businessId={businessId} only={['agreement']} onSent={() => void queryClient.invalidateQueries({ queryKey: businessJourneyKey(businessId) })} />
  ) : undefined;
  return <BusinessSteps businessId={businessId} showMoney={showMoney} footer={footer} />;
}
