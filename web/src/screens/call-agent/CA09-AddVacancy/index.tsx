import { SendLinkButtons, type SendChannel } from '../../../components/SendLinkButtons';
import { CopyLinkButton } from '../_lib/CopyLinkButton';
import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, ButtonLink } from '../../../components/Button';
import { Card } from '../../../components/Card';
import { ErrorState } from '../../../components/ErrorState';
import { SkeletonCard } from '../../../components/Skeleton';
import { TopBar } from '../../../components/TopBar';
import { useToast } from '../../../components/Toast';
import { DateField, MoneyField, OtpInput, SelectField, TextField } from '../../../components/fields';
import { useT } from '../../../i18n/I18nProvider';
import type { MessageKey } from '../../../i18n/en';
import { api } from '../../../lib/api/client';
import { isApiError } from '../../../lib/api/errors';
import { useNoCodeProof, WhenSmsCodes } from '../../../lib/api/serverFeatures';
import { formatDateIST, formatDateTimeIST, istDateKey, istStartOfDay } from '../../../lib/format/date';
import { formatINR } from '../../../lib/format/money';
import { useClock, useNow } from '../../../lib/useNow';
import { usePortalHome } from '../../../portals/PortalContext';
import { HandledByPicker, useIsSeniorPortal } from '../../shared/HandledByPicker';
import { errorDetail, findTrade, qk, tradePickerOptions, useTrades, type BusinessHit } from '../_registration/api';
import { hasPayTip, PayTip } from '../_registration/PayTip';
import { choiceOptions, DraftNote, SectionHead } from '../_registration/kit';
import { EXPERIENCE_NEEDED, HEADCOUNTS, OTHER_TRADE, VACANCY_EXTRAS, WEEKLY_OFF } from '../_registration/options';
import { isAboveMarket, isBelowLegalMinimum } from '../_registration/salary';
import { DraftsChip } from '../_registration/DraftsChip';
import { useResumeKey } from '../_registration/useResumeKey';
import { useServerDraftSync } from '../_registration/serverDraft';
import { useDraft } from '../_registration/useDraft';
import { DEFAULT_WEEKLY_OFF, draftPatchBody, hasShift, needsOwnerConfirmation, vacancyBody, vacancyErrors, EMPTY_VACANCY, type VacancyForm } from './payload';
import { useBusinessJourney } from '../../shared/BusinessJourneyCard';
import '../_registration/registration.css';
import './vacancy.css';
import { SavedVacancy } from './SavedVacancy';

/**
 * Add a vacancy — design CA09-AddVacancy, plus the owner's confirmation the
 * guide asks for (OTP read out on the call, or a link) and the legal minimum
 * wage acknowledgement. Call agents can add a vacancy to any business; the
 * account agent is told. `?business=<id>` preselects the business and
 * `?draft=<vacancyId>` finishes a draft made from a business's "Staff needed".
 */
interface Saved {
  id: string;
  code: string;
  /** 1 Dec: below the legal minimum, the owner must agree before he confirms. */
  belowLegalMinimum?: boolean;
  /**
   * Owner, 21 Dec 2026: with BUSINESS_QUICK_ONBOARDING on the server opens a vacancy staff add at once
   * ('open', or 'pending_tl_check' when unusual); only 'awaiting_confirmation' needs the owner's confirmation step.
   */
  status?: string;
}


interface DraftVacancy {
  id: string;
  code: string;
  tradeSkill: string;
  headcount: number;
  salaryMinPaise: number | null;
  salaryMaxPaise: number | null;
  salaryPeriod: string | null;
  shift: string | null;
  startDate: string | null;
  status: string;
  business?: { id: string; code: string; name: string; locality: string | null; verificationStatus: string | null; inPersonOnboardedAt: string | null };
}

/** 29 Nov browser test: name what is missing beside Save, like the job seeker form. */
const VACANCY_FIELD_NAMES: Record<string, MessageKey> = {
  business: 'reg.vac.business',
  trade: 'reg.vac.trade',
  salaryMin: 'reg.vac.salaryFromMonth',
  // BUG-CA-01: named like the job seeker form's own "Still needed" list, which
  // names this same problem with the clear sentence, not just the field label.
  salaryMax: 'reg.vac.salaryTo',
  salaryOrder: 'reg.err.salaryOrder',
  ownerTold: 'reg.legal.tick',
  genderReason: 'reg.vac.genderReason',
};

/**
 * BUG-CA-01 (live QA, 2 Dec): a max salary below the min only said "Fill this
 * in." under the field, same as every other empty field — same clear message
 * the job seeker form (CA08-Register) already shows for this (`reg.err.salaryOrder`).
 */
const VACANCY_ERROR_TEXT: Partial<Record<string, MessageKey>> = {
  salaryOrder: 'reg.err.salaryOrder',
};

/**
 * Join the "Still needed" items the way a sentence reads, never the way a
 * data list prints: drop any blank item (BUG-CA-01, "Still needed: Salary up
 * to, …" with a stray "., ") and strip a trailing full stop from an item
 * before the comma, since `reg.err.salaryOrder` is a full sentence but every
 * other item here is a bare field name.
 */
