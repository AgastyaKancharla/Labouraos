import { useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { api } from '../../lib/api/client';
import { formatTimeIST } from '../../lib/format/date';
import { formatINR } from '../../lib/format/money';
import { useNow } from '../../lib/useNow';
import { StepLegend, StepRow, type StepDot } from '../call-agent/_registration/kit';
import { useBusinessJourney, type BusinessJourneyView } from './BusinessJourneyCard';

/** "On the page now" when the owner's link page was open in the last 3 minutes (same as the job seeker's list). */
export const ON_PAGE_NOW_MS = 3 * 60_000;

/** The fields of GET /businesses/:id/first-hire this list reads (kept local so the card's type can move on). */
interface FirstHireLite {
  plan: string;
  required: boolean;
  agreementSigned: boolean;
  paid: boolean;
  planLocked: boolean;
  upfrontDue?: boolean;
  firstHireFeePaise?: number;
  laterHireFeePercent?: number;
}

/** The journey fields added on 20 Dec 2026 (link opened / last seen) and the steps the owner's link has. */
type JourneyLite = BusinessJourneyView & {
  linkOpenedAt?: string | null;
  linkLastSeenAt?: string | null;
  steps?: { key: string; done: boolean }[];
};

/**
 * The business owner's onboarding steps with the owner's dots (20 Dec 2026): ○ not opened yet, ◐ opened but not
 * finished, ✓ done. The first row is the link itself. One list for the call agent's saved page and the profile
 * pages, so it reads the same. `showMoney` false (a Manager) removes every rupee figure.
 */
export function BusinessSteps({ businessId, showMoney = true, footer }: { businessId: string; showMoney?: boolean; footer?: ReactNode }) {
  const now = useNow(30_000);
  const journeyQuery = useBusinessJourney(businessId);
  const fh = useQuery({
    queryKey: ['first-hire', businessId],
    queryFn: () => api.get<FirstHireLite>(`/businesses/${encodeURIComponent(businessId)}/first-hire`),
    retry: false,
  });
  const j = journeyQuery.data as JourneyLite | undefined;
  const f = fh.data;
  const steps = j?.steps ?? [];
  const step = (key: string) => steps.find((s) => s.key === key);

  const linkSent = Boolean(j && j.linkState !== 'not_sent');
  const opened = Boolean(j?.linkOpenedAt);
  const onPageNow = Boolean(j?.linkLastSeenAt && now.getTime() - new Date(j.linkLastSeenAt).getTime() < ON_PAGE_NOW_MS);
  const expired = j?.linkState === 'expired';

  const linkDetail = !j
    ? '…'
    : !linkSent
      ? 'Not sent yet'
      : [
          j.linkSentAt ? `Link made ${formatTimeIST(j.linkSentAt)}` : 'Link made',
          opened && j.linkOpenedAt ? `Opened ${formatTimeIST(j.linkOpenedAt)}` : 'Not opened yet',
          onPageNow ? 'On the page now' : null,
          expired ? 'Expired' : null,
        ]
          .filter(Boolean)
          .join(' · ');
  const linkState: StepDot = !linkSent ? 'not_started' : expired && !opened ? 'stuck' : opened ? 'done' : 'not_started';

  /** The step the owner is on, with his link open: half green. */
  const dotFor = (key: string): StepDot => {
    if (step(key)?.done) return 'done';
    return opened && j?.current === key ? 'opened' : 'not_started';
  };
  const detailFor = (key: string, doneText: string, todoText: string) => {
    if (step(key)?.done) return doneText;
    if (opened && j?.current === key) return onPageNow ? 'He is on this step now' : 'Opened, not finished';
    return linkSent ? todoText : 'Send the link first';
  };

  const plan = f?.plan ?? 'starter';
  const feeText = showMoney ? formatINR(f?.firstHireFeePaise ?? 49900) : 'First-hire payment';
  const percent = f?.laterHireFeePercent ?? 15;

  let payment: { state: StepDot; detail: string } | null = null;
  if (f) {
    if (plan === 'full_at_selection') {
      payment = { state: 'done', detail: showMoney ? `Nothing to pay now · ${percent}% at selection` : 'Nothing to pay now · the fee is asked at selection' };
    } else if (f.paid) {
      payment = { state: 'done', detail: showMoney ? `${feeText} paid` : 'First-hire payment received' };
    } else if (opened && j?.current === 'pay') {
      payment = { state: 'opened', detail: onPageNow ? 'He is on this step now' : 'Opened, not finished' };
    } else if (!f.agreementSigned) {
      // `required` is set only when agreement 1.3 is signed, so before signing it says nothing yet.
      payment = { state: 'not_started', detail: 'Not paid · the owner signs first' };
    } else if (!f.required) {
      payment = { state: 'not_started', detail: 'Not asked · earlier agreement' };
    } else {
      payment = { state: 'not_started', detail: 'Not paid · send the payment link after signing' };
    }
  }

  return (
    <div className="reg reg-dots" data-testid="business-steps">
      <div className="reg-panel-head">
        <StepLegend />
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        <StepRow state={linkState} title="Link" detail={linkDetail} />
        <StepRow state={dotFor('sign')} title="1 · Sign the agreement" detail={detailFor('sign', 'Signed', 'Not signed yet')} />
        {step('proofs') ? <StepRow state={dotFor('proofs')} title="2 · Owner ID and proofs" detail={detailFor('proofs', 'Added', 'Not added yet')} /> : null}
        {step('vacancies') ? <StepRow state={dotFor('vacancies')} title={`${step('proofs') ? 3 : 2} · Confirm vacancies`} detail={detailFor('vacancies', 'Confirmed', 'Not confirmed yet')} /> : null}
        {payment ? (
          <StepRow
            state={payment.state}
            title={`${2 + (step('proofs') ? 1 : 0) + (step('vacancies') ? 1 : 0)} · Payment`}
            detail={payment.detail}
          />
        ) : null}
      </ul>
      {footer}
    </div>
  );
}
