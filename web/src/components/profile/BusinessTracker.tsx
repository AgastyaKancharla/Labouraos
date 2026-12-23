import { useQueryClient } from '@tanstack/react-query';
import { api } from '../../lib/api/client';
import { BusinessSteps } from '../../screens/shared/BusinessSteps';
import { businessJourneyKey, useBusinessJourney } from '../../screens/shared/BusinessJourneyCard';
import { SendLinkButtons } from '../SendLinkButtons';
import { SendToOtherNumberButton } from '../../screens/shared/ExtraNumbers';
import { CopyLinkButton } from '../../screens/call-agent/_lib/CopyLinkButton';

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
    <>
      <SendLinkButtons
        label={v.linkState === 'not_sent' ? 'Send link' : 'Resend link'}
        testId="journey-resend"
        memoryKey={`business-journey:${businessId}`}
        run={(channel) => api.post(`/businesses/${encodeURIComponent(businessId)}/journey/resend`, { channel })}
        onSent={() => void queryClient.invalidateQueries({ queryKey: businessJourneyKey(businessId) })}
      />
      {/* 23 Dec 2026: Meta caps the template messages, so the link can be copied and pasted in the owner's chat (nothing is sent). */}
      <CopyLinkButton copyPath={`/businesses/${encodeURIComponent(businessId)}/journey/copy`} testId="journey-copy-link" />
      {/* Owner, 21 Dec 2026: the same link, once, to another number (a saved extra number or a typed one). */}
      <SendToOtherNumberButton subjectType="business" subjectId={businessId} purpose="agreement" label="Send link to another number" onSent={() => void queryClient.invalidateQueries({ queryKey: businessJourneyKey(businessId) })} />
    </>
  ) : undefined;
  return <BusinessSteps businessId={businessId} showMoney={showMoney} footer={footer} />;
}
