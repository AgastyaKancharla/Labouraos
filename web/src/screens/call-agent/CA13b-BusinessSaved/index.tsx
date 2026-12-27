import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CopyLinkButton } from '../_lib/CopyLinkButton';
import { SendLinkButtons } from '../../../components/SendLinkButtons';
import { businessJourneyKey, useBusinessJourney } from '../../shared/BusinessJourneyCard';
import { BusinessSteps } from '../../shared/BusinessSteps';
import { SendToOtherNumberButton } from '../../shared/ExtraNumbers';
import { useToast } from '../../../components/Toast';
import { ApiError } from '../../../lib/api/errors';
import { useBusinessCheckRequired, useFeePlanAtSelection } from '../../../lib/api/serverFeatures';
import { Link, useSearchParams } from 'react-router-dom';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { EmptyState, ErrorState } from '../../../components/ErrorState';
import { Modal } from '../../../components/Modal';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { formatDayMonthIST } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { usePortalHome, useScreenPath } from '../../../portals/PortalContext';
import { qk, useScriptTerms, type BusinessStatus } from '../_registration/api';
import { AgentScriptBox } from '../_registration/AgentScriptBox';
import { CONTACT_ROLES } from '../_registration/options';
import { businessScript } from '../_registration/scripts';
import '../_registration/registration.css';

/**
 * Business saved — design CA13b-BusinessSaved. What is left before
 * candidates can be shown (phone → agreement + recording consent →
 * verification visit → Team Lead approval → verified), and the draft
 * vacancies made from "Staff needed", each finished on CA09. Opened with
 * ?id=<business id or BZ- code>.
 */
export default function BusinessSaved() {
  const t = useT();
  const checkRequired = useBusinessCheckRequired();
  const scriptTerms = useScriptTerms();
  const to = useScreenPath();
  const home = usePortalHome();
  const [params] = useSearchParams();
  const id = params.get('id') ?? '';
  const justSent = params.get('sent') === '1';
  const [preview, setPreview] = useState(false);
  const business = useQuery({
    queryKey: qk.business(id),
    queryFn: () => api.get<BusinessStatus>(`/screens/call-registration/businesses/${encodeURIComponent(id)}`),
    enabled: Boolean(id),
  });

  if (!id) return <div className="reg"><TopBar icon="businesses" iconTone="good" title={t('screen.CA13b-BusinessSaved')} /><EmptyState emoji="🏪" title={t('reg.biz.noneOpen')} /></div>;
  if (business.isLoading) return <div className="reg"><TopBar icon="businesses" iconTone="good" title={t('screen.CA13b-BusinessSaved')} /><SkeletonCard height={360} /></div>;
  if (business.error || !business.data) {
    return (
      <div className="reg">
        <TopBar icon="businesses" iconTone="good" title={t('screen.CA13b-BusinessSaved')} />
        <ErrorState error={business.error} onRetry={() => void business.refetch()} />
      </div>
    );
  }
  const b = business.data;
  const role = CONTACT_ROLES.find((r) => r.value === b.contactRole);
  const contact = b.contactName ?? '';

  return (
    <div className="reg">
      <TopBar icon="businesses" iconTone="good" title={t('screen.CA13b-BusinessSaved')} />
      <div className="ok" role="status">
        ✓ {justSent ? t('reg.biz.savedSent', { name: b.name, code: b.code, contact }) : t('reg.biz.saved', { name: b.name, code: b.code })}
      </div>
      <Card>
        <div className="reg-panel-head">
          <span className="lbl">{t('reg.biz.panel', { name: b.name, code: b.code })}</span>
        </div>
        <p className="sub" data-testid="saved-contact">
          {[role ? `${contact} (${t(role.label).toLowerCase()})` : contact, b.phone].filter(Boolean).join(' · ')}
        </p>
        {b.googleListing === 'not_picked' || b.googleListing === 'name_differs' ? (
          <p className="tag ta" data-testid="google-listing">
            {b.googleListing === 'name_differs' ? 'Not matched to a Google listing (the name differs)' : 'Not matched to a Google listing'}
          </p>
        ) : null}
        {/* Owner, 20 Dec 2026: one list with the owner's dots (link, sign, proofs, vacancies, payment), and the sends under it. */}
        <OnboardingSteps businessId={b.id} name={b.name} code={b.code} onPreviewAgreement={() => setPreview(true)} household={b.household === true} />
        <div className="reg-actions" style={{ marginTop: 14 }}>
          <ButtonLink to={home}>{t('reg.backHome')}</ButtonLink>
        </div>
        <p className="muted" style={{ marginTop: 10 }}>
          {b.paused ? t('reg.biz.paused') : t(checkRequired ? 'reg.biz.noCandidates' : 'reg.biz.noCandidatesSigned')}
        </p>
      </Card>
      <Card>
        <div className="lbl">{t('reg.biz.drafts')}</div>
        {b.draftVacancies.length === 0 ? (
          <p className="muted">{t('reg.biz.noDrafts')}</p>
        ) : (
          b.draftVacancies.map((v) => {
            const salary =
              v.salaryMinPaise != null ? `${formatINR(v.salaryMinPaise)}${v.salaryMaxPaise ? `–${formatINR(v.salaryMaxPaise).replace('₹', '')}` : ''}` : null;
            const href = `${to('CA09-AddVacancy')}?draft=${encodeURIComponent(v.id)}`;
            const text = [`${v.trade} × ${v.headcount}`, salary, v.startDate ? t('reg.biz.from', { date: formatDayMonthIST(v.startDate) }) : null].filter(Boolean).join(' · ');
            return v.status === 'draft' ? (
              <Link className="row" key={v.id} to={href}>
                <span>{text}</span>
                <span className="tag ta">{t('reg.biz.finish')}</span>
              </Link>
            ) : (
              <div className="row" key={v.id}>
                <span>{text}</span>
                <span className="tag tb">{t('reg.biz.awaitingOwner')}</span>
              </div>
            );
          })
        )}
        <div className="reg-actions" style={{ marginTop: 12 }}>
          <ButtonLink to={`${to('CA09-AddVacancy')}?business=${encodeURIComponent(b.code)}`}>{t('reg.biz.addVacancy')}</ButtonLink>
        </div>
      </Card>
      <Modal open={preview} onClose={() => setPreview(false)} title={t('reg.biz.previewAgreement')}>
        <div className="script" style={{ whiteSpace: 'pre-line' }}>
          {scriptTerms ? businessScript(scriptTerms, { household: b.household === true, checkRequired }) : t('common.loading')}
        </div>
        <p className="muted">{t('reg.biz.previewNote')}</p>
      </Modal>
    </div>
  );
}

