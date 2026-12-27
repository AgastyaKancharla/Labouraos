import { Redirect } from 'expo-router';
import { numberReady } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { signupIntent } from '@/auth/signupIntent';
import { ErrorState, LoadingState } from '@/components';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { isV2Connected } from '@/v2/connected';
import { HOME_SCREEN } from '@/v2/live/liveScreens';
import { v2Href } from '@/v2/nav';
import { isSampleBuild } from '@/v2/sampleBuild';

/**
 * Where to start: no language picked yet → the language screen; signed out → the welcome cards; signed in without a
 * verified phone → "Your mobile number"; a welcome card tapped → that sign-up or "Welcome back";
 * no profile yet → the role picker;
 * otherwise Home.
 */
export default function Start() {
  // 25 Dec: the sample build shows only the remade screens, with made-up data (no sign-in, no server).
  // It is decided when the app is built, so the sign-in below is never even started there.
  if (isSampleBuild()) return <Redirect href="/v2" />;
  // The connected build: the remade screens with Laboura's real server (owner's yes, 25 Dec 2026).
  if (isV2Connected()) return <V2Start />;
  return <LiveStart />;
}

/** The connected build's start: signed out → choose your language; no profile yet → what are you looking for; else that profile's home. */
function V2Start() {
  const { status, account, accountError, refreshAccount, activeProfile } = useAuth();
  if (status === 'loading') return <LoadingState />;
  if (status === 'signed_out') return <Redirect href={v2Href('S1Welcome')} />;
  if (!account) {
    if (accountError) return <ErrorState error={accountError} onRetry={() => void refreshAccount()} />;
    return <LoadingState />;
  }
  const profile = activeProfile ?? account.profiles[0];
  // Waiting to be deleted: Home is not opened; the sign-in page draws the waiting page (owner, 28 Dec 2026).
  if (!numberReady(account) || !profile || account.status === 'deletion_requested') return <Redirect href={v2Href('S2Login')} />;
  return <Redirect href={v2Href(HOME_SCREEN[profile.kind])} />;
}

function LiveStart() {
  const { status, account, accountError, refreshAccount } = useAuth();
  const { chosen } = useI18n();
  // 1 Dec: the very first screen is the language choice (once; changed later in Settings).
  if (chosen === null || status === 'loading') return <LoadingState />;
  if (!chosen) return <Redirect href={routes.language} />;
  if (status === 'signed_out') return <Redirect href={routes.welcome} />;
  if (!account) {
    if (accountError) return <ErrorState error={accountError} onRetry={() => void refreshAccount()} />;
    return <LoadingState />;
  }
  if (!numberReady(account)) return <Redirect href={routes.verifyPhone} />;
  // 2 Dec: a card was tapped on the welcome screen: that sign-up, or "Welcome back" for a known number.
  if (signupIntent.get()) return <Redirect href={routes.continueSignup} />;
  if (account.profiles.length === 0) return <Redirect href={routes.role} />;
  return <Redirect href={routes.home} />;
}
