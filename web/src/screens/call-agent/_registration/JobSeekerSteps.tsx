import type { ReactNode } from 'react';
import { ButtonLink } from '../../../components/Button';
import { useT } from '../../../i18n/I18nProvider';
import { formatTimeIST } from '../../../lib/format/date';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { PartlyVerifiedBox } from '../../shared/PartlyVerifiedBox';
import type { JobSeekerStatus, Step } from './api';
import { StepLegend, StepRow, type StepDot } from './kit';
import { PAYER_RELATIONS } from './options';

/** "On the page now" when his link page was open in the last 3 minutes. */
export const ON_PAGE_NOW_MS = 3 * 60_000;

type StepKey = 'consent' | 'selfie' | 'idCheck' | 'payment';

/**
 * The step a person is on, on the link he has (owner, 20 Dec 2026): the free registration link
 * goes consent → selfie → ID check; a payment link or an older link with both goes
 * consent → selfie → ₹499 → ID check (owner, 21 Dec 2026: a payment link sent before consent and
 * the selfie does them first; with both done it opens at the ₹499).
 */
export function stepOnLink(s: Pick<JobSeekerStatus, 'steps' | 'latestLink'> & { selfieIdRequired?: boolean }): StepKey | null {
  const { steps } = s;
  const open = (k: StepKey) => steps[k].state !== 'done';
  const kind = s.latestLink?.kind ?? 'registration';
  // Owner, 21 Dec 2026: a consent-only link has no selfie and no ID check.
  const order: StepKey[] =
    s.selfieIdRequired === false
      ? kind === 'registration' ? ['consent'] : ['consent', 'payment']
      : kind === 'registration' ? ['consent', 'selfie', 'idCheck'] : ['consent', 'selfie', 'payment', 'idCheck'];
  return order.find(open) ?? null;
}

/**
 * The job seeker's registration steps with the owner's dots (20 Dec 2026): ○ not opened yet,
 * ◐ opened but not finished, ✓ done. The first row is the link itself: sent, opened, on the page now.
 * One list for the call agent's registration page and the profile (CA08c, CA04), so it reads the same.
 */
