import { useState } from 'react';
import { useInShortScript } from '../../public/shared/legal';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { SelectField, TextField } from '../../../components/fields';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { useNoCodeProof } from '../../../lib/api/serverFeatures';
import { useScreenPath } from '../../../portals/PortalContext';
import { errorDetail, useScriptTerms, type BusinessHit } from '../_registration/api';
import {
  AlreadyRegistered,
  choiceOptions,
  DraftNote,
  ExplainScript,
  PlaceFields,
  RequiredNote,
  SectionHead,
  VerifiedMobile,
  WhatsAppField,
  proofBody,
  type MobileState,
} from '../_registration/kit';
import { HEARD_FROM, INDIVIDUAL_ROLES } from '../_registration/options';
import { BUSINESS_TYPE_GROUPS } from '../_registration/businessTypes';

/** 22 Nov (rev 207): a partner's business type uses the same grouped list as the business form. */
const PARTNER_TYPE_OPTIONS = BUSINESS_TYPE_GROUPS.flatMap((g) => g.types.map((ty) => ({ value: ty.value, label: `${g.label} · ${ty.label}` })));
import { referralScript } from '../_registration/scripts';
import { DraftsChip } from '../_registration/DraftsChip';
import { useResumeKey } from '../_registration/useResumeKey';
import { useDraft } from '../_registration/useDraft';
import { initialMobileState, useServerDraftSync } from '../_registration/serverDraft';
import { useAuth } from '../../../auth/AuthProvider';
import { useNumberGuard } from '../_registration/NumberGuard';
import { HandledByPicker, useIsSeniorPortal } from '../../shared/HandledByPicker';
import { EMPTY_REFERRAL, placeFromBusiness, referralBody, referralErrors, type ReferralForm } from './payload';

/**
 * Register a referral partner — design CA15-RegisterReferral. Mobile by OTP,
 * individual or business, area, pincode and optional pin. Saving
 * creates the RF- ID, sends it by SMS and sends the one resumable link
 * (terms → selfie → ID → UPI); then CA15b shows the steps.
 */
export default function RegisterReferral() {
  return <RegisterReferralForm key={useResumeKey()} />;
}

