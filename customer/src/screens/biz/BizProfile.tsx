import { StyleSheet, View } from 'react-native';
import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { v3bQueryKeys } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { Button, Card, EmptyState, IconTile, ListRow, StatusChip, TabScreen, Text } from '@/components';
import type { IconName } from '@/components/Icon';
import { LANGUAGES, useI18n, type MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { colors, fonts } from '@/theme';
import { ShiftsCard } from '../shared/Shifts';
import { kitStyles } from '../bp/kit';

function Row({ icon, title, subtitle, onPress, trailing, last, testID }: { icon: IconName; title: string; subtitle?: string; onPress: () => void; trailing?: React.ReactNode; last?: boolean; testID: string }) {
  return <ListRow leading={<IconTile icon={icon} accent="royal" size={34} round />} title={title} subtitle={subtitle} trailing={trailing} onPress={onPress} last={last} testID={testID} />;
}

/**
 * Redesign (7 Dec 2026), the business's Profile tab: who (name, code, role, badges), Business
 * (details, my agreement, team & branches, billing), Money (payments & invoices, owner only), App
 * (language, notifications, help, privacy, my profiles) and Sign out.
 */
export default function BizProfile() {
  const { t, language } = useI18n();
  const api = useCustomerApi();
  const { account, activeProfile, signOut } = useAuth();
  const isBusiness = activeProfile?.kind === 'business';
  const profileId = isBusiness ? activeProfile.id : '';
  const isOwner = isBusiness && (activeProfile.businessRole ?? 'owner') === 'owner' && !activeProfile.branchName;
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: isBusiness });
  const firstHire = useQuery({ queryKey: queryKeys.firstHire(profileId), queryFn: () => api.firstHire(profileId), enabled: isBusiness, retry: false });
  const agreement = useQuery({ queryKey: v3bQueryKeys.agreement(profileId), queryFn: () => api.agreement(profileId), enabled: isBusiness, retry: false });
  const team = useQuery({ queryKey: v3bQueryKeys.team(profileId), queryFn: () => api.team(profileId), enabled: isOwner, retry: false });
  const payments = useQuery({ queryKey: queryKeys.payments(profileId), queryFn: () => api.payments(profileId), enabled: isOwner, retry: false });

  if (!isBusiness) {
    return (
      <TabScreen tab="me" title={t('bp.tab.profile')} testID="biz-profile">
        <EmptyState message={t('v3b.businessOnly')} />
      </TabScreen>
    );
  }
  const h = home.data?.kind === 'business' ? home.data : null;
  const fh = firstHire.data;
  const badges: { key: string; label: string }[] = [
    ...(h?.tracker.approval === 'approved' ? [{ key: 'verified', label: t('me.badge.businessVerified') }] : []),
    ...(h?.tracker.agreement === 'signed' ? [{ key: 'agreement', label: t('me.badge.agreement') }] : []),
    ...(fh?.required && fh.paid ? [{ key: 'firstHire', label: t('bp.profile.firstHirePaid', { amount: rupees(fh.firstHireFeePaise) }) }] : []),
  ];
  const signedAt = agreement.data?.signedAt;
  const members = team.data ?? [];
  const branches = new Set(members.map((m) => m.branchName).filter(Boolean)).size;
  const dueTotal = (payments.data?.due ?? []).reduce((a, d) => a + d.amountPaise, 0);
  const role = activeProfile.businessRole ? t(`contactRole.${activeProfile.businessRole}` as MessageKey) : null;
  const languageName = LANGUAGES.find((l) => l.code === language)?.name ?? language;
  const name = activeProfile.displayName;
  const initials = name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('') || '?';

  return (
    <TabScreen tab="me" title={t('bp.tab.profile')} onRefresh={() => void home.refetch()} refreshing={home.isRefetching} testID="biz-profile">
      <Card testID="biz-profile-card">
        <View style={styles.who}>
          <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={kitStyles.flex}>
            <Text variant="h2" testID="biz-profile-name">
              {name}
            </Text>
            <Text variant="muted">{[activeProfile.code, role, activeProfile.branchName].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        {badges.length ? (
          <View style={[kitStyles.wrap, styles.badges]} testID="biz-profile-badges">
            {badges.map((b) => (
              <StatusChip key={b.key} label={b.label} tone="green" icon="check" testID={`biz-profile-badge-${b.key}`} />
            ))}
          </View>
        ) : null}
      </Card>

      <Card title={t('bp.profile.business')} testID="biz-profile-business">
        <Row icon="store" title={t('bp.profile.details')} subtitle={t('bp.profile.detailsSub')} onPress={() => router.push(routes.editDetails(profileId))} testID="biz-profile-details" />
        <Row
          icon="doc"
          title={t('bp.profile.agreement')}
          subtitle={signedAt ? t('bp.profile.agreementSigned', { day: formatDayIst(signedAt) }) : h?.tracker.agreement === 'signed' ? t('me.badge.agreement') : t('bp.profile.agreementNot')}
          onPress={() => router.push(routes.bizAgreement)}
          testID="biz-profile-agreement"
        />
        <Row
          icon="users"
          title={t('bp.profile.team')}
          subtitle={team.data ? t('bp.profile.teamSub', { people: members.length, branches }) : t('me.teamBody')}
          onPress={() => router.push(routes.team)}
          testID="biz-profile-team"
        />
        <Row icon="rupee" title={t('bp.profile.billing')} subtitle={t('bp.profile.billingSub')} onPress={() => router.push(routes.editDetails(profileId))} last testID="biz-profile-billing" />
      </Card>

      {isOwner ? (
        <Card title={t('bp.profile.money')} testID="biz-profile-money">
          <Row
            icon="rupee"
            title={t('bp.profile.payments')}
            subtitle={dueTotal > 0 ? t('bp.profile.dueNow', { amount: rupees(dueTotal) }) : t('bp.profile.paymentsSub')}
            trailing={dueTotal > 0 ? <StatusChip label={t('bp.profile.due')} tone="amber" dot /> : undefined}
            onPress={() => router.push(routes.bizPayments)}
            last
            testID="biz-profile-payments"
          />
        </Card>
      ) : null}

      <ShiftsCard profileId={profileId} />

      <Card title={t('bp.profile.app')} testID="biz-profile-app">
        <Row icon="globe" title={t('settings.language')} subtitle={languageName} onPress={() => router.push(routes.changeLanguage)} testID="biz-profile-language" />
        <Row icon="bell" title={t('bp.profile.notifications')} subtitle={t('bp.profile.notificationsSub')} onPress={() => router.push(routes.settings)} testID="biz-profile-notifications" />
        <Row icon="help" title={t('menu.help')} subtitle={t('bp.profile.helpSub')} onPress={() => router.push(routes.help)} testID="biz-profile-help" />
        <Row icon="shield" title={t('me.privacy')} subtitle={t('bp.profile.privacySub')} onPress={() => router.push(routes.privacy)} testID="biz-profile-privacy" />
        <Row
          icon="users"
          title={t('profiles.title')}
          subtitle={(account?.profiles.length ?? 0) > 1 ? t('me.profilesCount', { count: account?.profiles.length ?? 0 }) : t('home.addProfile')}
          onPress={() => router.push(routes.profiles)}
          last
          testID="biz-profile-profiles"
        />
      </Card>

      <Text variant="muted" align="center">
        {t('settings.version', { version: Constants.expoConfig?.version ?? '—' })}
      </Text>
      <Button label={t('menu.signOut')} variant="danger" onPress={() => void signOut().then(() => router.replace(routes.welcome))} testID="biz-profile-sign-out" />
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  who: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  avatar: { width: 60, height: 60, borderRadius: 18, backgroundColor: colors.blue100, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontFamily: fonts.display700, fontSize: 22, color: colors.navy },
  badges: { marginTop: 12 },
});
