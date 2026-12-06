import { StyleSheet, View } from 'react-native';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ProfileDetails, ProfileHome, ProfileKind } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { Button, Card, ListRow, ProgressBar, StatusChip, TabScreen, Text } from '@/components';
import type { IconName } from '@/components/Icon';
import { IconTile } from '@/components/IconTile';
import { useI18n, type MessageKey } from '@/i18n';
import { rupees } from '@/lib/money';
import { useReferralReward } from '@/lib/useReferralReward';
import { routes } from '@/navigation/routes';
import { colors, fonts } from '@/theme';
import { ShiftsCard } from '../shared/Shifts';

interface Badge {
  key: string;
  label: MessageKey;
}

/** What this profile has proved: shown as green badges on the profile card. */
export function badgesFor(home: ProfileHome | undefined): Badge[] {
  if (!home) return [];
  if (home.kind === 'job_seeker') {
    return [
      ...(home.steps.idCheck === 'done' ? [{ key: 'id', label: 'me.badge.idVerified' as const }] : []),
      ...(home.payment.status === 'paid' ? [{ key: 'paid', label: 'me.badge.paid' as const }] : []),
      ...(home.guarantee.status === 'placed' ? [{ key: 'placed', label: 'me.badge.placed' as const }] : []),
    ];
  }
  if (home.kind === 'business') {
    return [
      ...(home.tracker.agreement === 'signed' ? [{ key: 'agreement', label: 'me.badge.agreement' as const }] : []),
      ...(home.tracker.approval === 'approved' ? [{ key: 'verified', label: 'me.badge.businessVerified' as const }] : []),
    ];
  }
  return [
    ...(home.steps.idCheck === 'done' ? [{ key: 'id', label: 'me.badge.idVerified' as const }] : []),
    ...(home.steps.upi === 'done' ? [{ key: 'upi', label: 'me.badge.upi' as const }] : []),
  ];
}

/** A job seeker's profile strength: each item makes matching better (research doc, "Job seeker"). */
export function strengthOf(details: ProfileDetails | undefined, home: ProfileHome | undefined): { done: number; total: number; missing: MessageKey | null } {
  if (!details || details.kind !== 'job_seeker') return { done: 0, total: 0, missing: null };
  const v = details.values;
  const items: [boolean, MessageKey][] = [
    [home?.kind === 'job_seeker' && home.steps.selfie === 'done', 'me.strength.photo'],
    [Array.isArray(v.trades) && v.trades.length > 0, 'me.strength.trades'],
    [Array.isArray(v.spokenLanguages) && v.spokenLanguages.length > 0, 'me.strength.languages'],
    [typeof v.latitude === 'number' && typeof v.longitude === 'number', 'me.strength.pin'],
    [typeof v.availableFrom === 'string' && v.availableFrom.length > 0, 'me.strength.available'],
  ];
  const done = items.filter(([ok]) => ok).length;
  return { done, total: items.length, missing: items.find(([ok]) => !ok)?.[1] ?? null };
}

function Row({ icon, title, subtitle, onPress, last, testID }: { icon: IconName; title: string; subtitle?: string; onPress: () => void; last?: boolean; testID: string }) {
  return <ListRow leading={<IconTile icon={icon} accent="royal" size={34} round />} title={title} subtitle={subtitle} onPress={onPress} last={last} testID={testID} />;
}

const KIND_ICON: Record<ProfileKind, IconName> = { job_seeker: 'user', business: 'briefcase', referral_partner: 'users' };

/**
 * App v3 (6 Dec 2026): Me — the profile page and every account place in one
 * tab (it replaces the ☰ menu, the profiles pill and the Settings shortcut).
 * Top to bottom: who I am (name, code, role, mobile ending, badges), profile
 * strength, my details and mobile, my profiles, money, refer and earn, the
 * business's team and shifts, settings, help and my requests, privacy, about,
 * sign out.
 */
