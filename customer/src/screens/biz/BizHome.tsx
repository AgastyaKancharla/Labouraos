import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome, BusinessInterview, FirstHireStatus } from '@/api/types';
import { v3bQueryKeys, type HiringAnswer, type StaffMember } from '@/api/v3b';
import { Button, Card, StatusChip, TabScreen, Text } from '@/components';
import { useI18n } from '@/i18n';
import { useNow } from '@/lib/useNow';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { colors, fonts, radius, shadow } from '@/theme';
import { TalkToLaboura } from '../shared/TalkToLaboura';
import { Avatar, NavyText, NavyTop, Overlap, SectionHead, kitStyles } from '../bp/kit';
import { BizCandidate, resultLabel } from './BizCandidate';
import { BizPausedCard } from './BizStart';
import { isTodayIst } from './dates';

/** The pipeline numbers: open vacancies › people shown › interviews › hired (selected, not cancelled). */
export function pipelineOf(hiring: HiringAnswer | undefined) {
  const list = hiring?.vacancies ?? [];
  const sum = (k: 'shown' | 'interviews' | 'selected') => list.reduce((a, v) => a + v.counts[k], 0);
  return { vacancies: list.filter((v) => v.status !== 'closed' && v.status !== 'filled').length, shown: sum('shown'), interviews: sum('interviews'), hired: sum('selected') };
}

/** A staff member's one line on the Home strip. */
export function staffLine(t: ReturnType<typeof useI18n>['t'], s: StaffMember, firstHire: FirstHireStatus | undefined): string {
  if (s.state === 'fee_due') return t('bp.staff.state.fee_due');
  if (s.state === 'joining_soon') return s.joiningOn ? t('bp.staff.joinsOn', { trade: s.trade, day: formatDayIst(`${s.joiningOn}T06:30:00Z`) }) : t('bp.staff.state.joining_soon');
  if (s.guarantee?.plan === 'starter') return firstHire ? t('bp.staff.starterLine', { trade: s.trade, amount: rupees(firstHire.firstHireFeePaise) }) : t('bp.staff.starterLineNoAmount', { trade: s.trade });
  if (s.guarantee?.day != null) return t('bp.staff.dayOf', { trade: s.trade, day: s.guarantee.day, of: s.guarantee.of });
  return s.trade;
}

function Stage({ value, label, highlight, testID }: { value: number; label: string; highlight?: boolean; testID: string }) {
  return (
    <View style={styles.stage} testID={testID} accessible accessibilityLabel={`${value} ${label}`}>
      <Text style={[styles.stageValue, highlight && styles.stageHired]}>{value}</Text>
      <Text style={styles.stageLabel}>{label}</Text>
    </View>
  );
}

