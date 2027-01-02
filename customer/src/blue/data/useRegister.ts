import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { queryKeys } from '@/api/queryClient';
import { PIN_PROOF, type FormOptions, type OtpProof, type Pin, type Place, type RegisterResult } from '@/api/types';
import { roughPin } from '@/lib/areaFromLocation';
import { useSignUpDraft } from '../state/drafts';
import { useMe as useAccount, useRole } from '../state/session';
import { asLoad, line, problemOf, toLoad, useAct, type Act, type Line, type Load, type Problem } from './core';
import { businessMissing, firstMissing, isAdult, partnerMissing, seekerMissing, toBusinessForm, toPartnerForm, toSeekerForm, type PickedShop, type SeekerPage } from './forms';
import { useFlags } from './useFlags';
import { birthKey } from './when';

const HOURS = 60 * 60_000;

/** The server's lists for every form: works, areas, kinds of business, limits. */
export function useFormOptions(): Load<FormOptions> {
  const api = useCustomerApi();
  return asLoad<FormOptions>(useQuery({ queryKey: queryKeys.formOptions, queryFn: () => api.formOptions(), staleTime: HOURS }));
}

/** Areas of India by name (J04, R02, B03): Laboura's own list first, then every place the server knows. Nothing under 2 letters. */
export function usePlaces(typed: string, near: Pin | null): Load<Place[]> {
  const api = useCustomerApi();
  const q = typed.trim();
  return asLoad<Place[]>(useQuery({ queryKey: queryKeys.places(q), queryFn: () => api.places(q, near), enabled: q.length >= 2, staleTime: HOURS }), { ready: q.length >= 2 });
}

/** The areas within the person's own distance, nearest first (J04b): at most 20 km, the furthest the server measures. */
export function useAreasAround(pin: Pin | null, km: number): Load<{ name: string; km: number }[]> {
  const api = useCustomerApi();
  // To about a kilometre: never a person's own house.
  const at = pin ? roughPin(pin) : null;
  const query = useQuery({ queryKey: queryKeys.placesAround(at?.latitude ?? 0, at?.longitude ?? 0), queryFn: () => api.placesAround(at!), enabled: at !== null, staleTime: HOURS });
  return toLoad(query, (areas) => areas.filter((a) => a.km <= km), { ready: at !== null });
}

export type Registered = RegisterResult & { /** The form is gone from the phone and the profile is open. */ opened: true };

export interface RegisterProblem extends Problem {
  /** under_18 → J02. exists → the profile is there already: Home. with_team → "Message us". A page's name → go back to it. */
  at: 'under_18' | 'exists' | 'with_team' | SeekerPage | null;
}

/** The server names the field it refused in English, for staff. Each one leads to its page and to our own words. */
const REFUSED: readonly (readonly [test: RegExp, at: SeekerPage, words: string])[] = [
  [/dateofbirth/i, 'you', 'Please check your date of birth.'],
  [/yearsexperience|trade/i, 'work', 'Please check the work you picked.'],
  [/language/i, 'work', 'Please pick the languages you speak.'],
  [/locality|pincode|latitude|longitude|traveldistance/i, 'area', 'Please check your area.'],
  [/salary/i, 'pay', 'Please check the salary you typed.'],
  [/availablefrom|shiftpreference|jobtype/i, 'pay', 'Please check when you can work and the kind of job.'],
  [/aadhaar|\bname\b|gender/i, 'you', 'Please check your name and gender.'],
];

/** A refused sign-up: the page to go back to, and what to say there. */
export function registerProblem(err: unknown): RegisterProblem {
  const base = problemOf(err, { OTP_INVALID: 'Wrong code. Look at the newest WhatsApp message from Laboura and type it again.' });
  const as = (at: RegisterProblem['at'], words?: string, help = base.help): RegisterProblem => ({ ...base, ...(words ? { text: words, vars: undefined } : {}), help, at });
  if (!isApiError(err) || err.isNetworkError) return as(null);
  const field = err.field<unknown>('field');
  const said = `${typeof field === 'string' ? field : ''} ${err.messages.join(' ')}`;
  if (err.code === 'UNDER_18' || /at least \d+ years old/i.test(said)) return as('under_18', 'Laboura is for people of 18 years or older.');
  if (err.code === 'PROFILE_EXISTS') return as('exists', 'You already have this profile.');
  if (field === 'referralCode' || /^REFERRAL_/.test(err.code ?? '')) return as(null, 'This partner code does not work. Check it with the person who gave it, or leave it empty.');
  if (/already registered/i.test(said) || (err.status === 409 && err.code === 'VALIDATION_FAILED')) return as('with_team', "This number is already with Laboura's team. Message us and we will help you go on.", true);
  const hit = err.code === 'VALIDATION_FAILED' ? REFUSED.find(([test]) => test.test(said)) : undefined;
  return hit ? as(hit[1], hit[2]) : as(null);
}

/** A PIN-mode or code sign-in proves the number already: no second code (the server asks one only in its old code mode). */
const NO_CODE: OtpProof = { requestId: PIN_PROOF, code: '' };

