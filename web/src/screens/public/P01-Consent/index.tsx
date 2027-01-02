import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../../i18n/I18nProvider';
import { useConsentPageLanguages } from '../../../i18n/LinkLanguage';
import { useScreenPath } from '../../../portals/PortalContext';
import { registrationApi } from '../shared/api';
import { ConsentNotice, LegalSummary, TickDescription, useLegalDocument, YourPaymentBox } from '../shared/legal';
import { STEP_SCREEN, stepTotal, targetStep, useStepGuard } from '../shared/registration';
import type { RegistrationOpen } from '../shared/api';
import { ActionError, Choice, isOtpExpired, LinkProblem, Loading, Muted, PageTitle, StepsBar, Warn } from '../shared/ui';
import { ShortBox } from './ShortBox';

/**
 * P01-Consent: Job Seeker Terms (v1.2, rev 211) — "In short" first, the full
 * terms open in a scrolling box (the ticks unlock at its end, 7 Dec), then the six itemised ticks word for
 * word from Part B (notice 1.2, served by the server). The five required ones
 * are never pre-ticked — she ticks each herself; promotions is optional.
 * Saved the moment she taps "I agree — continue".
 */

export default function Consent() {
  const { t, language } = useI18n();
  useConsentPageLanguages();
  const { token, requestId, status, query, backToStart } = useStepGuard('consent');
  const navigate = useNavigate();
  const to = useScreenPath();
  const queryClient = useQueryClient();
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  // 7 Dec: the ticks stay locked until the full terms have been scrolled to the end.
  const [read, setRead] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const doc = useLegalDocument('job_seeker_terms', Boolean(status));

  if (query.error) return <LinkProblem error={query.error} onRetry={() => void query.refetch()} />;
  if (doc.error) return <LinkProblem error={doc.error} onRetry={() => void doc.refetch()} />;
  if (!status) return <Loading />;
  // A10: under 18 by his date of birth — registration stops here, before any payment.
  if (status.stopped === 'under_18' && !status.steps.payment) {
    return (
      <>
        <StepsBar current={1} total={stepTotal(status)} label={t('pub.consent.stepLabel')} />
        <PageTitle emoji="🤝">{t('pub.consent.title')}</PageTitle>
        <Warn>
          <strong>{t('pub.id.under18Title')}</strong> {t('pub.id.under18Body')}
        </Warn>
      </>
    );
  }
  if (!doc.data) return <Loading />;
  const PURPOSES = doc.data.consents.map((c) => ({ id: c.purpose, title: c.title, text: c.description, required: c.required }));
  // 17 Nov: an item he already gave (and did not withdraw) — on an earlier link — is shown as given, not asked again.
  const given = new Set(status.consentGiven ?? []);
  const toAsk = PURPOSES.filter((p) => !given.has(p.id));
  const someGiven = PURPOSES.some((p) => given.has(p.id));

  const allRequired = toAsk.filter((p) => p.required).every((p) => ticked[p.id]);

  const submit = async () => {
    setSaving(true);
    setError(null);
    try {
      await registrationApi.consent(token, requestId, toAsk.filter((p) => ticked[p.id]).map((p) => p.id), language, doc.data?.hash);
      await queryClient.invalidateQueries({ queryKey: ['registration', token] });
      // Owner, 21 Dec 2026: with the selfie and ID check off the next page is the thank-you (or the ₹499), not the selfie.
      // The fresh status says where he belongs; without it the selfie page's own guard sends him on.
      const fresh = queryClient.getQueryData<RegistrationOpen | { otpRequired: true }>(['registration', token, requestId]);
      const next = fresh && !fresh.otpRequired && fresh.selfieIdRequired === false ? STEP_SCREEN[targetStep(fresh)] : 'P01c-Selfie';
      navigate(to(next, { token }));
    } catch (e) {
      if (isOtpExpired(e)) backToStart();
      else setError(e);
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <StepsBar current={1} total={stepTotal(status)} label={t('pub.consent.stepLabel')} />
      <PageTitle emoji="🤝">{t('pub.consent.title')}</PageTitle>
      {toAsk.length > 0 && <ShortBox numbers={status.inShort} amountOnLinkPaise={status.payment.amountPaise} />}
      {status.paymentLink && <p className="sub" data-testid="payment-link-heading"><strong>{t('pub.consent.paymentLinkHeading')}</strong></p>}
      <Muted>{t('pub.consent.intro')}</Muted>
      <LegalSummary documentKey="job_seeker_terms" summaryHtml={doc.data.summaryHtml} bodyHtml={doc.data.bodyHtml} version={doc.data.version} onRead={toAsk.length > 0 ? () => setRead(true) : undefined} showProgress />
      <YourPaymentBox box={status.yourPayment} />
      {doc.data.consentNotice && <ConsentNotice text={doc.data.consentNotice} />}
      {someGiven && <Muted>{t('pub.consent.givenNote')}</Muted>}
      {PURPOSES.map((p) =>
        given.has(p.id) ? (
          <div key={p.id} className="opt on lb-pub-opt" data-testid={`consent-given-${p.id}`}>
            <span className="lb-pub-opt__text">
              <span>
                {p.title} <span className="tag tg">{t('pub.consent.given')}</span>
              </span>
              <span className="sub">
                <TickDescription documentKey="job_seeker_terms" purpose={p.id} text={p.text} />
              </span>
            </span>
          </div>
        ) : (
          <Choice
            key={p.id}
            checked={Boolean(ticked[p.id])}
            onChange={(checked) => setTicked((prev) => ({ ...prev, [p.id]: checked }))}
            title={p.title}
            description={<TickDescription documentKey="job_seeker_terms" purpose={p.id} text={p.text} />}
            disabled={!read}
          />
        ),
      )}
      {!allRequired && <span className="sub">{t(someGiven ? 'pub.consent.needRest' : 'pub.consent.needFive')}</span>}
      <ActionError error={error} />
      <button type="button" className="btn bp full" disabled={!allRequired || saving} aria-busy={saving || undefined} onClick={() => void submit()}>
        {t('pub.consent.agree')}
      </button>
    </>
  );
}
