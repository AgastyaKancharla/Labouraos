import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Banner, Button, Card, ListRow, SendLinkButtons, StatusChip, Text, type SendChannel } from '@/components';
import { useEndpoints } from '@/api/ApiProvider';
import { useOfflineQueue } from '@/device/offline-queue';
import { formatDayIst } from '@/lib/format';
import { useI18n } from '@/i18n';
import { colors } from '@/theme';

const rupees = (paise: number) => Math.round(paise / 100).toLocaleString('en-IN');

/**
 * A business's first hire on Laboura Field's business page (owner, 1 Dec 2026): after the
 * agreement 1.3 the owner pays ₹499 (first person, no replacement) or chooses the percentage
 * fee with the guarantee; every later hire is the percentage fee. The agent picks the plan the
 * owner wants, sends the ₹499 link and shows its QR in the shop, and can add the guarantee while
 * the first worker is still in the job. Data: GET /businesses/:id/first-hire.
 */
export function FirstHireCard({ businessId, canAct, onOwnerLink = false }: { businessId: string; canAct: boolean; onOwnerLink?: boolean }) {
  const { t } = useI18n();
  const { redesign } = useEndpoints();
  const queue = useOfflineQueue();
  const queryClient = useQueryClient();
  const key = ['first-hire', businessId];
  const q = useQuery({ queryKey: key, queryFn: () => redesign.firstHire(businessId) });
  const [qr, setQr] = useState<string | null>(null);
  const refresh = () => void queryClient.invalidateQueries({ queryKey: key });
  const plan = useMutation({ mutationFn: (p: 'starter' | 'guarantee') => queue.live(() => redesign.chooseFirstHirePlan(businessId, p)), onSuccess: refresh });
  const upgrade = useMutation({
    mutationFn: (channel: SendChannel) => queue.live(() => redesign.addGuarantee(q.data?.firstPlacement?.code ?? '', channel)),
    onSuccess: refresh,
  });
  const s = q.data;
  if (!s || (!s.required && !s.paid)) return null;
  const fee = rupees(s.firstHireFeePaise);
  const percent = s.laterHireFeePercent;
  const fp = s.firstPlacement;
  // Owner, 18 Dec 2026: ₹499 is an option, never a silent default; older servers send no planChosen (treated as chosen).
  const planChosen = s.planChosen ?? true;
  const shownQr = planChosen ? qr ?? (s.payment?.status === 'pending' ? s.payment.qrSvg ?? null : null) : null;
  return (
    <Card
      title={t('fh.title')}
      icon="rupee"
      accent={s.paid ? 'green' : 'gold'}
      testID="fa08-first-hire"
    >
      <ListRow
        title={!planChosen ? t('fh.notChosen', { fee, percent }) : s.plan === 'guarantee' ? t('fh.planGuarantee', { percent }) : t('fh.planStarter', { fee })}
        subtitle={s.planLocked ? t('fh.fixed') : canAct && s.agreementSigned ? t('fh.choose', { fee, percent }) : undefined}
        trailing={<StatusChip tone={s.paid ? 'green' : 'amber'} label={s.paid ? (s.paidOutside ? t('fh.paidOutside') : t('fh.paid', { fee, date: s.paidAt ? formatDayIst(s.paidAt) : '' })) : t('fh.notPaid').split(' · ')[0]!} />}
        testID="fa08-first-hire-plan"
      />
      {!s.paid ? <Banner tone="info" plain message={s.agreementSigned ? t('fh.notPaid') : t('fh.signFirst')} testID="fa08-first-hire-unpaid" /> : null}
      {s.paid && !s.paidOutside && !fp && s.refund.after ? (
        <Text variant="small" color={colors.soft}>{t('fh.refund', { date: formatDayIst(s.refund.after), count: s.refund.turnDowns })}</Text>
      ) : null}

      {canAct && s.agreementSigned && !s.planLocked ? (
        <>
        <Text variant="small" color={colors.soft} testID="fa08-first-hire-starter-what">{t('fh.starterWhat', { fee })}</Text>
        <Text variant="small" color={colors.soft} testID="fa08-first-hire-guarantee-what">{t('fh.guaranteeWhat', { fee, percent })}</Text>
        <View style={styles.row}>
          <Button
            label={t('fh.planStarter', { fee })}
            variant={planChosen && s.plan === 'starter' ? 'primary' : 'secondary'}
            disabled={plan.isPending || (planChosen && s.plan === 'starter')}
            onPress={() => plan.mutate('starter')}
            style={styles.cell}
            testID="fa08-first-hire-starter"
          />
          <Button
            label={t('fh.planGuarantee', { percent })}
            variant={planChosen && s.plan === 'guarantee' ? 'primary' : 'secondary'}
            disabled={plan.isPending || (planChosen && s.plan === 'guarantee')}
            onPress={() => plan.mutate('guarantee')}
            style={styles.cell}
            testID="fa08-first-hire-guarantee"
          />
        </View>
        </>
      ) : null}

      {canAct && s.agreementSigned && !s.paid && onOwnerLink ? (
        <Text variant="small" color={colors.soft} testID="fa08-first-hire-on-link">{t('fh.onOwnerLink', { fee })}</Text>
      ) : null}
      {canAct && s.agreementSigned && !s.paid && !onOwnerLink ? (
        <SendLinkButtons
          label={shownQr ? t('fh.sent') : t('fh.send', { fee })}
          run={async (channel) => {
            const res = await queue.live(() => redesign.requestFirstHirePayment(businessId, channel));
            if (res.qrSvg) setQr(res.qrSvg);
            refresh();
            return res;
          }}
          testID="fa08-first-hire-send"
        />
      ) : null}
      {canAct && !planChosen && !s.paid && !onOwnerLink && (qr || s.payment?.status === 'pending') ? (
        <Text variant="small" color={colors.soft} testID="fa08-first-hire-pick-first">{t('fh.pickFirst')}</Text>
      ) : null}
      {canAct && shownQr && !s.paid && !onOwnerLink ? (
        <View style={styles.qr} testID="fa08-first-hire-qr">
          <Text variant="small" color={colors.soft}>{t('fh.scan')}</Text>
          <SvgXml xml={shownQr} width={200} height={200} />
        </View>
      ) : null}

      <Text variant="small" color={colors.soft}>{t('fh.later', { percent })}</Text>

      {fp ? (
        <ListRow
          title={t('fh.firstPerson', { code: fp.code })}
          subtitle={fp.plan === 'starter' ? fp.cannotUpgradeReason ?? t('fh.noReplacement') : t('fh.withGuarantee')}
          testID="fa08-first-hire-person"
          last
        />
      ) : null}
      {canAct && fp?.canUpgrade && typeof fp.upgradeDuePaise === 'number' ? (
        <>
          <SendLinkButtons
            label={upgrade.isSuccess ? t('fh.guaranteeSent') : t('fh.addGuarantee', { amount: rupees(fp.upgradeDuePaise) })}
            disabled={upgrade.isSuccess}
            run={(channel) => upgrade.mutateAsync(channel)}
            testID="fa08-first-hire-upgrade"
          />
          <Text variant="tiny" color={colors.soft}>{t('fh.addGuaranteeWhy', { percent, fee })}</Text>
        </>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  cell: { flexGrow: 1, flexBasis: 140 },
  qr: { alignItems: 'center', gap: 6, paddingVertical: 8 },
});
