import { Redirect, Stack } from 'expo-router';
import { useAuth } from '@/auth/AuthProvider';
import { routes } from '@/navigation/routes';
import { colors } from '@/theme';
import { isV2Connected } from '@/v2/connected';

/** Language and sign-in. A signed-in person is sent on to the app. */
export default function AuthLayout() {
  const { status } = useAuth();
  // The connected build of the remade screens has its own welcome and sign-in: the start sends a signed-out person there.
  if (status === 'signed_in' || isV2Connected()) return <Redirect href={routes.start} />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
