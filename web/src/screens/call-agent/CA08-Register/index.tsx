import { useState } from 'react';
import { useInShortScript } from '../../public/shared/legal';
import { useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { DateField, MobileField, MoneyField, SelectField, TextField } from '../../../components/fields';
import { TravelMap, type MapPlace } from '../../../components/TravelMap';
import { coveredAreas, hasCentre } from '../../../components/coverage';
import { OneOf, Toggle } from './chips';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { useNoCodeProof } from '../../../lib/api/serverFeatures';
import { ageOn, istDateKey } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { cleanMobileInput, isValidMobile } from '../../../lib/format/phone';
import { useNow } from '../../../lib/useNow';
import { usePortal, useScreenPath } from '../../../portals/PortalContext';
import { errorDetail, findTrade, tradePickerOptions, useAddArea, useFormOptions, useScriptTerms, useTrades } from '../_registration/api';
import { GoogleBusinessSearch, type GooglePick } from '../_registration/GoogleBusinessSearch';
import { hasPayTip, PayTip, SalaryTip } from '../_registration/PayTip';
import { DEFAULT_AREA_AUTO_FILL_MAX_METERS, nearestArea } from '../_registration/nearestArea';
import {
  AlreadyRegistered,
  choiceOptions,
  DraftNote,
  ExplainScript,
  PlaceFields,
  usePincodeDistrict,
  RequiredNote,
  SectionHead,
  VerifiedMobile,
  WhatsAppField,
  proofBody,
  useUncheckedMobile,
  type MobileState,
} from '../_registration/kit';
import {
  GENDERS,
  HEARD_FROM,
  JOB_TYPES,
  LICENCES,
  OTHER_TRADE,
  SHIFT_PREFERENCES,
  SPOKEN_LANGUAGES,
  YEARS,
} from '../_registration/options';
import { guaranteeFloorPaise, isAboveMarket } from '../_registration/salary';
import { jobSeekerConsentScript } from '../_registration/scripts';
import { DraftsChip } from '../_registration/DraftsChip';
import { useResumeKey } from '../_registration/useResumeKey';
import { useDraft } from '../_registration/useDraft';
import { useRegistrationHost } from '../_registration/RegistrationHost';
import { initialMobileState, useServerDraftSync } from '../_registration/serverDraft';
import { useAuth } from '../../../auth/AuthProvider';
import { useNumberGuard } from '../_registration/NumberGuard';
import { HandledByPicker, useIsSeniorPortal } from '../../shared/HandledByPicker';
import { CallBackLaterButton } from '../_callback/CallBackLaterButton';
import { useResumedCallbackLead } from '../_callback/api';
import { useGoToMissing } from '../_registration/missing';
import { createBody, EMPTY_FORM, MAX_PREFERRED_AREAS, profileBody, tradeName, validate, type FieldError, type JobSeekerForm, type TradeRow } from './payload';

/**
 * Register a job seeker — designs CA08-Register, CA08v-Verified,
 * CA08w-SalaryWarning and CA08x-Duplicate. One form for everyone; on save it
 * opens the step panel (CA08b) where the agent sends the one registration link.
 * 29 Nov (owner, as in Laboura Field on 26 Nov): no best time to call, looking
 * for work since or qualification; the mobile is checked by code last, just
 * before Save (a code is good for 5 minutes); Save is never greyed out and
 * lists what is still needed.
 */
/** The design's travel chips; an older saved value (8 km) is shown as one more. */
const KM_CHIPS = [3, 5, 10, 15, 20, 25];
const kmOptions = (current: string) =>
  [...new Set([...KM_CHIPS, ...(Number(current) > 0 ? [Number(current)] : [])])]
    .sort((a, b) => a - b)
    .map((km) => ({ value: String(km), label: km === 25 ? '25 km+' : `${km} km` }));

const NEEDS = ['food', 'pf_esi', 'transport', 'weekly_off', 'overtime'] as const;

/** The step bar: each section and the fields that must be filled in it. */
const STEPS: readonly { id: string; label: MessageKey; fields: readonly FieldError[] }[] = [
  { id: 'reg-basics', label: 'reg.js.basics', fields: ['name', 'dateOfBirth', 'gender', 'heardFrom', 'whatsapp'] },
  { id: 'reg-where', label: 'reg.js.step.where', fields: ['area', 'pincode', 'travelKm'] },
  { id: 'reg-needs', label: 'reg.js.step.needs', fields: [] },
  { id: 'reg-work', label: 'reg.js.work', fields: ['trade', 'years', 'duplicateTrade'] },
  { id: 'reg-salary', label: 'reg.js.step.salary', fields: ['minSalary', 'maxSalary', 'salaryOrder', 'availableFrom', 'shift', 'jobType'] },
  { id: 'reg-languages', label: 'reg.js.step.languages', fields: ['spoken'] },
  { id: 'reg-consent', label: 'reg.js.step.consent', fields: [] },
];

const ERROR_TEXT: Record<FieldError, MessageKey> = {
  name: 'reg.err.name',
  dateOfBirth: 'reg.err.dateOfBirth',
  gender: 'reg.err.required',
  heardFrom: 'reg.err.required',
  area: 'reg.err.area',
  pincode: 'form.pincode.invalid',
  travelKm: 'reg.err.required',
  trade: 'reg.err.trade',
  years: 'reg.err.years',
  duplicateTrade: 'reg.err.duplicateTrade',
  minSalary: 'reg.err.salary',
  maxSalary: 'reg.err.salary',
  salaryOrder: 'reg.err.salaryOrder',
  availableFrom: 'reg.err.required',
  shift: 'reg.err.required',
  jobType: 'reg.err.required',
  spoken: 'reg.err.spoken',
  whatsapp: 'form.mobile.invalid',
};

/** What each missing field is called in the "Still needed" line above Save. */
const FIELD_NAMES: Record<FieldError, MessageKey> = {
  name: 'reg.js.fullName',
  dateOfBirth: 'reg.js.dob',
  gender: 'reg.js.gender',
  heardFrom: 'reg.missing.heardFrom',
  area: 'reg.missing.area',
  pincode: 'reg.missing.pincode',
  travelKm: 'reg.js.travel',
  trade: 'reg.trade.label',
  years: 'reg.js.years',
  duplicateTrade: 'reg.err.duplicateTrade',
  minSalary: 'reg.js.minSalary',
  maxSalary: 'reg.js.maxSalary',
  salaryOrder: 'reg.err.salaryOrder',
  availableFrom: 'reg.js.availableFrom',
  shift: 'reg.js.shift',
  jobType: 'reg.js.jobType',
  spoken: 'reg.js.speaks',
  whatsapp: 'reg.whatsapp.number',
};

export default function RegisterJobSeeker() {
  return <RegisterJobSeekerForm key={useResumeKey()} />;
}

function RegisterJobSeekerForm() {
  const t = useT();
  const host = useRegistrationHost();
  const scriptTerms = useScriptTerms();
  const inShort = useInShortScript('job_seeker_terms');
  const to = useScreenPath();
  // CEO / Manager / Team Lead portals open this from their Job Seekers list: "← Job Seekers" (browser test 5 Dec, NB-12).
  const portal = usePortal();
  const back = portal.screens.some((sc) => sc.id === 'JobSeekers') ? { to: to('JobSeekers'), label: 'Job Seekers' } : undefined;
  const navigate = useNavigate();
  const toast = useToast();
  const now = useNow();
  const todayKey = istDateKey(now);
  // Every form is its own draft (owner, 28 Dec 2026); an old one opens only with Resume.
  const [form, setForm, draft] = useDraft<JobSeekerForm>('job-seeker', EMPTY_FORM);
  // 21 Nov (rev 204): in the call agent console the form is also saved on the server (Resume / Discard
  // banner); a resumed draft whose number was checked by OTP opens with it still checked.
  const { session: authSession } = useAuth();
  const [mobile, setMobile] = useState<MobileState>(() => initialMobileState('job_seeker', authSession?.staff.id, form.mobile));
  const serverDraft = useServerDraftSync('job_seeker', draft, mobile);
  // Owner, 21 Dec 2026: the CEO, a Manager or a Team Lead must pick the agent who handles this registration.
  const senior = useIsSeniorPortal();
  const [forStaffId, setForStaffId] = useState('');
  const [duplicate, setDuplicate] = useState<{ type?: string; code?: string } | null>(null);
  // Owner, 19 Dec 2026: a form resumed from "Call back later" closes that lead when the registration is saved.
  const callbackLead = useResumedCallbackLead();
  const [showErrors, setShowErrors] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [codeRanOut, setCodeRanOut] = useState(false);
  const trades = useTrades();
  const options = useFormOptions();
  const addArea = useAddArea();
  // NO_CODE_PROOF (13 Dec 2026): the number is proved by a WhatsApp "Hi" or the agent's own call, not a code.
  const noCode = useNoCodeProof('agent_form');
  // NUMBER_CHECK=off (owner, 17 Dec 2026): no "Check the mobile number" step; a valid number is ready to save.
  const noCheck = useUncheckedMobile(form.whatsappSame || !form.whatsapp ? mobile.mobile : form.whatsapp, mobile, (next) => setMobile(next));

  const set = <K extends keyof JobSeekerForm>(key: K, value: JobSeekerForm[K]) => setForm((f) => ({ ...f, [key]: value }));
  const [homePickNote, setHomePickNote] = useState(false);
  const [preferredNote, setPreferredNote] = useState<string | null>(null);
  /** The area in our list that a Google place stands for: the same name, else the nearest one whose centre is close enough. */
  const areaOfPick = (pick: GooglePick) => {
    const areas = options.data?.areas ?? [];
    return areas.find((a) => a.name.trim().toLowerCase() === pick.name.trim().toLowerCase())
      ?? nearestArea(areas, pick, options.data?.areaAutoFillMaxMeters ?? DEFAULT_AREA_AUTO_FILL_MAX_METERS);
  };
  /** Home area: fills the area (nearest known one), PIN code and map pin; the agent checks them. */
  const onHomeGooglePick = (pick: GooglePick) => {
    const area = areaOfPick(pick);
    setHomePickNote(!area);
    setForm((f) => ({
      ...f,
      place: { area: area?.name ?? '', pincode: pick.address.pincode || area?.pincode || '', latitude: pick.latitude, longitude: pick.longitude },
    }));
  };
  /** A preferred work area: added by its name in our list (at most 3); a place we have no area for asks him to pick one. */
  const onPreferredGooglePick = (pick: GooglePick) => {
    const area = areaOfPick(pick);
    if (!area) return setPreferredNote(t('google.area.noMatch'));
    if (form.preferredAreas.some((a) => a.toLowerCase() === area.name.toLowerCase())) return setPreferredNote(null);
    if (form.preferredAreas.length >= MAX_PREFERRED_AREAS) return setPreferredNote(t('google.pref.full'));
    setPreferredNote(t('google.pref.added'));
    setForm((f) => ({ ...f, preferredAreas: [...f.preferredAreas, area.name].slice(0, MAX_PREFERRED_AREAS) }));
  };
  const setTrade = (i: number, patch: Partial<TradeRow>) =>
    setForm((f) => ({ ...f, trades: f.trades.map((row, j) => (j === i ? { ...row, ...patch } : row)) }));

  const errors = validate(form);
  const { ref: pageRef, go: goToMissing } = useGoToMissing();
  // Empty says "Needed"; something typed that is wrong says what is wrong with it.
  const typedWrong = (key: FieldError) =>
    key === 'salaryOrder' || key === 'duplicateTrade' || (key === 'pincode' && form.place.pincode !== '') || (key === 'whatsapp' && form.whatsapp !== '');
  const err = (key: FieldError) => (showErrors && errors.includes(key) ? (typedWrong(key) ? t(ERROR_TEXT[key]) : 'Needed') : undefined);
  const mobileValid = isValidMobile(mobile.mobile);
  const mobileError = showErrors && !mobile.requestId && !mobileValid ? (mobile.mobile ? t('form.mobile.invalid') : 'Needed') : undefined;
  const primaryTrade = findTrade(trades.data, tradeName(form.trades[0] ?? { trade: '', other: '', years: '' }));
  const aboveMarket = isAboveMarket(primaryTrade, form.minSalaryPaise, form.period);
  const tradeOptions = [...tradePickerOptions(trades.data), { value: OTHER_TRADE, label: t('reg.trade.other') }];
  const primaryYears = YEARS.find((y) => y.value === form.trades[0]?.years)?.years ?? null;
  const areas = options.data?.areas ?? [];
  const centreOf = (name: string) => areas.find((a) => a.name.toLowerCase() === name.toLowerCase() && hasCentre(a));
  const homeKm = Number(form.travelKm) || 0;
  const homePin = form.place.latitude !== null && form.place.longitude !== null
    ? { latitude: form.place.latitude, longitude: form.place.longitude }
    : centreOf(form.place.area);
  const placeKm = (name: string) => form.preferredAreaKm[name] ?? homeKm;
  const mapPlaces: MapPlace[] = [
    ...(homePin ? [{ kind: 'home' as const, name: t('reg.js.mapHome'), latitude: homePin.latitude, longitude: homePin.longitude, km: homeKm }] : []),
    ...form.preferredAreas.flatMap((name) => {
      const centre = centreOf(name);
      return centre ? [{ kind: 'work' as const, name, latitude: centre.latitude, longitude: centre.longitude, km: placeKm(name) }] : [];
    }),
  ];
  const covered = mapPlaces.length ? coveredAreas(areas, mapPlaces, form.anywhere) : [];
  const district = usePincodeDistrict(form.place.pincode);
  const city = district && !district.startsWith('Bengaluru') ? district : 'Bengaluru';
  const spokenChoices = [...new Set<string>([...SPOKEN_LANGUAGES, ...form.spoken])];

  const age = form.dateOfBirth ? ageOn(form.dateOfBirth, todayKey) : null;

  const save = useMutation({
    mutationFn: async () => {
      const created = await api.post<{ id: string; code: string }>('/job-seekers', { ...proofBody(createBody({ ...form, mobile: mobile.mobile }, mobile.requestId!), mobile), ...(senior ? { forStaffId } : {}) });
      const extras = profileBody({ ...form, mobile: mobile.mobile });
      if (extras) {
        try {
          await api.patch(`/job-seekers/${created.id}/profile`, extras);
        } catch {
          toast.error(t('reg.js.extrasFailed'));
        }
      }
      return created;
    },
    onSuccess: (created) => {
      serverDraft.forget(draft.clear());
      callbackLead.finish(created.id);
      // Inside the WhatsApp side panel: tell the host, stay on the chat.
      if (host) {
        host.onSaved({ kind: 'job_seeker', id: created.id, code: created.code });
        return;
      }
      toast.success(t('reg.js.saved', { code: created.code }));
      navigate(to('CA08c-InProgress', { id: created.id }));
    },
    onError: (e) => {
      const code = errorDetail(e, 'existingJobSeekerCode');
      if (typeof code === 'string') {
        setDuplicate({ type: 'job_seeker', code });
        return;
      }
      const message = isApiError(e) ? e.message : t('error.server');
      // The checked code is good for 5 minutes: when it ran out, ask for a fresh one (the form stays).
      // With no number check there is no section 8 to ask again in: show what the server said.
      if (!noCheck && isApiError(e) && (noCode ? /OTP|proof|proved/i : /OTP/i).test(e.message)) {
        setMobile((m) => ({ ...m, requestId: null, verifiedAt: null, proof: null }));
        setCodeRanOut(true);
        return;
      }
      setSaveError(message);
    },
  });

  const numberGuard = useNumberGuard();
  const onSave = () => {
    setShowErrors(true);
    setSaveError(null);
    if ((senior && !forStaffId) || !mobile.requestId || errors.length > 0) return goToMissing();
    numberGuard.ask({ mobile: mobile.mobile, name: form.name }, () => save.mutate());
  };

  if (duplicate) {
    return (
      <div className={host?.embedded ? 'reg reg--embedded' : 'reg'}>
        <TopBar icon="jobSeekers" iconTone="royal" back={host?.embedded ? undefined : back} title={t('screen.CA08-Register')} />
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

  const needed = errors.length + (mobile.requestId ? 0 : 1) + (senior && !forStaffId ? 1 : 0);
  const canAddTrade = form.trades.length < 3;
  const pronoun = form.gender === 'male' ? 'he' : form.gender === 'female' ? 'she' : 'they';

  return (
    <div className={host?.embedded ? 'reg reg--embedded' : 'reg reg--wide'} ref={pageRef}>
      {numberGuard.dialog}
      <TopBar icon="jobSeekers" iconTone="royal" back={host?.embedded ? undefined : back} title={t('screen.CA08-Register')} actions={host?.embedded ? undefined : <DraftsChip current={draft.id} />} subtitle={t('reg.js.subtitle')} />
      <DraftNote restored={draft.restored} onDiscard={() => {
        serverDraft.forget(draft.discard());
        setMobile({ mobile: '', requestId: null, verifiedAt: null });
      }} />
      <nav className="reg-steps" aria-label={t('reg.js.steps')}>
        {STEPS.map((step, i) => {
          const done = step.fields.length > 0 && !step.fields.some((x) => errors.includes(x));
          return (
            <button key={step.id} type="button" className={done ? 'done' : ''} onClick={() => document.getElementById(step.id)?.scrollIntoView({ block: 'start' })}>
              {done ? '✓ ' : ''}{i + 1}. {t(step.label)}
            </button>
          );
        })}
      </nav>
      <Card className="reg-form">
        <RequiredNote />
        <HandledByPicker value={forStaffId} onChange={setForStaffId} error={showErrors && !forStaffId ? t('handled.required') : undefined} />

        <fieldset className="sec" id="reg-basics">
          <SectionHead n={1} title={t('reg.js.basics')} />
          <div className="fg">
            <TextField label={t('reg.js.fullName')} hint={t('reg.js.fullNameHint')} required value={form.name} onChange={(v) => set('name', v)} error={err('name')} autoComplete="off" />
            {/* Owner, 18 Dec 2026 ("full white space"): the number sits beside the name, not on a row of its own. */}
            <MobileField
              value={mobile.mobile}
              onChange={(next) => {
                setMobile({ mobile: next, requestId: null, verifiedAt: null });
                set('mobile', next);
              }}
              required
              error={mobileError}
              hint={mobile.requestId ? t(noCode ? 'proof.formChecked' : 'reg.checkMobile.checked') : t(noCode ? 'proof.formHint' : 'reg.checkMobile.below')}
            />
            <WhatsAppField same={form.whatsappSame} onSame={(v) => set('whatsappSame', v)} value={form.whatsapp} onChange={(v) => set('whatsapp', v)} error={err('whatsapp')} />
            <DateField
              label={t('reg.js.dob')}
              mode="dob"
              required
              value={form.dateOfBirth}
              onChange={(v) => set('dateOfBirth', v)}
              hint={age !== null ? t('reg.js.dobHintAge', { age }) : t('reg.js.dobHint')}
              error={err('dateOfBirth')}
            />
            <OneOf label={t('reg.js.gender')} value={form.gender} onChange={(v) => set('gender', v)} options={choiceOptions(t, GENDERS)} error={err('gender')} hint={t('reg.js.genderHint')} />
            <SelectField label={t('reg.heardFrom')} value={form.referredBy ? 'referral_partner' : form.heardFrom} onChange={(v) => set('heardFrom', v)} options={choiceOptions(t, HEARD_FROM)} error={err('heardFrom')} disabled={Boolean(form.referredBy)} />
          </div>
        </fieldset>

        <fieldset className="sec" id="reg-where">
          <SectionHead n={2} title={t(`reg.js.where.${pronoun}`)} />
          <span className="sub">{t('reg.js.whereHint')}</span>
          <div className="reg-where">
            <div>
              <div className="reg-place home" role="group" aria-label={t('reg.js.homeCard')}>
                <div className="reg-place__head">
                  <strong>🔴 {t('reg.js.homeCard')}</strong>
                  {homePin && <span className="reg-chip">{t('reg.js.areaCount', { count: coveredAreas(areas, [{ ...homePin, km: homeKm }]).length })}</span>}
                </div>
                {/* Owner, 21 Dec 2026: the home area has the same Google search as the business form. */}
                <GoogleBusinessSearch kind="area" onPick={onHomeGooglePick} />
                {homePickNote && <span className="sub" role="status">{t('google.area.noMatch')}</span>}
                <div className="fg">
                  <PlaceFields pinOptional value={form.place} onChange={(p) => set('place', p)} errors={{ area: err('area'), pincode: err('pincode') }} />
                </div>
                <OneOf label={t('reg.js.travel')} value={form.travelKm} onChange={(v) => set('travelKm', v)} options={kmOptions(form.travelKm)} error={err('travelKm')} />
              </div>
              {form.preferredAreas.map((name, i) => {
                const km = String(placeKm(name) || '');
                const centre = centreOf(name);
                return (
                  <div key={name} className="reg-place work" role="group" aria-label={t('reg.js.workCard', { n: i + 1 })}>
                    <div className="reg-place__head">
                      <strong>🟣 {t('reg.js.workCard', { n: i + 1 })}: {name}</strong>
                      {centre && <span className="reg-chip">{t('reg.js.areaCount', { count: coveredAreas(areas, [{ ...centre, km: placeKm(name) }]).length })}</span>}
                    </div>
                    <OneOf
                      label={t('reg.js.placeKm', { area: name })}
                      value={km}
                      onChange={(v) => setForm((f) => ({ ...f, preferredAreaKm: { ...f.preferredAreaKm, [name]: Number(v) } }))}
                      options={kmOptions(km)}
                    />
                    <button type="button" className="reg-link-btn danger" aria-label={t('reg.chip.remove', { item: name })} onClick={() => setForm((f) => ({ ...f, preferredAreas: f.preferredAreas.filter((x) => x !== name) }))}>
                      ✕ {t('reg.remove')}
                    </button>
                  </div>
                );
              })}
              {/* Owner, 21 Dec 2026: up to 3 preferred work areas; 28 Dec: each with its own km. */}
              {form.preferredAreas.length < MAX_PREFERRED_AREAS && (
                <SelectField
                  label={t('reg.js.preferredAreas')}
                  value=""
                  placeholder={t('reg.js.addPlace')}
                  searchable
                  options={areas.filter((a) => !form.preferredAreas.includes(a.name)).map((a) => ({ value: a.name, label: a.name }))}
                  onChange={(v) => v && setForm((f) => ({ ...f, preferredAreas: [...f.preferredAreas, v].slice(0, MAX_PREFERRED_AREAS) }))}
                  onOtherText={(text) => void addArea(text).then((added) => setForm((f) => ({ ...f, preferredAreas: [...f.preferredAreas, added.name].slice(0, MAX_PREFERRED_AREAS) }))).catch(() => setPreferredNote(t('error.server')))}
                  otherLabel={(text) => t('form.select.addArea', { text })}
                />
              )}
              <GoogleBusinessSearch kind="area" labelKey="google.pref" testId="google-preferred-search" onPick={onPreferredGooglePick} />
              {preferredNote && <span className="sub" role="status">{preferredNote}</span>}
              <div className="chk reg-tap">
                <Toggle
                  label={t('reg.js.anywhere', { city })}
                  on={form.anywhere}
                  onChange={(on) => setForm((f) => ({ ...f, anywhere: on, travelKm: on && !f.travelKm ? '25' : f.travelKm }))}
                />
                <Toggle label={t('reg.js.need.move')} on={form.relocate} onChange={(on) => set('relocate', on)} />
              </div>
            </div>
            <div>
              {mapPlaces.length === 0 ? (
                <span className="sub">{t('reg.js.mapNeedsPlace')}</span>
              ) : (
                <>
                  <TravelMap places={mapPlaces} areas={areas} anywhere={form.anywhere} label={t('reg.js.map')} />
                  <div className="reg-covered" data-testid="covered">
                    <strong>{t('reg.js.covered', { count: covered.length })}</strong>
                    <span className="sub">{mapPlaces.map((p) => `${p.kind === 'home' ? '🔴' : '🟣'} ${p.kind === 'home' ? t('reg.js.mapHome').toLowerCase() : p.name} ${p.km} km`).join(' · ')}</span>
                    <div className="chk">
                      {covered.map((a) => (
                        <span key={a.name} className="reg-area">{a.name}</span>
                      ))}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </fieldset>

        <fieldset className="sec" id="reg-needs">
          <SectionHead n={3} title={t('reg.js.needs')} />
          <span className="sub">{t('reg.js.needsHint')}</span>
          <div className="chk reg-tap">
            <Toggle label={t('reg.js.need.stay')} on={form.accommodation} onChange={(on) => set('accommodation', on)} />
            {NEEDS.map((need) => (
              <Toggle
                key={need}
                label={t(`reg.js.need.${need}`)}
                on={form.jobNeeds.includes(need)}
                onChange={(on) => setForm((f) => ({ ...f, jobNeeds: on ? [...f.jobNeeds, need] : f.jobNeeds.filter((x) => x !== need) }))}
              />
            ))}
          </div>
          <span className="reg-label">{t(`reg.js.has.title.${pronoun}`)}</span>
          <div className="chk reg-tap">
            <Toggle label={t('reg.js.has.twoWheeler')} on={form.ownVehicle} onChange={(on) => set('ownVehicle', on)} />
            <Toggle label={t('reg.js.has.smartphone')} on={form.smartphone} onChange={(on) => set('smartphone', on)} />
          </div>
          <OneOf label={t('reg.js.licence')} value={form.licence} onChange={(v) => set('licence', v)} options={choiceOptions(t, LICENCES)} />
        </fieldset>

        <fieldset className="sec" id="reg-work">
          <SectionHead n={4} title={t('reg.js.work')} />
          {form.trades.map((row, i) => {
            const isOther = row.trade === OTHER_TRADE;
            return (
              <div className="reg-box" key={i}>
                <div className="reg-box__head">
                  <span className="lbl">{i === 0 ? t(`reg.js.tradeLooking.${pronoun}`) : t('reg.js.tradeN', { n: i + 1 })}</span>
                  {i > 0 && (
                    <button type="button" className="reg-link-btn danger" onClick={() => setForm((f) => ({ ...f, trades: f.trades.filter((_, j) => j !== i) }))}>
                      {t('reg.remove')}
                    </button>
                  )}
                </div>
                <div className="fg">
                  <SelectField
                    label={t('reg.trade.label')}
                    required={i === 0}
                    value={row.trade}
                    onChange={(v) => setTrade(i, { trade: v })}
                    options={tradeOptions}
                    placeholder={t('reg.trade.choose')}
                    error={i === 0 ? err('trade') : undefined}
                    // Owner, 17 Dec 2026: type and the trades pop up; a trade not on the list goes in as Other, typed.
                    searchable
                    otherValue={OTHER_TRADE}
                    onOtherText={(text) => setTrade(i, { trade: OTHER_TRADE, other: text })}
                    otherText={row.other}
                    otherLabel={(text) => t('form.select.addTrade', { text })}
                  />
                  {isOther && (
                    <TextField
                      label={t('reg.trade.typeIt')}
                      value={row.other}
                      onChange={(v) => setTrade(i, { other: v })}
                      hint={<span style={{ color: 'var(--amber)', fontWeight: 600 }}>{t('reg.trade.newTrade')}</span>}
                    />
                  )}
                  <SelectField
                    label={t('reg.js.years')}
                    value={row.years}
                    onChange={(v) => setTrade(i, { years: v })}
                    options={choiceOptions(t, YEARS)}
                    error={tradeName(row) && !row.years ? err('years') : undefined}
                  />
                </div>
              </div>
            );
          })}
          {err('duplicateTrade') && <span className="vno" role="alert">{err('duplicateTrade')}</span>}
          {canAddTrade && (
            <Button onClick={() => setForm((f) => ({ ...f, trades: [...f.trades, { trade: '', other: '', years: '' }] }))} style={{ alignSelf: 'flex-start' }}>
              {t('reg.js.addTrade', { count: 3 - form.trades.length })}
            </Button>
          )}
          <div className="fg">
            <SelectField
              label={t('reg.js.workingNow')}
              value={form.workingNow}
              onChange={(v) => set('workingNow', v as JobSeekerForm['workingNow'])}
              options={[
                { value: 'no', label: t('reg.no') },
                { value: 'yes', label: t('reg.yes') },
              ]}
            />
            <TextField label={form.workingNow === 'yes' ? t('reg.js.currentEmployer') : t('reg.js.lastEmployer')} value={form.lastEmployer} onChange={(v) => set('lastEmployer', v)} />
            <SelectField label={form.workingNow === 'yes' ? t('reg.js.currentRole') : t('reg.js.lastRole')} value={form.lastRole} onChange={(v) => set('lastRole', v)} options={tradeOptions.filter((o) => o.value !== OTHER_TRADE)} placeholder={t('reg.trade.choose')} />
            <MoneyField label={form.workingNow === 'yes' ? t('reg.js.currentSalary') : t('reg.js.lastSalary')} value={form.lastSalaryPaise} onChange={(v) => set('lastSalaryPaise', v)} />
          </div>
        </fieldset>

        <fieldset className="sec" id="reg-salary">
          <SectionHead n={5} title={t('reg.js.salaryTiming')} />
          <div className="fg">
            <MoneyField
              label={t('reg.js.minSalary')}
              required
              value={form.minSalaryPaise}
              onChange={(v) => setForm((f) => ({ ...f, minSalaryPaise: v, keepHighSalary: false }))}
              error={err('minSalary')}
            />
            <MoneyField label={t('reg.js.maxSalary')} value={form.maxSalaryPaise} onChange={(v) => set('maxSalaryPaise', v)} error={err('maxSalary') ?? err('salaryOrder')} />
            {/* Owner, 26 Dec 2026: the minimum / maximum tip, directly under the two fields and above the trade's pay tip. */}
            <SalaryTip trade={primaryTrade} period={form.period} />
            {hasPayTip(primaryTrade) ? (
              <PayTip trade={primaryTrade} years={primaryYears} amountPaise={form.minSalaryPaise} period={form.period} mode="job_seeker" />
            ) : primaryTrade && (
              <span className="reg-hint reg-full">
                ⓘ{' '}
                {t((primaryTrade.hintMaxPaise ?? primaryTrade.salaryMaxPaise) <= (primaryTrade.hintMinPaise ?? primaryTrade.salaryMinPaise) ? 'reg.salary.marketHintSingle' : 'reg.salary.marketHint', {
                  trade: primaryTrade.name,
                  from: formatINR(primaryTrade.hintMinPaise ?? primaryTrade.salaryMinPaise),
                  to: formatINR(primaryTrade.hintMaxPaise ?? primaryTrade.salaryMaxPaise),
                })}
              </span>
            )}
            <OneOf
              label={t('reg.js.per')}
              required
              value={form.period}
              onChange={(v) => set('period', v as JobSeekerForm['period'])}
              options={[
                { value: 'monthly', label: t('reg.per.month') },
                { value: 'daily', label: t('reg.per.day') },
              ]}
            />
            <DateField label={t('reg.js.availableFrom')} value={form.availableFrom} min={todayKey} onChange={(v) => set('availableFrom', v)} error={err('availableFrom')} />
            <OneOf label={t('reg.js.shift')} value={form.shift} onChange={(v) => set('shift', v)} options={choiceOptions(t, SHIFT_PREFERENCES)} error={err('shift')} />
            <OneOf label={t('reg.js.jobType')} value={form.jobType} onChange={(v) => set('jobType', v)} options={choiceOptions(t, JOB_TYPES)} error={err('jobType')} />
          </div>
          {aboveMarket && primaryTrade && form.minSalaryPaise && (
            <div className="warn" role="alert">
              <strong>⚠ {t('reg.salary.aboveTitle')}</strong>{' '}
              {t('reg.salary.aboveBody', {
                trade: primaryTrade.name,
                from: formatINR(primaryTrade.salaryMinPaise),
                to: formatINR(primaryTrade.salaryMaxPaise),
                asked: formatINR(form.minSalaryPaise),
              })}
              <br />
              <br />
              {t('reg.salary.aboveGuarantee', {
                asked: formatINR(form.minSalaryPaise),
                floor: formatINR(guaranteeFloorPaise(primaryTrade, form.minSalaryPaise) ?? 0),
              })}
              <div className="reg-actions" style={{ marginTop: 12 }}>
                <Button variant="primary" onClick={() => document.getElementById('reg-min-salary-anchor')?.scrollIntoView({ block: 'center' })}>
                  {t('reg.salary.lowered')}
                </Button>
                <Button onClick={() => set('keepHighSalary', true)} aria-pressed={form.keepHighSalary}>
                  {form.keepHighSalary ? '✓ ' : ''}
                  {t('reg.salary.keep', { asked: formatINR(form.minSalaryPaise) })}
                </Button>
              </div>
            </div>
          )}
          <span id="reg-min-salary-anchor" />
        </fieldset>

        <fieldset className="sec" id="reg-languages">
          <SectionHead n={6} title={t(`reg.js.languages.${pronoun}`)} />
          <div className="fld" role="group" aria-label={t('reg.js.speaks')}>
            <span className="reg-label">
              {t('reg.js.speaks')}
            </span>
            <div className="chk reg-tap">
              {spokenChoices.map((l) => (
                <Toggle key={l} label={l} on={form.spoken.includes(l)} onChange={(on) => setForm((f) => ({ ...f, spoken: on ? [...f.spoken, l] : f.spoken.filter((x) => x !== l) }))} />
              ))}
            </div>
            {err('spoken') && <span className="vno" role="alert">{err('spoken')}</span>}
          </div>
        </fieldset>

        <fieldset className="sec">
          <SectionHead n={7} title={t('reg.js.referredBy')} aside={t('reg.js.extrasOptional')} />
          <div className="fg">
            <ReferredBy form={form} setForm={setForm} />
          </div>
        </fieldset>

        <div id="reg-consent">
          <ExplainScript
            n={8}
            title={t(`reg.js.explain.${pronoun}`)}
            // Job Seeker Terms v1.1 "In short", read aloud (rev 176; English, rev 193); the older script until it loads.
            script={inShort ?? (scriptTerms ? jobSeekerConsentScript(scriptTerms) : null)}
            note={t('reg.js.explainNote')}
          />
        </div>

        {!noCheck && (
        <fieldset className="sec" data-missing={showErrors && !mobile.requestId && mobileValid ? 'true' : undefined}>
          <SectionHead n={9} title={t('reg.checkMobile.title')} />
          <span className="sub">{t(noCode ? 'proof.sectionHint' : 'reg.checkMobile.hint')}</span>
          {codeRanOut && !mobile.requestId && (
            <div className="warn" role="alert">
              {t(noCode ? 'proof.expired' : 'reg.checkMobile.ranOut')}
            </div>
          )}
          {!/^[6-9]\d{9}$/.test(mobile.mobile) && !mobile.requestId ? (
            <span className="vno">{t('reg.checkMobile.needNumber')}</span>
          ) : (
            <VerifiedMobile
              purpose="job_seeker"
              codeOnly
              whatsapp={{ same: form.whatsappSame, value: form.whatsapp }}
              value={mobile}
              onChange={(next) => {
                setMobile(next);
                set('mobile', next.mobile);
                if (next.requestId) setCodeRanOut(false);
              }}
              onAlreadyRegistered={(record) => setDuplicate(record)}
            />
          )}
        </fieldset>
        )}

        {saveError && (
          <div className="warn" role="alert">
            {saveError}
          </div>
        )}
        {showErrors && (errors.length > 0 || !mobile.requestId || (senior && !forStaffId)) && (
          <div className="warn" role="alert">
            {t('reg.missing.title', {
              list: [...(senior && !forStaffId ? [t('handled.missing')] : []), ...errors.map((e) => t(FIELD_NAMES[e])), ...(mobile.requestId ? [] : [t(noCode ? 'proof.missingMobile' : 'reg.missing.mobileCheck')])].join(', '),
            })}
          </div>
        )}
        <div className="reg-actions">
          <Button variant="primary" onClick={onSave} loading={save.isPending || numberGuard.checking} aria-describedby="reg-save-note">
            {t('reg.js.save')}
          </Button>
          <CallBackLaterButton
            form={form}
            mobile={mobile.mobile}
            name={form.name}
            leadId={callbackLead.leadId}
            onSaved={() => {
              callbackLead.forget();
              serverDraft.forget(draft.discard());
              setMobile({ mobile: '', requestId: null, verifiedAt: null });
            }}
          />
          {showErrors && needed > 0 && (
            <strong className="reg-needed" data-testid="fields-needed">
              {needed === 1 ? '1 field needed' : `${needed} fields needed`}
            </strong>
          )}
          <span className="sub" id="reg-save-note">
            {!mobile.requestId
              ? t(noCode ? 'proof.saveNote' : 'reg.checkMobile.saveNote')
              : t('reg.js.saveNote')}
          </span>
        </div>
      </Card>
    </div>
  );
}

/** "Referred by (RF- ID or partner's mobile)" — looked up, then linked by id. */
function ReferredBy({ form, setForm }: { form: JobSeekerForm; setForm: (fn: (f: JobSeekerForm) => JobSeekerForm) => void }) {
  const t = useT();
  const [error, setError] = useState<string | null>(null);
  const find = useMutation({
    mutationFn: (q: string) =>
      api.get<{ partner: { id: string; code: string; name: string } | null }>('/screens/call-registration/referral-partners', { query: { q } }),
    onSuccess: ({ partner }) => {
      if (!partner) {
        setError(t('reg.js.referralNotFound'));
        return;
      }
      setError(null);
      setForm((f) => ({ ...f, referredBy: partner, heardFrom: 'referral_partner' }));
    },
    onError: () => setError(t('error.server')),
  });
  if (form.referredBy) {
    return (
      <div className="fld">
        <span className="reg-label">{t('reg.js.referredBy')}</span>
        <span className="reg-chip">
          {form.referredBy.code} · {form.referredBy.name}
          <button type="button" aria-label={t('reg.chip.remove', { item: form.referredBy.code })} onClick={() => setForm((f) => ({ ...f, referredBy: null, referredByQuery: '' }))}>
            ×
          </button>
        </span>
      </div>
    );
  }
  return (
    <div className="fld">
      <TextField
        label={t('reg.js.referredBy')}
        value={form.referredByQuery}
        onChange={(v) => setForm((f) => ({ ...f, referredByQuery: v }))}
        placeholder="RF-00042"
        error={error ?? undefined}
      />
      <Button onClick={() => {
        // A partner's mobile typed with +91, spaces or dashes is looked up by its 10 digits.
        const q = form.referredByQuery.trim();
        find.mutate(/^[+\d\s()-]+$/.test(q) && q.replace(/\D/g, '').length >= 10 ? cleanMobileInput(q) : q);
      }} loading={find.isPending} disabled={form.referredByQuery.trim().length < 4}>
        {t('reg.js.findPartner')}
      </Button>
    </div>
  );
}
