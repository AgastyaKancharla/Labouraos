import { Redirect, Stack, usePathname } from 'expo-router';
import { numberReady } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { ErrorState, LoadingState } from '@/components';
import { routes } from '@/navigation/routes';
import { PushBridge } from '@/push';
import { colors } from '@/theme';
import { isV2Connected } from '@/v2/connected';

/** Screens a Google / Apple account may open before its phone is verified. */
const BEFORE_PHONE: string[] = [routes.verifyPhone, routes.settings, routes.privacy, routes.deleteAccount, routes.help];

/** The old app's screens the connected build of the remade app still opens. Every other one has a remade screen. */
const KEPT_IN_V2: string[] = ['/receipt'];

/**
 * Everything after sign-in. Signed out → sign-in. No verified mobile → the
 * phone step first: no profile is registered without one (proposal 3).
 */
export default function AppLayout() {
  const { status, account, accountError, refreshAccount } = useAuth();
  const pathname = usePathname();
  if (status === 'loading') return <LoadingState />;
  if (status === 'signed_out') return <Redirect href={routes.welcome} />;
  if (!account) {
    if (accountError) return <ErrorState error={accountError} onRetry={() => void refreshAccount()} />;
    return <LoadingState />;
  }
  if (isV2Connected()) {
    // An old link never lands in the old app: the start sends the person to the remade home. No PushBridge here: it asks
    // for phone notifications, which the remade app does not have (alerts show inside the app).
    if (!KEPT_IN_V2.includes(pathname)) return <Redirect href={routes.start} />;
    return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
  }
  if (!numberReady(account) && !BEFORE_PHONE.includes(pathname)) return <Redirect href={routes.verifyPhone} />;
  return (
    <>
      <PushBridge />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />
    </>
  );
}
