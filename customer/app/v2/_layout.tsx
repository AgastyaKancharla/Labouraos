import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Stack, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fonts } from '@/theme';
import { V2_ALL } from '@/v2/nav';
import { isSampleBuild } from '@/v2/sampleBuild';
import { V2Provider } from '@/v2/store';
import { C } from '@/v2/ui';

/**
 * The remade app's screens (design "Laboura app redesign prototype", 25 Dec 2026). They sit beside the
 * present screens until the server can serve them. In the sample build an amber strip on every screen
 * says the data is made up; a tap on it opens the list of every screen.
 */
export default function V2Layout() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const sample = isSampleBuild();
  return (
    <V2Provider>
      <View style={styles.flex}>
        <View style={[sample ? styles.strip : styles.plain, { paddingTop: insets.top }]} testID="v2-top">
          {sample ? (
            <Pressable onPress={() => router.push(V2_ALL)} accessibilityRole="button" accessibilityLabel="Sample data. Nothing is sent or paid. See all screens" hitSlop={6} testID="v2-strip">
              <Text style={styles.stripText}>
                Sample data · nothing is sent or paid · <Text style={styles.stripLink}>All screens</Text>
              </Text>
            </Pressable>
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
});
