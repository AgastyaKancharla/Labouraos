import type { ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { BusinessHome, FirstHireStatus } from '@/api/types';
import { v3bQueryKeys } from '@/api/v3b';
import { Button, Card, Icon, TabScreen, Text } from '@/components';
import { useI18n } from '@/i18n';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { colors } from '@/theme';
import { TalkToLaboura } from '../shared/TalkToLaboura';
import { PausedCard, Tracker, kitStyles, type TrackStep } from '../bp/kit';

/** Not ready to hire yet: a vacancy (not a draft, not waiting for its code) has never gone live and no one was placed. */
export function businessStillStarting(home: BusinessHome, firstHire: FirstHireStatus | undefined): boolean {
  if (home.counts.placements > 0 || home.interviews.length > 0) return false;
  const signed = home.tracker.agreement === 'signed';
  const approved = home.tracker.approval === 'approved';
  const firstHireDone = !firstHire || !firstHire.required || firstHire.paid;
  const live = home.vacancies.some((v) => v.status !== 'draft' && v.status !== 'awaiting_otp');
  return !(signed && approved && firstHireDone && live);
}

/** RareStates: a business paused by Laboura (D6). Staff, guarantees and payments carry on. */
export function BizPausedCard({ suspension }: { suspension: NonNullable<BusinessHome['suspension']> }) {
  const { t } = useI18n();
  return (
    <PausedCard
      testID="biz-paused"
      title={suspension.permanent || !suspension.until ? t('bp.paused.bizTitleForever') : t('bp.paused.bizTitle', { day: formatDayIst(suspension.until) })}
      body={t('bp.paused.bizBody')}
      action={<Button label={t('bp.paused.talk')} variant="secondary" onPress={() => router.push(routes.help)} testID="biz-paused-talk" />}
    />
  );
}

/**
 * Redesign (7 Dec 2026), business "getting started": sign the agreement → pay the first hire (when
 * the agreement asks for it) → we check the business → add a vacancy → confirm it by code → meet
 * candidates, with the one button for the next step. "Your ₹499 is protected" and the guarantee
 * choice use the numbers the server sends (first-hire status), never the app's own.
 */
export function BizStart({ profileId, home, onRefresh, refreshing, notice }: { profileId: string; home: BusinessHome; onRefresh: () => void; refreshing: boolean; notice?: ReactNode }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const fh = useQuery({ queryKey: queryKeys.firstHire(profileId), queryFn: () => api.firstHire(profileId), retry: false, staleTime: 60_000 });
  const agreement = useQuery({ queryKey: v3bQueryKeys.agreement(profileId), queryFn: () => api.agreement(profileId), enabled: home.tracker.agreement === 'signed', retry: false, staleTime: 10 * 60_000 });
  const f = fh.data;
  const fee = f ? rupees(f.firstHireFeePaise) : null;
  const signed = home.tracker.agreement === 'signed';
  // Owner, 20 Dec 2026: on "15% at selection" (set by the agent) nothing is paid now, so there is no pay step.
  const needsFirstHire = Boolean((f?.required || (f && !f.agreementSigned)) && f?.plan !== 'full_at_selection');
  const paid = Boolean(f?.paid);
  const approved = home.tracker.approval === 'approved';
  const draft = home.vacancies.find((v) => v.status === 'draft');
  const added = home.vacancies.length > 0;
  const confirmed = home.vacancies.some((v) => v.status !== 'draft' && v.status !== 'awaiting_otp');
  const meeting = home.interviews.length > 0;

  const tr = home.tracker;
  const checkSub =
    tr.approval === 'paused'
      ? t('bizHome.paused')
      : tr.visit === 'booked' && tr.visitAt
        ? tr.visitAgentFirstName
          ? t('bizHome.visitBookedWith', { name: tr.visitAgentFirstName, day: formatDayIst(tr.visitAt), time: formatTimeIst(tr.visitAt) })
          : t('bizHome.visitBooked', { day: formatDayIst(tr.visitAt), time: formatTimeIst(tr.visitAt) })
        : tr.visit === 'requested'
          ? t('bizHome.visitRequested')
          : t('bp.start.checkSub');
  const raw: (Omit<TrackStep, 'state'> & { done: boolean })[] = [
    { key: 'agreement', label: t('bp.start.sign'), sub: signed ? (agreement.data?.signedAt ? t('bp.start.signedOn', { day: formatDayIst(agreement.data.signedAt) }) : t('bp.start.signed')) : t('bp.start.signSub'), done: signed },
    ...(needsFirstHire && fee
      ? [{ key: 'firstHire', label: t('bp.start.pay', { amount: fee }), sub: paid ? (f?.paidAt ? t('bp.start.paidOn', { day: formatDayIst(f.paidAt) }) : t('bp.start.paid')) : t('bp.start.paySub'), done: paid }]
      : []),
    { key: 'check', label: t('bp.start.check'), sub: checkSub, done: approved },
    { key: 'vacancy', label: t('bp.start.add'), sub: t('bp.start.addSub'), done: added },
    { key: 'confirm', label: t('bp.start.confirm'), sub: t('bp.start.confirmSub'), done: confirmed },
    { key: 'meet', label: t('bp.start.meet'), sub: t('bp.start.meetSub'), done: meeting },
  ];
  const currentKey = raw.find((s) => !s.done)?.key;
  const steps: TrackStep[] = raw.map((s) => ({ key: s.key, label: s.label, sub: s.sub, state: s.done ? 'done' : s.key === currentKey ? 'current' : 'todo' }));

  let action: { label: string; go: () => void } | null = null;
  if (!signed) action = { label: t('bp.start.signButton'), go: () => router.push(routes.verify('business_agreement', profileId)) };
  else if (needsFirstHire && !paid && fee) action = { label: t('bp.start.payButton', { amount: fee }), go: () => router.push(routes.firstHire) };
  else if (!added) action = { label: t('bp.start.addButton'), go: () => router.push(routes.addVacancy) };
  else if (draft) action = { label: t('bp.start.confirmButton'), go: () => router.push(routes.confirmVacancy(draft.id)) };

  return (
    <TabScreen tab="home" title={home.name} subtitle={home.code ?? undefined} onRefresh={() => { onRefresh(); void fh.refetch(); }} refreshing={refreshing} testID="home">
      <View style={kitStyles.gap} testID="biz-start">
        {notice}
        <Text variant="h1">{t('bp.start.welcome', { name: home.name })}</Text>
        <Text variant="muted">{t('bp.start.intro')}</Text>
        {home.suspension ? <BizPausedCard suspension={home.suspension} /> : null}
        <Card testID="biz-start-steps">
          <View style={kitStyles.gap}>
            <Tracker steps={steps} testID="biz-start-step" />
            {home.vacancies.some((v) => v.status === 'awaiting_otp') ? <Text variant="muted" testID="biz-start-confirm-sms">{t('bizHome.confirmBySms')}</Text> : null}
            {action ? <Button label={action.label} onPress={action.go} testID="biz-start-action" /> : null}
          </View>
        </Card>

        {needsFirstHire && f && f.plan === 'starter' && fee ? (
          <Card testID="biz-start-protected">
            <View style={kitStyles.row}>
              <Icon name="shield" size={22} color={colors.green} />
              <View style={kitStyles.flex}>
                <Text variant="bodyStrong">{t('bp.start.protectedTitle', { amount: fee })}</Text>
                <Text variant="muted">{t('bp.start.protectedBody', { days: f.refund.days, count: f.refund.turnDowns })}</Text>
              </View>
            </View>
          </Card>
        ) : null}

        {needsFirstHire && f && !f.planLocked && f.plan === 'starter' ? (
          <Card testID="biz-start-guarantee">
            <View style={kitStyles.gap6}>
              <Text variant="bodyStrong">{t('bp.start.guaranteeTitle')}</Text>
              <Text variant="muted">
                {t('bp.start.guaranteeBody', { percent: f.laterHireFeePercent, days: f.guarantee.windowDays, count: f.guarantee.freeReplacements })}
              </Text>
              <Button label={t('bp.start.compare')} variant="secondary" onPress={() => router.push(routes.firstHire)} testID="biz-start-compare" />
            </View>
          </Card>
        ) : null}

        <TalkToLaboura code={home.code ?? ''} />
      </View>
    </TabScreen>
  );
}
