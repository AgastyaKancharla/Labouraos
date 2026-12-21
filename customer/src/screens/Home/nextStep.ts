import type { BusinessHome, JobSeekerHome, ProfileHome, ReferralHome } from '@/api/types';
import type { MessageKey } from '@/i18n';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';

type T = (key: MessageKey, params?: Record<string, string | number>) => string;

/**
 * App v3 (6 Dec 2026): Home's top card — the ONE thing to do next, its
 * deadline and one big button (research doc "Navigation and Home"). When
 * nothing is due it says so ("we're working on it"). Worked out from the
 * Home answer only, so it never disagrees with the cards below it.
 */
export interface NextStep {
  /** Stable name, for tests and analytics: js-finish, js-offer, biz-result… */
  id: string;
  title: string;
  body: string | null;
  /** A time it must be done by (shown with a countdown). */
  deadline: string | null;
  button: { label: string; route: string } | null;
  /** The partner's share sheet instead of a route. */
  share?: boolean;
  /** Nothing to do now: a calm card. */
  calm: boolean;
}

const step = (over: Partial<NextStep> & Pick<NextStep, 'id' | 'title'>): NextStep => ({ body: null, deadline: null, button: null, calm: false, ...over });

function jobSeeker(home: JobSeekerHome, profileId: string, t: T): NextStep {
  const g = home.guarantee;
  // 21 Dec 2026: he says he paid the ₹499 again — check it, never ask him to pay a second time.
  if (g.status === 'deactivated' && home.payment.status === 'confirming') {
    return step({ id: 'js-confirming', title: t('jsfix.checkingTitle'), body: t('jsfix.checkingBody'), button: { label: t('jsfix.seePayment'), route: routes.verify('registration', profileId) }, calm: true });
  }
  if (g.status === 'deactivated') {
    return step({ id: 'js-pay-again', title: t('next.jsPayAgain', { amount: rupees(home.payment.amountPaise) }), body: t('next.jsPayAgainBody'), button: { label: t('jsHome.payAgain', { amount: rupees(home.payment.amountPaise) }), route: routes.verify('registration', profileId) } });
  }
  if (home.offer) {
    return step({
      id: 'js-offer',
      title: t('next.jsOffer'),
      body: t('jsHome.offerAt', { day: formatDayIst(home.offer.startsAt), time: formatTimeIst(home.offer.startsAt) }),
      deadline: home.offer.replyDueAt,
      button: { label: t('next.jsOfferButton'), route: routes.jobs },
    });
  }
  if (home.interview) {
    return step({
      id: 'js-interview',
      title: t('next.jsInterview', { day: formatDayIst(home.interview.startsAt), time: formatTimeIst(home.interview.startsAt) }),
      body: `${home.interview.businessName} · ${home.interview.address}`,
      deadline: home.interview.startsAt,
      button: { label: t('next.jsInterviewButton'), route: routes.jobs },
    });
  }
  if (home.interviewAccepted) {
    return step({ id: 'js-accepted', title: t('jsHome.acceptedTitle'), body: t('jsHome.acceptedBody'), calm: true });
  }
  const order: (keyof JobSeekerHome['steps'])[] = ['phone', 'profile', 'consent', 'selfie', 'payment', 'idCheck'];
  const notDone = order.find((k) => home.steps[k] !== 'done');
  if (home.payment.status === 'not_paid' && notDone) {
    const label: Record<string, string> = {
      phone: t('jsHome.stepPhone'),
      profile: t('jsHome.stepProfile'),
      consent: t('jsHome.stepConsent'),
      selfie: t('jsHome.stepSelfie'),
      payment: t('jsHome.stepPayment', { amount: rupees(home.payment.amountPaise) }),
      idCheck: t('jsHome.stepId'),
    };
    return step({ id: 'js-finish', title: t('next.finish'), body: label[notDone], button: { label: t('jsHome.continue'), route: routes.verify('registration', profileId) } });
  }
  if (home.idWaitingForTeamLead || home.idPartlyVerified) {
    return step({ id: 'js-id-with-tl', title: t('id.pendingTitle'), body: t('next.waitBody'), calm: true });
  }
  if (g.status === 'waiting_id' || (home.payment.status === 'confirming' && home.steps.idCheck !== 'done')) {
    return step({ id: 'js-id', title: t('next.jsId'), body: t('jsHome.waitingId'), button: { label: t('jsHome.continue'), route: routes.verify('registration', profileId) } });
  }
  if (home.payment.status === 'confirming') {
    return step({ id: 'js-confirming', title: t('jsfix.checkingTitle'), body: t('jsfix.checkingBody'), calm: true });
  }
  if (home.refund && home.refund.status === 'due') {
    return step({ id: 'js-refund', title: t('next.jsRefund', { amount: rupees(home.refund.amountPaise) }), body: t('next.jsRefundBody'), button: { label: t('payout.open'), route: routes.payout } });
  }
  if (g.status === 'placed') {
    return step({ id: 'js-placed', title: t('jsHome.placedTitle'), body: t('jsHome.placed'), button: { label: t('tabs.jobs'), route: routes.jobs }, calm: true });
  }
  return step({ id: 'js-nothing', title: t('next.nothing'), body: t('next.jsNothingBody'), calm: true });
}

