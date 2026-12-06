import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ProfileHome } from '@/api/types';
import { Button, Card, IconTile, ListRow, Text } from '@/components';
import { useI18n } from '@/i18n';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { routes } from '@/navigation/routes';
import { journeyLook, journeyTitle } from '../Jobs/journeyText';

interface Row {
  key: string;
  title: string;
  subtitle: string;
  icon: Parameters<typeof IconTile>[0]['icon'];
  accent: Parameters<typeof IconTile>[0]['accent'];
}

/**
 * App v3 (6 Dec 2026): the latest three things that happened, with "See all"
 * opening the role's tab (My jobs, Hiring, My referrals).
 */
export function WhatsHappening({ profileId, home }: { profileId: string; home: ProfileHome }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const isJobSeeker = home.kind === 'job_seeker';
  const journey = useQuery({ queryKey: queryKeys.journey(profileId), queryFn: () => api.journey(profileId), enabled: isJobSeeker && home.guarantee.status !== 'not_started' });
  let rows: Row[] = [];
  let seeAll: string = routes.jobs;
  if (home.kind === 'job_seeker') {
    rows = (journey.data?.entries ?? []).slice(0, 3).map((e) => ({ key: e.id, title: journeyTitle(e, t), subtitle: formatDayIst(e.at), ...journeyLook(e) }));
  } else if (home.kind === 'business') {
    seeAll = routes.hiring;
    rows = [...home.interviews]
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
      .slice(0, 3)
      .map((i) => ({
        key: i.id,
        title: t('next.bizInterview', { name: i.candidate.firstName, day: formatDayIst(i.startsAt), time: formatTimeIst(i.startsAt) }),
        subtitle: i.result === 'selected' ? t('ivCard.sentSelected') : i.result === 'candidate_no_show' ? t('ivCard.sentNoShow') : i.result ? t('ivResult.notSelected') : i.trade,
        icon: 'calendar',
        accent: i.result === 'selected' ? 'good' : 'royal',
      }));
  } else {
    seeAll = routes.referrals;
    rows = home.referrals.slice(0, 3).map((p) => ({
      key: p.id,
      title: p.firstName,
      subtitle: [t(`refStage.${p.stage}`), p.referredOn ? formatDayIst(p.referredOn) : null].filter(Boolean).join(' · '),
      icon: 'user',
      accent: p.stage === 'joined' ? 'good' : 'cyan',
    }));
  }
  return (
    <Card title={t('home.happening')} accent="cyan" testID="home-happening">
      {rows.length === 0 ? (
        <Text variant="muted" testID="home-happening-empty">
          {t('home.happeningEmpty')}
        </Text>
      ) : (
        <View>
          {rows.map((r, i) => (
            <ListRow key={r.key} leading={<IconTile icon={r.icon} accent={r.accent} size={34} round />} title={r.title} subtitle={r.subtitle} last={i === rows.length - 1} testID={`home-happening-${r.key}`} />
          ))}
        </View>
      )}
      <View style={styles.top}>
        <Button label={t('home.seeAll')} variant="secondary" onPress={() => router.replace(seeAll)} testID="home-happening-all" />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ top: { paddingTop: 10 } });