function joinMissing(items: string[]): string {
  return items
    .map((item) => item.trim().replace(/\.+$/, ''))
    .filter((item) => item.length > 0)
    .join(', ');
}

/** A vacancy has no number to check. */
const NO_MOBILE = { mobile: '', requestId: null, verifiedAt: null };

/** `businessCode`: the form sits beside a WhatsApp chat, for that chat's business only (22 Dec 2026). */
export default function AddVacancy(props: { businessCode?: string; onClose?: () => void } = {}) {
  return <AddVacancyForm key={useResumeKey()} {...props} />;
}

function AddVacancyForm({ businessCode, onClose }: { businessCode?: string; onClose?: () => void }) {
  const embedded = Boolean(businessCode);
  const t = useT();
  const [params] = useSearchParams();
  const draftId = embedded ? null : params.get('draft');
  const now = useNow();
  const todayKey = istDateKey(now);
  const [form, setForm, draft] = useDraft<VacancyForm>('vacancy', EMPTY_VACANCY, { disabled: Boolean(draftId) || embedded, ignore: ['business'] });
  const serverDraft = useServerDraftSync('vacancy', draft, NO_MOBILE);
  // Rev 193: the legal minimum shown is the one for the chosen business's zone.
  const trades = useTrades(form.business?.id ?? null);
  const queryClient = useQueryClient();
  // Owner, 21 Dec 2026: the CEO, a Manager or a Team Lead must pick the agent who follows this vacancy.
  const senior = useIsSeniorPortal();
  const [forStaffId, setForStaffId] = useState('');
  const [saved, setSaved] = useState<Saved | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [legalFromApi, setLegalFromApi] = useState<number | null>(null);
  const set = <K extends keyof VacancyForm>(key: K, value: VacancyForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const draftVacancy = useQuery({
    queryKey: ['vacancies', draftId],
    queryFn: () => api.get<DraftVacancy>(`/vacancies/${encodeURIComponent(draftId!)}`),
    enabled: Boolean(draftId),
  });
  const preselected = businessCode ?? params.get('business');
  const preselectedBusiness = useQuery({
    queryKey: ['businesses', preselected, 'search'],
    queryFn: () => api.get<BusinessHit[]>('/screens/call-registration/businesses', { query: { q: preselected } }),
    enabled: Boolean(preselected) && !draftId && !form.business,
  });
  useEffect(() => {
    const hit = preselectedBusiness.data?.find((b) => b.code === preselected) ?? (embedded ? undefined : preselectedBusiness.data?.[0]);
    if (hit && !form.business) setForm((f) => ({ ...f, business: hit }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fill once when found
  }, [preselectedBusiness.data]);

  useEffect(() => {
    const v = draftVacancy.data;
    if (!v) return;
    const listed = findTrade(trades.data, v.tradeSkill);
    setForm((f) => ({
      ...f,
      business: v.business
        ? {
            id: v.business.id,
            code: v.business.code,
            name: v.business.name,
            locality: v.business.locality,
            verificationStatus: v.business.verificationStatus,
            canShowCandidates: v.business.verificationStatus === 'verified' || Boolean(v.business.inPersonOnboardedAt),
            contactName: null,
            contactRole: null,
            branches: [],
          }
        : f.business,
      trade: listed ? listed.name : OTHER_TRADE,
      otherTrade: listed ? '' : v.tradeSkill,
      headcount: String(v.headcount),
      salaryMinPaise: v.salaryMinPaise,
      salaryMaxPaise: v.salaryMaxPaise,
      period: v.salaryPeriod === 'daily' ? 'daily' : 'monthly',
      shift: v.shift ?? '',
      startDate: v.startDate ? v.startDate.slice(0, 10) : '',
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fill once when loaded
  }, [draftVacancy.data, trades.data]);

  const tradeName = form.trade === OTHER_TRADE ? form.otherTrade.trim() : form.trade;
  const trade = findTrade(trades.data, tradeName);
  const belowLegal = isBelowLegalMinimum(trade, form.salaryMinPaise, form.period) || legalFromApi !== null;
  const legalMinimum = trade?.legalMinimumPaise ?? legalFromApi;
  const aboveMarket = isAboveMarket(trade, form.salaryMinPaise, form.period);
  const errors = vacancyErrors(form, tradeName, belowLegal);
  const err = (k: string) => (showErrors && errors.includes(k) ? t(VACANCY_ERROR_TEXT[k] ?? 'reg.err.required') : undefined);
  // Owner, 28 Dec 2026: business, trade, how many and pay are all that is asked; the rest waits under "More details".
  const [moreOpen, setMoreOpen] = useState(false);
  const moreErrors = ['genderReason'];
  const showMore = moreOpen || (showErrors && errors.some((k) => moreErrors.includes(k)));

  // 20 Dec (owner): the shift is the typed Start / End. On Save it is matched to one of the business's shifts or added, so the
  // vacancy's stored shift times are always the times typed here.
  const businessId = form.business?.id ?? null;
  const shifts = useQuery({
    queryKey: ['businesses', businessId, 'shifts'],
    queryFn: () => api.get<BusinessShift[]>(`/businesses/${encodeURIComponent(businessId!)}/shifts`),
    enabled: Boolean(businessId),
  });
  const save = useMutation({
    mutationFn: async (): Promise<Saved> => {
      let shiftId = '';
      const withShift = hasShift(form);
      const same = (shifts.data ?? []).find((x) => x.startTime === form.startsAt && x.endTime === form.endsAt);
      if (same) shiftId = same.id;
      else if (withShift) {
        try {
          const added = await api.post<BusinessShift>(`/businesses/${encodeURIComponent(form.business!.id)}/shifts`, { startTime: form.startsAt, endTime: form.endsAt });
          shiftId = added.id;
          void shifts.refetch();
        } catch (e) {
          throw new Error(t('vac.form.shiftSaveFailed', { reason: isApiError(e) ? e.message : t('error.server') }));
        }
      }
      const timed = { ...form, businessShiftId: shiftId };
      if (draftId) {
        await api.patch(`/vacancies/${draftId}`, draftPatchBody(timed, tradeName, todayKey));
        return api.post<Saved>(`/vacancies/${draftId}/submit-for-confirmation`, { ownerToldMinimumWage: form.ownerTold });
      }
      return api.post<Saved>('/vacancies', { ...vacancyBody(timed, tradeName, todayKey), ...(senior ? { forStaffId } : {}) });
    },
    onSuccess: (v) => {
      serverDraft.forget(draft.clear());
      // A typed trade is added to the list by this save: read the list again.
      void queryClient.invalidateQueries({ queryKey: qk.trades });
      setSaved({ id: v.id, code: v.code, belowLegalMinimum: v.belowLegalMinimum === true, status: v.status });
    },
    onError: (e) => {
      const legal = errorDetail(e, 'legalMinimumPaise');
      if (typeof legal === 'number') {
        setLegalFromApi(legal);
        setSaveError(t('reg.vac.legalFromApi'));
        return;
      }
      setSaveError(isApiError(e) || e instanceof Error ? e.message : t('error.server'));
    },
  });

  if (saved && !needsOwnerConfirmation(saved)) {
    return (
      <SavedVacancy
        vacancy={saved}
        businessId={form.business?.id}
        businessName={form.business?.name ?? ''}
        trade={tradeName}
        headcount={form.headcount}
        canShowCandidates={Boolean(form.business?.canShowCandidates)}
        onClose={onClose}
        onAddAnother={
          draftId
            ? undefined
            : () => {
                setSaved(null);
                setShowErrors(false);
                setSaveError(null);
                setLegalFromApi(null);
                setForm({ ...EMPTY_VACANCY, business: form.business });
              }
        }
      />
    );
  }
  if (saved) {
    // NO_CODE_PROOF: what to read out on the recorded call (the details the owner confirms).
    const salaryText =
      form.salaryMinPaise && form.salaryMaxPaise && form.salaryMaxPaise !== form.salaryMinPaise
        ? `${formatINR(form.salaryMinPaise)} to ${formatINR(form.salaryMaxPaise)}`
        : form.salaryMinPaise
          ? formatINR(form.salaryMinPaise)
          : '';
    const details = [
      `${form.headcount || '1'} ${tradeName}`.trim(),
      salaryText ? `${salaryText} a ${form.period === 'daily' ? 'day' : 'month'}` : '',
      form.startsAt && form.endsAt ? `${form.startsAt} to ${form.endsAt}` : form.shift,
      `starting ${formatDateIST(istStartOfDay(form.startDate || todayKey))}`,
    ]
      .filter(Boolean)
      .join(', ');
    return <ConfirmVacancy preAccepted={form.ownerTold} vacancy={saved} businessId={form.business?.id} businessName={form.business?.name ?? ''} canShowCandidates={Boolean(form.business?.canShowCandidates)} details={details} />;
  }
  if (draftId && draftVacancy.isLoading) return <div className="reg"><TopBar icon="vacancies" iconTone="gold" title={t('screen.CA09-AddVacancy')} /><SkeletonCard height={400} /></div>;
  if (draftId && draftVacancy.error) {
    return (
      <div className="reg">
        <TopBar icon="vacancies" iconTone="gold" title={t('screen.CA09-AddVacancy')} />
        <ErrorState error={draftVacancy.error} onRetry={() => void draftVacancy.refetch()} />
      </div>
    );
  }

  const onSave = () => {
    setShowErrors(true);
    setSaveError(null);
    if (senior && !draftId && !forStaffId) return;
    if (errors.length) return;
    save.mutate();
  };

  return (
    <div className="reg reg--wide">
      <TopBar icon="vacancies" iconTone="gold" title={draftId ? t('reg.vac.finishTitle') : t('screen.CA09-AddVacancy')} actions={embedded ? undefined : <DraftsChip current={draft.id} />} subtitle={t('reg.vac.subtitle')} />
      <DraftNote restored={draft.restored} onDiscard={() => serverDraft.forget(draft.discard())} />
      <Card className="reg-form">
        {!draftId && <HandledByPicker value={forStaffId} onChange={setForStaffId} error={showErrors && !forStaffId ? t('handled.required') : undefined} />}
        <fieldset className="sec">
          <SectionHead title={t('vac.form.secJob')} />
          <div className="fg">
            <BusinessPicker value={form.business} onChange={(b) => setForm((f) => ({ ...f, business: b, branchId: '', businessShiftId: '' }))} error={err('business')} locked={Boolean(draftId) || embedded} />
            {form.business && form.business.branches.length > 0 && (
              <Chips
                label={t('reg.vac.branch')}
                value={form.branchId}
                onPick={(v) => set('branchId', v)}
                options={[{ value: '', label: t('reg.vac.mainOutlet') }, ...form.business.branches.map((b) => ({ value: b.id, label: `${b.name}${b.locality ? ` · ${b.locality}` : ''}` }))]}
              />
            )}
            <SelectField
              label={t('reg.vac.trade')}
              required
              value={form.trade}
              onChange={(v) => set('trade', v)}
              options={[...tradePickerOptions(trades.data), { value: OTHER_TRADE, label: t('reg.trade.other') }]}
              placeholder={t('reg.trade.choose')}
              error={err('trade')}
              // Owner, 18 Dec 2026: type and the trades pop up; one not on the list is added with "+ Add trade".
              searchable
              otherValue={OTHER_TRADE}
              onOtherText={(text) => setForm((f) => ({ ...f, trade: OTHER_TRADE, otherTrade: text }))}
              otherText={form.otherTrade}
              otherLabel={(text) => t('form.select.addTrade', { text })}
            />
            {form.trade === OTHER_TRADE && (
              <TextField label={t('reg.trade.typeIt')} value={form.otherTrade} onChange={(v) => set('otherTrade', v)} hint={t('reg.trade.newTrade')} />
            )}
            <SelectField label={t('reg.vac.openings')} required value={form.headcount} onChange={(v) => set('headcount', v)} options={HEADCOUNTS.map((n) => ({ value: n, label: n }))} placeholder={null} />
          </div>
          <Chips
            label={t('vac.form.per')}
            value={form.period}
            onPick={(v) => set('period', v as VacancyForm['period'])}
            options={[
              { value: 'monthly', label: t('vac.form.perMonth') },
              { value: 'daily', label: t('vac.form.perDay') },
            ]}
          />
          <div className="fg">
            <MoneyField
              label={form.period === 'daily' ? t('reg.vac.salaryFromDay') : t('reg.vac.salaryFromMonth')}
              required
              value={form.salaryMinPaise}
              onChange={(v) => setForm((f) => ({ ...f, salaryMinPaise: v }))}
              error={err('salaryMin') ?? err('salaryOrder')}
            />
            <MoneyField label={t('reg.vac.salaryTo')} required value={form.salaryMaxPaise} onChange={(v) => set('salaryMaxPaise', v)} error={err('salaryMax')} />
            {hasPayTip(trade) ? (
              <PayTip
                trade={trade}
                years={EXPERIENCE_NEEDED.find((e) => e.value === form.experience)?.years ?? null}
                amountPaise={form.salaryMinPaise}
                period={form.period}
                mode="vacancy"
              />
            ) : trade && (
              <span className="reg-hint reg-full">
                ⓘ {t((trade.hintMaxPaise ?? trade.salaryMaxPaise) <= (trade.hintMinPaise ?? trade.salaryMinPaise) ? 'reg.salary.marketHintSingle' : 'reg.salary.marketHint', { trade: trade.name, from: formatINR(trade.hintMinPaise ?? trade.salaryMinPaise), to: formatINR(trade.hintMaxPaise ?? trade.salaryMaxPaise) })}
              </span>
            )}
          </div>
          {aboveMarket && trade && <div className="warn">⚠ {t('reg.vac.aboveMarket', { trade: trade.name, to: formatINR(trade.salaryMaxPaise) })}</div>}
          {belowLegal && (
            <div className="warn" role="alert">
              ⚠ <strong>{t('reg.legal.title')}</strong> {legalMinimum ? t('reg.legal.body', { amount: formatINR(legalMinimum), zone: trade?.zone ?? 1 }) : t('reg.legal.bodyNoAmount')}
              <label>
                <input type="checkbox" checked={form.ownerTold} onChange={(e) => set('ownerTold', e.target.checked)} /> {t('reg.legal.tick')}
              </label>
              {err('ownerTold') && <span className="vno">{t('reg.legal.tickFirst')}</span>}
            </div>
          )}
          {form.business && !form.business.canShowCandidates && <div className="warn">{t('reg.vac.unverified')}</div>}
        </fieldset>

        <fieldset className="sec">
          <button type="button" className="reg-more" aria-expanded={showMore} onClick={() => setMoreOpen(!showMore)} data-testid="vacancy-more-toggle">
            {showMore ? t('vac.form.moreClose') : t('vac.form.moreOpen')}
          </button>
          <span className="sub">{t('vac.form.moreHint')}</span>
          {showMore && (
            <div className="sec" data-testid="vacancy-more">
              <div className="fg">
            <ShiftChips
              shifts={shifts.data ?? []}
              startsAt={form.startsAt}
              endsAt={form.endsAt}
              hasBusiness={Boolean(form.business)}
              oldShift={!form.startsAt && !form.endsAt ? form.shift : ''}
              onPick={(shift) => setForm((f) => ({ ...f, businessShiftId: shift.id, startsAt: shift.startTime, endsAt: shift.endTime }))}
            />
            <TimeField label={t('reg.vac.starts')} value={form.startsAt} onChange={(v) => set('startsAt', v)} />
            <TimeField label={t('reg.vac.ends')} value={form.endsAt} onChange={(v) => set('endsAt', v)} />
            <DateField label={t('vac.form.neededFrom')} value={form.startDate || (draftId ? '' : todayKey)} min={todayKey} onChange={(v) => set('startDate', v)} />
                <SelectField label={t('reg.vac.weeklyOff')} value={form.weeklyOff || DEFAULT_WEEKLY_OFF} onChange={(v) => set('weeklyOff', v)} options={choiceOptions(t, WEEKLY_OFF).map((o) => (o.value === DEFAULT_WEEKLY_OFF ? { ...o, label: t('vac.form.anyDay') } : o))} placeholder={null} />
              </div>
          {!draftId && (
            <>
              <Chips
                label={t('reg.vac.interviewType')}
                value={form.interviewType}
                onPick={(v) => set('interviewType', v as VacancyForm['interviewType'])}
                options={[
                  { value: 'walk_in', label: t('reg.vac.walkIn') },
                  { value: 'scheduled', label: t('reg.vac.fixedTime') },
                ]}
              />
              <div className="fg">
                <DateField
                  label={form.interviewType === 'scheduled' ? t('reg.vac.interviewDay') : t('vac.form.interviewDayLater')}
                  value={form.interviewDate}
                  min={todayKey}
                  onChange={(v) => set('interviewDate', v)}
                  
                />
                {form.interviewType === 'scheduled' && (
                  <>
                    <TimeField label={t('reg.vac.slotFrom')} value={form.slotStart} onChange={(v) => set('slotStart', v)} />
                    <TimeField label={t('reg.vac.slotTo')} value={form.slotEnd} onChange={(v) => set('slotEnd', v)} />
                  </>
                )}
              </div>
              {form.interviewType === 'scheduled' && <span className="sub">{t('vac.form.slotOrWalkIn')}</span>}
            </>
          )}
          <div className="fld" role="group" aria-label={t('vac.form.gives')}>
            <span className="reg-label">{t('vac.form.gives')}</span>
            <div className="vac-chips">
              {VACANCY_EXTRAS.map((x) => {
                const on = form.extras.includes(x.value);
                return (
                  <button key={x.value} type="button" className={on ? 'vac-chip on' : 'vac-chip'} aria-pressed={on} onClick={() => set('extras', on ? form.extras.filter((v) => v !== x.value) : [...form.extras, x.value])}>
                    {t(x.label)}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="fg">
            <TextField label={t('reg.vac.jobTitle')} value={form.roleTitle} onChange={(v) => set('roleTitle', v)} />
            <SelectField label={t('reg.vac.experience')} value={form.experience} onChange={(v) => set('experience', v)} options={choiceOptions(t, EXPERIENCE_NEEDED)} placeholder={t('vac.form.expAny')} />
            {!draftId && (
              <TextField
                label={t('reg.vac.contact')}
                value={form.contactName}
                onChange={(v) => set('contactName', v)}
                hint={form.business?.contactName ? t('vac.form.contactOnRecord', { name: form.business.contactName }) : undefined}
              />
            )}
          </div>
          <Chips
            label={t('reg.vac.gender')}
            value={form.gender}
            onPick={(v) => set('gender', v)}
            options={[
              { value: '', label: t('reg.vac.genderAny') },
              { value: 'female', label: t('reg.gender.female') },
              { value: 'male', label: t('reg.gender.male') },
            ]}
          />
          {form.gender && <TextField label={t('reg.vac.genderReason')} required value={form.genderReason} onChange={(v) => set('genderReason', v)} error={err('genderReason')} />}
          <TextField label={t('reg.vac.description')} value={form.description} onChange={(v) => set('description', v)} />
            </div>
          )}
        </fieldset>

        {saveError && (
          <div className="warn" role="alert">
            {saveError}
          </div>
        )}
        {showErrors && senior && !draftId && !forStaffId && (
          <div className="warn" role="alert">
            {t('handled.required')}
          </div>
        )}
        {showErrors && errors.length > 0 && (
          <div className="warn" role="alert">
            {t('reg.missing.title', { list: joinMissing(errors.map((e) => (VACANCY_FIELD_NAMES[e] ? t(VACANCY_FIELD_NAMES[e]) : e))) })}
          </div>
        )}
        <div className="reg-actions">
          <Button variant="primary" onClick={onSave} loading={save.isPending}>
            {t('reg.vac.save')}
          </Button>
          <span className="sub">{t('reg.vac.saveNote')}</span>
        </div>
      </Card>
    </div>
  );
}

interface BusinessShift {
  id: string;
  name: string;
  startTime: string;
  endTime: string;
  label: string;
  category: 'day' | 'night';
}

/**
 * The business's own shifts as quick-pick chips (20 Dec). A chip fills Start and End (replacing what was typed, so
 * switching shifts always switches the times). Nothing is saved here: Save finds or adds the shift for the typed times.
 */
function ShiftChips({ shifts, startsAt, endsAt, hasBusiness, oldShift, onPick }: {
  shifts: BusinessShift[];
  startsAt: string;
  endsAt: string;
  hasBusiness: boolean;
  oldShift: string;
  onPick: (shift: BusinessShift) => void;
}) {
  const t = useT();
  return (
    <div className="reg-full" data-testid="vacancy-shift-chips">
      {!hasBusiness && <span className="sub">{t('vac.form.shiftNeedBusiness')}</span>}
      {shifts.length > 0 && (
        <>
          <span className="reg-label">{t('vac.form.shiftChips')}</span>
          <div className="chk">
            {shifts.map((s) => {
              const on = s.startTime === startsAt && s.endTime === endsAt;
              return (
                <button key={s.id} type="button" className={on ? 'reg-chip on' : 'reg-chip'} aria-pressed={on} onClick={() => onPick(s)}>
                  {s.label}
                </button>
              );
            })}
          </div>
        </>
      )}
      {oldShift && <span className="sub">{t('reg.vac.shiftOld', { shift: oldShift })}</span>}
    </div>
  );
}

/** One choice as tap chips. */
function Chips({ label, value, options, onPick }: { label: string; value: string; options: { value: string; label: string }[]; onPick: (value: string) => void }) {
  return (
    <div className="fld reg-full" role="group" aria-label={label}>
      <span className="reg-label">{label}</span>
      <div className="vac-chips">
        {options.map((o) => (
          <button key={o.value} type="button" className={o.value === value ? 'vac-chip on' : 'vac-chip'} aria-pressed={o.value === value} onClick={() => onPick(o.value)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function TimeField({ label, value, onChange, required, error }: { label: string; value: string; onChange: (v: string) => void; required?: boolean; error?: string }) {
  return (
    <TextField label={label} type="time" value={value} onChange={onChange} required={required} error={error} />
  );
}

/** Business by name, BZ- ID or the last digits of its number. */
function BusinessPicker({ value, onChange, error, locked }: { value: BusinessHit | null; onChange: (b: BusinessHit | null) => void; error?: string; locked?: boolean }) {
  const t = useT();
  const [q, setQ] = useState('');
  const results = useQuery({
    queryKey: ['businesses', 'search', q],
    queryFn: () => api.get<BusinessHit[]>('/screens/call-registration/businesses', { query: { q } }),
    enabled: q.trim().length >= 2 && !value,
  });
  const statusLabel = (b: BusinessHit) => (b.canShowCandidates ? t('reg.vac.bizVerified') : t('reg.vac.bizLead'));
  if (value) {
    return (
      <div className="fld reg-full">
        <span className="reg-label">
          {t('reg.vac.business')} <span className="req">*</span>
        </span>
        <span className="reg-chip">
          {[value.name, value.locality, statusLabel(value)].filter(Boolean).join(' · ')}
          {!locked && (
            <button type="button" aria-label={t('reg.chip.remove', { item: value.name })} onClick={() => onChange(null)}>
              ×
            </button>
          )}
        </span>
      </div>
    );
  }
  return (
    <div className="fld reg-full">
      <TextField label={t('reg.vac.business')} required value={q} onChange={setQ} placeholder={t('reg.vac.businessSearch')} error={error} autoComplete="off" />
      {results.data && results.data.length > 0 && (
        <div className="reg-results" role="list">
          {results.data.map((b) => (
            <button type="button" role="listitem" key={b.id} onClick={() => onChange(b)}>
              <strong>{b.name}</strong> · {b.code}
              {b.locality ? ` · ${b.locality}` : ''} · {statusLabel(b)}
            </button>
          ))}
        </div>
      )}
      {results.data && results.data.length === 0 && <span className="sub">{t('reg.vac.noBusiness')}</span>}
    </div>
  );
}

/**
 * Owner confirms the vacancy: the agent sends a code to the business's
 * contact person and types what they read out (method code_on_call), or
 * sends a 48-hour link instead (vacancy confirmation endpoints).
 */
function ConfirmVacancy({ preAccepted, vacancy, businessId, businessName, canShowCandidates, details }: { preAccepted: boolean; vacancy: Saved; businessId?: string; businessName: string; canShowCandidates: boolean; details: string }) {
  const t = useT();
  const home = usePortalHome();
  const toast = useToast();
  const clock = useClock();
  const noCode = useNoCodeProof('vacancy');
  // One link (16 Dec 2026): while the owner's one link covers this vacancy, no separate confirmation link from here.
  const journey = useBusinessJourney(businessId);
  const onOwnerLink = journey.data?.coveredVacancyIds.includes(vacancy.id) === true;
  const [call, setCall] = useState({ note: '', showErrors: false });
  const [request, setRequest] = useState<{ otpRequestId: string; sentToLast4: string; sentToPhone?: string | null; contactName: string | null; resendAt: number } | null>(null);
  const [code, setCode] = useState('');
  const [confirmed, setConfirmed] = useState<string | null>(null);
  const [linkSent, setLinkSent] = useState<{ expiresAt: string; sentToLast4: string; sentToPhone?: string | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 1 Dec (owner): below the legal minimum, the owner agrees on the call before the code confirms.
  // 28 Dec: already ticked once on the form, so it comes ticked and never holds the confirmation up.
  const [acceptBelow, setAcceptBelow] = useState(preAccepted);
  const needsAccept = vacancy.belowLegalMinimum === true;
  const [nowMs, setNowMs] = useState(() => clock().getTime());
  useEffect(() => {
    if (!request) return;
    const id = setInterval(() => setNowMs(clock().getTime()), 1000);
    return () => clearInterval(id);
  }, [request, clock]);

  // Rev 211: the code goes on WhatsApp first; "Send by SMS" after 30 seconds.
  const sendCode = useMutation({
    mutationFn: (channel?: 'sms') =>
      api.post<{ otpRequestId: string; sentToLast4: string; sentToPhone?: string | null; contactName: string | null; resendAvailableAt?: string }>(
        `/vacancies/${vacancy.id}/confirmation/send-code`,
        { ...(request ? { otpRequestId: request.otpRequestId } : {}), ...(channel ? { channel } : {}) },
      ),
    onSuccess: (r) => {
      setError(null);
      setCode('');
      setRequest({
        otpRequestId: r.otpRequestId,
        sentToLast4: r.sentToLast4,
        sentToPhone: r.sentToPhone ?? null,
        contactName: r.contactName,
        resendAt: r.resendAvailableAt ? new Date(r.resendAvailableAt).getTime() : clock().getTime() + 30_000,
      });
    },
    onError: (e) => setError(isApiError(e) ? e.message : t('error.server')),
  });
  const confirm = useMutation({
    mutationFn: (value: string) => {
      if (needsAccept && !acceptBelow) return Promise.reject(new Error(t('reg.vac.acceptBelowFirst')));
      return api.post(`/vacancies/${vacancy.id}/confirm`, { otpRequestId: request!.otpRequestId, code: value, method: 'code_on_call', ...(needsAccept ? { acceptBelowMinimum: true } : {}) });
    },
    onSuccess: () => {
      setConfirmed(request?.contactName ?? '');
      toast.success(t('reg.vac.confirmedToast', { code: vacancy.code }));
    },
    onError: (e) => setError(isApiError(e) || e instanceof Error ? e.message : t('error.server')),
  });
  // NO_CODE_PROOF: the owner said yes on the agent's own recorded call; the server checks the call and keeps the note.
  const confirmOnCall = useMutation({
    mutationFn: () => {
      if (needsAccept && !acceptBelow) return Promise.reject(new Error(t('reg.vac.acceptBelowFirst')));
      return api.post(`/vacancies/${vacancy.id}/confirm`, { method: 'recorded_call', note: call.note.trim(), ...(needsAccept ? { acceptBelowMinimum: true } : {}) });
    },
    onSuccess: () => {
      setError(null);
      setConfirmed('');
      toast.success(t('reg.vac.confirmedToast', { code: vacancy.code }));
    },
    onError: (e) => setError(isApiError(e) || e instanceof Error ? e.message : t('error.server')),
  });
  // Rev 211: "Send on WhatsApp" (SMS as backup) or "Send by SMS".
  const sendLink = (channel: SendChannel) => api.post<{ expiresAt: string; sentToLast4: string; sentToPhone?: string | null }>(`/vacancies/${vacancy.id}/confirmation-link`, { channel });
  const afterLink = (r: unknown) => {
    setError(null);
    setLinkSent(r as { expiresAt: string; sentToLast4: string; sentToPhone?: string | null });
  };

  return (
    <div className="reg">
      <TopBar icon="vacancies" iconTone="gold" title={t('reg.vac.confirmTitle')} />
      <div className="ok" role="status">
        ✓ {t('reg.vac.saved', { code: vacancy.code, business: businessName })}
      </div>
      <Card>
        {confirmed !== null ? (
          <div className="ok" role="status">
            {/* 30 Nov: "matching has started" only when candidates can be shown; an unverified lead waits. */}
            ✓ {t(canShowCandidates ? 'reg.vac.confirmed' : 'reg.vac.confirmedWaitVerify', { name: confirmed || t('reg.vac.theContact') })}
          </div>
        ) : (
          <>
            {!noCode && <p className="muted">{t('reg.vac.confirmHelp')}</p>}
            {needsAccept && (
              <div className="warn" role="alert">
                ⚠ <strong>{t('reg.legal.title')}</strong>
                <label>
                  <input type="checkbox" checked={acceptBelow} onChange={(e) => setAcceptBelow(e.target.checked)} /> {t('reg.vac.acceptBelow')}
                </label>
              </div>
            )}
            {noCode ? (
              <div className="sec">
                <h3 className="reg-label">{t('vacProof.title')}</h3>
                <p className="muted">{t('vacProof.help')}</p>
                <div className="warn" role="note" aria-label={t('vacProof.script')}>
                  <strong>{t('vacProof.script')}</strong>
                  <br />
                  {t('vacProof.scriptBody', { business: businessName || t('reg.vac.theContact'), details: details || vacancy.code })}
                </div>
                <TextField
                  label={t('vacProof.note')}
                  hint={t('vacProof.noteHint')}
                  required
                  value={call.note}
                  onChange={(v) => setCall((c) => ({ ...c, note: v }))}
                  error={call.showErrors && call.note.trim().length < 5 ? t('vacProof.noteTooShort') : undefined}
                  maxLength={300}
                />
                <div className="reg-actions">
                  <Button
                    variant="primary"
                    loading={confirmOnCall.isPending}
                    onClick={() => {
                      if (call.note.trim().length < 5) {
                        setCall((c) => ({ ...c, showErrors: true }));
                        return;
                      }
                      confirmOnCall.mutate();
                    }}
                  >
                    {t('vacProof.save')}
                  </Button>
                  <span className="sub">{t('vacProof.needCall')}</span>
                </div>
                <div className="reg-actions">
                  {onOwnerLink ? <span className="sub">{t('reg.vac.onOwnerLink')}</span> : <><SendLinkButtons label={t('vacProof.orLink')} run={sendLink} onSent={afterLink} disabled={Boolean(linkSent)} testId="vacancy-link-buttons" /><CopyLinkButton copyPath={`/vacancies/${encodeURIComponent(vacancy.id)}/confirmation-link/copy`} testId="vacancy-copy-link" /></>}
                </div>
              </div>
            ) : !request ? (
              <div className="reg-actions">
                <Button variant="primary" onClick={() => sendCode.mutate(undefined)} loading={sendCode.isPending}>
                  {t('reg.vac.sendCode')}
                </Button>
                {onOwnerLink ? <span className="sub">{t('reg.vac.onOwnerLink')}</span> : <><SendLinkButtons label={t('reg.vac.sendLink')} run={sendLink} onSent={afterLink} disabled={Boolean(linkSent)} testId="vacancy-link-buttons" /><CopyLinkButton copyPath={`/vacancies/${encodeURIComponent(vacancy.id)}/confirmation-link/copy`} testId="vacancy-copy-link" /></>}
              </div>
            ) : (
              <div className="sec">
                <span className="sub">{t('reg.vac.codeSent', { name: request.contactName ?? t('reg.vac.theContact'), last4: request.sentToPhone ?? `******${request.sentToLast4}` })}</span>
                <div className="reg-actions">
                  <OtpInput value={code} onChange={setCode} label={t('reg.vac.codeLabel')} autoFocus onComplete={(c) => confirm.mutate(c)} disabled={confirm.isPending} invalid={Boolean(error)} />
                  <Button variant="primary" onClick={() => confirm.mutate(code)} loading={confirm.isPending} disabled={code.length !== 6}>
                    {t('form.otp.verify')}
                  </Button>
                </div>
                <div className="reg-actions">
                  {request.resendAt > nowMs ? (
                    <span className="sub">{t('form.otp.resendIn', { seconds: Math.ceil((request.resendAt - nowMs) / 1000) })}</span>
                  ) : (
                    <>
                      <Button onClick={() => sendCode.mutate(undefined)} loading={sendCode.isPending}>
                        {t('form.otp.resend')}
                      </Button>
                      <WhenSmsCodes>
                        <button type="button" className="lb-send__sms" onClick={() => sendCode.mutate('sms')} disabled={sendCode.isPending}>
                          {t('otp.sendBySms')}
                        </button>
                      </WhenSmsCodes>
                    </>
                  )}
                </div>
                <div className="reg-actions">
                  {onOwnerLink ? <span className="sub">{t('reg.vac.onOwnerLink')}</span> : <><SendLinkButtons label={t('reg.vac.sendLinkInstead')} run={sendLink} onSent={afterLink} disabled={Boolean(linkSent)} testId="vacancy-link-buttons" /><CopyLinkButton copyPath={`/vacancies/${encodeURIComponent(vacancy.id)}/confirmation-link/copy`} testId="vacancy-copy-link" /></>}
                </div>
              </div>
            )}
            {linkSent && (
              <div className="ok" role="status" style={{ marginTop: 12 }}>
                ✓ {t('reg.vac.linkSent', { last4: linkSent.sentToPhone ?? `******${linkSent.sentToLast4}`, until: formatDateTimeIST(linkSent.expiresAt) })}
              </div>
            )}
          </>
        )}
        {error && (
          <span className="vno" role="alert">
            {error}
          </span>
        )}
        <div className="reg-actions" style={{ marginTop: 14 }}>
          <ButtonLink variant={confirmed !== null || linkSent ? 'primary' : 'secondary'} to={home}>
            {t('reg.backHome')}
          </ButtonLink>
        </div>
      </Card>
    </div>
  );
}
