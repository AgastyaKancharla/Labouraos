import { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaInsetsContext, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTestSiteNotice, type TestSiteNotice } from '@/api/serverFeatures';
import { colors } from '@/theme';
import { Text } from './Text';

/**
 * "TEST SITE — no real messages or calls." on every screen while the server
 * is the test setup (field QA pass, 14 Dec 2026) — the same notice the web
 * consoles already show on every staff screen (B17, 5 Dec), read here from
 * `GET /health` (public, no session needed: `useTestSiteNotice`) because
 * Laboura Field has no signed-in portal bell to carry it. Never shown on the
 * live system: the server leaves the field out there, so this renders
 * nothing. Red instead of amber when a real vendor is sending (level
 * `real`), like the web strip's `.lb-testsite--real`.
 *
 * Takes its own space above the header, like the test-mode strip (fix list
 * A7): wrap the app in it; the screens below then see no top safe-area
 * inset, because the strip already sits under the status bar.
 */
export function TestSiteBanner({ children }: { children?: ReactNode }) {
  const notice = useTestSiteNotice();
  const insets = useSafeAreaInsets();
  const showing = Boolean(notice);
  const below = useMemo(() => (showing ? { ...insets, top: 0 } : insets), [insets, showing]);
  const strip = showing ? <Strip notice={notice!} top={insets.top} /> : null;
  if (children === undefined) return strip;
  // The same tree with or without the strip, so the app below never remounts (it keeps its screens).
  return (
    <View style={styles.column} testID="test-site-area">
      {strip}
      <SafeAreaInsetsContext.Provider value={below}>
        <View style={styles.flex}>{children}</View>
      </SafeAreaInsetsContext.Provider>
    </View>
  );
}

function Strip({ notice, top }: { notice: TestSiteNotice; top: number }) {
  const real = notice.level === 'real';
  return (
    <View style={[styles.wrap, { paddingTop: top + 8 }, real ? styles.real : styles.pretend]}>
      <Text variant="small" color={real ? colors.tomato : colors.amber} testID="test-site-banner">
        {notice.text}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  column: { flex: 1 },
  flex: { flex: 1 },
  wrap: { paddingHorizontal: 12, paddingBottom: 8, alignItems: 'center' },
  pretend: { backgroundColor: colors.amber100, borderBottomWidth: 1, borderBottomColor: colors.amberBorder },
  real: { backgroundColor: colors.tomato100, borderBottomWidth: 1, borderBottomColor: colors.tomato },
});