/** GET /businesses/:id/first-hire: only what the saved page reads. */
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

const PLANS = ['starter', 'guarantee', 'full_at_selection'] as const;

/**
 * The owner's steps (BusinessSteps) with, under it, the sends and the fee plan (owner, 20 Dec 2026): "Send agreement
 * link" or "Resend link"; "Send payment link" once he has signed (not for the 15%-at-selection plan); the three plan
 * buttons; and what to tell him. The same routes the business page uses, nothing new on the server.
 */
function OnboardingSteps({ businessId, name, code, household, onPreviewAgreement }: { businessId: string; name: string; code: string; household: boolean; onPreviewAgreement: () => void }) {
  const t = useT();
  const queryClient = useQueryClient();
  const toast = useToast();
  const terms = useScriptTerms();
  const planAtSelection = useFeePlanAtSelection();
  const journey = useBusinessJourney(businessId);
  const firstHireKey = ['first-hire', businessId];
  const fh = useQuery({ queryKey: firstHireKey, queryFn: () => api.get<FirstHireLite>(`/businesses/${encodeURIComponent(businessId)}/first-hire`), retry: false });
  const f = fh.data;
  const j = journey.data as (typeof journey.data & { steps?: { key: string }[] }) | undefined;
  const plan = f?.plan ?? 'starter';
  const signed = f?.agreementSigned === true;
  const paymentDue = f ? (f.upfrontDue ?? (f.required && plan !== 'full_at_selection' && !f.paid)) : false;
  const choose = useMutation({
    mutationFn: (p: string) => api.post(`/businesses/${encodeURIComponent(businessId)}/first-hire/plan`, { plan: p }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: firstHireKey });
      void queryClient.invalidateQueries({ queryKey: businessJourneyKey(businessId) });
    },
    onError: (e) => toast.error(e instanceof ApiError ? e.message : 'Something went wrong. Try again.'),
  });
  const fee = terms?.firstHireFeePaise ? formatINR(terms.firstHireFeePaise) : '₹499';
  const percent = terms?.placementFeePercent ?? f?.laterHireFeePercent ?? 15;
  // A Manager gets no rupee figure: the plan buttons say it in words.
  const planLabel = (p: (typeof PLANS)[number]) => t(`reg.planTitle.${p}`, { fee: terms && terms.firstHireFeePaise == null ? t('script.biz.feeWords') : fee, percent });
  const shownPlans = PLANS.filter((p) => p !== 'full_at_selection' || planAtSelection || plan === 'full_at_selection');

  return (
    <>
      <BusinessSteps
        businessId={businessId}
        footer={
          <div className="reg-actions" style={{ marginTop: 12, flexDirection: 'column', alignItems: 'flex-start' }} data-testid="business-sends">
            {j?.canResend ? (
              <SendLinkButtons
                label={j.linkState === 'not_sent' ? 'Send agreement link' : 'Resend link'}
                testId="journey-resend"
                memoryKey={`business-journey:${businessId}`}
                run={(channel) => api.post(`/businesses/${encodeURIComponent(businessId)}/journey/resend`, { channel })}
                onSent={() => void queryClient.invalidateQueries({ queryKey: businessJourneyKey(businessId) })}
              />
            ) : null}
            {j?.canResend ? <CopyLinkButton copyPath={`/businesses/${encodeURIComponent(businessId)}/journey/copy`} testId="journey-copy-link" /> : null}
            {/* Owner, 21 Dec 2026: "they want the link sent to a different number" — once, the business's numbers unchanged. */}
            {j?.canResend ? (
              <SendToOtherNumberButton subjectType="business" subjectId={businessId} purpose="agreement" label="Send agreement link to another number" onSent={() => void queryClient.invalidateQueries({ queryKey: businessJourneyKey(businessId) })} />
            ) : null}
            {f && plan !== 'full_at_selection' && (paymentDue || !signed) && !f.paid ? (
              <>
                <SendLinkButtons
                  label="Send payment link"
                  testId="first-hire-send"
                  memoryKey={`business-payment:${businessId}`}
                  disabled={!signed || !paymentDue}
                  run={(channel) => api.post(`/businesses/${encodeURIComponent(businessId)}/first-hire/payment-request`, { channel })}
                  onSent={() => void queryClient.invalidateQueries({ queryKey: firstHireKey })}
                />
                <CopyLinkButton copyPath={`/businesses/${encodeURIComponent(businessId)}/first-hire/payment-request/copy`} disabled={!signed || !paymentDue} testId="first-hire-copy" />
                {!signed ? <span className="sub">after the owner signs</span> : null}
                {signed && paymentDue ? (
                  <SendToOtherNumberButton subjectType="business" subjectId={businessId} purpose="payment" label="Send payment link to another number" onSent={() => void queryClient.invalidateQueries({ queryKey: firstHireKey })} />
                ) : null}
              </>
            ) : null}
            {f && !household ? (
              <div data-testid="plan-buttons">
                <span className="reg-label">Fee plan</span>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
                  {shownPlans.map((p) => (
                    <Button key={p} size="compact" variant={plan === p ? 'primary' : 'secondary'} aria-pressed={plan === p} disabled={choose.isPending || f.planLocked || plan === p} onClick={() => choose.mutate(p)}>
                      {planLabel(p)}
                    </Button>
                  ))}
                </div>
                {f.planLocked ? <span className="sub">Fixed: the first person is selected.</span> : null}
              </div>
            ) : null}
          </div>
        }
      />
      <div style={{ marginTop: 14 }}>
        <AgentScriptBox kind="business" plan={plan} name={name} code={code} proofs={j?.steps?.some((x) => x.key === 'proofs')} vacancies={j?.steps?.some((x) => x.key === 'vacancies')} />
        <div className="reg-actions" style={{ marginTop: 8 }}>
          <Button onClick={onPreviewAgreement}>{t('reg.biz.previewAgreement')}</Button>
        </div>
      </div>
    </>
  );
}
