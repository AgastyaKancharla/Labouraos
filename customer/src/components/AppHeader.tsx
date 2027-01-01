import { Image, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LANGUAGES, useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { useUnreadCount } from '@/push/unread';
import { colors, fonts } from '@/theme';
import { C, Header } from '@/v2/ui';
import { Icon } from './Icon';
import { SwooshCurve } from './SwooshCurve';
import { Text } from './Text';

const logo = require('../../assets/logo-mark.png');

interface Props {
  title: string;
  subtitle?: string;
  /** Shows a back arrow instead of the logo. */
  onBack?: () => void;
  /** Language chip and the bell (inbox, with the unread count) — only once signed in with a verified phone. */
  showAccountActions?: boolean;
  /**
   * Leave the bottom flat so the screen can carry the navy on (Home draws the
   * curve itself, under its hero card). Default: the swoosh curve.
   */
  flat?: boolean;
  /** 7 Dec 2026 redesign: a headset button that opens "Contact Laboura" (job seeker Home). */
  onContact?: () => void;
}

/**
 * Version 2: the navy Laboura header with the swoosh curve at its foot.
 * The blue Laboura header (copied from Laboura Field's TopBar and adapted):
 * logo or back arrow, title, and for signed-in
 * customers the language chip and the inbox bell with its unread count.
 * App v3 (6 Dec 2026): no menu any more — My profiles, Help, Privacy,
 * Settings and Sign out live in the Me tab. Followed by the colour swoosh.
 */
export function AppHeader({ title, subtitle, onBack, showAccountActions = false, flat = false, onContact }: Props) {
  const insets = useSafeAreaInsets();
  const { t, language } = useI18n();
  // A page opened from the remade app (the receipt, the language page): the same top as every other page there.
  if (onBack && !showAccountActions && !flat) {
    return (
      <View style={{ paddingTop: insets.top, backgroundColor: C.blue }}>
        <Header title={title} sub={subtitle} back onBack={onBack} />
      </View>
    );
  }
  const languageLabel = LANGUAGES.find((l) => l.code === language)?.label ?? 'EN';
  return (
    <View>
      <View style={[styles.bar, { paddingTop: insets.top + 10 }, !flat && styles.barCurve]}>
        <View style={styles.left}>
          {onBack ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('common.back')} onPress={onBack} style={styles.iconButton} hitSlop={8} testID="header-back">
              <Icon name="back" size={22} color={colors.white} />
            </Pressable>
          ) : (
            <Image source={logo} style={styles.logo} accessibilityLabel={t('common.brand')} />
          )}
          <View style={styles.titles}>
            <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
              {title}
            </Text>
            {subtitle ? (
              // Two lines: "Job seeker · JS-2005" is longer in Kannada and Malayalam and the code was cut at 360 px (5 Dec).
              <Text style={styles.subtitle} numberOfLines={2}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        </View>
        <View style={styles.right}>
          {showAccountActions ? (
            <>
              {/* 2 Dec: change the app language from inside the app (also in the menu and Settings). */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('settings.changeLanguage')}
                onPress={() => router.push(routes.changeLanguage)}
                style={styles.languageChip}
                hitSlop={6}
                testID="header-language"
              >
                <Icon name="globe" size={18} color={colors.white} />
                <Text style={styles.languageText}>{languageLabel}</Text>
              </Pressable>
              {onContact ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t('contact.title')} onPress={onContact} style={styles.iconButton} hitSlop={6} testID="header-contact">
                  <Icon name="headset" size={22} color={colors.white} />
                </Pressable>
              ) : null}
              <Bell />
            </>
          ) : null}
        </View>
        {flat ? null : <SwooshCurve />}
      </View>
    </View>
  );
}

/** The inbox bell with the unread count (app v3; the count was there but never shown). */
function Bell() {
  const { t } = useI18n();
  const unread = useUnreadCount();
  const label = unread > 0 ? `${t('menu.inbox')} · ${t('tabs.unread', { count: unread })}` : t('menu.inbox');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push(routes.inbox)} style={styles.iconButton} hitSlop={6} testID="header-inbox">
      <Icon name="bell" size={22} color={colors.white} />
      {unread > 0 ? (
        <View style={styles.badge} testID="header-inbox-badge">
          <Text style={styles.badgeText}>{unread > 9 ? '9+' : String(unread)}</Text>
        </View>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: colors.tomato,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.navy,
  },
  badgeText: { color: colors.white, fontSize: 11, lineHeight: 13, fontWeight: '700' },
  languageChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 36,
    paddingHorizontal: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
  },
  languageText: { color: colors.white, fontSize: 14, fontWeight: '600' },
  bar: {
    backgroundColor: colors.navy,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  barCurve: { paddingBottom: 30 },
  left: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 },
  logo: { width: 34, height: 34, borderRadius: 10 },
  titles: { flex: 1, minWidth: 0 },
  title: { fontFamily: fonts.display700, fontSize: 17, color: colors.white },
  subtitle: { fontFamily: fonts.body500, fontSize: 12.5, color: colors.navAccent },
  right: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  iconButton: { minWidth: 44, minHeight: 44, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.10)' },
});
