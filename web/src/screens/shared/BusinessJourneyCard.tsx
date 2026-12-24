import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Card } from '../../components/Card';
import { StatusPill } from '../../components/Badge';
import { SendLinkButtons } from '../../components/SendLinkButtons';
import { api } from '../../lib/api/client';
import { CopyLinkButton } from '../call-agent/_lib/CopyLinkButton';
import { formatDateIST } from '../../lib/format/date';

/** GET /businesses/:id/journey (src/modules/business-journey): where the owner is on his one link. */
export interface BusinessJourneyView {
  businessId: string;
  /** The journey began and the owner has not finished it. */
  active: boolean;
  done: boolean;
  current: 'sign' | 'proofs' | 'vacancies' | 'pay' | 'done';
  index: number;
  total: number;
  ownerIsOn: string;
  stepLabel: string;
  canResend: boolean;
  linkState: 'not_sent' | 'live' | 'expired';
  linkSentAt: string | null;
  /** The vacancies the owner confirms on his link: no separate confirmation link for them. */
  coveredVacancyIds: string[];
  /** The separate ₹499 "send payment link" is hidden while the owner is on his link. */
  hidesFirstHireLink: boolean;
  /** Owner, 20 Dec 2026: the office's link is sign-up only; the payment link is sent separately (older servers leave it out). */
  onboardingOnly?: boolean;
  paymentLink?: { separate: boolean; canSend: boolean; paid: boolean };
  /** 20 Dec 2026: the plan the agent picked; payAtSelection = nothing to pay now (15% is asked at selection). */
  firstHirePlan?: 'starter' | 'guarantee' | 'full_at_selection';
  payAtSelection?: boolean;
}

export const businessJourneyKey = (businessId: string) => ['business-journey', businessId];

export function useBusinessJourney(businessId: string | undefined) {
  return useQuery({
    queryKey: businessJourneyKey(businessId ?? ''),
    queryFn: () => api.get<BusinessJourneyView>(`/businesses/${encodeURIComponent(businessId!)}/journey`),
    enabled: Boolean(businessId),
    // The owner moves on his own phone: look again now and then.
    refetchInterval: (q) => (q.state.data?.done ? false : 20000),
    retry: false,
  });
}

/**
 * One link for the whole business onboarding (owner decision, 16 Dec 2026). Wherever an agent or a senior sees
 * a business: the step the owner is on ("Owner is on: Pay ₹499") and the one "Resend link" for the whole journey.
 * Call agents and Team Leads, Managers and the CEO all have it (the route accepts them).
 */
export function BusinessJourneyCard({ businessId }: { businessId: string }) {
  const queryClient = useQueryClient();
  const q = useBusinessJourney(businessId);
  const v = q.data;
  if (!v) return null;
  const linkText = v.linkState === 'not_sent' ? 'No link sent yet' : v.linkState === 'expired' ? 'Link expired: send a new one' : v.linkSentAt ? `Link sent ${formatDateIST(v.linkSentAt)}` : 'Link sent';
  return (
    <Card
      title="Owner's one link"
      aside={<StatusPill tone={v.done ? 'good' : 'warn'}>{v.done ? 'Finished' : `Step ${Math.min(v.index, v.total)} of ${v.total}`}</StatusPill>}
    >
      <div className="kv" data-testid="business-journey-card">
        <span>Where he is</span>
        <span><b>{v.ownerIsOn}</b></span>
        <span>The link</span>
        <span>{v.done ? 'Nothing left to send' : linkText}</span>
      </div>
      {v.canResend ? (
        <div className="reg-links">
        <SendLinkButtons
          label={v.linkState === 'not_sent' ? 'Send link' : 'Resend link'}
          testId="journey-resend"
          memoryKey={`business-journey:${businessId}`}
          run={(channel) => api.post(`/businesses/${encodeURIComponent(businessId)}/journey/resend`, { channel })}
          onSent={() => void queryClient.invalidateQueries({ queryKey: businessJourneyKey(businessId) })}
        />
        <CopyLinkButton businessId={businessId} testId="journey-copy-link" />
        </div>
      ) : null}
    </Card>
  );
}
