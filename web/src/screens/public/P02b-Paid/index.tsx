import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../../i18n/I18nProvider';
import { useScreenPath } from '../../../portals/PortalContext';
import { paymentApi, receiptHref } from '../shared/api';
import { dateTimeLabel, rupees, shortDate } from '../shared/format';
import { STEP_SCREEN, useRegistrationStatus, useRegistrationToken } from '../shared/registration';
import { LinkProblem, Loading, Muted, Ok, PaidConfirming, Row } from '../shared/ui';

/**
 * P02b-Paid. Until the ₹499 reaches Laboura's bank this says "Paid —
 * confirming" and checks again every few seconds. Once the bank confirms
 * (rev 211, Consent → Selfie → Payment → ID check): with the ID check still
 * to do it says "Payment received, only your ID check is left" and leads to
 * it; with the ID verified too, registration is complete, the 30 days have
 * started and it shows the date they end.
 */
export default function Paid() {
  const { t, language } = useI18n();
  const token = useRegistrationToken();
  const navigate = useNavigate();
  const to = useScreenPath();
  const status = useRegistrationStatus(token, { poll: true });
  const data = status.data;

  const open = data && !data.otpRequired ? data : null;
  const confirmed = open ? open.payment.state === 'confirmed' : Boolean(data?.otpRequired && data.registrationComplete);
  // Paid with the ID check still to do stays here (the "only your ID check is left" card).
  const idLeft = Boolean(open && open.currentStep === 'id_check' && open.steps.payment && open.stopped === null);
  const wrongStep = open && open.currentStep !== 'complete' && open.currentStep !== 'payment' && !idLeft;
  const reconsent = Boolean(open?.reconsent?.needsReconsent);

  useEffect(() => {
    if (reconsent) navigate(to('P-Reconsent', { token }), { replace: true });
    else if (wrongStep && open) navigate(to(STEP_SCREEN[open.currentStep], { token }), { replace: true });
  }, [reconsent, wrongStep, open, navigate, to, token]);

  if (status.isLoading) return <Loading />;
  if (status.error || !data) return <LinkProblem error={status.error} onRetry={() => void status.refetch()} />;
  if (wrongStep || reconsent) return <Loading />;

  // Owner, 20 Dec 2026: the free registration link ends here without a payment: "your registration is successful".
  const freeDone = open
    ? open.paymentOnLink === false && open.currentStep === 'complete' && !open.steps.payment
    : Boolean(data.otpRequired && data.paymentOnLink === false && data.registered && !data.paymentConfirmed);
  if (freeDone) {
    // Owner, 21 Dec 2026: with the selfie and ID check off the only step was consent; the payment link comes next.
    const consentOnly = open ? open.selfieIdRequired === false : Boolean(data.otpRequired && data.selfieIdRequired === false);
    const words = consentOnly ? 'pub.consentOnly' : 'pub.regDone';
    return (
      <>
        <Ok emoji="✅">{t(`${words}.title`)}</Ok>
        <Muted>{t(`${words}.body`)}</Muted>
        <Muted>{t(`${words}.help`)}</Muted>
      </>
    );
  }

  if (confirmed && idLeft && open) {
    return (
      <>
        <Ok emoji="✅">{t('pub.paid.received', { amount: rupees(open.payment.amountPaise) })}</Ok>
        <div className="card">
          {open.payment.confirmedAt && <Row label={t('pub.paid.confirmedBy')}>{dateTimeLabel(open.payment.confirmedAt, language)}</Row>}
          {open.payment.paymentId && open.receiptToken && (
            <Row label={t('pub.paid.receipt')}>
              <a href={receiptHref({ paymentId: open.payment.paymentId, token: open.receiptToken })} target="_blank" rel="noreferrer">
                {t('pub.paid.viewReceipt')}
              </a>
            </Row>
          )}
        </div>
        <Muted>{t('pub.paid.idLeft')}</Muted>
        <button type="button" className="btn bp full" onClick={() => navigate(to('P01d-IDCheck', { token }))}>
          {t('pub.paid.toId')}
        </button>
      </>
    );
  }

  // Refunded or banned (#204 review): nothing to wait for. Neutral words only — never why.
  if (!open && data.otpRequired && data.registrationClosed) {
    return <Muted>{t('pub.paid.closed')}</Muted>;
  }

  // Reopened without the code (new tab, code ran out) after paying, ID check still to do
  // (29 Nov review): say so and send him to the link's start to type the code.
  if (!open && data.otpRequired && data.paymentConfirmed && !data.registrationComplete) {
    return (
      <>
        <Ok emoji="✅">{t('pub.paid.receivedNoAmount')}</Ok>
        <Muted>{t('pub.paid.idLeft')}</Muted>
        <button type="button" className="btn bp full" onClick={() => navigate(to('P00-Open', { token }))}>
          {t('pub.paid.toId')}
        </button>
      </>
    );
  }

  if (confirmed) {
    return (
      <>
        <Ok emoji="✅">{t('pub.paid.done', { amount: rupees(open?.payment.amountPaise ?? 49900) })}</Ok>
        {open && open.payment.confirmedAt && (
          <div className="card">
            <Row label={t('pub.paid.confirmedBy')}>{dateTimeLabel(open.payment.confirmedAt, language)}</Row>
            {open.payment.guaranteeEndsAt && <Row label={t('pub.paid.daysEnd')}>{shortDate(open.payment.guaranteeEndsAt, language)}</Row>}
            {open.payment.paymentId && open.receiptToken && (
              <Row label={t('pub.paid.receipt')}>
                <a href={receiptHref({ paymentId: open.payment.paymentId, token: open.receiptToken })} target="_blank" rel="noreferrer">
                  {t('pub.paid.viewReceipt')}
                </a>
              </Row>
            )}
            {open.termsCopyUrl ? (
              <Row label={t('pub.paid.terms')}>
                <a href={open.termsCopyUrl} target="_blank" rel="noreferrer">
                  {t('pub.paid.viewTerms')}
                </a>
              </Row>
            ) : null}
          </div>
        )}
        <Muted>{t('pub.paid.next')}</Muted>
      </>
    );
  }

  const reference = open?.payPageToken ?? null;
  return (
    <>
      <PaidConfirming onHint={reference ? (utr) => paymentApi.utrHint(reference, utr) : undefined} />
      {open && (
        <button type="button" className="btn bs full" onClick={() => navigate(to('P02-Payment', { token }))}>
          {t('pub.paid.backToPay')}
        </button>
      )}
    </>
  );
}
