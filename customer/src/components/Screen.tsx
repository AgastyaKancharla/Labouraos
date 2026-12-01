import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, space } from '@/theme';

interface Props {
  children: ReactNode;
  /** Pull to refresh. */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Plain View instead of ScrollView (screens that manage their own list). */
  scroll?: boolean;
  testID?: string;
  /** The screen has its own bottom bar that already keeps clear of the phone's buttons (Home). */
  hasBottomBar?: boolean;
}

/** The page body (`.pb`): light blue background, 16 px padding, 14 px gaps. */
export function Screen({ children, onRefresh, refreshing = false, scroll = true, testID, hasBottomBar = false }: Props) {
  // Android draws the app under its own back/home bar (edge to edge): keep the last button above it (1 Dec).
  const insets = useSafeAreaInsets();
  const bottom = { paddingBottom: space.xl + (hasBottomBar ? 0 : insets.bottom) };
  if (!scroll) {
    return (
      <View style={[styles.flex, styles.content, bottom]} testID={testID}>
        {children}
      </View>
    );
  }
  return (
    <ScrollView
      style={styles.flex}
      contentContainerStyle={[styles.content, bottom]}
      keyboardShouldPersistTaps="handled"
      testID={testID}
      refreshControl={onRefresh ? <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.blue} /> : undefined}
    >
      {children}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  content: { padding: space.lg, paddingBottom: space.xl, gap: 14 },
});
