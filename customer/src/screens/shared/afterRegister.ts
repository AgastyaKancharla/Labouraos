import { router } from 'expo-router';
import type { CustomerAccount, RegisterResult } from '@/api/types';
import { routes } from '@/navigation/routes';

type Purpose = 'registration' | 'referral_registration' | 'business_agreement';

/**
 * After a registration is saved (1 Dec): straight into the app, where Home
 * offers the remaining steps. If the account could not be reloaded with the
 * new profile in it (a network blip), Home would not know it yet, so the
 * person goes to that profile's own steps instead, from the saved result.
 */
export async function goOnAfterRegister(
  result: RegisterResult,
  purpose: Purpose,
  refreshAccount: () => Promise<CustomerAccount | null>,
  setActiveProfileId: (id: string) => void,
): Promise<void> {
  const account = await refreshAccount().catch(() => null);
  setActiveProfileId(result.profile.id);
  const known = account?.profiles.some((p) => p.id === result.profile.id) ?? false;
  router.replace(known ? routes.home : routes.verify(purpose, result.profile.id));
}