function business(home: BusinessHome, profileId: string, t: T): NextStep {
  if (home.suspension) return step({ id: 'biz-suspended', title: t('next.bizSuspended'), body: home.suspension.reason ?? null, calm: true });
  if (home.tracker.agreement !== 'signed') {
    return step({ id: 'biz-agreement', title: t('bizHome.signAgreement'), body: t('next.bizAgreementBody'), button: { label: t('bizHome.signAgreement'), route: routes.verify('business_agreement', profileId) } });
  }
  const due = home.interviews.find((i) => i.state === 'result_due');
  if (due) {
    return step({
      id: 'biz-result',
      title: t('next.bizResult', { name: due.candidate.firstName }),
      body: t('next.bizResultBody'),
      button: { label: t('next.bizResultButton'), route: routes.interviewResult(profileId, due.id) },
    });
  }
  const draft = home.vacancies.find((v) => v.status === 'draft');
  if (draft) {
    return step({ id: 'biz-confirm', title: t('bizHome.confirmVacancy'), body: `${draft.roleTitle || draft.trade}${draft.openings ? ` × ${draft.openings}` : ''}`, button: { label: t('bizHome.confirmVacancy'), route: routes.confirmVacancy(draft.id) } });
  }
  if (home.vacancies.length === 0) {
    return step({ id: 'biz-first-vacancy', title: t('next.bizFirstVacancy'), body: t('next.bizFirstVacancyBody'), button: { label: t('bizHome.addVacancy'), route: routes.addVacancy } });
  }
  const next = [...home.interviews]
    .filter((i) => i.state === 'upcoming' || i.state === 'waiting_for_candidate')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
  if (next) {
    return step({
      id: 'biz-interview',
      title: t('next.bizInterview', { name: next.candidate.firstName, day: formatDayIst(next.startsAt), time: formatTimeIst(next.startsAt) }),
      body: next.trade,
      deadline: next.startsAt,
      button: { label: t('tabs.hiring'), route: routes.hiring },
      calm: true,
    });
  }
  return step({ id: 'biz-nothing', title: t('next.nothing'), body: t('next.bizNothingBody'), calm: true });
}

function partner(home: ReferralHome, profileId: string, t: T): NextStep {
  if (home.paused) return step({ id: 'ref-paused', title: t('refHome.pausedTitle'), body: home.pausedReason ?? t('refHome.paused'), calm: true });
  const order: (keyof ReferralHome['steps'])[] = ['terms', 'selfie', 'idCheck', 'upi'];
  const notDone = order.find((k) => home.steps[k] !== 'done');
  if (notDone) {
    const label: Record<string, string> = { terms: t('refHome.stepTerms'), selfie: t('jsHome.stepSelfie'), idCheck: t('jsHome.stepId'), upi: t('refHome.stepUpi') };
    return step({ id: 'ref-finish', title: t('next.finish'), body: label[notDone], button: { label: t('jsHome.continue'), route: routes.verify('referral_registration', profileId) } });
  }
  if (home.referrals.length === 0 && home.shareLink) {
    return step({ id: 'ref-share', title: t('next.refShare', { amount: rupees(home.money.rewardPaise) }), body: t('next.refShareBody'), button: { label: t('tabs.share'), route: routes.referrals }, share: true });
  }
  return step({ id: 'ref-nothing', title: t('next.nothing'), body: t('next.refNothingBody', { amount: rupees(home.money.rewardPaise) }), button: home.shareLink ? { label: t('tabs.share'), route: routes.referrals } : null, share: !!home.shareLink, calm: true });
}

export function nextStepFor(home: ProfileHome, profileId: string, t: T): NextStep {
  if (home.kind === 'job_seeker') return jobSeeker(home, profileId, t);
  if (home.kind === 'business') return business(home, profileId, t);
  return partner(home, profileId, t);
}
