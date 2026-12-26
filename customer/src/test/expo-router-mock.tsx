/** Shared expo-router fake: `jest.mock('expo-router', () => require('@/test/expo-router-mock'))`. */
export const router = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => false) };
export function Redirect({ href }: { href: string }) {
  const { Text } = require('react-native');
  return <Text testID="redirect">{href}</Text>;
}
export const useRouter = () => router;

/** Tests set the route's query: `searchParams.current = { id: 'v-1' }` (or `(useLocalSearchParams as jest.Mock).mockReturnValue(…)`). */
export const searchParams: { current: Record<string, string | undefined> } = { current: {} };
export const useLocalSearchParams = jest.fn(() => searchParams.current);
export function Stack() {
  return null;
}
Stack.Screen = function StackScreen() {
  return null;
};
export const usePathname = jest.fn(() => '/');
/** The screen counts as in front from mount to unmount (the chat polls only while it is). */
export function useFocusEffect(effect: () => void | (() => void)) {
  const { useEffect } = require('react');
  useEffect(effect, [effect]);
}
export const useSegments = jest.fn(() => []);
