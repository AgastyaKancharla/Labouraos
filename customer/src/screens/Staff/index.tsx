import { View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { FirstHireStatus } from '@/api/types';
import { v3bQueryKeys, type StaffMember } from '@/api/v3b';
import { useAuth } from '@/auth/AuthProvider';
import { Button, Card, EmptyState, ErrorState, LoadingState, ProgressBar, StatusChip, Text } from '@/components';
import { formatDateKey } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { colors, type Tone } from '@/theme';
import { TabScreen } from '@/components/TabScreen';
import { Avatar, Tracker, kitStyles } from '../bp/kit';
import { claimSteps } from '../biz/claim';

const STATE_TONE: Record<string, Tone> = { fee_due: 'amber', joining_soon: 'cyan', working: 'green', left: 'tomato', replaced: 'neutral', completed: 'blue', other: 'neutral' };
const KNOWN = ['fee_due', 'joining_soon', 'working', 'left', 'replaced', 'completed'];

function StaffCard({ s, firstHire }: { s: StaffMember; firstHire: FirstHireStatus | undefined }) {
  const { t } = useI18n();
  const state = KNOWN.includes(s.state) ? s.state : 'other';
  const g = s.guarantee;
  const starter = g?.plan === 'starter';
  const fh = firstHire;
  const upgrade = starter && fh?.firstPlacement && fh.firstPlacement.code === s.placementCode ? fh.firstPlacement : null;
  const sub = [
    s.trade,
    s.joinedOn ? t('staffTab.joined', { day: formatDateKey(s.joinedOn) }) : s.joiningOn ? t('bp.staff.joining', { day: formatDateKey(s.joiningOn) }) : null,
    s.salaryPaise ? rupees(s.salaryPaise) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Card testID={`staff-row-${s.placementId}`}>
      <View style={kitStyles.gap}>
        <View style={kitStyles.row}>
          <Avatar name={s.firstName} size={42} tone={state === 'fee_due' ? 'gold' : g?.plan === 'guarantee' ? 'green' : 'blue'} />
          <View style={kitStyles.flex}>
            <Text variant="bodyStrong">{s.firstName}</Text>
            <Text variant="muted">{sub}</Text>
          </View>
          <StatusChip label={starter && state === 'working' && fh ? t('bp.staff.starterChip', { amount: rupees(fh.firstHireFeePaise) }) : t(`bp.staff.state.${state}` as MessageKey)} tone={STATE_TONE[state] ?? 'neutral'} testID={`staff-state-${s.placementId}`} />
        </View>

        {state === 'fee_due' ? (
          <>
            <Text variant="muted">{t('bp.staff.feeDueBody')}</Text>
            <Button label={t('bp.staff.payFee')} onPress={() => router.push(routes.bizSelected(s.placementId))} testID={`staff-pay-${s.placementId}`} />
          </>
        ) : null}

        {g && g.plan === 'guarantee' && !s.guaranteeEnded ? (
          <View style={kitStyles.gap6} testID={`staff-guarantee-${s.placementId}`}>
            <View style={kitStyles.between}>
              <Text variant="small">{t('bp.staff.guarantee')}</Text>
              {g.day !== null ? <Text variant="small">{t('staffTab.guaranteeDay', { day: Math.max(0, Math.min(g.day, g.of)), of: g.of })}</Text> : null}
            </View>
            <ProgressBar value={g.of > 0 && g.day !== null ? Math.max(0, Math.min(g.day, g.of)) / g.of : 0} color={colors.green} />
            <Text variant="muted">
              {[g.replacementsLeft !== null ? t('staffTab.replacementsLeft', { count: g.replacementsLeft }) : null, g.endsOn ? t('staffTab.guaranteeEnds', { day: formatDateKey(g.endsOn) }) : null].filter(Boolean).join(' · ')}
            </Text>
          </View>
        ) : null}
        {s.guaranteeEnded ? <Text variant="muted" testID={`staff-guarantee-over-${s.placementId}`}>{t('staffTab.guaranteeOver')}</Text> : null}

        {starter && state !== 'left' && state !== 'replaced' ? (
          <View style={kitStyles.gap6} testID={`staff-starter-${s.placementId}`}>
            <Text variant="muted">{fh ? t('bp.staff.starterBody', { amount: rupees(fh.firstHireFeePaise) }) : t('staffTab.starter')}</Text>
            {upgrade?.canUpgrade && fh ? (
              <>
                <Text variant="muted">{t('bp.staff.addGuaranteeBody', { days: fh.guarantee.windowDays })}</Text>
                {upgrade.upgradeDuePaise !== null ? (
                  <Text variant="bodyStrong" testID={`staff-upgrade-due-${s.placementId}`}>
                    {t('bp.staff.upgradeDue', { percent: fh.laterHireFeePercent, amount: rupees(fh.firstHireFeePaise), due: rupees(upgrade.upgradeDuePaise) })}
                  </Text>
                ) : null}
                <Button label={t('bp.staff.addGuarantee')} onPress={() => router.push(routes.firstHire)} testID={`staff-add-guarantee-${s.placementId}`} />
              </>
            ) : null}
          </View>
        ) : null}

        {s.claim ? (
          <View style={kitStyles.divider} testID={`staff-claim-${s.placementId}`}>
            <Tracker steps={claimSteps(t, s.claim, s.firstName)} testID={`staff-claim-step-${s.placementId}`} />
          </View>
        ) : null}

        {s.canReportLeft && !s.claim ? (
          <Button label={t('staffTab.workerLeft')} variant="secondary" onPress={() => router.push(routes.workers)} testID={`staff-left-${s.placementId}`} />
        ) : null}
      </View>
    </Card>
  );
}

/**
 * Redesign (7 Dec 2026), business tab "My staff": everyone hired through Laboura by first name —
 * fee due (pay within 24 hours), joining soon, working with the 60-day guarantee bar and the free
 * replacements left, left / replaced / completed. A ₹499 first hire shows "Add guarantee" only when
 * the server offers it (first-hire status `canUpgrade` for that placement) with its amount.
 * "A worker left" opens the report while the server allows it; a claim shows its tracker.
 */
export default function Staff() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'business' ? activeProfile.id : null;
  const staff = useQuery({ queryKey: v3bQueryKeys.staff(profileId ?? ''), queryFn: () => api.staff(profileId!), enabled: Boolean(profileId) });
  const firstHire = useQuery({ queryKey: queryKeys.firstHire(profileId ?? ''), queryFn: () => api.firstHire(profileId!), enabled: Boolean(profileId), retry: false });
  const list = staff.data ?? [];
  const underGuarantee = list.filter((s) => s.guarantee?.plan === 'guarantee' && !s.guaranteeEnded).length;

  return (
    <TabScreen tab="staff" title={t('staffTab.title')} onRefresh={() => void staff.refetch()} refreshing={staff.isRefetching} testID="staff">
      {!profileId ? <EmptyState message={t('v3b.businessOnly')} /> : null}
      {profileId && staff.isLoading ? <LoadingState /> : null}
      {profileId && staff.isError ? <ErrorState error={staff.error} onRetry={() => void staff.refetch()} /> : null}
      {staff.data ? (
        <View style={kitStyles.gap} testID="staff-list">
          <Text variant="muted" testID="staff-summary">
            {t('bp.staff.summary', { count: list.length, guarantee: underGuarantee })}
          </Text>
          {list.length === 0 ? (
            <Card>
              <EmptyState compact emoji="🧑‍🍳" message={t('staffTab.none')} />
              <Button label={t('bp.home.hireMore')} variant="secondary" onPress={() => router.push(routes.addVacancy)} testID="staff-hire" />
            </Card>
          ) : null}
          {list.map((s) => (
            <StaffCard key={s.placementId} s={s} firstHire={firstHire.data} />
          ))}
          <Button label={t('teamTab.title')} variant="secondary" onPress={() => router.push(routes.team)} testID="staff-team-open" />
        </View>
      ) : null}
    </TabScreen>
  );
}
