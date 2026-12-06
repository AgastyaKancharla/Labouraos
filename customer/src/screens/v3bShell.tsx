import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppHeader, Screen } from '@/components';

export type V3bTab = 'hiring' | 'staff' | 'referrals' | 'earnings';

/**
 * The frame of the v3 business and partner tab screens (Hiring, My staff, My referrals, Earnings):
 * header, scrolling page, and the role's tab bar (TabScreen) once the app shell is in.
 */
export function V3bTabShell({ title, children, onRefresh, refreshing = false, testID }: { tab: V3bTab; title: string; children: ReactNode; onRefresh?: () => void; refreshing?: boolean; testID?: string }) {
  return (
    <View style={styles.flex} testID={testID}>
      <AppHeader title={title} showAccountActions />
      <Screen onRefresh={onRefresh} refreshing={refreshing}>
        {children}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
