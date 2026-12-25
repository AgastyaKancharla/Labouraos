import type { ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import type { ReferralHome } from '@/api/types';
import { Banner, Button, Card, Icon, TabScreen, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { colors } from '@/theme';
import { TalkToLaboura } from '../shared/TalkToLaboura';
import { Tracker, kitStyles, type TrackStep } from '../bp/kit';
import { PartnerPausedCard } from './PartnerHome';

type StepKey = keyof ReferralHome['steps'];
const ORDER: StepKey[] = ['terms', 'selfie', 'idCheck', 'upi'];
const LABEL: Record<StepKey, MessageKey> = { terms: 'bp.pstart.terms', selfie: 'bp.pstart.selfie', idCheck: 'bp.pstart.id', upi: 'bp.pstart.upi' };
const SUB: Record<StepKey, MessageKey> = { terms: 'bp.pstart.termsSub', selfie: 'bp.pstart.selfieSub', idCheck: 'bp.pstart.idSub', upi: 'bp.pstart.upiSub' };
const BUTTON: Record<StepKey, MessageKey> = { terms: 'bp.pstart.termsButton', selfie: 'bp.pstart.selfieButton', idCheck: 'bp.pstart.idButton', upi: 'bp.pstart.upiButton' };

/**
 * Redesign (7 Dec 2026), referral partner "getting started": partner terms → selfie → ID check →
 * UPI or bank → send leads and earn. The button continues the next step in the app's own steps.
 * The reward is the server's (`money.rewardPaise`).
 */
export function PartnerStart({ profileId, home, onRefresh, refreshing, notice }: { profileId: string; home: ReferralHome; onRefresh: () => void; refreshing: boolean; notice?: ReactNode }) {
  const { t } = useI18n();
  const next = ORDER.find((k) => home.steps[k] !== 'done');
  const reward = rupees(home.money.rewardPaise);
  const steps: TrackStep[] = [
    ...ORDER.map((k): TrackStep => ({
      key: k,
      label: t(LABEL[k]),
      sub: home.steps[k] === 'in_progress' ? t('bp.pstart.checking') : t(SUB[k]),
      state: home.steps[k] === 'done' ? 'done' : k === next ? 'current' : 'todo',
    })),
    { key: 'earn', label: t('bp.pstart.earn'), sub: t('bp.pstart.earnSub'), state: 'todo' },
  ];
  return (
    <TabScreen tab="home" title={home.name} subtitle={home.code ?? undefined} onRefresh={onRefresh} refreshing={refreshing} testID="home">
      <View style={kitStyles.gap} testID="partner-start">
        {notice}
        <Text variant="h1">{t('bp.pstart.welcome', { name: home.name })}</Text>
        <Text variant="muted">{t('bp.pstart.intro', { amount: reward })}</Text>
        {home.paused ? <PartnerPausedCard reason={home.pausedReason} /> : null}
        <Card testID="partner-start-steps">
          <View style={kitStyles.gap}>
            <Tracker steps={steps} testID="partner-step" />
            {home.stuckReason ? <Banner tone="warn" message={home.stuckReason} testID="partner-start-stuck" /> : null}
            {next ? (
              <Button label={t(BUTTON[next])} onPress={() => router.push(routes.verify('referral_registration', profileId))} testID="partner-start-continue" />
            ) : null}
          </View>
        </Card>
        <Card testID="partner-start-earn">
          <View style={kitStyles.row}>
            <Icon name="rupee" size={22} color={colors.green} />
            <View style={kitStyles.flex}>
              <Text variant="bodyStrong">{t('bp.pstart.howTitle')}</Text>
              <Text variant="muted">{t('bp.pstart.howBody', { amount: reward })}</Text>
            </View>
          </View>
        </Card>
        <TalkToLaboura code={home.code ?? ''} />
      </View>
    </TabScreen>
  );
}
