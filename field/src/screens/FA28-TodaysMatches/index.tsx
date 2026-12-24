import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { Button, Card, EmptyState, HeroCard, Screen, StatusChip, Text } from '@/components';
import { useI18n } from '@/i18n';
import { sellingRoutes } from '@/navigation/routes';
import type { TodayMatchJob } from '@/api/endpoints/selling';
import { AppHeader } from '../_shared/AppHeader';
import { QueryView } from '../_selling';

/**
 * FA28 — Today's matches (owner, 20 Dec 2026): the agent's own businesses' ready jobs, each with the people who fit
 * it (first names only, paid or not paid, why they fit). This list is for the agent and records nothing; tapping a
 * job opens Show candidates (FA15b), where showing the owner, calling and booking happen as before.
 */
export default function TodaysMatchesScreen() {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const q = useQuery({ queryKey: queryKeys.todayMatches(), queryFn: () => selling.todayMatches(), refetchInterval: 60_000 });
  return (
    <View style={styles.flex}>
      <AppHeader title={t('tm.title')} />
      <Screen testID="screen-FA28">
        <HeroCard title={t('tm.title')} subtitle={t('tm.intro')} emoji="🤝" />
        <QueryView query={q}>
          {(d) => (d.rows.length === 0 ? <EmptyState title={t('tm.empty')} /> : <>{d.rows.map((job) => <JobCard key={job.id} job={job} />)}</>)}
        </QueryView>
      </Screen>
    </View>
  );
}

function JobCard({ job }: { job: TodayMatchJob }) {
  const { t } = useI18n();
  const title = `${job.roleTitle || job.trade}${job.openings > 1 ? ` × ${job.openings}` : ''} · ${job.business.name}`;
  return (
    <Card title={title} icon="briefcase" accent="green" testID={`tm-job-${job.code}`}>
      <Text variant="muted">📍 {job.area || t('tm.areaNotSet')} · {job.code}</Text>
      {job.people.map((p) => (
        <View key={p.id} style={styles.person} testID="tm-person">
          <View style={styles.personHead}>
            <Text style={styles.name}>{p.age !== null ? `${p.firstName}, ${p.age}` : p.firstName}</Text>
            <StatusChip label={p.paid ? t('tm.paid') : t('tm.notPaid')} tone={p.paid ? 'green' : 'amber'} />
          </View>
          <Text variant="muted">{[p.trade && p.yearsExperience !== null ? `${p.trade} ${p.yearsExperience} yrs` : p.trade, ...p.fit.why].filter(Boolean).join(' · ')}</Text>
          {/* Owner, 22 Dec 2026: what to ask before suggesting him (related work, or something short). */}
          {p.fit.ask?.map((question) => (
            <Text key={question} variant="muted">❓ {question}</Text>
          ))}
        </View>
      ))}
      {job.moreCount > 0 ? <Text variant="muted">{t('tm.more', { count: job.moreCount })}</Text> : null}
      <Button label={t('tm.showCandidates')} onPress={() => router.push(sellingRoutes.matches(job.business.id, job.id))} testID={`tm-show-${job.code}`} />
    </Card>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  person: { paddingVertical: 8, gap: 2 },
  personHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  name: { fontWeight: '600' },
});
