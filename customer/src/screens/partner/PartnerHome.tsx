import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { ReferralHome } from '@/api/types';
import { v3bQueryKeys, type ReferralStage, type ReferralTrack } from '@/api/v3b';
import { Button, Card, TabScreen, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { colors, fonts, radius } from '@/theme';
import { TalkToLaboura } from '../shared/TalkToLaboura';
import { LinkCard, NavyText, NavyTop, Overlap, PausedCard, SectionHead, kitStyles } from '../bp/kit';
import { shareOnWhatsApp } from './share';

/** Someone who signed up through the partner and has not paid yet: a reminder from the partner helps. */
export function needsNudge(r: ReferralTrack): boolean {
  return r.kind !== 'lead' && r.stage === 'registered' && (r.next === null || r.next === 'waiting_for_payment');
}

const FUNNEL: { stage: ReferralStage; label: MessageKey }[] = [
  { stage: 'lead_sent', label: 'bp.people.lead' },
  { stage: 'registered', label: 'bp.people.signedUp' },
  { stage: 'paid', label: 'bp.people.paid' },
  { stage: 'interview', label: 'bp.people.interview' },
  { stage: 'joined', label: 'bp.people.joined' },
];

/** RareStates: new referrals paused by Laboura; money already earned is still paid. */
export function PartnerPausedCard({ reason }: { reason: string | null }) {
  const { t } = useI18n();
  return (
    <PausedCard
      testID="partner-paused"
      title={t('bp.paused.partnerTitle')}
      body={[t('bp.paused.partnerBody'), reason].filter(Boolean).join(' ')}
      action={<Button label={t('bp.paused.talk')} variant="secondary" onPress={() => router.push(routes.help)} testID="partner-paused-talk" />}
    />
  );
}

function Tile({ label, value, testID }: { label: string; value: string; testID: string }) {
  return (
    <View style={styles.tile} testID={testID} accessible accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.tileLabel}>{label}</Text>
      <Text style={styles.tileValue}>{value}</Text>
    </View>
  );
}

/**
 * Redesign (7 Dec 2026), referral partner Home: what he earned (paid + on the way), the one thing to
 * do now (a reminder to someone who signed up and did not pay — WhatsApp opens and he picks the
 * person: the app never has their number), share link or send a lead, and his people by stage.
 * First names only. Every amount is the server's.
 */
export function PartnerHome({ profileId, home, onRefresh, refreshing, notice }: { profileId: string; home: ReferralHome; onRefresh: () => void; refreshing: boolean; notice?: ReactNode }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const referrals = useQuery({ queryKey: v3bQueryKeys.referrals(profileId), queryFn: () => api.referrals(profileId) });
  const m = home.money;
  const onTheWay = m.duePaise + m.approvedPaise;
  const people = referrals.data ?? [];
  const nudge = people.find(needsNudge);
  const count = (stage: ReferralStage) => people.filter((p) => p.stage === stage).length;

  return (
    <TabScreen tab="home" title={home.name} subtitle={home.code ?? undefined} flat onRefresh={() => { onRefresh(); void referrals.refetch(); }} refreshing={refreshing} testID="home">
      <View testID="partner-home">
        <NavyTop testID="partner-home-money">
          <NavyText variant="label">{t('bp.phome.hi', { name: home.name.split(' ')[0] ?? home.name })}</NavyText>
          <NavyText>{t('bp.phome.earned')}</NavyText>
          <NavyText variant="big" testID="partner-home-earned">{rupees(m.paidPaise + onTheWay)}</NavyText>
          <NavyText>{t('bp.phome.rule', { amount: rupees(m.rewardPaise) })}</NavyText>
          <View style={styles.tiles}>
            <Tile label={t('bp.money.paid')} value={rupees(m.paidPaise)} testID="partner-home-paid" />
            <Tile label={t('bp.money.onTheWay')} value={rupees(onTheWay)} testID="partner-home-on-the-way" />
            <Tile label={t('bp.phome.people')} value={String(referrals.data ? people.length : home.referrals.length)} testID="partner-home-people-count" />
          </View>
        </NavyTop>
        <Overlap>
          <View style={kitStyles.gap}>
            {notice}
            {home.paused ? <PartnerPausedCard reason={home.pausedReason} /> : null}
            {(m.failedPaise ?? 0) > 0 ? (
              <Card testID="partner-home-failed">
                <View style={kitStyles.gap}>
                  <Text variant="label" color={colors.crit}>
                    {t('bp.phome.failedTitle')}
                  </Text>
                  <Text variant="muted">{t('bp.phome.failedBody', { amount: rupees(m.failedPaise ?? 0) })}</Text>
                  <Button label={t('bp.phome.failedOpen')} variant="secondary" onPress={() => router.replace(routes.earnings)} testID="partner-home-failed-open" />
                </View>
              </Card>
            ) : null}
            {nudge && !home.paused ? (
              <Card testID="partner-home-nudge">
                <View style={kitStyles.gap}>
                  <Text variant="label" color={colors.crit}>
                    {t('bp.phome.doNow')}
                  </Text>
                  <Text variant="h2">{t('bp.phome.notPaid', { name: nudge.firstName })}</Text>
                  <Text variant="muted">{t('bp.phome.nudgeBody')}</Text>
                  <Button
                    label={t('bp.phome.remind', { name: nudge.firstName })}
                    variant="success"
                    onPress={() => void shareOnWhatsApp(t('bp.phome.reminderText', { name: nudge.firstName }))}
                    testID="partner-home-remind"
                  />
                </View>
              </Card>
            ) : null}
            {!home.paused ? <LinkCard title={t('bp.phome.shareTitle')} body={t('bp.phome.shareBody')} onPress={() => router.push(routes.referralLead)} testID="partner-home-share" /> : null}
            <Card testID="partner-home-people">
              <SectionHead title={t('bp.phome.yourPeople', { count: people.length })} action={t('bp.phome.seeAll')} onAction={() => router.replace(routes.referrals)} testID="partner-home-see-all" />
              {people.length === 0 && referrals.isSuccess ? <Text variant="muted">{t('bp.phome.noneYet')}</Text> : null}
              {people.length > 0 ? (
                <View style={styles.funnel}>
                  {FUNNEL.map((f) => (
                    <View key={f.stage} style={styles.step} testID={`partner-funnel-${f.stage}`} accessible accessibilityLabel={`${count(f.stage)} ${t(f.label)}`}>
                      <Text style={[styles.stepValue, f.stage === 'joined' && styles.joined]}>{count(f.stage)}</Text>
                      <Text variant="tiny" align="center">
                        {t(f.label)}
                      </Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </Card>
            <TalkToLaboura code={home.code ?? ''} />
          </View>
        </Overlap>
      </View>
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: 8, marginTop: 8 },
  tile: { flex: 1, backgroundColor: 'rgba(255,255,255,0.08)', borderRadius: radius.md, padding: 10, gap: 2 },
  tileLabel: { fontFamily: fonts.body500, fontSize: 12, color: colors.navSoft },
  tileValue: { fontFamily: fonts.display700, fontSize: 18, color: colors.white },
  funnel: { flexDirection: 'row', gap: 6, marginTop: 8 },
  step: { flex: 1, alignItems: 'center', backgroundColor: colors.neutral100, borderRadius: radius.md, paddingVertical: 10, paddingHorizontal: 2 },
  stepValue: { fontFamily: fonts.display700, fontSize: 20, color: colors.navy },
  joined: { color: colors.green },
});
