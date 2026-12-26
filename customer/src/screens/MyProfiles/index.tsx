import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ProfileKind, ProfileSummary } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, EmptyState, Icon, Screen, StatusChip, Text } from '@/components';
import type { IconName } from '@/components/Icon';
import { useI18n, type MessageKey } from '@/i18n';
import { rupees } from '@/lib/money';
import { useReferralReward } from '@/lib/useReferralReward';
import { routes } from '@/navigation/routes';
import { accents, colors, radius, type Accent, type Tone } from '@/theme';

const STAGE_TONE: Record<NonNullable<ProfileSummary['stage']>, Tone> = {
  details: 'neutral',
  verifying: 'amber',
  payment: 'amber',
  active: 'green',
  paused: 'tomato',
  closed: 'neutral',
};

/** A friendly picture for each kind of profile (the words below say the kind too). */
const KIND_EMOJI: Record<ProfileKind, string> = { job_seeker: '🧑‍🍳', business: '🏪', referral_partner: '🤝' };
/** Mixed palette colours for the picture circles, one after another down the list. */
const ROW_ACCENTS: Accent[] = ['cyan', 'gold', 'good', 'orange', 'royal', 'navy'];

/**
 * "My profiles" (proposal 3.3): every profile this account can act for —
 * job seeker, business (one or more), referral partner — and "+ Add
 * another". Tapping one makes it the profile Home shows.
 */
export default function MyProfiles() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const reward = useReferralReward();
  const { account, activeProfile, setActiveProfileId, refreshAccount } = useAuth();
  const profiles = account?.profiles ?? [];
  const held = new Set(profiles.map((p) => p.kind));
  /** 21 Dec 2026: the number is already on a record our team made; a call-back was asked. */
  const [alreadyRegistered, setAlreadyRegistered] = useState(false);

  /** Start another kind of profile (the same steps as the role picker: the tracker row, then the form). */
  const start = async (kind: ProfileKind, href: string) => {
    try {
      const { existingProfileId, alreadyRegistered: onRecord } = await api.startSignup(kind);
      if (onRecord) {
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
      /* the registration itself still works */
    }
    const source = [...profiles].filter((p) => p.kind !== kind).sort((a, b) => (a.kind === 'business' ? 1 : 0) - (b.kind === 'business' ? 1 : 0))[0];
    router.push(source ? `${href}?from=${encodeURIComponent(source.id)}` : href);
  };
  const ways: { kind: ProfileKind; title: MessageKey; body: MessageKey; icon: IconName; href: string; show: boolean }[] = [
    { kind: 'job_seeker', title: 'profiles.wantJob', body: 'profiles.wantJobBody', icon: 'user', href: routes.registerJobSeeker, show: !held.has('job_seeker') },
    { kind: 'business', title: 'profiles.needStaff', body: 'profiles.needStaffBody', icon: 'store', href: routes.registerBusiness, show: true },
    { kind: 'referral_partner', title: 'profiles.wantRefer', body: 'profiles.wantReferBody', icon: 'users', href: routes.registerReferral, show: !held.has('referral_partner') },
  ];
  return (
    <View style={styles.flex} testID="my-profiles">
      <AppHeader title={t('profiles.title')} onBack={() => router.back()} showAccountActions />
      <Screen>
        {profiles.length === 0 ? <EmptyState compact emoji="🙂" message={t('profiles.empty')} /> : null}
        {profiles.map((p, i) => {
          const current = p.id === activeProfile?.id;
          return (
            <View key={p.id} style={[styles.profile, current && styles.profileOn]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${p.displayName}, ${t(`kind.${p.kind}`)}`}
                style={styles.profileMain}
                onPress={() => {
                  setActiveProfileId(p.id);
                  router.replace(routes.home);
                }}
                testID={`profile-${p.id}`}
              >
                <View style={[styles.picture, { backgroundColor: accents[ROW_ACCENTS[i % ROW_ACCENTS.length]].bg, borderColor: accents[ROW_ACCENTS[i % ROW_ACCENTS.length]].raw }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                  <Text style={styles.emoji}>{KIND_EMOJI[p.kind]}</Text>
                </View>
                <View style={styles.flex}>
                  <Text variant="bodyStrong">{`${p.displayName} · ${t(`kind.${p.kind}`)}`}</Text>
                  <Text variant="muted">
                    {[p.code, p.businessRole ? t(`contactRole.${p.businessRole}`) : null, p.branchName].filter(Boolean).join(' · ')}
                  </Text>
                  <View style={styles.chips}>
                    {current ? <StatusChip label={t('profiles.usingNow')} tone="green" dot /> : null}
                    {p.stage && p.stage !== 'active' ? <StatusChip label={t(`stage.${p.stage}`)} tone={STAGE_TONE[p.stage]} /> : null}
                  </View>
                </View>
              </Pressable>
              {current ? (
                <Pressable accessibilityRole="button" accessibilityLabel={t('profiles.editOne', { name: p.displayName })} onPress={() => router.push(routes.editDetails(p.id))} style={styles.pen} testID={`profile-edit-${p.id}`}>
                  <Icon name="pencil" size={20} color={colors.blue} />
                </Pressable>
              ) : null}
            </View>
          );
        })}

        <Text variant="h2" style={styles.head}>{t('profiles.another')}</Text>
        {alreadyRegistered ? (
          <Banner tone="info" title={t('pin.alreadyRegisteredTitle')} message={t('pin.alreadyRegisteredBody')} testID="profiles-already-registered" />
        ) : null}
        {ways.filter((w) => w.show).map((w) => (
          <Pressable key={w.kind} accessibilityRole="button" onPress={() => void start(w.kind, w.href)} style={styles.way} testID={`profiles-add-${w.kind}`}>
            <View style={styles.wayIcon}>
              <Icon name={w.icon} size={22} color={colors.blue} />
            </View>
            <View style={styles.flex}>
              <Text variant="bodyStrong">{t(w.title)}</Text>
              <Text variant="muted">{t(w.body, { amount: rupees(reward) })}</Text>
            </View>
            <Icon name="plus" size={20} color={colors.blue} />
          </Pressable>
        ))}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  profile: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 2, borderColor: 'transparent', paddingRight: 8 },
  profileOn: { borderColor: colors.blue },
  profileMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, minHeight: 64 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 4 },
  pen: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
  head: { marginTop: 10 },
  way: { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.surface, borderRadius: radius.card, borderWidth: 1, borderColor: colors.border, padding: 16, minHeight: 64 },
  wayIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
  picture: { width: 44, height: 44, borderRadius: 22, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 22, lineHeight: 28 },
});
