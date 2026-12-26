import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, usePathname, useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useOptionalI18n } from '@/i18n';
import { fonts } from '@/theme';
import { isV2TestBuild } from '@/v2/connected';
import { t2 } from '@/v2/i18n';
import { V2_ALL } from '@/v2/nav';
import { isSampleBuild } from '@/v2/sampleBuild';
import { V2Provider } from '@/v2/store';
import { useTopTone } from '@/v2/topTone';
import { C } from '@/v2/ui';

/**
 * The remade app's screens (design "Laboura app redesign prototype", 25 Dec 2026). They sit beside the
 * present screens until the server can serve them. In the sample build an amber strip on every screen
 * says the data is made up; a tap on it opens the list of every screen. In the connected test app a line
 * says that sign-ups are real. The real app shows nothing there.
 */
export default function V2Layout() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const sample = isSampleBuild();
  const testBuild = isV2TestBuild();
  // The first page has no page top of its own: it is dark blue to the edge.
  const start = usePathname().endsWith('/S1Welcome');
  const light = useTopTone() === 'light' && !start && !sample && !testBuild;
  // The line below follows the language the person picks (the sample build has no language).
  useOptionalI18n();
  return (
    <V2Provider>
      <View style={styles.flex}>
        <StatusBar style={light || sample ? 'dark' : 'light'} />
        <View style={[sample ? styles.strip : styles.plain, start && !sample ? { backgroundColor: C.blueDark } : null, light ? { backgroundColor: C.white } : null, { paddingTop: insets.top }]} testID="v2-top">
          {sample ? (
            <Pressable onPress={() => router.push(V2_ALL)} accessibilityRole="button" accessibilityLabel="Sample data. Nothing is sent or paid. See all screens" hitSlop={6} testID="v2-strip">
              <Text style={styles.stripText}>
                Sample data · nothing is sent or paid · <Text style={styles.stripLink}>All screens</Text>
              </Text>
            </Pressable>
          ) : null}
          {testBuild ? (
            <Text style={styles.liveText} accessibilityRole="text" testID="v2-live-strip">
              {t2('Test build · sign-ups are real')}
            </Text>
          ) : null}
        </View>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.page } }} />
      </View>
    </V2Provider>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: C.page },
  strip: { backgroundColor: C.amber100, borderBottomWidth: 1, borderBottomColor: C.amberLine },
  plain: { backgroundColor: C.blue },
  stripText: { fontFamily: fonts.body700, fontSize: 12.5, color: C.amberText, textAlign: 'center', paddingVertical: 6 },
  stripLink: { textDecorationLine: 'underline' },
  liveText: { fontFamily: fonts.body700, fontSize: 12.5, color: C.white, textAlign: 'center', paddingVertical: 6 },
});
