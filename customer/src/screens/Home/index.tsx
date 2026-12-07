import { useEffect, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { Redirect } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ProfileHome } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { Banner, ErrorState, LoadingState, SwooshCurve, TabScreen } from '@/components';
import { useI18n } from '@/i18n';
import { offlineAgo } from '@/lib/offlineCache';
import { useOfflineCopy } from '@/lib/useOfflineQuery';
import { useNow } from '@/lib/useNow';
import { routes } from '@/navigation/routes';
import { colors } from '@/theme';
import { HelpfulCard } from './HelpfulCard';
import { JobSeekerHomeView } from './JobSeekerHome';
import { NextStepCard } from './NextStepCard';
import { WhatsHappening } from './WhatsHappening';
import { UpdatedTerms } from '../UpdatedTerms';
import { ContactSheet } from '../shared/ContactSheet';
import { BizHomeSwitch } from '../biz/BizHomeSwitch';
import { PartnerHomeSwitch } from '../partner/PartnerHomeSwitch';

/**
 * Home for the profile picked in Me → My profiles (remembered on the phone).
 * It refreshes when the person comes back to the app and on pull-down.
 *
 * App v3 (6 Dec 2026, research doc "Navigation and Home"): Home shows status
 * and the next action, not shortcuts. Top to bottom: the role's status card
 * (hero), the ONE next step with its deadline, the role's live cards, what's
 * happening (latest 3, "See all"), one helpful card. The four quick buttons,
 * the profiles pill, the ad space and the second Refer button are gone: the
 * role's tab bar and Me carry them. The last answer is kept on the phone, so
 * Home opens without internet ("Updated 10 min ago").
 */
export default function Home() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: !!profileId });
  const { refetch } = home;
  const { data, offlineSince } = useOfflineCopy<ProfileHome>(profileId ? `home-${profileId}` : null, home);
  const now = useNow();
  const [contact, setContact] = useState(false);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && profileId) void refetch();
    });
    return () => sub.remove();
  }, [profileId, refetch]);

  if (!activeProfile) return <Redirect href={routes.role} />;

  // Redesign (7 Dec 2026): the business and the referral partner have their own Home screens.
  const offline =
    offlineSince !== null ? <Banner tone="warn" message={t('offline.updated', { when: offlineAgo(offlineSince, now, t) })} testID="home-offline" /> : null;
  if (data && !data.legal?.needsReconsent && data.kind === 'business') {
    return <BizHomeSwitch profileId={profileId} home={data} onRefresh={() => void refetch()} refreshing={home.isRefetching} notice={offline} />;
  }
  if (data && !data.legal?.needsReconsent && data.kind === 'referral_partner') {
    return <PartnerHomeSwitch profileId={profileId} home={data} onRefresh={() => void refetch()} refreshing={home.isRefetching} notice={offline} />;
  }

  const roleLine = `${t(`kind.${activeProfile.kind}`)}${activeProfile.code ? ` · ${activeProfile.code}` : ''}`;
  const blocked = !!data?.legal?.needsReconsent;
  // 7 Dec 2026 redesign: the job seeker's Home draws its own navy top, "now" card and help card.
  const jobSeeker = activeProfile.kind === 'job_seeker';
  const code = (data && 'code' in data ? data.code : null) ?? activeProfile.code ?? '';
  const title = jobSeeker && data?.kind === 'job_seeker' && data.firstName ? t('jsh.hi', { name: data.firstName }) : jobSeeker ? t('jsh.hi', { name: activeProfile.displayName }) : activeProfile.displayName;
  return (
    <TabScreen
      tab="home"
      title={title}
      subtitle={jobSeeker ? (code || undefined) : roleLine}
      flat
      onRefresh={() => void refetch()}
      refreshing={home.isRefetching}
      onContact={jobSeeker ? () => setContact(true) : undefined}
      testID="home"
    >
      {jobSeeker && data && !blocked ? null : (
        <View style={[styles.tail, !!data && styles.tailOverlap]}>
          <SwooshCurve />
        </View>
      )}
      {offlineSince !== null ? (
        <Banner tone="warn" message={t('offline.updated', { when: offlineAgo(offlineSince, now, t) })} testID="home-offline" />
      ) : null}
      {home.isLoading && !data ? <LoadingState /> : null}
      {home.isError && !data ? <ErrorState error={home.error} onRetry={() => void refetch()} /> : null}
      {/* Legal documents v1.1 (rev 176): an older version accepted → this blocks Home until accepted. */}
      {blocked && data?.legal ? <UpdatedTerms profileId={profileId} legal={data.legal} /> : null}
      {!blocked && data?.kind === 'job_seeker' ? <JobSeekerHomeView profileId={profileId} home={data} code={code} /> : null}
      {!blocked && data && !jobSeeker ? (
        <View style={styles.gap}>
          <WhatsHappening profileId={profileId} home={data} />
          <HelpfulCard home={data} />
        </View>
      ) : null}
      {jobSeeker ? <ContactSheet visible={contact} onClose={() => setContact(false)} code={code} /> : null}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  // The navy carries on from the header behind the top of the hero card.
  tail: { backgroundColor: colors.navy, marginHorizontal: -16, marginTop: -16, paddingHorizontal: 16, paddingTop: 2, paddingBottom: 40 },
  tailOverlap: { height: 84, marginBottom: -74 },
  gap: { gap: 12, marginTop: 12 },
});
