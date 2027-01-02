import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { AccountPermission, PermissionName, StagedPermission, StagedPermissions } from '@/api/blue';
import { queryKeys } from '@/api/queryClient';
import type { MyPermission, OtpProof } from '@/api/types';
import { useI18n } from '@/i18n';
import { t } from '../i18n';
import { toLoad, useAct, type Act, type Load } from './core';
import { useFlags } from './useFlags';

/** When the app asks: `start` after the number is proven, `profile_ready` J07, `before_payment` J20d, `first_call` J36, `settings` H15. */
export type AskMoment = StagedPermission['moment'];

export interface Permission {
  /** Given back to `set`. */
  id: string;
  /** Already in the person's language (or English when there is no text): show it `raw`. */
  title: string;
  what: string;
  /** Why it is needed. */
  why: string | null;
  /** What taking it back means: say it before the switch goes off. */
  stop: string | null;
  given: boolean;
  givenAt: string | null;
  /** True: a no changes nothing else. */
  free: boolean;
  /** Null: the server does not say (older server). */
  moment: AskMoment | null;
  /** Yes or no was said already: never ask it again by itself. */
  answered: boolean;
}

export interface PermissionsNow extends Load<Permission[]> {
  /** False: a manager or helper of a business, who only reads. */
  canChange: boolean;
  /** True: the PIN or the code comes first (`<ConfirmYou purpose="permissions">`), its proof goes into `set`. */
  needsProof: boolean;
  /** Yes or no to one of them. */
  set: Act<[id: string, given: boolean, proof?: OtpProof], void>;
  /** What to ask at this moment: not given and not answered yet. Nothing is ever ticked beforehand. */
  ask: (moment: AskMoment) => Permission[];
  /** One yes inside another action; it throws. Pages use `set`. */
  give: (id: string) => Promise<void>;
}

const STAGED_STOP: Readonly<Record<string, string>> = {
  account: 'Then we cannot look for you any more. Switch it on again any time.',
  profile: 'Then nobody new sees your details. Switch it on again any time.',
  id_check: 'Then we cannot check your ID, and you cannot go to an interview.',
};
const stagedRow = (p: StagedPermission): Permission => ({
  id: p.permission, title: p.title, what: p.uses, why: p.why, stop: p.freeChoice || !STAGED_STOP[p.permission] ? null : t(STAGED_STOP[p.permission]!), given: p.given, givenAt: p.givenAt, free: p.freeChoice, moment: p.moment, answered: p.answered,
});
const pageRow = (p: MyPermission): Permission => ({
  id: p.purpose, title: t(p.title), what: t(p.description), why: null, stop: t(p.withdrawal), given: p.given, givenAt: p.givenAt, free: !p.required, moment: null, answered: true,
});

/**
 * The person's permissions (H15, and the questions on J07, J20d, J36). A server with `stagedPermissions` asks them one by one,
 * with its own words and without a PIN. An older one has the job seeker's list only, behind the PIN or a code; there a business stops one
 * through our team, and J07 asks all at once on the link (`useSeekerPay().toTick` and `agree`).
 */
export function usePermissions(profileId: string, kind: 'job_seeker' | 'business'): PermissionsNow {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { language } = useI18n();
  const { flags, ready, error } = useFlags();
  const staged = flags.stagedPermissions;
  const settled = (ready || error !== null) && profileId !== '';
  const stagedKey = ['app-permissions', profileId, language] as const;
  const pageKey = ['my-permissions', profileId] as const;
  const stagedList = useQuery({ queryKey: stagedKey, queryFn: () => api.stagedPermissions(profileId, language), enabled: settled && staged });
  const pageList = useQuery({ queryKey: pageKey, queryFn: () => api.myPermissions(profileId), enabled: settled && !staged && kind === 'job_seeker' });

  const change = async (id: string, given: boolean, proof?: OtpProof): Promise<void> => {
    if (staged) {
      const now = client.getQueryData<StagedPermissions>(stagedKey)?.permissions.find((p) => p.permission === id);
      if (!now) throw new Error('not a permission of this profile');
      client.setQueryData(stagedKey, await api.setStagedPermission(profileId, id as PermissionName, given, now.textHash, language));
    } else {
      if (!proof) throw new Error('the PIN or the code is missing');
      client.setQueryData(pageKey, await api.setPermission(profileId, id, given, proof));
    }
  };
  const load: Load<Permission[]> = staged
    ? toLoad(stagedList, (d) => d.permissions.map(stagedRow), { ready: settled })
    : toLoad(pageList, (d) => (d ?? []).map(pageRow), { ready: settled, on: !settled ? true : kind === 'job_seeker' && pageList.data !== null, reason: 'To stop one, message us.' });
  return {
    ...load,
    canChange: staged ? stagedList.data?.canChange === true : load.available,
    needsProof: !staged,
    set: useAct(change, {
      // A text that changed is read again, so the next yes is for the new words.
      after: () => [stagedKey, pageKey, queryKeys.home(profileId), ['suitable-jobs', profileId], ['apply', profileId]].forEach((queryKey) => void client.invalidateQueries({ queryKey: [...queryKey] })),
    }),
    ask: (moment) => (load.data ?? []).filter((p) => p.moment === moment && !p.given && !p.answered),
    give: (id) => change(id, true),
  };
}

/**
 * "Use my details to run my account", before there is a profile. The server asks who it is first, so it comes right after the code
 * (S05), not on the number page. `available: false` on an older server: then the sign-up asks it.
 */
export function useAccountPermission(side: 'job_seeker' | 'business', { signedIn = true }: { signedIn?: boolean } = {}): Load<{ title: string; what: string; why: string; given: boolean }> & { set: Act<[given: boolean], void> } {
  const api = useCustomerApi();
  const client = useQueryClient();
  const { language } = useI18n();
  const { flags, ready } = useFlags();
  const queryKey = ['app-permissions', 'account', language] as const;
  const query = useQuery({ queryKey, queryFn: () => api.accountPermission(language), enabled: ready && flags.stagedPermissions && signedIn });
  const words = (d: AccountPermission) => (side === 'business' ? d.business : d.jobSeeker);
  return {
    ...toLoad(query, (d) => ({ title: words(d).title, what: words(d).uses, why: words(d).why, given: d.given }), { on: ready ? flags.stagedPermissions : null, ready: signedIn }),
    set: useAct(async (given: boolean) => {
      if (!query.data) throw new Error('the words are not read yet');
      client.setQueryData(queryKey, await api.setAccountPermission(given, words(query.data).textHash, language));
    }),
  };
}
