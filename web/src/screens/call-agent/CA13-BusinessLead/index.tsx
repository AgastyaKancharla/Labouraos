import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { PinMap } from '../../../components/PinMap';
import { TopBar } from '../../../components/TopBar';
import { DateField, MoneyField, SelectField, TextField } from '../../../components/fields';
import { useT } from '../../../i18n/I18nProvider';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { useFeePlanAtSelection, useGooglePlaces, useNoCodeProof, useQuickOnboarding } from '../../../lib/api/serverFeatures';
import { istDateKey } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useNow } from '../../../lib/useNow';
import { useScreenPath } from '../../../portals/PortalContext';
import { errorDetail, findTrade, tradePickerOptions, useFormOptions, useScriptTerms, useTrades } from '../_registration/api';
import { AgentScriptBox } from '../_registration/AgentScriptBox';
import { GoogleBusinessSearch, type GooglePick } from '../_registration/GoogleBusinessSearch';
import { hasPayTip, PayTip } from '../_registration/PayTip';
import { BusinessTypeField } from '../_registration/BusinessTypeField';
import {
  AlreadyRegistered,
  choiceOptions,
  DraftNote,
  PlaceFields,
  RequiredNote,
  SectionHead,
  VerifiedMobile,
  WhatsAppField,
  type MobileState,
} from '../_registration/kit';
import {
  CONTACT_ROLES,
  EMPLOYEE_BANDS,
  HEADCOUNTS,
  HEARD_FROM,
  LICENCE_KINDS,
  OTHER_TRADE,
  VACANCY_EXTRAS,
  VACANCY_SHIFTS,
  WEEKDAYS,
} from '../_registration/options';
import { isAboveMarket, isBelowLegalMinimum } from '../_registration/salary';
import { DEFAULT_AREA_AUTO_FILL_MAX_METERS, distanceText, nearestArea } from '../_registration/nearestArea';
import { DraftsChip } from '../_registration/DraftsChip';
import { useResumeKey } from '../_registration/useResumeKey';
import { useDraft } from '../_registration/useDraft';
import { useGoToMissing } from '../_registration/missing';
import { isValidMobile } from '../../../lib/format/phone';
import { useRegistrationHost } from '../_registration/RegistrationHost';
import { initialMobileState, useServerDraftSync } from '../_registration/serverDraft';
import { useAuth } from '../../../auth/AuthProvider';
import { useNumberGuard } from '../_registration/NumberGuard';
import { HandledByPicker, useIsSeniorPortal } from '../../shared/HandledByPicker';
import {
  businessBody,
  businessErrors,
  businessWarnings,
  isBlankStaffRow,
  EMPTY_BRANCH,
  EMPTY_BUSINESS,
  EMPTY_STAFF_ROW,
  staffTrade,
  type BranchRow,
  type BusinessForm,
  type StaffRow,
  proofCount,
} from './payload';
import { ChipChoice, stepDomId, StepsList, type FormStep } from './layout';

/**
 * Register a new business — design CA13-BusinessLead. A business that calls
 * in is saved as a lead (a field agent visits to verify it); every field the
 * API requires is sent, including the contact person's role. On save the
 * agreement link goes to the contact person and the status panel opens (CA13b).
 */
export default function RegisterBusiness() {
  return <RegisterBusinessForm key={useResumeKey()} />;
}

