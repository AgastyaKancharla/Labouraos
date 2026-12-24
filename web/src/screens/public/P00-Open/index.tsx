import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useT } from '../../../i18n/I18nProvider';
import { useScreenPath } from '../../../portals/PortalContext';
import { registrationApi } from '../shared/api';
import { isGateClosed, PageGateWall } from '../shared/pageGate';
import { registrationSession, STEP_SCREEN, useRegistrationStatus, useRegistrationToken } from '../shared/registration';
import { ActionError, LinkProblem, Loading, Muted, NoSmartphoneHint, OtpBlock, PageTitle, Row, Warn } from '../shared/ui';

/**
 * P00-Open (the SMS link) and P02r-Resume (the same link opened again).
 * Nothing about him shows until he types the code sent to his own number;
 * then a first visit goes straight to consent, and a return visit shows the
 * finished steps and carries on from the first unfinished one.
 */
export default function RegistrationOpen() {
  const t = useT();
  const token = useRegistrationToken();
  const navigate = useNavigate();
  const to = useScreenPath();
  const queryClient = useQueryClient();
  const status = useRegistrationStatus(token);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [verifyError, setVerifyError] = useState<unknown>(null);

  const data = status.data;
  const open = data && !data.otpRequired ? data : null;
  // 4 Dec 2026 (live test): someone on older terms with a step left (e.g. the selfie) reads the updated
  // terms first; accepting them carries on to that step (P-Reconsent → STEP_SCREEN).
  const termsFirst = Boolean(open?.reconsent?.needsReconsent);

  useEffect(() => {
    if (!open) return;
    if (termsFirst) navigate(to('P-Reconsent', { token }), { replace: true });
    else if (open.currentStep === 'complete') navigate(to('P02b-Paid', { token }), { replace: true });
    // 7 Dec: after the code he goes straight to the step where he stopped (the progress already showed before the code).
    else navigate(to(STEP_SCREEN[open.currentStep], { token }), { replace: true });
  }, [open, termsFirst, navigate, to, token]);

  if (status.isLoading) return <Loading />;
  if (status.error || !data) return <LinkProblem error={status.error} onRetry={() => void status.refetch()} />;

  // NO_CODE_PROOF (13 Dec 2026): no code box. Without a WhatsApp Hi from his number the page shows only
  // "Send Hi on WhatsApp" and waits (it asks again every 5 seconds); too many browsers says to ask the agent.
  if (data.otpRequired && data.pageGate && isGateClosed(data)) {
    return <PageGateWall gate={data.pageGate} maskedPhone={data.maskedPhone} onCheck={() => void status.refetch()} checking={status.isFetching} />;
  }

  if (open) return <Loading />;

  const verify = async () => {
    if (!requestId || code.length !== 6) return;
    setVerifying(true);
    setVerifyError(null);
    try {
      const opened = await registrationApi.verifyOtp(token, requestId, code);
      registrationSession.save(token, requestId);
      queryClient.setQueryData(['registration', token, requestId], opened);
      await queryClient.invalidateQueries({ queryKey: ['registration', token] });
    } catch (e) {
      setVerifyError(e);
      setCode('');
    } finally {
      setVerifying(false);
    }
  };

  // Owner, 20 Dec 2026: the free registration link has three steps and no payment (the agent sends the payment link later).
  const free = data.otpRequired && data.paymentOnLink === false;
  // Owner, 21 Dec 2026: with the selfie and ID check off the link shows only the terms (and the ₹499 on a payment link).
  const consentOnly = data.otpRequired && data.selfieIdRequired === false;
  // 23 Dec 2026: the Rs 99 link says Pay Rs 99, not Pay Rs 499 (its own amount; every other link keeps its words).
  const amount = data.otpRequired && data.firstPaymentPaise ? String(Math.round(data.firstPaymentPaise / 100)) : null;
  const payStep2 = amount ? t('pub.open.step2PayAmt', { amount }) : t('pub.open.step2Pay');
  const payStep3 = amount ? t('pub.open.step3PayAmt', { amount }) : t('pub.open.step3');
  const steps: [string, string][] = consentOnly
    ? free
      ? [[t('pub.open.step1'), t('pub.open.min1')]]
      : [
          [t('pub.open.step1'), t('pub.open.min1')],
          [payStep2, t('pub.open.min2')],
        ]
    : free
    ? [
        [t('pub.open.step1'), t('pub.open.min1')],
        [t('pub.open.step2'), t('pub.open.sec30')],
        [t('pub.open.step3Id'), t('pub.open.min1')],
      ]
    : [
        [t('pub.open.step1'), t('pub.open.min1')],
        [t('pub.open.step2'), t('pub.open.sec30')],
        [payStep3, t('pub.open.min2')],
        [t('pub.open.step4'), t('pub.open.min1')],
      ];

  // 7 Dec: someone coming back sees which steps are done and which are left before asking for the code.
  const progress = data.otpRequired ? data.progress : undefined;
  const flags = progress
    ? consentOnly
      ? free ? [progress.consent] : [progress.consent, progress.payment]
      : free ? [progress.consent, progress.selfie, progress.idCheck] : [progress.consent, progress.selfie, progress.payment, progress.idCheck]
    : [];
  const doneCount = flags.filter(Boolean).length;
  const returning = doneCount > 0;
  const complete = data.otpRequired && (data.registrationComplete || (free && data.registered));
  const tag = (isDone: boolean) => (isDone ? <span className="tag tg">{t('pub.resume.done')}</span> : <span className="tag tn">{t('pub.resume.toDo')}</span>);

  return (
    <>
      <PageTitle emoji="👋">{returning ? t('pub.open.welcomeBack') : t('pub.open.title')}</PageTitle>
      <Muted>
        {consentOnly
          ? returning
            ? t('pub.open.progressIntroConsentOnly', { done: doneCount, total: steps.length })
            : t(free ? 'pub.open.introConsentOnly' : 'pub.open.introConsentPay')
          : returning
            ? t(free ? 'pub.open.progressIntroFree' : 'pub.open.progressIntro', { done: doneCount })
            : t(free ? 'pub.open.introFree' : 'pub.open.intro')}
      </Muted>
      {data.otpRequired && data.termsUpdateDue ? (
        <Warn>{t('pub.open.termsUpdated')}</Warn>
      ) : (
        complete && <Warn>{t('pub.open.alreadyComplete')}</Warn>
      )}
      <div className="card lb-pub-steps">
        {steps.map(([label, time], index) => {
          const isDone = flags[index] ?? false;
          return (
            <Row key={label} label={label}>
              {returning ? tag(Boolean(isDone)) : <span className="sub">{time}</span>}
            </Row>
          );
        })}
      </div>
      <OtpBlock
        maskedPhone={data.maskedPhone}
        send={(channel) => registrationApi.sendOtp(token, channel)}
        requestId={requestId}
        onRequestId={setRequestId}
        code={code}
        onCode={setCode}
        invalid={Boolean(verifyError)}
        hint={<NoSmartphoneHint text={t('pub.open.noSmartphone')} />}
      />
      <ActionError error={verifyError} />
      {requestId && (
        <button type="button" className="btn bp full" disabled={code.length !== 6 || verifying} aria-busy={verifying || undefined} onClick={() => void verify()}>
          {t('common.continue')}
        </button>
      )}
    </>
  );
}