function RegisterReferralForm() {
  const t = useT();
  const scriptTerms = useScriptTerms();
  // Referral Partner Terms v1.0 "In short" (rev 176), read aloud before the partner's OTP.
  const partnerInShort = useInShortScript('referral_terms');
  const to = useScreenPath();
  const navigate = useNavigate();
  const toast = useToast();
  // Every form is its own draft (owner, 28 Dec 2026); an old one opens only with Resume.
  const [form, setForm, draft] = useDraft<ReferralForm>('referral', EMPTY_REFERRAL);
  // 21 Nov (rev 204): in the call agent console the form is also saved on the server (Resume / Discard
  // banner); a resumed draft whose number was checked by OTP opens with it still checked.
  const { session: authSession } = useAuth();
  // Owner, 21 Dec 2026: the CEO, a Manager or a Team Lead must pick the agent who handles this partner.
  const senior = useIsSeniorPortal();
  const [forStaffId, setForStaffId] = useState('');
  const [mobile, setMobile] = useState<MobileState>(() => initialMobileState('referral', authSession?.staff.id, form.mobile));
  const serverDraft = useServerDraftSync('referral', draft, mobile);
  const [duplicate, setDuplicate] = useState<{ type?: string; code?: string } | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // NO_CODE_PROOF (13 Dec 2026): numbers are proved by a WhatsApp "Hi" or the agent's own call, not a code.
  const noCode = useNoCodeProof('agent_form');
  const [bizQuery, setBizQuery] = useState('');
  const set = <K extends keyof ReferralForm>(key: K, value: ReferralForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const errors = referralErrors(form);
  const err = (k: string) => (showErrors && errors.includes(k) ? t('reg.err.required') : undefined);
  const fromBusiness = placeFromBusiness(form);
  const businesses = useQuery({
    queryKey: ['businesses', 'search', bizQuery],
    queryFn: () => api.get<BusinessHit[]>('/screens/call-registration/businesses', { query: { q: bizQuery } }),
    enabled: form.type === 'business' && !form.business && bizQuery.trim().length >= 2,
  });

  const save = useMutation({
    mutationFn: () => api.post<{ id: string; code: string; registrationLinkSent?: boolean }>('/referrals', { ...proofBody(referralBody({ ...form, mobile: mobile.mobile }, mobile.requestId!), mobile), ...(senior ? { forStaffId } : {}) }),
    onSuccess: (r) => {
      serverDraft.forget(draft.clear());
      toast.success(t('reg.ref.savedToast', { code: r.code }));
      navigate(`${to('CA15b-ReferralSaved')}?id=${encodeURIComponent(r.id)}&new=1`);
    },
    onError: (e) => {
      const code = errorDetail(e, 'existingReferralCode');
      if (typeof code === 'string') {
        setDuplicate({ type: 'referral', code });
        return;
      }
      if (isApiError(e) && (noCode ? /OTP|proof|proved/i : /OTP/i).test(e.message)) setMobile((m) => ({ ...m, requestId: null, verifiedAt: null, proof: null }));
      setSaveError(isApiError(e) ? e.message : t('error.server'));
    },
  });

  const numberGuard = useNumberGuard();
  const onSave = () => {
    setShowErrors(true);
    setSaveError(null);
    if (senior && !forStaffId) {
      setSaveError(t('handled.required'));
      return;
    }
    if (!mobile.requestId || errors.length) return;
    numberGuard.ask({ mobile: mobile.mobile, name: form.name }, () => save.mutate());
  };

  if (duplicate) {
    return (
      <div className="reg">
        <TopBar icon="referrals" iconTone="orange" title={t('screen.CA15-RegisterReferral')} />
        <AlreadyRegistered
          record={duplicate}
          what="number"
          onUseDifferent={() => {
            setDuplicate(null);
            setMobile({ mobile: '', requestId: null, verifiedAt: null });
            set('mobile', '');
          }}
        />
      </div>
    );
  }

  return (
    <div className="reg reg--wide">
      {numberGuard.dialog}
      <TopBar icon="referrals" iconTone="orange" title={t('screen.CA15-RegisterReferral')} actions={<DraftsChip current={draft.id} />} subtitle={t('reg.ref.subtitle')} />
      <DraftNote restored={draft.restored} onDiscard={() => {
        serverDraft.forget(draft.discard());
        setMobile({ mobile: '', requestId: null, verifiedAt: null });
      }} />
      <Card className="reg-form">
        <RequiredNote />
        <HandledByPicker value={forStaffId} onChange={setForStaffId} error={showErrors && !forStaffId ? t('handled.required') : undefined} />
        <fieldset className="sec">
          <SectionHead n={1} title={t('reg.ref.partner')} />
          <div className="fg">
            <TextField label={t('reg.js.fullName')} hint={t('reg.rf.fullNameHint')} required value={form.name} onChange={(v) => set('name', v)} error={err('name')} />
            <VerifiedMobile
              purpose="referral"
              value={mobile}
              onChange={(next) => {
                setMobile(next);
                set('mobile', next.mobile);
              }}
              onAlreadyRegistered={(record) => setDuplicate(record)}
              whatsapp={{ same: form.whatsappSame, value: form.whatsapp }}
              whatsappField={<WhatsAppField same={form.whatsappSame} onSame={(v) => set('whatsappSame', v)} value={form.whatsapp} onChange={(v) => set('whatsapp', v)} required />}
            />
            {mobile.requestId && !noCode && <WhatsAppField same={form.whatsappSame} onSame={(v) => set('whatsappSame', v)} value={form.whatsapp} onChange={(v) => set('whatsapp', v)} required />}
          </div>
          <div className="fld" role="radiogroup" aria-label={t('reg.ref.partnerIs')}>
            <span className="reg-label">{t('reg.ref.partnerIs')}</span>
            <div className="chk">
              {(['individual', 'business'] as const).map((type) => (
                <label key={type} className={form.type === type ? 'on' : ''}>
                  <input type="radio" name="partner-type" checked={form.type === type} onChange={() => set('type', type)} /> {t(`reg.ref.type.${type}`)}
                </label>
              ))}
            </div>
          </div>
          <div className="fg">
            {form.type === 'individual' ? (
              <SelectField label={t('reg.ref.whatTheyDo')} required value={form.individualRole} onChange={(v) => set('individualRole', v)} options={choiceOptions(t, INDIVIDUAL_ROLES)} error={err('individualRole')} />
            ) : form.business ? (
              <div className="fld">
                <span className="reg-label">{t('reg.ref.registeredBusiness')}</span>
                <span className="reg-chip">
                  {form.business.name} · {form.business.code}
                  <button type="button" aria-label={t('reg.chip.remove', { item: form.business.name })} onClick={() => set('business', null)}>
                    ×
                  </button>
                </span>
              </div>
            ) : (
              <>
                <div className="fld reg-full">
                  <TextField label={t('reg.ref.searchBusiness')} value={bizQuery} onChange={setBizQuery} placeholder={t('reg.vac.businessSearch')} />
                  {businesses.data && businesses.data.length > 0 && (
                    <div className="reg-results" role="list">
                      {businesses.data.map((b) => (
                        <button type="button" role="listitem" key={b.id} onClick={() => set('business', b)}>
                          <strong>{b.name}</strong> · {b.code}
                          {b.locality ? ` · ${b.locality}` : ''}
                        </button>
                      ))}
                    </div>
                  )}
                  <span className="sub">{t('reg.ref.orType')}</span>
                </div>
                <TextField label={t('reg.ref.businessName')} required value={form.partnerBusinessName} onChange={(v) => set('partnerBusinessName', v)} error={err('business')} />
                <SelectField label={t('reg.biz.type')} required value={form.partnerBusinessType} onChange={(v) => set('partnerBusinessType', v)} options={PARTNER_TYPE_OPTIONS} error={err('business')} />
              </>
            )}
          </div>
        </fieldset>

        <fieldset className="sec">
          <SectionHead n={2} title={t('reg.ref.location')} />
          <div className="fg">
            {fromBusiness && form.business ? (
              // 22 Nov: a registered business partner — area, pincode and pin come from the business.
              <div className="fld" data-testid="place-from-business">
                <span className="reg-label">{t('reg.ref.location')}</span>
                <span>{t('reg.ref.placeFromBusiness', { code: form.business.code, area: fromBusiness.area, pincode: fromBusiness.pincode })}</span>
                {fromBusiness.hasPin ? <span className="sub">{t('reg.ref.pinFromBusiness')}</span> : null}
              </div>
            ) : (
              <PlaceFields value={form.place} onChange={(p) => set('place', p)} errors={{ area: err('area'), pincode: err('pincode') }} />
            )}
            <SelectField label={t('reg.heardFrom')} required value={form.heardFrom} onChange={(v) => set('heardFrom', v)} options={choiceOptions(t, HEARD_FROM)} error={err('heardFrom')} />
          </div>
        </fieldset>

        <ExplainScript n={3} title={t('reg.ref.explain')} script={partnerInShort ?? (scriptTerms ? referralScript(scriptTerms) : null)} note={
            <>
              {t('reg.ref.explainNote')}{' '}
              <a href={`${import.meta.env.BASE_URL}p/referral-terms`} target="_blank" rel="noopener noreferrer">
                {t('rterms.open')}
              </a>
            </>
          }
        />

        {saveError && (
          <div className="warn" role="alert">
            {saveError}
          </div>
        )}
        {showErrors && errors.length > 0 && (
          <div className="warn" role="alert">
            {t('reg.err.fixFields', { count: errors.length })}
          </div>
        )}
        <div className="reg-actions">
          <Button variant="primary" onClick={onSave} loading={save.isPending || numberGuard.checking} disabled={!mobile.requestId}>
            {t('reg.ref.save')}
          </Button>
          {!mobile.requestId && <span className="sub">{t(noCode ? 'proof.saveLocked' : 'reg.js.saveLocked')}</span>}
        </div>
      </Card>
    </div>
  );
}