function useOpenNew() {
  const { refresh } = useAccount();
  const { open } = useRole();
  return async (result: RegisterResult): Promise<Registered> => {
    // Saved on the server. From here nothing may make it look unsent.
    await refresh().catch(() => null);
    open(result.profile.id);
    return { ...result, opened: true };
  };
}

export interface SeekerSignUp {
  /** What this page still needs; null: go on. */
  missing: (page: SeekerPage) => Line | null;
  /** J01: under 18 stops here, and nothing typed stays on the phone. */
  checkAge: Act<[], { adult: boolean }>;
  /** J05: sends everything. Then J07 asks the permission (`usePermissions`). `proof` only when `needsCode`. */
  send: Omit<Act<[proof?: OtpProof], Registered>, 'error'> & { error: RegisterProblem | null };
  needsCode: boolean;
}

/** The job seeker's sign-up (J01–J07) over `useSignUpDraft('job_seeker')`. */
export function useSeekerSignUp(): SeekerSignUp {
  const api = useCustomerApi();
  const { draft, clear } = useSignUpDraft('job_seeker');
  const options = useFormOptions();
  const { flags } = useFlags();
  const open = useOpenNew();
  const checkAge = useAct(async () => {
    const birth = birthKey(draft.birth);
    if (!birth) throw new Error('no birth date');
    // On the phone first; then the server has the last word. It stores nothing.
    const adult = isAdult(birth) && (await api.ageCheck(birth)).adult;
    if (!adult) await clear();
    return { adult };
  });
  const send = useAct(
    async (proof?: OtpProof) => {
      const o = options.data ?? (await api.formOptions());
      if (firstMissing(draft, o)) throw new Error('something is missing');
      const result = await open(await api.registerJobSeeker(toSeekerForm(draft, o), proof ?? NO_CODE));
      await clear();
      return result;
    },
    { problem: registerProblem },
  );
  return { missing: (page) => seekerMissing(page, draft, options.data ?? undefined), checkAge, send: send as SeekerSignUp['send'], needsCode: flags.registerNeedsCode };
}

/** The business's sign-up (B01–B06) over `useSignUpDraft('business')`. `permissions`: the two ticks of B06, by the server's names. The agreement is not signed here. */
export function useBusinessSignUp() {
  const api = useCustomerApi();
  const { draft, clear } = useSignUpDraft('business');
  const options = useFormOptions();
  const { flags } = useFlags();
  const open = useOpenNew();
  const send = useAct(
    async (permissions: string[], shop: PickedShop | null = null, proof?: OtpProof) => {
      const o = options.data ?? (await api.formOptions());
      if (businessMissing('you', draft) || businessMissing('business', draft) || businessMissing('place', draft)) throw new Error('something is missing');
      const result = await open(await api.registerBusiness(toBusinessForm(draft, o, permissions, shop), proof ?? NO_CODE));
      await clear();
      return result;
    },
    { problem: registerProblem },
  );
  return {
    missing: (page: Parameters<typeof businessMissing>[0], ticks?: Readonly<Record<string, boolean>>, needed?: readonly string[]) => businessMissing(page, draft, ticks, needed),
    send: send as Omit<typeof send, 'error'> & { error: RegisterProblem | null },
    needsCode: flags.registerNeedsCode,
    /** A manager can sign up, but only the owner signs and pays: say it on B01. */
    managerNote: draft.ownerRole === 'manager' ? line('Only the owner can sign and pay. You can do everything else.') : null,
  };
}

/** The partner's sign-up (R02) over `useSignUpDraft('referral_partner')`. Terms, photo, ID and UPI come later (R16). */
export function usePartnerSignUp() {
  const api = useCustomerApi();
  const { me: account } = useAccount();
  const { draft, clear } = useSignUpDraft('referral_partner');
  const options = useFormOptions();
  const { flags } = useFlags();
  const open = useOpenNew();
  const send = useAct(
    async (proof?: OtpProof) => {
      const o = options.data ?? (await api.formOptions());
      if (partnerMissing(draft, o)) throw new Error('something is missing');
      const result = await open(await api.registerReferralPartner(toPartnerForm(draft, o, account?.phone ?? null), proof ?? NO_CODE));
      await clear();
      return result;
    },
    { problem: registerProblem },
  );
  return { missing: () => partnerMissing(draft, options.data ?? undefined), send: send as Omit<typeof send, 'error'> & { error: RegisterProblem | null }, needsCode: flags.registerNeedsCode };
}

/** The shop on Google by its name (B03), near ones first. Hidden while the server has no search. */
export function useShopSearch(typed: string, near: Pin | null, session: string) {
  const api = useCustomerApi();
  const now = useFlags();
  const q = typed.trim().slice(0, 120);
  const on = now.ready ? now.flags.shopSearch : now.error ? false : null;
  const query = useQuery({ queryKey: ['shop-search', q], queryFn: () => api.findShops(q, session, near), enabled: on === true && q.length >= 3, staleTime: HOURS, retry: false });
  const pick = useAct((placeId: string) => api.pickShop(placeId, session));
  return { ...toLoad(query, (shops) => shops ?? [], { on: query.data === null ? false : on, ready: q.length >= 3 }), pick };
}