function InterviewRow({ iv, onPress, now }: { iv: BusinessInterview; onPress: () => void; now: number }) {
  const { t } = useI18n();
  const c = iv.candidate;
  const facts = [c.trade, c.yearsExperience !== null ? t('bp.cand.yearsShort', { count: c.yearsExperience }) : null, c.languages.join(', ') || null].filter(Boolean).join(' · ');
  const right =
    iv.state === 'result_due' ? (
      <StatusChip label={t('bp.home.giveResult')} tone="amber" dot />
    ) : iv.state === 'result_sent' ? (
      <StatusChip label={resultLabel(t, iv)} tone={iv.result === 'selected' ? 'green' : 'neutral'} />
    ) : (
      <Text variant="bodyStrong">{formatTimeIst(iv.startsAt)}</Text>
    );
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${c.firstName}${c.age ? `, ${c.age}` : ''}. ${facts}`} style={styles.ivRow} testID={`biz-home-iv-${iv.id}`}>
      <Avatar name={c.firstName} photoUrl={c.photoUrl} size={40} />
      <View style={kitStyles.flex}>
        <Text variant="bodyStrong">{c.age ? t('bp.cand.nameAge', { name: c.firstName, age: c.age }) : c.firstName}</Text>
        {facts ? <Text variant="muted">{facts}</Text> : null}
        {!isTodayIst(iv.startsAt, now) ? <Text variant="tiny">{formatDayIst(iv.startsAt)}</Text> : null}
      </View>
      {right}
    </Pressable>
  );
}

/**
 * Redesign (7 Dec 2026), business Home once hiring has started: the pipeline (open vacancies ›
 * shown › interviews › hired), the one action that is due ("Did you hire Ravi?" with the result by
 * 8 PM), today's interviews (a tap opens the candidate sheet), the staff strip and Talk to Laboura.
 * Candidates by first name, age, trade, years and languages only.
 */
export function BizHome({ profileId, home, onRefresh, refreshing, notice }: { profileId: string; home: BusinessHome; onRefresh: () => void; refreshing: boolean; notice?: ReactNode }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const hiring = useQuery({ queryKey: v3bQueryKeys.hiring(profileId), queryFn: () => api.hiring(profileId) });
  const staff = useQuery({ queryKey: v3bQueryKeys.staff(profileId), queryFn: () => api.staff(profileId) });
  const firstHire = useQuery({ queryKey: queryKeys.firstHire(profileId), queryFn: () => api.firstHire(profileId), retry: false, staleTime: 60_000 });
  const [open, setOpen] = useState<BusinessInterview | null>(null);
  const now = useNow();
  const p = pipelineOf(hiring.data);
  const verified = home.tracker.approval === 'approved';
  const due = home.interviews.filter((iv) => iv.state === 'result_due');
  const first = due[0];
  const today = home.interviews.filter((iv) => isTodayIst(iv.startsAt, now) || iv.state === 'result_due');
  const people = staff.data ?? [];
  const refresh = () => {
    onRefresh();
    void hiring.refetch();
    void staff.refetch();
  };

  return (
    <TabScreen
      tab="home"
      title={home.name}
      subtitle={[verified ? t('bp.home.verified') : null, home.code].filter(Boolean).join(' · ')}
      flat
      onRefresh={refresh}
      refreshing={refreshing}
      testID="home"
    >
      <View testID="biz-home">
        <NavyTop testID="biz-home-pipeline">
          <NavyText variant="label">{t('bp.home.pipelineTitle')}</NavyText>
          <View style={styles.pipeline}>
            <Stage value={p.vacancies} label={t('bp.home.vacancies')} testID="biz-pl-vacancies" />
            <Text style={styles.chev}>›</Text>
            <Stage value={p.shown} label={t('bp.home.shown')} testID="biz-pl-shown" />
            <Text style={styles.chev}>›</Text>
            <Stage value={p.interviews} label={t('bp.home.interviews')} testID="biz-pl-interviews" />
            <Text style={styles.chev}>›</Text>
            <Stage value={p.hired} label={t('bp.home.hired')} highlight testID="biz-pl-hired" />
          </View>
        </NavyTop>
        <Overlap>
          <View style={kitStyles.gap}>
            {notice}
            {home.suspension ? <BizPausedCard suspension={home.suspension} /> : null}
            {first ? (
              <Card testID="biz-home-action">
                <View style={kitStyles.gap}>
                  <StatusChip label={isTodayIst(first.startsAt, now) ? t('bp.home.resultBy') : t('bp.home.resultDue')} tone="amber" dot />
                  <View style={kitStyles.row}>
                    <Avatar name={first.candidate.firstName} photoUrl={first.candidate.photoUrl} size={44} tone="gold" />
                    <View style={kitStyles.flex}>
                      <Text variant="h2">{t('bp.home.didYouHire', { name: first.candidate.firstName })}</Text>
                      <Text variant="muted">{t('bp.home.interviewWas', { trade: first.trade, time: formatTimeIst(first.startsAt) })}</Text>
                    </View>
                  </View>
                  <View style={styles.pair}>
                    <Button label={t('bp.result.selected')} variant="success" style={kitStyles.flex} onPress={() => router.push(routes.interviewResultPick(profileId, first.id, 'selected'))} testID="biz-home-selected" />
                    <Button label={t('bp.result.notSelected')} variant="secondary" style={kitStyles.flex} onPress={() => router.push(routes.interviewResultPick(profileId, first.id, 'not_selected'))} testID="biz-home-not-selected" />
                  </View>
                </View>
              </Card>
            ) : null}

            <SectionHead title={t('bp.home.today')} action={t('bp.home.all')} onAction={() => router.replace(routes.hiring)} testID="biz-home-today-all" />
            <Card testID="biz-home-today">
              {today.length === 0 ? <Text variant="muted">{t('bp.home.noInterviewsToday')}</Text> : null}
              {today.map((iv) => (
                <InterviewRow key={iv.id} iv={iv} now={now} onPress={() => setOpen(iv)} />
              ))}
            </Card>

            <SectionHead title={t('bp.home.staffTitle')} action={people.length ? t('bp.home.all') : undefined} onAction={() => router.replace(routes.staff)} testID="biz-home-staff-all" />
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.strip} testID="biz-home-staff">
              {people.slice(0, 6).map((s) => (
                <Pressable key={s.placementId} onPress={() => router.replace(routes.staff)} accessibilityRole="button" style={styles.staffCard} testID={`biz-home-staff-${s.placementId}`}>
                  <Avatar name={s.firstName} size={36} tone={s.guarantee?.plan === 'guarantee' ? 'green' : 'blue'} />
                  <Text variant="bodyStrong">{s.firstName}</Text>
                  <Text variant="tiny">{staffLine(t, s, firstHire.data)}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => router.push(routes.addVacancy)} accessibilityRole="button" accessibilityLabel={t('bp.home.hireMore')} style={[styles.staffCard, styles.more]} testID="biz-home-hire-more">
                <Text style={styles.plus}>+</Text>
                <Text variant="bodyStrong" color={colors.blue}>
                  {t('bp.home.hireMore')}
                </Text>
              </Pressable>
            </ScrollView>

            <TalkToLaboura code={home.code ?? ''} />
          </View>
        </Overlap>
      </View>
      <BizCandidate visible={open !== null} onClose={() => setOpen(null)} profileId={profileId} interview={open} candidate={null} />
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  pipeline: { flexDirection: 'row', alignItems: 'center', backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.lg, paddingVertical: 12, paddingHorizontal: 6, marginTop: 4 },
  stage: { flex: 1, alignItems: 'center' },
  stageValue: { fontFamily: fonts.display700, fontSize: 22, color: colors.white },
  stageHired: { color: colors.green100 },
  stageLabel: { fontFamily: fonts.body500, fontSize: 11.5, color: colors.navSoft },
  chev: { color: colors.navAccent, fontSize: 16 },
  pair: { flexDirection: 'row', gap: 10 },
  ivRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  strip: { gap: 10, paddingVertical: 4, paddingRight: 8 },
  staffCard: { width: 150, minHeight: 112, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 4, ...shadow.card },
  more: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.border, boxShadow: undefined },
  plus: { fontFamily: fonts.display700, fontSize: 26, color: colors.blue },
});