export function JobSeekerSteps({ s, footer, showMoney = true }: { s: JobSeekerStatus; footer?: ReactNode; showMoney?: boolean }) {
  const t = useT();
  const to = useScreenPath();
  // The Manager and Team Lead portals have no signed-consent page: no button there, and no throw (profile layout, 20 Dec 2026).
  const consentPath = (() => {
    try {
      return to('CA08d-SignedConsent', { id: s.id });
    } catch {
      return null;
    }
  })();
  const now = useNow(30_000);
  const { steps } = s;
  const link = s.latestLink ?? null;
  const anySent = Boolean(link) || Boolean(s.registrationLinkExpiresAt) || s.stage !== 'registered';
  const opened = Boolean(link?.openedAt);
  const onPageNow = Boolean(link?.lastSeenAt && now.getTime() - new Date(link.lastSeenAt).getTime() < ON_PAGE_NOW_MS);
  const current = opened ? stepOnLink(s) : null;
  const askedSelfieId = s.selfieIdRequired !== false;
  const showSelfie = askedSelfieId || steps.selfie.state === 'done';
  const showId = askedSelfieId || steps.idCheck.state === 'done';
  // Rows are numbered in the order shown (1 consent, then the selfie / ID rows that show, then the ₹499).
  const shown: StepKey[] = ['consent', ...(showSelfie ? (['selfie'] as StepKey[]) : []), ...(showId ? (['idCheck'] as StepKey[]) : []), 'payment'];
  const numberOf = (key: StepKey) => shown.indexOf(key) + 1;
  const time = (step: Step) => (step.time ? formatTimeIST(step.time) : null);
  const notSent = t('reg.status.notSent');

  /** Not started, but he opened his link and this is the step it is on: half green. */
  const dot = (key: StepKey): StepDot => (steps[key].state === 'not_started' && current === key ? 'opened' : steps[key].state);
  const openedText = onPageNow ? t('reg.dots.onItNow') : t('reg.dots.openedNotDone');

  const linkKindText = link ? t(link.kind === 'payment' ? 'reg.dots.kind.payment' : link.kind === 'registration' ? 'reg.dots.kind.registration' : 'reg.dots.kind.full') : null;
  const phoneText = s.phone.startsWith('+') ? s.phone : `+91 ${s.phone}`;
  const linkDetail = !link
    ? [phoneText, anySent ? t('reg.dots.linkUnknown') : notSent].join(' · ')
    : [
        phoneText,
        linkKindText,
        t('reg.dots.sentAt', { time: formatTimeIST(link.sentAt) }),
        link.openedAt ? t('reg.dots.openedAt', { time: formatTimeIST(link.openedAt) }) : t('reg.dots.notOpened'),
        onPageNow ? t('reg.dots.onPageNow') : null,
        !link.live ? t('reg.dots.expired') : null,
      ]
        .filter(Boolean)
        .join(' · ');

  const consentDetail =
    steps.consent.state === 'done'
      ? [t('reg.status.consentDone', { n: s.consent.requiredGiven }), s.stage !== 'active' ? t(s.consent.promotions ? 'reg.status.offersYes' : 'reg.status.offersNo') : null, time(steps.consent)].filter(Boolean).join(' · ')
      : steps.consent.state === 'in_progress'
        ? t('reg.status.consentPartial', { n: s.consent.requiredGiven, total: s.consent.requiredTotal })
        : current === 'consent'
          ? openedText
          : anySent
            ? t('reg.dots.notYet')
            : notSent;
  const plainDetail = (key: StepKey, doneText: string) => {
    const step = steps[key];
    if (step.state === 'done') return [doneText, time(step)].filter(Boolean).join(' · ');
    if (step.state === 'stuck') return t('reg.status.stuck', { reason: step.reason ?? t('reg.status.stuckUnknown') });
    if (step.state === 'in_progress') return step.reason ?? t('reg.status.inProgress');
    if (current === key) return openedText;
    return anySent ? t('reg.dots.notYet') : notSent;
  };
  const relation = s.paymentOnlyLink?.relation ? PAYER_RELATIONS.find((r) => r.value === s.paymentOnlyLink!.relation) : undefined;
  const payerText = s.paymentOnlyLink
    ? t('reg.status.payer', { who: relation ? t(relation.label).toLowerCase() : t('reg.status.someoneElse'), phone: s.paymentOnlyLink.payerPhone ?? '' })
    : null;
  const paymentDetail = (() => {
    const p = steps.payment;
    if (p.state === 'done') {
      const at = s.paymentConfirmedAt ?? p.time;
      return [s.paymentOnlyLink?.used ? payerText : null, at ? t('reg.status.bankConfirmed', { time: formatTimeIST(at) }) : t('reg.status.bankConfirmedNoTime')].filter(Boolean).join(' · ');
    }
    if (p.state === 'confirming') return t('reg.status.paidConfirming');
    if (p.state === 'stuck') return t('reg.status.stuck', { reason: p.reason ?? t('reg.status.stuckUnknown') });
    if (s.paymentOnlyLink?.live) return t('reg.status.otherPayerLive', { payer: payerText ?? '', time: formatTimeIST(s.paymentOnlyLink.expiresAt) });
    if (p.state === 'in_progress') return t('reg.status.paymentWaiting');
    if (current === 'payment') return openedText;
    return t('reg.dots.paymentByHand');
  })();

  return (
    <div className="reg reg-dots" data-testid="job-seeker-steps">
      <div className="reg-panel-head">
        <StepLegend />
      </div>
      <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        <StepRow state={!link ? (anySent ? 'opened' : 'not_started') : opened ? 'done' : 'not_started'} title={t('reg.dots.link')} detail={linkDetail} />
        <StepRow
          state={dot('consent')}
          title={`${numberOf('consent')} · ${t('reg.status.step.consent')}`}
          detail={consentDetail}
          action={steps.consent.state === 'done' && consentPath ? <ButtonLink to={consentPath}>{t('reg.status.viewConsent')}</ButtonLink> : undefined}
        />
        {/* Owner, 21 Dec 2026: on a consent-only link the selfie and ID rows show only when they were really done (history, never faked). */}
        {showSelfie && <StepRow state={dot('selfie')} title={`${numberOf('selfie')} · ${t('reg.status.step.selfie')}`} detail={plainDetail('selfie', s.stage === 'active' ? '' : t('reg.status.selfieDone'))} />}
        {showId && <StepRow state={dot('idCheck')} title={`${numberOf('idCheck')} · ${t('reg.status.step.idCheck')}`} detail={plainDetail('idCheck', t('reg.status.idDone'))} />}
        <StepRow state={dot('payment')} title={`${numberOf('payment')} · ${showMoney ? t('reg.status.step.payment') : t('profile.step.paymentNoAmount')}`} detail={paymentDetail} />
      </ul>
      <PartlyVerifiedBox info={steps.idCheck.partlyVerified} />
      {footer}
    </div>
  );
}
