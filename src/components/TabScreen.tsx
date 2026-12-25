import type { ReactNode } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/api/queryClient';
import type { ProfileHome } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { centreFor, tabsFor, type TabKey } from '@/navigation/tabs';
import { AppHeader } from './AppHeader';
import { BottomBar } from './BottomBar';
import { Screen } from './Screen';

/**
 * App v3 (6 Dec 2026): the role's tab bar, on every main screen. A tab
 * replaces the screen (no back arrow, no growing history); the active tab
 * re-runs `onReselect` (Home refreshes). The middle button: a business adds
 * a vacancy, a referral partner shares his link.
 */
export function TabBar({ active, onReselect, testID = 'tab-bar' }: { active: TabKey; onReselect?: () => void; testID?: string }) {
  const { t } = useI18n();
  const { activeProfile } = useAuth();
  const queryClient = useQueryClient();
  const kind = activeProfile?.kind ?? null;
  const centre = centreFor(kind);
  const share = async () => {
    const home = activeProfile ? queryClient.getQueryData<ProfileHome>(queryKeys.home(activeProfile.id)) : undefined;
    if (home?.kind === 'referral_partner' && home.shareLink) {
      await Share.share({ message: home.shareText || t('refHome.shareText', { link: home.shareLink }) }).catch(() => undefined);
      return;
    }
    // No link yet (registration not finished): Home shows the next step.
    router.replace(routes.home);
  };
  return (
    <BottomBar
      testID={testID}
      items={tabsFor(kind).map((tab) => ({
        key: tab.key,
        label: t(tab.label),
        icon: tab.icon,
        active: tab.key === active,
        onPress: () => (tab.key === active ? onReselect?.() : router.replace(tab.route)),
      }))}
      centre={
        centre
          ? {
              label: t(centre.label),
              icon: centre.icon,
              testID: `${testID}-centre`,
              onPress: () => (centre.key === 'add-vacancy' ? router.push(routes.addVacancy) : void share()),
            }
          : undefined
      }
    />
  );
}

export interface TabScreenProps {
  /** Which tab this screen is (highlighted in the bar). */
  tab: TabKey;
  title: string;
  subtitle?: string;
  children: ReactNode;
  /** Pull to refresh (and a tap on the active tab). */
  onRefresh?: () => void;
  refreshing?: boolean;
  /** Home: the navy header carries on behind the hero card (no curve). */
  flat?: boolean;
  /** Render children as they are, without the scrolling page body. */
  bare?: boolean;
  testID?: string;
  /** The header's headset button ("Contact Laboura"), 7 Dec 2026. */
  onContact?: () => void;
}

/**
 * A main screen of the app: header (title, language, bell with the unread
 * count), the page, and the role's tab bar. Every tab screen uses it:
 *   <TabScreen tab="hiring" title={t('tabs.hiring')} onRefresh={refetch} refreshing={isRefetching}>…</TabScreen>
 */
export function TabScreen({ tab, title, subtitle, children, onRefresh, refreshing = false, flat = false, bare = false, testID, onContact }: TabScreenProps) {
  return (
    <View style={styles.flex} testID={testID}>
      <AppHeader title={title} subtitle={subtitle} showAccountActions flat={flat} onContact={onContact} />
      {bare ? (
        <View style={styles.flex}>{children}</View>
      ) : (
        <Screen onRefresh={onRefresh} refreshing={refreshing} hasBottomBar>
          {children}
        </Screen>
      )}
      <TabBar active={tab} onReselect={onRefresh} />
    </View>
  );
}

const styles = StyleSheet.create({ flex: { flex: 1 } });
