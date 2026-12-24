import { Redirect, useLocalSearchParams } from 'expo-router';
import { V2_ALL } from '@/v2/nav';
import { isV2Route, V2_REGISTRY } from '@/v2/registry';

/**
 * One address for every remade screen: `/v2/J2Home?state=Verified`. The name picks the screen; the
 * rest of the address is its starting state. An unknown name goes to the list of every screen.
 */
export default function V2Screen() {
  const params = useLocalSearchParams();
  const name = Array.isArray(params.screen) ? params.screen[0] : params.screen;
  if (!isV2Route(name)) return <Redirect href={V2_ALL} />;
  const Component = V2_REGISTRY[name];
  // A new starting state is a new screen: its own state starts again.
  return <Component key={JSON.stringify(params)} />;
}
