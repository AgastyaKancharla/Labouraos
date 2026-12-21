import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ProfileKind, ProfileSummary } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { signupIntent } from '@/auth/signupIntent';
import { Button, Icon, LoadingState, Screen, Text, type IconName } from '@/components';
import { useI18n } from '@/i18n';
import { routes } from '@/navigation/routes';
import { accents, colors, fonts, radius, shadow, type Accent } from '@/theme';

const REGISTER: Record<ProfileKind, string> = {
  job_seeker: routes.registerJobSeeker,
  business: routes.registerBusiness,
  referral_partner: routes.registerReferral,
};
const LOOK: Record<ProfileKind, { icon: IconName; accent: Accent }> = {
  job_seeker: { icon: 'briefcase', accent: 'royal' },
  business: { icon: 'store', accent: 'cyan' },
  referral_partner: { icon: 'users', accent: 'orange' },
};

/** The person's first name for "Welcome back, Ravi": the Google name, else a job seeker's or partner's name. */
function firstName(accountName: string | null | undefined, profiles: ProfileSummary[]): string | null {
  const fromProfile = profiles.find((p) => p.kind !== 'business')?.displayName ?? null;
  const name = (accountName || fromProfile || '').trim();
  return name ? name.split(/\s+/)[0]! : null;
}

/**
 * After sign-in from a welcome card (owner, 2 Dec 2026):
 * - a new number → the sign-up form for the card tapped;
 * - the number already has that kind of profile → straight to its Home;
 * - it has another kind → "Welcome back, Ravi. You don't have a Business profile yet. Shall we use
 *   the same details?" — Yes opens the form filled from the existing profile (?from=…); the new
 *   profile's own consent or agreement is still asked there. Or open an existing profile.
 */
export default function ContinueSignup() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { account, refreshAccount, setActiveProfileId } = useAuth();
  const [wanted] = useState<ProfileKind | null>(() => signupIntent.get());
  const decided = useRef(false);
  const profiles = account?.profiles ?? [];
  const held = wanted ? profiles.filter((p) => p.kind === wanted) : [];
  const others = profiles.filter((p) => p.kind !== wanted);
  const showChoice = Boolean(wanted) && held.length === 0 && others.length > 0;

  useEffect(() => {
    if (decided.current || !account) return;
    decided.current = true;
    signupIntent.clear();
    if (!wanted) {
      router.replace(routes.start);
      return;
    }
    const mine = account.profiles.filter((p) => p.kind === wanted);
    if (mine.length > 0) {
      setActiveProfileId(mine[0]!.id);
      router.replace(routes.home);
      return;
    }
    if (account.profiles.length === 0) {
      // A new number: the sign-up tracker (stage A), then the form.
      void api
        .startSignup(wanted)
        .then(async ({ existingProfileId, alreadyRegistered }) => {
          // 21 Dec 2026: registered by our team: the role picker says we will call (no form).
          if (alreadyRegistered) router.replace(`${routes.role}?registered=1`);
          else if (existingProfileId) {
            await refreshAccount();
            setActiveProfileId(existingProfileId);
            router.replace(routes.home);
          } else router.replace(REGISTER[wanted]);
        })
        .catch(() => router.replace(REGISTER[wanted]));
    }
  }, [account, wanted, api, refreshAccount, setActiveProfileId]);

  if (!showChoice || !wanted) return <LoadingState />;
  const kindName = t(`back.kind.${wanted}`);
  const name = firstName(account?.name, profiles);
  const source = others.find((p) => p.kind !== 'business') ?? others[0]!;
  const reuse = async () => {
    const started = await api.startSignup(wanted).catch(() => null);
    // 21 Dec 2026: registered by our team: no form; the role picker says we will call.
    if (started?.alreadyRegistered) {
      router.replace(`${routes.role}?registered=1`);
      return;
    }
    router.replace(`${REGISTER[wanted]}?from=${encodeURIComponent(source.id)}`);
  };
  const open = (p: ProfileSummary) => {
    setActiveProfileId(p.id);
    router.replace(routes.home);
  };
  const look = LOOK[wanted];

  return (
    <View style={styles.flex} testID="continue-signup">
      <Screen>
        <View style={styles.hero}>
          <Text style={styles.wave} accessibilityElementsHidden importantForAccessibility="no">
            👋
          </Text>
          <Text variant="h1" style={styles.title} testID="continue-title">
            {name ? t('back.title', { name }) : t('back.titleNoName')}
          </Text>
          <Text variant="muted">{t('back.has')}</Text>
          {others.map((p) => {
            const l = LOOK[p.kind];
            return (
              <Pressable key={p.id} onPress={() => open(p)} accessibilityRole="button" style={({ pressed }) => [styles.held, pressed && styles.pressed]} testID={`continue-open-${p.kind}`}>
                <View style={[styles.tile, { backgroundColor: accents[l.accent].bg }]}>
                  <Icon name={l.icon} size={20} color={accents[l.accent].fg} />
                </View>
                <View style={styles.flex}>
                  <Text variant="bodyStrong">{t(`back.kind.${p.kind}`)}</Text>
                  <Text variant="muted">{[p.displayName, p.code].filter(Boolean).join(' · ')}</Text>
                </View>
                <Text style={styles.openText}>{t('back.openShort')}</Text>
                <Icon name="chevron-right" size={18} color={colors.soft} />
              </Pressable>
            );
          })}
        </View>

        <View style={[styles.offer, { borderColor: accents[look.accent].raw }]} testID="continue-offer">
          <View style={[styles.offerTile, { backgroundColor: accents[look.accent].raw }]}>
            <Icon name={look.icon} size={26} color={accents[look.accent].on} />
          </View>
          <Text style={styles.offerTitle}>{t('back.missing', { kind: kindName })}</Text>
          <Text variant="muted">{t('back.reuseNote', { kind: kindName })}</Text>
          <Button label={t('back.reuse')} arrow onPress={() => void reuse()} testID="continue-reuse" />
        </View>

        {others.length === 1 ? (
          <Button label={t('back.open', { kind: t(`back.kind.${others[0]!.kind}`) })} variant="secondary" onPress={() => open(others[0]!)} testID="continue-open" />
        ) : null}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.9 },
  hero: { gap: 10, marginTop: 24 },
  wave: { fontSize: 40, lineHeight: 48 },
  title: { color: colors.navy },
  held: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: radius.lg, backgroundColor: colors.surface, ...shadow.card },
  tile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  openText: { fontFamily: fonts.body600, fontSize: 13, color: colors.blue },
  offer: { marginTop: 8, padding: 18, gap: 10, borderRadius: radius.card, borderWidth: 2, backgroundColor: colors.surface, ...shadow.card },
  offerTile: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  offerTitle: { fontFamily: fonts.display700, fontSize: 18, lineHeight: 25, color: colors.navy },
});
