import { Image, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import type { ProfileKind } from '@/api/types';
import { signupIntent } from '@/auth/signupIntent';
import { Icon, Text, type IconName } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { routes } from '@/navigation/routes';
import { accents, colors, fonts, shadow, type Accent } from '@/theme';
import { REFERRAL_REWARD_PAISE } from '@/api/live';
import { rupees } from '@/lib/money';

const logo = require('../../../assets/logo-mark.png');
/** The LABOURA wordmark in the logo's own lettering (Agastya, 2 Dec: "keep the exact font"). */
const wordmark = require('../../../assets/wordmark.png');
const WORDMARK_RATIO = 1200 / 183;

const CARDS: { kind: ProfileKind; icon: IconName; accent: Accent; title: MessageKey; body: MessageKey; a11y: MessageKey }[] = [
  { kind: 'job_seeker', icon: 'briefcase', accent: 'royal', title: 'welcome.jobTitle', body: 'welcome.jobBody', a11y: 'welcome.jobTap' },
  { kind: 'business', icon: 'store', accent: 'cyan', title: 'welcome.staffTitle', body: 'welcome.staffBody', a11y: 'welcome.staffTap' },
  { kind: 'referral_partner', icon: 'users', accent: 'orange', title: 'welcome.referTitle', body: 'welcome.referBody', a11y: 'welcome.referTap' },
];

/**
 * The welcome (version 3, Agastya 2 Dec 2026): the logo with the LABOURA wordmark and the
 * tagline, then three cards — Find a job, Hire staff, Refer and earn. Tapping a card is the
 * start: sign in with the mobile number, then that sign-up (or "Welcome back" when the number
 * already has a profile). No "Get started" button; "Already registered? Sign in" for people
 * who only want to log in.
 */
export default function Welcome() {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const start = (kind: ProfileKind | null) => {
    signupIntent.set(kind);
    router.push(routes.signIn);
  };
  return (
    <View style={styles.page} testID="welcome">
      <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%" viewBox="0 0 390 844" preserveAspectRatio="xMidYMid slice">
          <Circle cx={195} cy={150} r={130} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth={1.5} />
          <Circle cx={195} cy={150} r={195} fill="none" stroke="rgba(255,255,255,0.045)" strokeWidth={1.5} />
          <Path d="M-20 390 Q195 300 410 390" fill="none" stroke={colors.goldRaw} strokeWidth={3} opacity={0.9} />
          <Path d="M-20 408 Q195 318 410 408" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth={2} />
        </Svg>
      </View>
      <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + 28, paddingBottom: insets.bottom + 20 }]} bounces={false}>
        <View style={styles.brand} accessible accessibilityRole="header" accessibilityLabel={`${t('common.brand')}. ${t('welcome.brandTagline')}`}>
          <View style={styles.logoTile}>
            <Image source={logo} style={styles.logo} />
          </View>
          <Image source={wordmark} style={styles.wordmark} resizeMode="contain" testID="welcome-wordmark" />
          <Text style={styles.tagline} testID="welcome-tagline">
            {t('welcome.brandTagline')}
          </Text>
        </View>

        <Text style={styles.title}>{t('welcome.choose')}</Text>
        <View style={styles.cards}>
          {CARDS.map((c) => {
            const a = accents[c.accent];
            return (
              <Pressable
                key={c.kind}
                onPress={() => start(c.kind)}
                accessibilityRole="button"
                accessibilityLabel={`${t(c.a11y)}. ${t(c.body, { amount: rupees(REFERRAL_REWARD_PAISE) })}`}
                style={({ pressed }) => [styles.card, pressed && styles.pressed]}
                testID={`welcome-card-${c.kind}`}
              >
                <View style={[styles.bar, { backgroundColor: a.raw }]} />
                <View style={[styles.tile, { backgroundColor: a.bg }]}>
                  <Icon name={c.icon} size={24} color={a.fg} />
                </View>
                <View style={styles.cardText}>
                  <Text style={styles.cardTitle}>{t(c.title)}</Text>
                  <Text style={styles.cardBody}>{t(c.body, { amount: rupees(REFERRAL_REWARD_PAISE) })}</Text>
                </View>
                <View style={[styles.go, { backgroundColor: a.raw }]}>
                  <Icon name="chevron-right" size={18} color={a.on} />
                </View>
              </Pressable>
            );
          })}
        </View>

        <Pressable onPress={() => start(null)} accessibilityRole="link" style={styles.signIn} hitSlop={10} testID="welcome-sign-in">
          <Text style={styles.signInText}>{t('welcome.signInLink')}</Text>
        </Pressable>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.navy },
  content: { flexGrow: 1, paddingHorizontal: 20 },
  brand: { alignItems: 'center', gap: 12, marginBottom: 34 },
  logoTile: { width: 104, height: 104, borderRadius: 30, backgroundColor: colors.white, padding: 7, ...shadow.light },
  logo: { width: 90, height: 90, borderRadius: 24 },
  wordmark: { width: 236, height: 236 / WORDMARK_RATIO, marginTop: 8 },
  tagline: { fontFamily: fonts.display600, fontSize: 11.5, letterSpacing: 1.6, color: colors.navSoft, textAlign: 'center' },
  title: { fontFamily: fonts.display700, fontSize: 19, color: colors.white, marginBottom: 12, marginTop: 'auto' },
  cards: { gap: 12 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    paddingVertical: 16,
    paddingLeft: 18,
    paddingRight: 14,
    borderRadius: 22,
    backgroundColor: colors.white,
    overflow: 'hidden',
    ...shadow.light,
  },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.94 },
  bar: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 5 },
  tile: { width: 48, height: 48, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  cardText: { flex: 1, gap: 3 },
  cardTitle: { fontFamily: fonts.display800, fontSize: 18, color: colors.navy },
  cardBody: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 19, color: colors.soft },
  go: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  signIn: { alignSelf: 'center', marginTop: 22, paddingVertical: 6 },
  signInText: { fontFamily: fonts.body600, fontSize: 15, color: colors.white, textDecorationLine: 'underline' },
});
