import { useEffect } from 'react';
import { useCustomerApi } from '@/api/ApiProvider';
import type { CustomerAccount, ProfileKind, ProfileSummary } from '@/api/types';
import { replace, reset } from '../nav';
import { HOME, useMe as useAccount, useProfile, useRole, useSession } from '../state/session';
import { problemOf, useAct, type Act, type Load } from './core';

export interface Me {
  account: CustomerAccount;
  profile: ProfileSummary;
}

/** A business's own owner (no branch): only the owner sees payments, signs, edits and pays. */
export const isOwner = (p: ProfileSummary | null): boolean => p?.kind === 'business' && (p.businessRole ?? 'owner') === 'owner' && !p.branchName;

export interface MeNow extends Omit<Load<Me>, 'available' | 'reason' | 'refreshing'> {
  profile: ProfileSummary | null;
  /** '' until it is there: give it to the other hooks, they wait for it. */
  profileId: string;
  owner: boolean;
  /** "+91 ••••••4321". Null when the server gave none. */
  phone: string | null;
  /** The person's other profiles (H14). */
  others: ProfileSummary[];
  /** Opens another profile on its own Home. */
  open: (profile: ProfileSummary) => void;
  /** Logs out and goes to the number page (H10). */
  signOut: Act<[], void>;
}

/**
 * The signed-in person and their own profile of one kind. Without one the page goes away by itself: signed out → the number
 * page, no such profile → "What do you want to do?". `stay: true` leaves the person where they are.
 */
export function useMe(kind: ProfileKind, { stay = false }: { stay?: boolean } = {}): MeNow {
  const { status, signOut } = useSession();
  const { me: account, error: failure, retry } = useAccount();
  const { profile } = useProfile(kind);
  const { open } = useRole();
  const signedOut = status === 'signed_out';
  const none = status === 'signed_in' && account !== null && profile === null;
  const to = stay ? null : signedOut ? 'S04-Mobile' : none ? 'S08-WhoAreYou' : null;
  useEffect(() => {
    if (to) replace(to);
  }, [to]);
  const failed = !account && status === 'signed_in' && Boolean(failure);
  const out = useAct(async () => {
    await signOut();
    reset('S04-Mobile');
  });
  return {
    data: account && profile ? { account, profile } : null,
    profile,
    profileId: profile?.id ?? '',
    owner: isOwner(profile),
    phone: account?.phoneLast4 ? `+91 ••••••${account.phoneLast4}` : null,
    others: (account?.profiles ?? []).filter((p) => p.id !== profile?.id),
    loading: !signedOut && !none && !failed && !profile,
    error: failed ? problemOf(failure) : null,
    retry,
    open: (next) => {
      open(next.id);
      reset(HOME[next.kind]);
    },
    signOut: out,
  };
}

/** "Yes, Laboura may call me to help me finish" (PATCH /me). */
export function useContactMe() {
  const api = useCustomerApi();
  const { setMe } = useAccount();
  return useAct(async (yes: boolean) => setMe(await api.updateMe({ contactMe: yes })));
}
