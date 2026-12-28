import { notSent } from '../../../components/SendLinkButtons';
import { useState } from 'react';
import { JobSeekerPayLinks } from '../../shared/PayLinks/JobSeekerPayLinks';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { formatDateIST, formatDateTimeIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { usePortalHome, useScreenPath } from '../../../portals/PortalContext';
import { qk, useJobSeekerStatus } from '../_registration/api';
import { AgentScriptBox } from '../_registration/AgentScriptBox';
import { useIsSeniorPortal } from '../../shared/HandledByPicker';
import { JobSeekerSteps } from '../_registration/JobSeekerSteps';
import { GENDERS, SHIFT_PREFERENCES } from '../_registration/options';
import '../_registration/registration.css';

/**
 * Registration step panel — designs CA08b-Registered (saved, nothing sent),
 * CA08c-InProgress (ticks update live while he works through the link) and
 * CA08f-Active (every step green, 30 days running). Owner, 20 Dec 2026: two
 * links. "Send consent link" is free (consent → selfie → ID check);
 * "Send ₹99 payment link" (22 Dec 2026) is the only payment button; a field agent's own link keeps the ₹499.
 * Owner, 21 Dec 2026: both show side by side from the start, until he has paid;
 * a payment link sent before consent and the selfie takes him through them
 * first, then the ₹499. Paid with the ID check open still shows "Paid, waiting
 * for ID". Polls every 5 s until the registration is complete.
 */
export default function RegistrationProgress() {
  const t = useT();
  const { id = '' } = useParams();
  const to = useScreenPath();
  const home = usePortalHome();
  // The CEO, Manager and Team Lead portals have their own profile page (no CA04-Profile there).
  const senior = useIsSeniorPortal();
  const queryClient = useQueryClient();
  const status = useJobSeekerStatus(id);
  const [sent, setSent] = useState<{ expiresAt: string } | null>(null);
  const [paySent, setPaySent] = useState<{ expiresAt: string } | null>(null);
  // Which link the agent sent last on this page: the line at the top says that one.
  const [lastSentKind, setLastSentKind] = useState<'registration' | 'payment' | null>(null);
  const [preview, setPreview] = useState(false);

  // 28 Dec 2026: "✓ … link sent" only after a send from this page really went; a link row alone proves nothing.
  const afterSend = (res: unknown) => {
    if (notSent(res)) return void queryClient.invalidateQueries({ queryKey: qk.jobSeeker(id) });
    setSent(res as { expiresAt: string });
    setLastSentKind('registration');
    void queryClient.invalidateQueries({ queryKey: qk.jobSeeker(id) });
  };
  const afterPaySend = (res: unknown) => {
    if (notSent(res)) return void queryClient.invalidateQueries({ queryKey: qk.jobSeeker(id) });
    setPaySent(res as { expiresAt: string });
    setLastSentKind('payment');
    void queryClient.invalidateQueries({ queryKey: qk.jobSeeker(id) });
  };

  if (status.isLoading) {
    return (
      <div className="reg">
        <TopBar icon="checkRegistrations" iconTone="cyan" title={t('screen.CA08c-InProgress')} />
        <SkeletonCard height={120} />
        <SkeletonCard height={320} />
      </div>
    );
  }
  if (status.error || !status.data) {
    return (
      <div className="reg">
        <TopBar icon="checkRegistrations" iconTone="cyan" title={t('screen.CA08c-InProgress')} />
        <ErrorState error={status.error} onRetry={() => void status.refetch()} />
      </div>
    );
  }

  const s = status.data;
  const { steps } = s;
  const pronoun = s.gender === 'male' ? 'he' : s.gender === 'female' ? 'she' : 'they';
  const genderLabel = GENDERS.find((g) => g.value === s.gender);
  const shiftLabel = SHIFT_PREFERENCES.find((g) => g.value === s.shiftPreference);
  const tradeText = s.trades
    .map((tr) => `${tr.trade} ${t('reg.status.years', { n: tr.yearsExperience })}${tr.listed ? '' : ` (${t('reg.status.newTrade')})`}`)
    .join(' · ');
  const salaryText =
    s.minSalary !== undefined && s.maxSalary !== undefined
      ? `${formatINR(s.minSalary)}–${formatINR(s.maxSalary).replace('₹', '')}/${s.salaryPeriod === 'daily' ? t('reg.per.dayShort') : t('reg.per.monthShort')}`
      : null;
  const summary = [
    tradeText,
    s.locality ? t('reg.status.travel', { area: s.locality, km: s.travelDistanceKm ?? 0 }) : null,
    salaryText,
    shiftLabel ? t('reg.status.shift', { shift: t(shiftLabel.label) }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  // Owner, 21 Dec 2026: the payment link can go from the start, beside the registration link, until he has paid.
  // Owner, 21 Dec 2026: on a consent-only link (switch off) consent is the whole registration; no selfie, no ID check.
  const selfieId = s.selfieIdRequired !== false;
  const consentAndSelfieDone = [steps.consent, ...(selfieId ? [steps.selfie] : [])].every((step) => step.state === 'done');
  const paid = steps.payment.state === 'done';
  const registered = consentAndSelfieDone && (selfieId ? steps.idCheck.state === 'done' : true);
  const paidWaitingForId = s.stage === 'paid_waiting_id';
  const linkLiveUntil = sent?.expiresAt ?? s.registrationLinkExpiresAt;
  const anySent = Boolean(linkLiveUntil) || s.stage !== 'registered';
  return (
    <div className="reg">
      <TopBar icon="checkRegistrations" iconTone="cyan" title={t('screen.CA08c-InProgress')} />
      {s.stage === 'active' ? (
        <div className="ok" role="status">
          ✓ {t('reg.status.complete', { name: s.name })}
        </div>
      ) : paidWaitingForId ? (
        <div className="ok" role="status" data-testid="paid-waiting-id">
          {t('reg.status.paidWaitingId', { name: s.name })}
        </div>
      ) : registered && !paid ? (
        <div className="ok" role="status" data-testid="registered-not-paid">
          {paySent
            ? `✓ ${t('reg.status.paymentLinkSent', { phone: s.phone, until: formatDateTimeIST(paySent.expiresAt) })}`
            : t(selfieId ? 'reg.status.registeredNotPaid' : 'reg.status.consentDoneNotPaid', { name: s.name })}
        </div>
      ) : paySent && lastSentKind === 'payment' ? (
        <div className="ok" role="status">
          ✓ {t('reg.status.paymentLinkSent', { phone: s.phone, until: formatDateTimeIST(paySent.expiresAt) })}
        </div>
      ) : sent ? (
        <div className="ok" role="status">
          ✓ {t('reg.status.linkSent', { phone: s.phone, until: formatDateTimeIST(sent.expiresAt) })}
        </div>
      ) : linkLiveUntil ? (
        // After a copy, a send that did not go, or a reload: a link is live, but this page cannot say it was sent.
        <div className="muted" role="status" data-testid="latest-link">
          {t('reg.status.latestLink', { until: formatDateTimeIST(linkLiveUntil) })}
        </div>
      ) : (
        <div className="ok" role="status">
          ✓ {t('reg.status.saved', { name: s.name, code: s.code })}
        </div>
      )}

      <Card className="reg-summary" as="div">
        <span>
          <span className="nm">
            {[s.name, s.age !== null ? String(s.age) : null, genderLabel ? t(genderLabel.label) : null].filter(Boolean).join(' · ')}
          </span>
          <span className="sub">{summary}</span>
        </span>
        {/* 3 Dec: a paid job seeker's profile is locked (ask the Team Lead), so no link that leads nowhere. */}
        {s.editLocked ? (
          <span className="sub" data-testid="edit-locked">
            {t('reg.status.editLocked')}
          </span>
        ) : (
          <ButtonLink to={to(senior ? 'C-JobSeeker' : 'CA04-Profile', { id: s.id })}>{t('reg.status.edit')}</ButtonLink>
        )}
      </Card>

      {/* Owner, 20 Dec 2026: what to tell him on the call, with his ID. */}
      {s.stage !== 'active' && (
        <Card as="section" aria-label={t('script.box.title')}>
          <AgentScriptBox kind="job_seeker" code={s.code} />
        </Card>
      )}

      <Card as="section" aria-label={t('reg.status.panel', { name: s.name, code: s.code })}>
        <div className="reg-panel-head">
          <span className="lbl">{t('reg.status.panel', { name: s.name, code: s.code })}</span>
        </div>
        <JobSeekerSteps s={s} />
        {/* Owner, 28 Dec 2026: one button per link, to his own saved numbers only. */}
        <JobSeekerPayLinks jobSeekerId={s.id} onSent={(res, link) => (link === 'consent' ? afterSend(res) : afterPaySend(res))} />

        <div className="reg-actions" style={{ marginTop: 14 }}>
          {s.stage === 'active' ? (
            <ButtonLink variant="primary" to={home}>
              {t('reg.backHome')}
            </ButtonLink>
          ) : (
            <>
              {/* Not the same thing: someone ELSE pays (CA08e), on a number saved on his record. */}
              {!paid && <ButtonLink to={to('CA08e-OtherPayer', { id: s.id })}>{t('reg.status.otherNumber')}</ButtonLink>}
              <Button onClick={() => setPreview(true)}>{t(`reg.status.preview.${pronoun}`)}</Button>
            </>
          )}
        </div>
        {s.stage === 'active' ? (
          <p className="muted" style={{ marginTop: 10 }}>
            {t('reg.status.activeNote', { name: s.name.split(/\s+/)[0], date: s.guaranteeEndsAt ? formatDateIST(s.guaranteeEndsAt) : '–' })}
          </p>
        ) : (
          <>
            {!registered && (
              <p className="muted" style={{ marginTop: 10 }}>
                {anySent ? t('reg.status.resendNote') : t(selfieId ? 'reg.status.sendNoteFree' : 'reg.status.sendNoteConsentOnly')}
              </p>
            )}
            {!paid && (
              <p className="muted" style={{ marginTop: registered ? 10 : 4 }} data-testid="payment-link-note">
                {t(selfieId ? 'reg.status.paymentLinkNote' : 'reg.status.paymentLinkNoteConsentOnly', { name: s.name.split(/\s+/)[0] })}
              </p>
            )}
          </>
        )}
      </Card>


      <Modal open={preview} onClose={() => setPreview(false)} title={t(`reg.status.preview.${pronoun}`)}>
        <ol className="reg-preview">
          <li>
            <strong>{t('reg.status.step.consent')}</strong> — {t('reg.preview.consent')}
          </li>
          {selfieId && (
            <>
              <li>
                <strong>{t('reg.status.step.selfie')}</strong> — {t('reg.preview.selfie')}
              </li>
              <li>
                <strong>{t('reg.status.step.idCheck')}</strong> — {t('reg.preview.id')}
              </li>
            </>
          )}
          <li>
            <strong>{t('reg.status.step.payment')}</strong> — {t('reg.preview.payment')}
          </li>
        </ol>
        <p className="muted">{t('reg.preview.note')}</p>
        <p className="muted">{t(selfieId ? 'reg.preview.noteFree' : 'reg.preview.noteConsentOnly')}</p>
      </Modal>
    </div>
  );
}
