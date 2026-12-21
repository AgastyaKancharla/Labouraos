import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Icon, Screen, StatusChip, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { routes } from '@/navigation/routes';
import { accents, colors, fonts, radius, shadow, type Accent } from '@/theme';
import { rupees } from '@/lib/money';
import { useReferralReward } from '@/lib/useReferralReward';

/** Each card gets its own colourful treatment from the palette (left bar, picture circle, arrow). */
const ROLES: { kind: ProfileKind; title: MessageKey; body: MessageKey; emoji: string; href: string; accent: Accent }[] = [
  { kind: 'job_seeker', title: 'role.jobSeeker', body: 'role.jobSeekerBody', emoji: '🧑‍🍳', href: routes.registerJobSeeker, accent: 'cyan' },
  { kind: 'business', title: 'role.business', body: 'role.businessBody', emoji: '🏪', href: routes.registerBusiness, accent: 'orange' },
  { kind: 'referral_partner', title: 'role.referral', body: 'role.referralBody', emoji: '🤝', href: routes.registerReferral, accent: 'good' },
];

/**
 * The role picker (proposal 3.3): three large picture cards. Shown at the
 * first sign-in and from "+ Add another" on My profiles. One mobile number
 * is one job seeker and one referral partner, so those cards say "Already
 * added" once held; a person may manage several businesses.
 */
export default function RolePicker() {
  const { t } = useI18n();
  const reward = useReferralReward();
  const api = useCustomerApi();
  const { account, refreshAccount, setActiveProfileId } = useAuth();
  const [busy, setBusy] = useState<ProfileKind | null>(null);
  // 21 Dec 2026: the number is already on a record our team made (also from the welcome cards, ?registered=1).
  const { registered } = useLocalSearchParams<{ registered?: string }>();
  const [alreadyRegistered, setAlreadyRegistered] = useState(registered === '1');
  /**
   * POST /me/signups starts the sign-up tracker (stage A) so an agent can help
   * if the person stops. If I already have that kind of profile, open it.
   */
  const pick = async (kind: ProfileKind, href: string) => {
    setBusy(kind);
    try {
      const { existingProfileId, alreadyRegistered: onRecord } = await api.startSignup(kind);
      if (onRecord) {
        // No form: it would end in "already registered". The server asked us to call the person.
        setAlreadyRegistered(true);
        return;
      }
      if (existingProfileId) {
        await refreshAccount();
        setActiveProfileId(existingProfileId);
        router.replace(routes.home);
        return;
      }
    } catch {
      /* the registration itself still works; the tracker row is made then */
    } finally {
      setBusy(null);
    }
    // 5 Dec: adding a second profile fills the form from one I already have, as "Welcome back" does
    // after sign-in (owner, 2 Dec); the form says so and the person checks and changes anything.
    const source = [...(account?.profiles ?? [])].filter((p) => p.kind !== kind).sort((a, b) => (a.kind === 'business' ? 1 : 0) - (b.kind === 'business' ? 1 : 0))[0];
    router.push(source ? `${href}?from=${encodeURIComponent(source.id)}` : href);
  };
  const held = new Set((account?.profiles ?? []).map((p) => p.kind));
  const first = held.size === 0;
  return (
    <View style={styles.flex} testID="role-picker">
      <AppHeader title={first ? t('role.titleFirst') : t('role.titleAdd')} onBack={first ? undefined : () => router.back()} showAccountActions={!first} />
      <Screen>
        {alreadyRegistered ? (
          <Banner tone="info" title={t('pin.alreadyRegisteredTitle')} message={t('pin.alreadyRegisteredBody')} testID="role-already-registered" />
        ) : null}
        <Text variant="h2">{t('role.question')}</Text>
        {ROLES.map((role) => {
          const already = role.kind !== 'business' && held.has(role.kind);
          const a = accents[role.accent];
          return (
            <Pressable
              key={role.kind}
              accessibilityRole="button"
              accessibilityState={{ disabled: already }}
              accessibilityLabel={`${t(role.title)}. ${t(role.body, { amount: rupees(reward) })}`}
              disabled={already || busy !== null}
              onPress={() => void pick(role.kind, role.href)}
              style={({ pressed }) => [styles.card, pressed && styles.pressed, already && styles.off]}
              testID={`role-${role.kind}`}
            >
              <View style={[styles.picture, { backgroundColor: a.bg }]} testID={`role-${role.kind}-picture-${role.accent}`}>
                <View style={[styles.blob, { backgroundColor: a.raw }]} />
                <Text style={styles.emoji} accessibilityElementsHidden importantForAccessibility="no">
                  {role.emoji}
                </Text>
              </View>
              <View style={styles.text}>
                <Text style={styles.title}>{t(role.title)}</Text>
                <Text variant="muted">{t(role.body, { amount: rupees(reward) })}</Text>
                {already ? <StatusChip label={t('role.alreadyAdded')} tone="green" icon="check" /> : null}
              </View>
              {already ? null : (
                <View style={[styles.go, { backgroundColor: a.bg }]}>
                  <Icon name="chevron-right" size={20} color={a.fg} />
                </View>
              )}
            </Pressable>
          );
        })}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    padding: 14,
    minHeight: 120,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
  off: { opacity: 0.6 },
  picture: { width: 84, alignSelf: 'stretch', minHeight: 92, borderRadius: 18, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  blob: { position: 'absolute', right: -22, bottom: -22, width: 64, height: 64, borderRadius: 32, opacity: 0.25 },
  emoji: { fontSize: 40, lineHeight: 48 },
  go: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 4 },
  title: { fontFamily: fonts.display800, fontSize: 19, color: colors.navy },
});
