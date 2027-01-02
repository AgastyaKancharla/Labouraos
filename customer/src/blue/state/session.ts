import { useCallback, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { numberReady, type AppConfig, type CustomerAccount, type ProfileKind, type ProfileSummary } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n, type Language } from '@/i18n';
import type { ScreenName, Side } from '../nav';

export const HOME: Record<ProfileKind, ScreenName> = { job_seeker: 'J10-Home', business: 'B10-Home', referral_partner: 'R10-Home' };
export const SIDE: Record<ProfileKind, Side> = { job_seeker: 'js', business: 'biz', referral_partner: 'ref' };

/** Signed in or not, and the ways in and out. `signIn(result)` takes the answer of any sign-in call. */
export function useSession() {
  const { status, signedOutReason, completeSignIn, signOut } = useAuth();
  return { status, reason: signedOutReason, signIn: completeSignIn, signOut };
}

/** The signed-in person (GET /me). `me` is null while it loads, or when it failed (`error`, `retry`). */
export function useMe() {
  const { status, account, accountError, refreshAccount, setAccount } = useAuth();
  return {
    me: account,
    loading: status === 'loading' || (status === 'signed_in' && !account && !accountError),
    error: account ? null : accountError,
    retry: () => void refreshAccount(),
    /** Reads it again after a change; answers the new account. */
    refresh: refreshAccount,
    setMe: setAccount,
  };
}

export interface MyProfile {
  /** Null while loading, and when this person has no profile of this kind. */
  profile: ProfileSummary | null;
  id: string | null;
  loading: boolean;
  error: unknown;
  retry: () => void;
}

/** My own profile of one kind; the one opened last when there are several (a manager with two shops). */
export function useProfile(kind: ProfileKind): MyProfile {
  const { activeProfile } = useAuth();
  const { me, loading, error, retry } = useMe();
  const profile = (activeProfile?.kind === kind ? activeProfile : me?.profiles.find((p) => p.kind === kind)) ?? null;
  return { profile, id: profile?.id ?? null, loading, error, retry };
}

/** The profile whose side of the app is open, and how to change to another one. */
export function useRole() {
  const { activeProfile, setActiveProfileId, account } = useAuth();
  return { active: activeProfile, role: activeProfile?.kind ?? null, side: activeProfile ? SIDE[activeProfile.kind] : null, all: account?.profiles ?? [], open: setActiveProfileId };
}

/** The server's switches and words for the app (GET /config). Everything that is not there yet counts as off. */
export function useConfig() {
  const api = useCustomerApi();
  const query = useQuery({ queryKey: queryKeys.config, queryFn: () => api.config(), staleTime: 60_000 });
  const config: AppConfig | undefined = query.data;
  return useMemo(
    () => ({
      config,
      ready: config !== undefined,
      error: query.error,
      retry: () => void query.refetch(),
      on: {
        /** Paying by UPI in the app. Off: no request, no QR code, and the page says so plainly. A build can also say no. */
        payments: config?.appPayments === true && process.env.EXPO_PUBLIC_V2_PAY !== '0',
        /** Interviews with times in the app. */
        interviews: config?.appInterviews === true,
        /** Looking through jobs and people. */
        jobsAndPeople: config?.jobsAndPeople === true,
        chat: config?.chat === true,
        shopSearch: config?.shopSearch === true,
        sendLead: config?.referralLeads === true,
        workerLeft: config?.workerLeftReports === true,
        /** False: this server still asks for a PIN, not a WhatsApp code. */
        codes: config?.signInMode !== 'pin',
      },
      support: config?.support ?? null,
      company: config?.company ?? null,
      map: config?.map ?? null,
    }),
    // refetch is stable; the answer and the error are what change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [config, query.error],
  );
}

/** The app's language. `chosen` is false until the person has picked one (null for a moment at the start). */
export function useLanguage(): { language: Language; chosen: boolean | null; setLanguage: (language: Language) => Promise<void> } {
  const { language, chosen, setLanguage } = useI18n();
  return { language, chosen, setLanguage };
}

/** Where a signed-in person goes: their Home, the choice between profiles, or "What do you want to do?". */
export function homeOf(account: CustomerAccount, active: ProfileSummary | null = null): ScreenName {
  const profile = active ?? account.profiles.find((p) => p.id === account.lastProfileId) ?? account.profiles[0];
  return profile ? HOME[profile.kind] : 'S08-WhoAreYou';
}

/**
 * After the right code (S05). `linked`: what the sign-in answer says our team had already written down for this number.
 * Known by our team → "Welcome back" (S07, S07b); several profiles → S07c; one → its Home; new → S08.
 */
export function afterSignIn(account: CustomerAccount, linked: readonly { kind: ProfileKind }[] = []): ScreenName {
  if (account.profiles.length > 1) return 'S07c-PickProfile';
  if (linked.some((l) => l.kind === 'job_seeker')) return 'S07-WelcomeBack';
  if (linked.some((l) => l.kind === 'business')) return 'S07b-WelcomeBusiness';
  return homeOf(account);
}

export type Start = { to: ScreenName } | { wait: true } | { error: unknown };

/** Where the app goes after the opening film. */
export function startOf(s: { status: 'loading' | 'signed_out' | 'signed_in'; chosen: boolean | null; account: CustomerAccount | null; accountError: unknown; active: ProfileSummary | null }): Start {
  if (s.status === 'loading' || s.chosen === null) return { wait: true };
  if (s.status === 'signed_out') return { to: s.chosen ? 'S04-Mobile' : 'S02-Language' };
  if (!s.account) return s.accountError ? { error: s.accountError } : { wait: true };
  if (!numberReady(s.account)) return { to: 'S04-Mobile' };
  return { to: homeOf(s.account, s.active) };
}

export function useStart(): { start: Start; retry: () => void } {
  const { status, account, accountError, activeProfile, refreshAccount } = useAuth();
  const { chosen } = useI18n();
  const retry = useCallback(() => void refreshAccount(), [refreshAccount]);
  return { start: startOf({ status, chosen, account, accountError, active: activeProfile }), retry };
}
