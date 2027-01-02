import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import { legalMinimumOf, type BusinessShift, type FormOptions, type MinimumWageZone, type OtpProof, type ProfileSummary, type VacancyDraft as WireDraft, type VacancyStatus } from '@/api/types';
import { v3bQueryKeys, type CloseReason, type VacancyEdit, type VacancyView } from '@/api/v3b';
import { useSignUpDraft, type VacancyDraft } from '../state/drafts';
import { asLoad, line, useAct, type Act, type Line, type Words } from './core';
import { useFormOptions } from './useRegister';
import { dayKey, startKey } from './when';

const WORDS: Words = {
  BELOW_MINIMUM_WAGE_TICK_REQUIRED: 'The pay is below the legal minimum wage. Tick the box about it first.',
  NOT_ALLOWED: ['Only the owner, or the contact person of this vacancy, can do this.', true],
  VACANCY_NOT_CLOSABLE: ['Someone was selected for this vacancy, so it cannot be closed here. Message us and we will help.', true],
  LIMIT_REACHED: ['You have the most a business can keep. Message us and we will help.', true],
  OTP_INVALID: 'Wrong code. Look at the newest WhatsApp message from Laboura and type it again.',
};

/** What a business gives besides the pay, from the server's list. Petrol goes as `transport`. */
export const extrasOffered = (o: FormOptions | null): string[] => o?.vacancy?.extras ?? [];

export type VacancyPage = 'job' | 'pay';
export function vacancyMissing(page: VacancyPage, d: VacancyDraft, start: string | null): Line | null {
  if (page === 'job') {
    if (!d.work) return line('Pick the work.');
    if (d.people < 1) return line('Pick how many people you need.');
    return /^\d{2}:\d{2}$/.test(d.from) && /^\d{2}:\d{2}$/.test(d.to) && d.from !== d.to ? null : line('Pick when the work starts and ends.');
  }
  if (!d.payMin) return line('Type the pay for a month.');
  if (d.payMax && d.payMax < d.payMin) return line('The highest pay is less than the lowest. Change one of them.');
  return start ? null : line('Pick when they should start.');
}

/** The pay is under the legal minimum for this work and this business's zone: allowed with a tick. Rupees a month in, paise out. */
export function belowMinimum(d: Pick<VacancyDraft, 'work' | 'payMin'>, o: FormOptions | null, zone: MinimumWageZone | null): number | null {
  const trade = o?.trades.find((t) => t.name === d.work);
  const least = trade ? legalMinimumOf(trade, zone) : 0;
  return d.payMin && least > 0 && d.payMin * 100 < least ? least : null;
}

/** The business's own shift with these times; a new one is made when there is none (12 at most). */
const sameTimes = (shifts: readonly BusinessShift[], from: string, to: string) => shifts.find((s) => s.startTime === from && s.endTime === to) ?? null;

export interface SavedVacancy {
  id: string;
  /** Set when our server wants the tick about the legal minimum wage; its figure, a month in paise (0: it gave none). */
  tickForPaise: number | null;
}

/**
 * Posting a vacancy (B11, B12): `useSignUpDraft('vacancy')` holds what is typed. `save` keeps it on the server, seen by nobody;
 * `confirm` (with `useProof('confirm_vacancy')`) makes it live. A saved one that was not confirmed waits under My vacancies.
 */