export default function Me() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { account, activeProfile, signOut } = useAuth();
  const reward = useReferralReward();
  const profileId = activeProfile?.id ?? '';
  const kind = activeProfile?.kind ?? null;
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const details = useQuery({ queryKey: ['profile-details', profileId], queryFn: () => api.profileDetails(profileId), enabled: kind === 'job_seeker' });
  const badges = badgesFor(home.data);
  const strength = strengthOf(details.data, home.data);
  const isOwner = kind === 'business' && (activeProfile?.businessRole ?? 'owner') === 'owner' && !activeProfile?.branchName;
  const canAddPayout = kind === 'job_seeker' || isOwner;
  const hasPartner = (account?.profiles ?? []).some((p) => p.kind === 'referral_partner');
  const profiles = account?.profiles ?? [];
  const initial = (activeProfile?.displayName ?? '?').trim().charAt(0).toUpperCase() || '?';

  return (
    <TabScreen tab="me" title={t('tabs.me')} onRefresh={() => void home.refetch()} refreshing={home.isRefetching} testID="me">
      <Card testID="me-card">
        <View style={styles.who}>
          <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <View style={styles.whoText}>
            <Text variant="h2" testID="me-name">
              {activeProfile?.displayName ?? account?.name ?? ''}
            </Text>
            {activeProfile ? <Text variant="muted">{`${t(`kind.${activeProfile.kind}`)}${activeProfile.code ? ` · ${activeProfile.code}` : ''}`}</Text> : null}
            {account?.phoneLast4 ? <Text variant="muted" testID="me-mobile">{t('me.mobileEnding', { last4: account.phoneLast4 })}</Text> : null}
          </View>
        </View>
        {badges.length ? (
          <View style={styles.badges} testID="me-badges">
            {badges.map((b) => (
              <StatusChip key={b.key} label={t(b.label)} tone="green" icon="check" testID={`me-badge-${b.key}`} />
            ))}
          </View>
        ) : null}
      </Card>

      {strength.total > 0 ? (
        <Card title={t('me.strength.title')} accent="gold" testID="me-strength">
          <View style={styles.gap}>
            <Text variant="bodyStrong">{t('me.strength.count', { done: strength.done, total: strength.total })}</Text>
            <ProgressBar value={strength.done / strength.total} color={colors.green} />
            {strength.missing ? (
              <>
                <Text variant="muted" testID="me-strength-missing">
                  {t('me.strength.next', { item: t(strength.missing) })}
                </Text>
                <Button label={t('settings.editDetails')} variant="secondary" onPress={() => router.push(routes.editDetails(profileId))} testID="me-strength-fix" />
              </>
            ) : (
              <Text variant="muted">{t('me.strength.full')}</Text>
            )}
          </View>
        </Card>
      ) : null}

      <Card title={t('me.section.account')} testID="me-account">
        {activeProfile ? <Row icon="user" title={t('settings.myDetails')} subtitle={t('me.detailsBody')} onPress={() => router.push(routes.editDetails(profileId))} testID="me-details" /> : null}
        <Row icon="phone" title={t('settings.mobile')} subtitle={account?.phoneLast4 ? t('me.mobileEnding', { last4: account.phoneLast4 }) : undefined} onPress={() => router.push(routes.changePhone)} testID="me-mobile-change" />
        <Row
          icon={kind ? KIND_ICON[kind] : 'users'}
          title={t('profiles.title')}
          subtitle={profiles.length > 1 ? t('me.profilesCount', { count: profiles.length }) : t('home.addProfile')}
          onPress={() => router.push(routes.profiles)}
          last
          testID="me-profiles"
        />
      </Card>

      <Card title={t('me.section.money')} testID="me-money">
        {kind === 'referral_partner' ? (
          <Row icon="rupee" title={t('tabs.earnings')} subtitle={t('me.earningsBody')} onPress={() => router.replace(routes.earnings)} testID="me-earnings" />
        ) : kind === 'job_seeker' || isOwner ? (
          <Row icon="rupee" title={t('tabs.payments')} subtitle={t('me.paymentsBody')} onPress={() => (kind === 'job_seeker' ? router.replace(routes.payments) : router.push(routes.payments))} testID="me-payments" />
        ) : null}
        {canAddPayout ? <Row icon="refund" title={t('payout.menu')} subtitle={t('payout.menuBody')} onPress={() => router.push(routes.payout)} testID="me-payout" /> : null}
        {kind !== 'referral_partner' && !hasPartner ? (
          <Row icon="users" title={t('me.refer', { amount: rupees(reward) })} subtitle={t('me.referBody', { amount: rupees(reward) })} onPress={() => router.push(routes.registerReferral)} last testID="me-refer" />
        ) : null}
      </Card>

      {kind === 'business' ? (
        <>
          <Card title={t('me.section.business')} testID="me-business">
            <Row icon="users" title={t('me.team')} subtitle={t('me.teamBody')} onPress={() => router.push(routes.team)} last testID="me-team" />
          </Card>
          <ShiftsCard profileId={profileId} />
        </>
      ) : null}

      <Card title={t('me.section.more')} testID="me-more">
        <Row icon="info" title={t('settings.title')} subtitle={t('me.settingsBody')} onPress={() => router.push(routes.settings)} testID="me-settings" />
        <Row icon="help" title={t('menu.help')} subtitle={t('me.helpBody')} onPress={() => router.push(routes.help)} testID="me-help" />
        <Row icon="chat" title={t('requests.title')} subtitle={t('me.requestsBody')} onPress={() => router.push(routes.requests)} testID="me-requests" />
        <Row icon="shield" title={t('me.privacy')} subtitle={t('me.privacyBody')} onPress={() => router.push(routes.privacy)} last testID="me-privacy" />
      </Card>

      <Text variant="muted" style={styles.center} testID="me-version">
        {t('settings.version', { version: Constants.expoConfig?.version ?? '—' })}
      </Text>
      <Button label={t('menu.signOut')} variant="danger" onPress={() => void signOut().then(() => router.replace(routes.welcome))} testID="me-sign-out" />
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  whoText: { flex: 1, gap: 2 },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.display700, fontSize: 26, color: colors.navy },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  gap: { gap: 10 },
  center: { textAlign: 'center' },
});
