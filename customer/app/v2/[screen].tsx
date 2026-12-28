import { useContext } from 'react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { QueryClientContext } from '@tanstack/react-query';
import { useAuth } from '@/auth/AuthProvider';
import { LoadingState } from '@/components';
import { AppError } from '@/components/AppError';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import type { V2Route } from '@/v2/artboards';
import { isV2Connected } from '@/v2/connected';
import { LIVE_SCREENS, PUBLIC_SCREENS } from '@/v2/live/liveScreens';
import NotYet from '@/v2/live/NotYet';
import { V2_ALL, v2Href } from '@/v2/nav';
import { isV2Route, V2_REGISTRY } from '@/v2/registry';

/** One page that breaks stays one page: the rest of the app is there, and the answers it broke on are asked for again. */
export function ErrorBoundary({ retry }: { error: Error; retry: () => Promise<void> }) {
  const client = useContext(QueryClientContext);
  const fresh = () => void client?.resetQueries();
  return <AppError retry={() => { fresh(); void retry(); }} home={() => { fresh(); router.replace(routes.start); }} help={() => router.push(v2Href('X2Help'))} />;
}

/**
 * One address for every remade screen: `/v2/J2Home?state=Verified`. The name picks the screen; the
 * rest of the address is its starting state. An unknown name goes to the list of every screen
 * (in the connected build: to the start).
 */
export default function V2Screen() {
  const params = useLocalSearchParams();
  const name = Array.isArray(params.screen) ? params.screen[0] : params.screen;
  const connected = isV2Connected();
  if (!isV2Route(name)) return <Redirect href={connected ? routes.start : V2_ALL} />;
  // The connected build: a sign-in guard, and never a screen with made-up data.
  if (connected) return <ConnectedScreen name={name} stateKey={JSON.stringify(params)} />;
  const Component = V2_REGISTRY[name];
  // A new starting state is a new screen: its own state starts again.
  return <Component key={JSON.stringify(params)} />;
}

/** Only the connected build draws this, so its sign-in hook always has its provider. */
function ConnectedScreen({ name, stateKey }: { name: V2Route; stateKey: string }) {
  const { status } = useAuth();
  // Every open screen is drawn again when the person picks another language.
  useI18n();
  if (!PUBLIC_SCREENS.has(name)) {
    if (status === 'loading') return <LoadingState />;
    if (status === 'signed_out') return <Redirect href={v2Href('S1Welcome')} />;
  }
  if (!LIVE_SCREENS.has(name)) return <NotYet />;
  const Component = V2_REGISTRY[name];
  return <Component key={stateKey} />;
}