export function useVacancyForm(profile: ProfileSummary | null) {
  const profileId = profile?.id ?? '';
  const api = useCustomerApi();
  const client = useQueryClient();
  const options = useFormOptions();
  const { draft, clear } = useSignUpDraft('vacancy');
  const [saved, setSaved] = useState<SavedVacancy | null>(null);
  /** The proof was accepted; only the tick is missing: it is not asked twice. */
  const [proved, setProved] = useState(false);
  const shifts = asLoad<BusinessShift[]>(useQuery({ queryKey: queryKeys.shifts(profileId), queryFn: () => api.shifts(profileId), enabled: profileId !== '' }), { ready: profileId !== '' });
  const again = () => [queryKeys.home(profileId), v3bQueryKeys.hiring(profileId), ['suitable-people', profileId], ['shop-check', profileId]].forEach((queryKey) => void client.invalidateQueries({ queryKey }));
  const below = belowMinimum(draft, options.data, profile?.minimumWageZone ?? null);

  const save: Act<[start: string, more?: { weeklyOff?: string | null; knowsMinimum?: boolean }], SavedVacancy> = useAct(
    async (start: string, more: { weeklyOff?: string | null; knowsMinimum?: boolean } = {}) => {
      if (vacancyMissing('job', draft, start) || vacancyMissing('pay', draft, start)) throw new Error('something is missing');
      const list = shifts.data ?? (await api.shifts(profileId));
      const shift = sameTimes(list, draft.from, draft.to) ?? (await api.addShift(profileId, { name: `${draft.from}-${draft.to}`, startTime: draft.from, endTime: draft.to }));
      void client.invalidateQueries({ queryKey: queryKeys.shifts(profileId) });
      const body: WireDraft = {
        trade: draft.work ?? '',
        roleTitle: null,
        openings: draft.people,
        salaryMinPaise: (draft.payMin ?? 0) * 100,
        salaryMaxPaise: draft.payMax ? draft.payMax * 100 : null,
        salaryPeriod: 'monthly',
        businessShiftId: shift.id,
        startDate: startKey(start, dayKey()),
        experienceYears: draft.years,
        description: draft.note.trim(),
        legalMinimumAcknowledged: below !== null && more.knowsMinimum === true,
        extras: draft.gives.filter((x) => extrasOffered(options.data).includes(x)),
        ...(more.weeklyOff ? { weeklyOff: more.weeklyOff } : {}),
      };
      const made = await api.createVacancy(profileId, body);
      const next: SavedVacancy = { id: made.id, tickForPaise: made.belowLegalMinimum && !body.legalMinimumAcknowledged ? (made.legalMinimumPaise ?? 0) : null };
      setSaved(next);
      setProved(false);
      await clear();
      return next;
    },
    { words: WORDS, after: again },
  );

  /** `proof` null only when `proved`: the same confirmation again, now with the tick. */
  const confirm: Act<[draftId: string, proof: OtpProof | null, knowsMinimum: boolean], { code: string | null; status: VacancyStatus }> = useAct(
    async (draftId: string, proof: OtpProof | null, knowsMinimum: boolean) => {
      try {
        const live = await api.confirmVacancy(profileId, draftId, { otp: proof, ownerToldMinimumWage: knowsMinimum });
        setSaved(null);
        setProved(false);
        return { code: live.code, status: live.status };
      } catch (err) {
        if (isApiError(err) && err.code === 'BELOW_MINIMUM_WAGE_TICK_REQUIRED') {
          setSaved({ id: draftId, tickForPaise: err.field<number>('legalMinimumPaise') ?? 0 });
          setProved(true);
        }
        if (isApiError(err) && err.code === 'STEP_UP_REQUIRED') setProved(false);
        throw err;
      }
    },
    { words: WORDS, after: again },
  );

  return {
    options,
    shifts,
    extras: extrasOffered(options.data),
    missing: (page: VacancyPage, start: string | null) => vacancyMissing(page, draft, start),
    /** The legal minimum in paise when the pay is under it: show the warning and its tick (never ticked beforehand). */
    belowPaise: below,
    save,
    saved,
    proved,
    confirm,
  };
}

/** One vacancy (B15, B16): read, change, confirm again, close. A change puts a live vacancy off until it is confirmed again: say it before saving. */
export function useVacancy(profileId: string, vacancyId: string) {
  const api = useCustomerApi();
  const client = useQueryClient();
  const ready = profileId !== '' && vacancyId !== '';
  const queryKey = v3bQueryKeys.vacancy(profileId, vacancyId);
  const load = asLoad<VacancyView>(useQuery({ queryKey, queryFn: () => api.vacancyView(profileId, vacancyId), enabled: ready }), { ready });
  const keep = (v: VacancyView): VacancyView => {
    client.setQueryData(queryKey, v);
    return v;
  };
  const options = { words: WORDS, after: () => [queryKeys.home(profileId), v3bQueryKeys.hiring(profileId), ['suitable-people', profileId], ['matches', profileId]].forEach((key) => void client.invalidateQueries({ queryKey: key })) };
  return {
    ...load,
    /** Only what changed. */
    edit: useAct(async (changes: VacancyEdit) => keep(await api.editVacancy(profileId, vacancyId, changes)), options),
    confirm: useAct(async (proof: OtpProof | null, knowsMinimum: boolean) => keep(await api.confirmVacancyEdit(profileId, vacancyId, { otp: proof, ownerToldMinimumWage: knowsMinimum })), options),
    /** Cancels its fixed interviews and tells both sides. A paid position is not given back by itself: "Message us about your payment". */
    close: useAct(async (reason: CloseReason, note?: string) => keep(await api.closeVacancy(profileId, vacancyId, { reason, ...(note ? { note } : {}) })), options),
  };
}