function RegisterBusinessForm() {
  const t = useT();
  const host = useRegistrationHost();
  const scriptTerms = useScriptTerms();
  const to = useScreenPath();
  const navigate = useNavigate();
  const todayKey = istDateKey(useNow());
  const trades = useTrades();
  // Every form is its own draft (owner, 28 Dec 2026); an old one opens only with Resume.
  const [form, setForm, draft] = useDraft<BusinessForm>('business', EMPTY_BUSINESS);
  // 21 Nov (rev 204): in the call agent console the form is also saved on the server (Resume / Discard
  // banner); a resumed draft whose number was checked by OTP opens with it still checked.
  const { session: authSession } = useAuth();
  const [mobile, setMobile] = useState<MobileState>(() => initialMobileState('business', authSession?.staff.id, form.mobile));
  const serverDraft = useServerDraftSync('business', draft, mobile);
  const [branchMobiles, setBranchMobiles] = useState<MobileState[]>(() => form.branches.map((b) => ({ mobile: b.mobile, requestId: null, verifiedAt: null })));
  // Owner, 21 Dec 2026: the CEO, a Manager or a Team Lead must pick the call agent who follows this business up (and may pick a field agent for the shop visit).
  const senior = useIsSeniorPortal();
  const [forStaffId, setForStaffId] = useState('');
  const [fieldAgentId, setFieldAgentId] = useState('');
  const [duplicate, setDuplicate] = useState<{ record: { type?: string; code?: string }; what: 'number' | 'document' } | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // NO_CODE_PROOF (13 Dec 2026): numbers are proved by a WhatsApp "Hi" or the agent's own call, not a code.
  const noCode = useNoCodeProof('agent_form');
  // Owner, 19 Dec 2026: with quick onboarding on, documents are optional and the form's vacancies open at once.
  const quick = useQuickOnboarding();
  // The third fee plan is hidden only while the server says it is switched off.
  const planAtSelection = useFeePlanAtSelection();
  const formOptions = useFormOptions();
  const googleOn = useGooglePlaces();
  // Owner, 28 Dec 2026: one button for a shop that is not on Google; Google never stops a registration.
  const [notOnGoogle, setNotOnGoogle] = useState(false);

  const set = <K extends keyof BusinessForm>(key: K, value: BusinessForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const setStaff = (i: number, patch: Partial<StaffRow>) => setForm((f) => ({ ...f, staff: f.staff.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const setBranch = (i: number, patch: Partial<BranchRow>) => setForm((f) => ({ ...f, branches: f.branches.map((r, j) => (j === i ? { ...r, ...patch } : r)) }));
  const rowTrade = (row: StaffRow) => findTrade(trades.data, staffTrade(row));
  const belowLegal = (row: StaffRow) => isBelowLegalMinimum(rowTrade(row), row.salaryMinPaise, row.period);
  const errors = businessErrors(form, branchMobiles.map((m) => Boolean(m.requestId)), belowLegal);
  const warnings = businessWarnings(form);
  const missing = warnings.filter((w) => w !== 'gstin' && w !== 'pan');
  const notAddress = ['contactRole', 'heardFrom', 'employees', 'whatsapp', 'billingEmail'];
  const err = (k: string) => (showErrors && errors.includes(k) ? 'Needed' : undefined);
  const { ref: pageRef, go: goToMissing } = useGoToMissing();
  // A blank staff row or branch is left out on Save, so only a started one is red.
  const staffNeed = (i: number, missing: boolean) => (showErrors && missing && errors.includes(`staff${i}`) ? 'Needed' : undefined);
  const branchNeed = (i: number, missing: boolean) => (showErrors && missing && errors.includes(`branch${i}`) ? 'Needed' : undefined);
  const mobileError = (m: MobileState) => (showErrors && !m.requestId && !isValidMobile(m.mobile) ? (m.mobile ? t('form.mobile.invalid') : 'Needed') : undefined);
  const needed = errors.length + (mobile.requestId ? 0 : 1) + (senior && !forStaffId ? 1 : 0);
  const household = form.businessType === 'household';
  const tradeOptions = [...tradePickerOptions(trades.data), { value: OTHER_TRADE, label: t('reg.trade.other') }];

  /** "Find on Google": fills the shop's name, address, area (the nearest known one), PIN code, map pin and Maps link. */
  const onGooglePick = (pick: GooglePick) => {
    const area = nearestArea(formOptions.data?.areas ?? [], pick, formOptions.data?.areaAutoFillMaxMeters);
    setForm((f) => ({
      ...f,
      boardName: pick.name,
      shopNumber: pick.address.shopNumber,
      street: pick.address.street,
      // Google rarely names a landmark: keep what the agent already typed.
      landmark: pick.address.landmark || f.landmark,
      place: { area: area?.name ?? '', pincode: pick.address.pincode || area?.pincode || '', latitude: pick.latitude, longitude: pick.longitude },
      mapsLink: pick.mapsLink,
      googlePinned: true,
      googlePin: { latitude: pick.latitude, longitude: pick.longitude },
    }));
  };

  const save = useMutation({
    mutationFn: async () => {
      // Owner, 18 Dec 2026: saving only saves. The agent sends the owner's one link himself on the next page
      // ("Send on WhatsApp", then "Link sent" and a 1-minute countdown before it can be sent again).
      const created = await api.post<{ id: string; code: string }>('/businesses', {
        ...businessBody(
          { ...form, mobile: mobile.mobile },
          mobile.requestId!,
          branchMobiles.map((m) => m.requestId ?? ''),
          mobile.proof ? { main: mobile.proof.method, branches: branchMobiles.map((m) => m.proof?.method ?? null) } : undefined,
        ),
        sendAgreementLink: false,
        ...(senior ? { forStaffId, ...(fieldAgentId ? { fieldAgentId } : {}) } : {}),
      });
      return created;
    },
    onSuccess: (created) => {
      serverDraft.forget(draft.clear());
      // Inside the WhatsApp side panel: tell the host, stay on the chat.
      if (host) {
        host.onSaved({ kind: 'business', id: created.id, code: created.code });
        return;
      }
      navigate(`${to('CA13b-BusinessSaved')}?id=${encodeURIComponent(created.id)}`);
    },
    onError: (e) => {
      const code = errorDetail(e, 'existingBusinessCode');
      if (typeof code === 'string') {
        const matched = errorDetail(e, 'matchedOn');
        setDuplicate({ record: { type: 'business', code }, what: Array.isArray(matched) && !matched.includes('phone') ? 'document' : 'number' });
        return;
      }
      if (errorDetail(e, 'code') === 'area_required') {
        // No area picked and none within the Settings distance of the pin (guide, 14 Nov).
        const meters = errorDetail(e, 'maxMeters');
        setShowErrors(true);
        setSaveError(t('reg.area.noneNear', { distance: distanceText(typeof meters === 'number' ? meters : DEFAULT_AREA_AUTO_FILL_MAX_METERS) }));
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
    if ((senior && !forStaffId) || !mobile.requestId || errors.length) return goToMissing();
    numberGuard.ask({ mobile: mobile.mobile, name: form.contactName || form.boardName }, () => save.mutate());
  };

  if (duplicate) {
    return (
      <div className={host?.embedded ? 'reg reg--embedded' : 'reg'}>
        <TopBar icon="businesses" iconTone="royal" title={t('screen.CA13-BusinessLead')} />
        <AlreadyRegistered
          record={duplicate.record}
          what={duplicate.what}
          onUseDifferent={() => {
            if (duplicate.what === 'number') {
              setMobile({ mobile: '', requestId: null, verifiedAt: null });
              set('mobile', '');
            }
            setDuplicate(null);
          }}
        />
      </div>
    );
  }

  // 22 Nov (rev 207–208): the full grouped list with a search; Other needs the type in words.
  const typeField = (
    <BusinessTypeField
      label={t('reg.biz.type')}
      value={form.businessType}
      onChange={(v) => set('businessType', v)}
      other={form.businessTypeOther ?? ''}
      onOther={(v) => set('businessTypeOther', v)}
      error={err('businessType')}
      otherError={showErrors && errors.includes('businessTypeOther') ? t('reg.btype.otherRequired') : undefined}
    />
  );
  const employeesField = <ChipChoice label={t('reg.biz.employees')} value={form.employees} onChange={(v) => set('employees', v)} options={choiceOptions(t, EMPLOYEE_BANDS)} error={err('employees')} />;

  // The steps list: which sections are complete, and (after Save) which still miss something.
  const has = (...keys: string[]) => errors.some((k) => keys.includes(k));
  const starts = (prefix: string) => errors.some((k) => k.startsWith(prefix));
  const step = (id: string, label: Parameters<typeof t>[0], wrong: boolean, filled = !wrong): FormStep => ({ id, label: t(label), done: filled && !wrong, bad: showErrors && wrong });
  const contactWrong = !mobile.requestId || has('contactName');
  const businessWrong = has('businessType', 'businessTypeOther', ...(household ? ['boardName'] : []));
  const addressWrong = has('area', 'pincode') || starts('branch');
  const addressFilled = !missing.some((w) => !notAddress.includes(w));
  const staffWrong = starts('staff');
  const steps: FormStep[] = [
    ...(household ? [] : [step('google', 'bizForm.step.google', has('boardName'))]),
    step('contact', 'bizForm.step.contact', contactWrong, Boolean(form.contactRole && form.heardFrom)),
    step('business', 'bizForm.step.business', businessWrong, Boolean(form.employees)),
    step('address', 'bizForm.step.address', addressWrong, addressFilled),
    // Documents and staff are optional: ticked only once something is there.
    ...(household ? [] : [step('documents', 'bizForm.step.documents', false, form.noDocuments || proofCount(form) > 0 || Boolean(form.pan.trim()))]),
    step('staff', 'bizForm.step.staff', staffWrong, form.staff.length > 0),
    // A plan is always picked (₹499 to start with). The read-out has nothing to fill in, so it is never ticked.
    ...(household ? [] : [step('plan', 'bizForm.step.plan', false)]),
    step('readout', 'bizForm.step.readout', false, false),
  ];
  const stepNo = (id: string) => steps.findIndex((x) => x.id === id) + 1;

  return (
    <div className={host?.embedded ? 'reg reg--embedded' : 'reg reg--wide'} ref={pageRef}>
      {numberGuard.dialog}
      <TopBar icon="businesses" iconTone="royal" title={t('screen.CA13-BusinessLead')} actions={host?.embedded ? undefined : <DraftsChip current={draft.id} />} subtitle={t('reg.biz.subtitle')} />
      <DraftNote restored={draft.restored} onDiscard={() => {
        serverDraft.forget(draft.discard());
        setMobile({ mobile: '', requestId: null, verifiedAt: null });
        setBranchMobiles([]);
      }} />
      <div className="bizform">
      <div className="bizform__main">
        <RequiredNote />
        <HandledByPicker business value={forStaffId} onChange={setForStaffId} fieldAgentId={fieldAgentId} onFieldAgentChange={setFieldAgentId} error={showErrors && !forStaffId ? t('handled.required') : undefined} />

        {!household && (
          <fieldset className="sec" id={stepDomId('google')} data-testid="google-section">
            <SectionHead n={stepNo('google')} title={t(googleOn ? 'google.label' : 'bizForm.shopName')} aside={googleOn ? t('bizForm.filledFrom') : undefined} />
            {!notOnGoogle && <GoogleBusinessSearch onPick={onGooglePick} />}
            {googleOn && (
              <label className={`reg-check${notOnGoogle ? ' on' : ''}`} style={{ alignSelf: 'flex-start' }}>
                <input type="checkbox" checked={notOnGoogle} onChange={(e) => setNotOnGoogle(e.target.checked)} /> {t('bizForm.notOnGoogle')}
              </label>
            )}
            {notOnGoogle && <span className="sub">{t('bizForm.typeByHand')}</span>}
            <div className={`bizform__google${form.googlePinned && form.googlePin ? '' : ' no-map'}`}>
              {form.googlePinned && form.googlePin && (
                <PinMap latitude={form.googlePin.latitude} longitude={form.googlePin.longitude} height={210} label={t('bizForm.mapLabel')} />
              )}
              <div>
                {/* Owner, 20 Dec 2026: "Same as the shop name" sits directly under the board name. */}
                <div className="fld" data-testid="board-name-cell">
                  <TextField label={t('reg.biz.boardName')} required value={form.boardName} onChange={(v) => set('boardName', v)} error={err('boardName')} />
                  <label className="reg-check">
                    <input type="checkbox" checked={Boolean(form.legalSameAsShop)} onChange={(e) => set('legalSameAsShop', e.target.checked)} /> {t('reg.biz.legalSame')}
                  </label>
                </div>
                {form.googlePinned && form.place.pincode && <span className="sub">{t('bizForm.areaPin', { area: form.place.area || '—', pincode: form.place.pincode })}</span>}
                <TextField label={t('reg.biz.mapsLink')} value={form.mapsLink ?? ''} onChange={(v) => set('mapsLink', v)} placeholder="https://maps.app.goo.gl/…" hint={t('reg.biz.mapsLinkHint')} />
              </div>
            </div>
          </fieldset>
        )}

        <fieldset className="sec" id={stepDomId('contact')}>
          <SectionHead n={stepNo('contact')} title={t('reg.biz.contact')} aside={t('reg.biz.contactAside')} />
          <div className="fg">
            <TextField label={t('reg.biz.contactName')} required value={form.contactName} onChange={(v) => set('contactName', v)} error={err('contactName')} />
            <ChipChoice label={t('reg.biz.role')} value={form.contactRole} onChange={(v) => set('contactRole', v)} options={choiceOptions(t, CONTACT_ROLES)} error={err('contactRole')} />
            <div style={{ display: 'contents' }} data-missing={showErrors && !mobile.requestId && isValidMobile(mobile.mobile) ? 'true' : undefined}>
            <VerifiedMobile
              purpose="business_contact"
              error={mobileError(mobile)}
              value={mobile}
              onChange={(next) => {
                setMobile(next);
                set('mobile', next.mobile);
              }}
              onAlreadyRegistered={(record) => setDuplicate({ record, what: 'number' })}
              whatsapp={{ same: form.whatsappSame, value: form.whatsapp }}
              whatsappField={<WhatsAppField same={form.whatsappSame} onSame={(v) => set('whatsappSame', v)} value={form.whatsapp} onChange={(v) => set('whatsapp', v)} error={err('whatsapp')} />}
            />
            </div>
            {mobile.requestId && !noCode && <WhatsAppField same={form.whatsappSame} onSame={(v) => set('whatsappSame', v)} value={form.whatsapp} onChange={(v) => set('whatsapp', v)} error={err('whatsapp')} />}
            <TextField label={t('reg.biz.billingEmail')} type="email" value={form.billingEmail} onChange={(v) => set('billingEmail', v)} error={showErrors && errors.includes('billingEmail') ? t('reg.err.email') : undefined} />
            <ChipChoice label={t('reg.heardFrom')} value={form.heardFrom} onChange={(v) => set('heardFrom', v)} options={choiceOptions(t, HEARD_FROM)} error={err('heardFrom')} />
          </div>
        </fieldset>

        <fieldset className="sec" id={stepDomId('business')}>
          <SectionHead n={stepNo('business')} title={t('reg.biz.business')} />
          {household && (
            <div className="fg">
              <div className="fld" data-testid="board-name-cell">
                <TextField label={t('reg.biz.householdName')} required value={form.boardName} onChange={(v) => set('boardName', v)} error={err('boardName')} />
              </div>
              <TextField label={t('reg.biz.familyName')} value={form.familyName} onChange={(v) => set('familyName', v)} error={err('familyName')} />
              {typeField}
              {employeesField}
            </div>
          )}
          {!household && (
            <div className="fg fg--three" data-testid="biz-row">
              <TextField
                label={t('reg.biz.legalName')}
                value={form.legalSameAsShop ? form.boardName : form.legalName}
                readOnly={Boolean(form.legalSameAsShop)}
                onChange={(v) => set('legalName', v)}
              />
              {typeField}
              {employeesField}
            </div>
          )}
          {/* 29 Nov (owner, as in Laboura Field on 26 Nov): no "running for", "how often you hire" or opening hours — each vacancy has its own shift. */}
          <div className="fld">
            <span className="reg-label">{t('reg.biz.workingDays')}</span>
            <div className="chk">
              {WEEKDAYS.map((d) => {
                const on = form.workingDays.includes(d.value);
                return (
                  <label key={d.value} className={on ? 'on' : ''}>
                    <input type="checkbox" checked={on} onChange={(e) => set('workingDays', e.target.checked ? [...form.workingDays, d.value] : form.workingDays.filter((x) => x !== d.value))} /> {t(d.label)}
                  </label>
                );
              })}
            </div>
          </div>
          {!household && (
  <label className={`reg-check${form.runsFromHome ? ' on' : ''}`}>
                <input type="checkbox" checked={Boolean(form.runsFromHome)} onChange={(e) => setForm((f) => ({ ...f, runsFromHome: e.target.checked }))} /> {t('reg.biz.runsFromHome')}
              </label>
          )}
          <span className="sub">{t('reg.biz.householdNote')}</span>
        </fieldset>

        <fieldset className="sec" id={stepDomId('address')}>
          <SectionHead n={stepNo('address')} title={t('reg.biz.address')} />
          {/* Owner, 19 Dec 2026: "remove that find address … I know it doesn't work", and no map pin. */}
          <div className="fg">
            <TextField label={t('reg.biz.shopNumber')} value={form.shopNumber} onChange={(v) => set('shopNumber', v)} error={err('shopNumber')} />
            <TextField label={t('reg.biz.street')} value={form.street} onChange={(v) => set('street', v)} error={err('street')} />
            <TextField label={t('reg.biz.landmark')} value={form.landmark} onChange={(v) => set('landmark', v)} error={err('landmark')} />
            <PlaceFields pinOptional value={form.place} onChange={(p) => set('place', p)} errors={{ area: err('area'), pincode: err('pincode') }} />
          </div>
          {form.branches.map((b, i) => (
            <div className="reg-box" key={i}>
              <div className="reg-box__head">
                <span className="lbl">{t('reg.biz.branchN', { n: i + 1 })}</span>
                <button
                  type="button"
                  className="reg-link-btn danger"
                  onClick={() => {
                    setForm((f) => ({ ...f, branches: f.branches.filter((_, j) => j !== i) }));
                    setBranchMobiles((m) => m.filter((_, j) => j !== i));
                  }}
                >
                  {t('reg.remove')}
                </button>
              </div>
              <div className="fg">
                <TextField label={t('reg.biz.branchName')} required value={b.name} onChange={(v) => setBranch(i, { name: v })} error={branchNeed(i, !b.name.trim())} />
                <TextField label={t('reg.biz.shopNumber')} value={b.shopNumber} onChange={(v) => setBranch(i, { shopNumber: v })} />
                <TextField label={t('reg.biz.street')} value={b.street} onChange={(v) => setBranch(i, { street: v })} />
                <TextField label={t('reg.biz.landmark')} value={b.landmark} onChange={(v) => setBranch(i, { landmark: v })} />
                <PlaceFields value={b.place} onChange={(p) => setBranch(i, { place: p })} />
                <TextField label={t('reg.biz.contactName')} required value={b.contactName} onChange={(v) => setBranch(i, { contactName: v })} error={branchNeed(i, !b.contactName.trim())} />
                <SelectField label={t('reg.biz.role')} required value={b.contactRole} onChange={(v) => setBranch(i, { contactRole: v })} options={choiceOptions(t, CONTACT_ROLES)} error={branchNeed(i, !b.contactRole)} />
                <VerifiedMobile
                  purpose="branch_contact"
                  error={errors.includes(`branch${i}`) && branchMobiles[i] && !branchMobiles[i]!.requestId ? (mobileError(branchMobiles[i]!) ?? branchNeed(i, true)) : undefined}
                  label={t('reg.biz.branchMobile')}
                  value={branchMobiles[i] ?? { mobile: '', requestId: null, verifiedAt: null }}
                  onChange={(next) => {
                    setBranchMobiles((m) => m.map((x, j) => (j === i ? next : x)));
                    setBranch(i, { mobile: next.mobile });
                  }}
                />
              </div>
              {err(`branch${i}`) && <span className="vno" role="alert">{t('reg.biz.branchIncomplete')}</span>}
            </div>
          ))}
          <div className="reg-actions">
            <span className="sub">
              <strong>{t('reg.biz.branches')}</strong> · {t('reg.biz.branchesNote')}
            </span>
            <Button
              onClick={() => {
                setForm((f) => ({ ...f, branches: [...f.branches, EMPTY_BRANCH] }));
                setBranchMobiles((m) => [...m, { mobile: '', requestId: null, verifiedAt: null }]);
              }}
            >
              {t('reg.biz.addBranch')}
            </Button>
          </div>
        </fieldset>

        {!household && (
          <fieldset className="sec" id={stepDomId('documents')}>
            <SectionHead n={stepNo('documents')} title={t('reg.biz.documents')} aside={t('reg.biz.allOptional')} />
            <div className="fg">
              <TextField label={t('reg.biz.gstin')} value={form.gstin} onChange={(v) => set('gstin', v.toUpperCase())} disabled={form.noDocuments} maxLength={15} hint={warnings.includes('gstin') ? t('bizForm.warnFormat', { name: 'GSTIN' }) : undefined} />
              <TextField label={t('reg.biz.fssai')} value={form.fssai} onChange={(v) => set('fssai', v.replace(/\D/g, ''))} disabled={form.noDocuments} inputMode="numeric" maxLength={14} />
              <SelectField label={t('reg.biz.licenceKind')} value={form.licenceKind} onChange={(v) => set('licenceKind', (v || 'shopEstablishmentNumber') as BusinessForm['licenceKind'])} options={choiceOptions(t, LICENCE_KINDS)} placeholder={null} disabled={form.noDocuments} />
              <TextField label={t('reg.biz.licenceNumber')} value={form.licenceNumber} onChange={(v) => set('licenceNumber', v)} placeholder={t('reg.biz.ifTheyHave')} disabled={form.noDocuments} />
              <TextField label={t('reg.biz.pan')} value={form.pan} onChange={(v) => set('pan', v.toUpperCase())} placeholder={t('reg.biz.ifTheyHave')} disabled={form.noDocuments} maxLength={10} hint={warnings.includes('pan') ? t('bizForm.warnFormat', { name: 'PAN' }) : undefined} />
            </div>
            <label className={`reg-check${form.noDocuments ? ' on' : ''}`}>
              <input
                type="checkbox"
                checked={form.noDocuments}
                onChange={(e) => setForm((f) => ({ ...f, noDocuments: e.target.checked, ...(e.target.checked ? { gstin: '', fssai: '', licenceNumber: '', pan: '' } : {}) }))}
              />{' '}
              {t('reg.biz.noDocuments')}
            </label>
            <p className="sub" data-testid="proof-count">
              {quick ? t('reg.biz.proofsQuick') : proofCount(form) >= 2 ? t('reg.biz.proofsEnough', { count: proofCount(form) }) : t('reg.biz.proofsSmall', { count: proofCount(form) })}
            </p>
          </fieldset>
        )}

        <fieldset className="sec" id={stepDomId('staff')}>
          <SectionHead n={stepNo('staff')} title={t('reg.biz.staff')} aside={t(quick ? 'reg.biz.staffAsideOpen' : 'reg.biz.staffAside')} />
          {form.staff.map((row, i) => {
            const trade = rowTrade(row);
            const below = belowLegal(row);
            return (
              <div className="reg-box" key={i}>
                <div className="reg-box__head">
                  <span className="lbl">{t('reg.biz.roleN', { n: i + 1 })}</span>
                  <button type="button" className="reg-link-btn danger" onClick={() => setForm((f) => ({ ...f, staff: f.staff.filter((_, j) => j !== i) }))}>
                    {t('reg.remove')}
                  </button>
                </div>
                <div className="fg">
                  <SelectField label={t('reg.biz.staffRole')} required value={row.trade} onChange={(v) => setStaff(i, { trade: v })} options={tradeOptions} placeholder={t('reg.trade.choose')} searchable otherValue={OTHER_TRADE} onOtherText={(text) => setStaff(i, { trade: OTHER_TRADE, other: text })} otherText={row.other} otherLabel={(text) => t('form.select.addTrade', { text })} error={staffNeed(i, !staffTrade(row))} />
                  {row.trade === OTHER_TRADE && <TextField label={t('reg.trade.typeIt')} value={row.other} onChange={(v) => setStaff(i, { other: v })} hint={t('reg.trade.newTrade')} />}
                  <SelectField label={t('reg.biz.howMany')} required value={row.headcount} onChange={(v) => setStaff(i, { headcount: v })} options={HEADCOUNTS.map((n) => ({ value: n, label: n }))} placeholder={null} />
                  <MoneyField
                    label={row.period === 'daily' ? t('reg.vac.salaryFromDay') : t('reg.vac.salaryFromMonth')}
                    required
                    value={row.salaryMinPaise}
                    error={staffNeed(i, !row.salaryMinPaise)}
                    onChange={(v) => setStaff(i, { salaryMinPaise: v })}
                    period={row.period === 'daily' ? 'day' : 'month'}
                    onPeriodChange={(p) => setStaff(i, { period: p === 'day' ? 'daily' : 'monthly' })}
                  />
                  <MoneyField label={t('reg.vac.salaryTo')} value={row.salaryMaxPaise} onChange={(v) => setStaff(i, { salaryMaxPaise: v })} error={showErrors && row.salaryMinPaise && row.salaryMaxPaise && row.salaryMaxPaise < row.salaryMinPaise ? t('reg.err.salaryOrder') : undefined} />
                  <ChipChoice label={t('reg.js.shift')} required value={row.shift} onChange={(v) => setStaff(i, { shift: v })} options={choiceOptions(t, VACANCY_SHIFTS)} error={staffNeed(i, !row.shift)} />
                  <DateField label={t('reg.biz.neededFrom')} required value={row.startDate} min={todayKey} onChange={(v) => setStaff(i, { startDate: v })} error={staffNeed(i, !row.startDate)} />
                  {hasPayTip(trade) ? (
                    <PayTip trade={trade} amountPaise={row.salaryMinPaise} period={row.period === 'daily' ? 'daily' : 'monthly'} mode="vacancy" />
                  ) : trade && (
                    <span className="reg-hint reg-full">
                      ⓘ {t((trade.hintMaxPaise ?? trade.salaryMaxPaise) <= (trade.hintMinPaise ?? trade.salaryMinPaise) ? 'reg.salary.marketHintSingle' : 'reg.salary.marketHint', { trade: trade.name, from: formatINR(trade.hintMinPaise ?? trade.salaryMinPaise), to: formatINR(trade.hintMaxPaise ?? trade.salaryMaxPaise) })}
                    </span>
                  )}
                </div>
                {/* Owner, 21 Dec 2026: what the business gives with this job (food, stay…), the same list as Add vacancy. */}
                <div className="fld" data-testid={`staff-extras-${i}`}>
                  <span className="reg-label">{t('bizForm.jobGives')}</span>
                  <div className="chk">
                    {VACANCY_EXTRAS.map((x) => {
                      const extras = row.extras ?? [];
                      const on = extras.includes(x.value);
                      return (
                        <label key={x.value} className={on ? 'on' : ''}>
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={(e) => setStaff(i, { extras: e.target.checked ? [...extras, x.value] : extras.filter((v) => v !== x.value) })}
                          />{' '}
                          {t(x.label)}
                        </label>
                      );
                    })}
                  </div>
                </div>
                {isAboveMarket(trade, row.salaryMinPaise, row.period) && trade && <div className="warn">⚠ {t('reg.vac.aboveMarket', { trade: trade.name, to: formatINR(trade.salaryMaxPaise) })}</div>}
                {below && trade && (
                  <div className="warn" role="alert" data-missing={showErrors && errors.includes(`staffLegal${i}`) ? 'true' : undefined}>
                    ⚠ <strong>{t('reg.legal.title')}</strong> {t('reg.legal.body', { amount: formatINR(trade.legalMinimumPaise), zone: trade.zone ?? 1 })}
                    <label>
                      <input type="checkbox" checked={row.ownerTold} onChange={(e) => setStaff(i, { ownerTold: e.target.checked })} /> {t('reg.legal.tick')}
                    </label>
                    {showErrors && errors.includes(`staffLegal${i}`) && <span className="vno">{t('reg.legal.tickFirst')}</span>}
                  </div>
                )}
                {showErrors && errors.includes(`staff${i}`) && <span className="vno" role="alert">{t('reg.biz.staffIncomplete')}</span>}
              </div>
            );
          })}
          <Button onClick={() => setForm((f) => ({ ...f, staff: [...f.staff, EMPTY_STAFF_ROW] }))} style={{ alignSelf: 'flex-start' }}>
            {form.staff.length ? t('reg.biz.addAnotherRole') : t('reg.biz.addRole')}
          </Button>
        </fieldset>

        {/* Owner, 19 Dec 2026: "I don't want to give options to customers … let my agent only do it". */}
        {!household && (
          <fieldset className="sec" id={stepDomId('plan')} data-testid="fee-plan">
            <SectionHead n={stepNo('plan')} title={t('reg.biz.plan')} aside={t('reg.biz.planAside')} />
            <div className="reg-plan">
              {(planAtSelection ? (['starter', 'guarantee', 'full_at_selection'] as const) : (['starter', 'guarantee'] as const)).map((p) => {
                const fee = scriptTerms?.firstHireFeePaise ? formatINR(scriptTerms.firstHireFeePaise) : '₹499';
                const percent = scriptTerms?.placementFeePercent ?? 15;
                const gst = scriptTerms && scriptTerms.gstPercent > 0 ? t('script.biz.gst', { gstPercent: scriptTerms.gstPercent }) : '';
                return (
                  <label key={p} className={`reg-plan__card${(form.firstHirePlan ?? 'starter') === p ? ' on' : ''}`}>
                    <input type="radio" name="fee-plan" value={p} checked={(form.firstHirePlan ?? 'starter') === p} onChange={() => set('firstHirePlan', p)} />
                    <span className="reg-plan__title">{t(`reg.planTitle.${p}`, { fee, percent })}</span>
                    <span className="sub">
                      {p === 'starter'
                        ? t('reg.biz.planStarterNote')
                        : p === 'guarantee'
                          ? t('reg.biz.planGuaranteeNote', { fee, replacements: scriptTerms?.maxFreeReplacements ?? 2 })
                          : t('reg.planNote.full_at_selection', { fee, percent, gst, window: scriptTerms?.replacementWindowDays ?? 60 })}
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>
        )}

        {/* Owner, 20 Dec 2026: what to tell the owner, with the plan picked above (nothing is saved yet). */}
        <fieldset className="sec" id={stepDomId('readout')}>
          <SectionHead n={stepNo('readout')} title={t('reg.biz.explain')} />
          <AgentScriptBox kind="business" beforeSave plan={form.firstHirePlan ?? 'starter'} proofs={!household && !quick && proofCount(form) < 2} vacancies={form.staff.some((row) => !isBlankStaffRow(row))} />
          <span className="sub">{t('reg.biz.explainNote')}</span>
        </fieldset>

        {saveError && (
          <div className="warn" role="alert">
            {saveError}
          </div>
        )}
        {Boolean(form.boardName) && missing.length > 0 && (
          <span className="reg-hint" data-testid="biz-warnings">
            {t('bizForm.warnings', { list: missing.map((w) => t(`bizForm.warn.${w}`)).join(', ') })}
          </span>
        )}
        <div className="reg-actions">
          <Button variant="primary" onClick={onSave} loading={save.isPending || numberGuard.checking}>
            {t('reg.biz.save')}
          </Button>
          {showErrors && needed > 0 && (
            <strong className="reg-needed" role="alert" data-testid="fields-needed">
              {needed === 1 ? '1 field needed' : `${needed} fields needed`}
            </strong>
          )}
          <span className="sub">{mobile.requestId ? t('reg.biz.saveNote') : t(noCode ? 'proof.saveLocked' : 'reg.js.saveLocked')}</span>
        </div>
      </div>
      {!host?.embedded && <StepsList steps={steps} />}
      </div>
    </div>
  );
}
