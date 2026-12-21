import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { api } from '../../../lib/api/client';
import { formatDateIST, formatDateTimeIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useScreenPath } from '../../../portals/PortalContext';
import { qk, useJobSeekerStatus, type JobSeekerStatus } from '../_registration/api';
import { AgentScriptBox } from '../_registration/AgentScriptBox';
import { JobSeekerSteps } from '../_registration/JobSeekerSteps';
import { GENDERS, SHIFT_PREFERENCES } from '../_registration/options';
import '../_registration/registration.css';

/**
 * Registration step panel — designs CA08b-Registered (saved, nothing sent),
 * CA08c-InProgress (ticks update live while he works through the link) and
 * CA08f-Active (every step green, 30 days running). Owner, 20 Dec 2026: two
 * links. "Send registration link" is free (consent → selfie → ID check);
 * "Send payment link" goes by hand once consent and the selfie are done, when a
 * job is found, and opens at the ₹499. Paid with the ID check open still shows
 * "Paid, waiting for ID". Polls every 5 s until the registration is complete.
 */
const NEXT_STEP_LABEL: Record<JobSeekerStatus['nextStep'], MessageKey> = {
  consent: 'reg.status.step.consent',
  selfie: 'reg.status.step.selfie',
  id_check: 'reg.status.step.idCheck',
  payment: 'reg.status.step.payment',
  complete: 'reg.status.step.idCheck',
};

export default function RegistrationProgress() {
  const t = useT();
  const { id = '' } = useParams();
  const to = useScreenPath();
  const queryClient = useQueryClient();
  const status = useJobSeekerStatus(id);
  const [sent, setSent] = useState<{ expiresAt: string } | null>(null);
  const [paySent, setPaySent] = useState<{ expiresAt: string } | null>(null);
  const [preview, setPreview] = useState(false);

  // Rev 211: "Send on WhatsApp" (SMS as backup) or "Send by SMS"; the line under the buttons says which carried it.
  const sendLink = (channel: 'whatsapp' | 'sms') => api.post<{ expiresAt: string }>('/consent/links', { jobSeekerId: status.data!.id, channel, kind: 'registration' });
  const sendPaymentLink = (channel: 'whatsapp' | 'sms') => api.post<{ expiresAt: string }>('/consent/links', { jobSeekerId: status.data!.id, channel, kind: 'payment' });
  const afterSend = (res: unknown) => {
    setSent(res as { expiresAt: string });
    void queryClient.invalidateQueries({ queryKey: qk.jobSeeker(id) });
  };
  const afterPaySend = (res: unknown) => {
    setPaySent(res as { expiresAt: string });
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
  // Owner, 20 Dec 2026: the payment link can go once consent and the selfie are done (the ID check may still be open).
  const reachedPayment = [steps.consent, steps.selfie].every((step) => step.state === 'done');
  const paid = steps.payment.state === 'done';
  const registered = reachedPayment && steps.idCheck.state === 'done';
  // The free registration link carries on at the first of consent, selfie and ID check not done.
  const registrationNext: JobSeekerStatus['nextStep'] = steps.consent.state !== 'done' ? 'consent' : steps.selfie.state !== 'done' ? 'selfie' : steps.idCheck.state !== 'done' ? 'id_check' : 'complete';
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
            : t('reg.status.registeredNotPaid', { name: s.name })}
        </div>
      ) : linkLiveUntil ? (
        <div className="ok" role="status">
          ✓ {t('reg.status.linkSent', { phone: s.phone, until: formatDateTimeIST(linkLiveUntil) })}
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
          <ButtonLink to={to('CA04-Profile', { id: s.id })}>{t('reg.status.edit')}</ButtonLink>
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

        <div className="reg-actions" style={{ marginTop: 14 }}>
          {s.stage === 'active' ? (
            <ButtonLink variant="primary" to={to('CA03-Home')}>
              {t('reg.backHome')}
            </ButtonLink>
          ) : (
            <>
              {!registered && (
                <SendLinkButtons
                  label={anySent ? t('reg.status.resendFrom', { step: t(NEXT_STEP_LABEL[registrationNext]) }) : t('reg.status.sendLink')}
                  run={sendLink}
                  onSent={afterSend}
                  memoryKey={`registration:${s.id}`}
                />
              )}
              {reachedPayment && !paid ? (
                <>
                  <SendLinkButtons label={t('reg.status.sendPaymentLink')} run={sendPaymentLink} onSent={afterPaySend} memoryKey={`payment:${s.id}`} />
                  <ButtonLink to={to('CA08e-OtherPayer', { id: s.id })}>{t('reg.status.otherNumber')}</ButtonLink>
                </>
              ) : !paid ? (
                <span className="muted" data-testid="payment-link-waiting">{t('reg.status.paymentLinkWaiting')}</span>
              ) : null}
              <Button onClick={() => setPreview(true)}>{t(`reg.status.preview.${pronoun}`)}</Button>
            </>
          )}
        </div>
        <p className="muted" style={{ marginTop: 10 }}>
          {s.stage === 'active'
            ? t('reg.status.activeNote', { name: s.name.split(/\s+/)[0], date: s.guaranteeEndsAt ? formatDateIST(s.guaranteeEndsAt) : '–' })
            : reachedPayment && !paid
              ? t('reg.status.paymentLinkNote', { name: s.name.split(/\s+/)[0] })
              : anySent
                ? t('reg.status.resendNote')
                : t('reg.status.sendNoteFree')}
        </p>
      </Card>


      <Modal open={preview} onClose={() => setPreview(false)} title={t(`reg.status.preview.${pronoun}`)}>
        <ol className="reg-preview">
          <li>
            <strong>{t('reg.status.step.consent')}</strong> — {t('reg.preview.consent')}
          </li>
          <li>
            <strong>{t('reg.status.step.selfie')}</strong> — {t('reg.preview.selfie')}
          </li>
          <li>
            <strong>{t('reg.status.step.idCheck')}</strong> — {t('reg.preview.id')}
          </li>
          <li>
            <strong>{t('reg.status.step.payment')}</strong> — {t('reg.preview.payment')}
          </li>
        </ol>
        <p className="muted">{t('reg.preview.note')}</p>
        <p className="muted">{t('reg.preview.noteFree')}</p>
      </Modal>
    </div>
  );
}
