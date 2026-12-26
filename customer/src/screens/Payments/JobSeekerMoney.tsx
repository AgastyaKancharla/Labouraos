import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { JobSeekerHome, PaymentsView } from '@/api/types';
import { Icon, Text } from '@/components';
import { formatDateKey } from '@/components/form';
import { useI18n, type MessageKey } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { useNow } from '@/lib/useNow';
import { routes } from '@/navigation/routes';
import { colors, fonts, radius } from '@/theme';
import { PayoutChangeCancel } from '../shared/PayoutChangeCancel';

const KIND_LABEL: Record<string, MessageKey> = {
  job_seeker_fee: 'pay.kind.job_seeker_fee',
  first_hire: 'pay.kind.first_hire',
  placement_fee: 'pay.kind.placement_fee',
  guarantee_upgrade: 'pay.kind.guarantee_upgrade',
  replacement_upgrade: 'pay.kind.replacement_upgrade',
};
const REFUND_DOT: Record<string, string> = { due: colors.amber, approved: colors.cyan, paid: colors.green, none: colors.faint };

/** The navy "₹499 paid" top of a job seeker's Payments tab (7 Dec 2026 redesign, JsPayments). */
export function PaidHero({ data, js }: { data: PaymentsView; js: JobSeekerHome | undefined }) {
  const { t } = useI18n();
  const fee = data.paid.find((p) => p.kind === 'job_seeker_fee');
  const running = js?.guarantee.status === 'running' && js.guarantee.endsOn;
  // 21 Dec 2026: after a hit that ended the refund, never "or full refund".
  const refundEnded = js?.guarantee.refundApplies === false;
  return (
    <View style={styles.hero} testID="payments-hero">
      <View style={styles.heroTile} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Icon name="shield" size={28} color={colors.cyanRaw} />
      </View>
      <View style={styles.flex}>
        <Text style={styles.heroAmount}>{fee ? t('jsPay.paid', { amount: rupees(fee.amountPaise) }) : t('jsPay.notPaid')}</Text>
        {fee && running ? (
          <Text style={styles.heroSub} testID={refundEnded ? 'payments-hero-refund-ended' : undefined}>
            {refundEnded
              ? t('jsfix.refundEnded', { date: formatDateKey(js.guarantee.endsOn as string), amount: rupees(fee.amountPaise) })
              : t('jsPay.offerBy', { date: formatDateKey(js.guarantee.endsOn as string) })}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** History rows (each opens its Receipt), the refund status and where a refund goes. */
export function JobSeekerMoney({ data, js, profileId, onChanged }: { data: PaymentsView; js: JobSeekerHome | undefined; profileId: string; onChanged: () => void }) {
  const { t } = useI18n();
  const amount = rupees(js?.payment.amountPaise || data.paid.find((p) => p.kind === 'job_seeker_fee')?.amountPaise || 0);
  const g = js?.guarantee;
  const now = useNow();
  const activeFrom = data.payoutDetails?.activeFrom;
  const waiting = Boolean(activeFrom) && new Date(activeFrom as string).getTime() > now;
  return (
    <View style={styles.gap}>
      <Text variant="h2" style={styles.head}>{t('jsPay.history')}</Text>
      <View style={styles.card} testID="payments-paid">
        {data.paid.length === 0 ? (
          <Text variant="muted" style={styles.pad} testID="payments-paid-none">{t('pay.paidNone')}</Text>
        ) : (
          data.paid.map((p, i) => (
            <Pressable
              key={p.id}
              accessibilityRole="button"
              accessibilityLabel={`${KIND_LABEL[p.kind] ? t(KIND_LABEL[p.kind]) : p.kind}, ${rupees(p.amountPaise)}, ${t('jsPay.receiptLink')}`}
              onPress={() => router.push(routes.receipt(p.id))}
              style={[styles.historyRow, i < data.paid.length - 1 && styles.line]}
              testID={`payments-paid-${p.id}`}
            >
              <View style={styles.tick}>
                <Icon name="check" size={22} color={colors.green} />
              </View>
              <View style={styles.flex}>
                <Text variant="bodyStrong">{KIND_LABEL[p.kind] ? t(KIND_LABEL[p.kind]) : p.kind}</Text>
                <Text variant="muted">{[formatDayIst(p.paidAt), p.method ? p.method.toUpperCase() : null, p.referenceLast4 ? t('pay.ref', { last4: p.referenceLast4 }) : null].filter(Boolean).join(' · ')}</Text>
              </View>
              <View style={styles.right}>
                <Text variant="bodyStrong">{rupees(p.amountPaise)}</Text>
                <Text style={styles.link} testID={`payments-receipt-${p.id}`}>{t('jsPay.receiptLink')}</Text>
              </View>
            </Pressable>
          ))
        )}
      </View>

      <Text variant="h2" style={styles.head}>{t('jsPay.refund')}</Text>
      <View style={[styles.card, styles.pad, styles.gap]} testID="payments-refunds">
        {data.refunds.length > 0 ? (
          data.refunds.map((r) => (
            <View key={r.id} style={styles.gapSmall} testID={`payments-refund-${r.id}`}>
              <View style={styles.statusRow}>
                <View style={[styles.dot, { backgroundColor: REFUND_DOT[r.status] ?? colors.faint }]} />
                <Text variant="bodyStrong">{`${rupees(r.amountPaise)} · ${r.status === 'paid' ? t('jsPay.refundPaid') : r.status === 'approved' ? t('jsPay.refundApproved') : t('jsPay.refundDue')}`}</Text>
              </View>
              <Text style={styles.body}>
                {r.status === 'paid' && r.paidAt
                  ? [t('pay.refundPaidOn', { day: formatDayIst(r.paidAt) }), r.referenceLast4 ? t('pay.ref', { last4: r.referenceLast4 }) : null].filter(Boolean).join(' · ')
                  : r.dueBy
                    ? t('pay.refundBy', { day: formatDayIst(r.dueBy) })
                    : t('pay.refundChecking')}
              </Text>
            </View>
          ))
        ) : js?.refund && js.refund.status === 'not_eligible' ? (
          <Text style={styles.body} testID="payments-refund-none">{t('jsh.refundNotOwed')}</Text>
        ) : js?.refund ? (
          <View style={styles.gapSmall} testID="payments-refund-home">
            <View style={styles.statusRow}>
              <View style={[styles.dot, { backgroundColor: js.refund.status === 'paid' ? colors.green : colors.amber }]} />
              <Text variant="bodyStrong">{js.refund.status === 'paid' ? t('jsPay.refundPaid') : js.refund.status === 'with_finance' ? t('jsPay.refundApproved') : t('jsPay.refundDue')}</Text>
            </View>
            <Text style={styles.body}>
              {js.refund.status === 'paid' && js.refund.upiRef ? t('jsh.refundStepPaidRef', { ref: js.refund.upiRef }) : js.refund.dueOn ? t('jsh.refundStepDueOn', { date: formatDateKey(js.refund.dueOn) }) : t('jsh.refundBody')}
            </Text>
          </View>
        ) : (
          <View style={styles.gapSmall} testID="payments-refund-notdue">
            <View style={styles.statusRow}>
              <View style={[styles.dot, { backgroundColor: REFUND_DOT.none }]} />
              <Text variant="bodyStrong">{t('jsPay.refundNotDue')}</Text>
            </View>
            {g?.status === 'running' && g.endsOn && g.refundApplies !== false ? <Text style={styles.body}>{t('jsPay.refundRule', { date: formatDateKey(g.endsOn), amount })}</Text> : null}
          </View>
        )}
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${t('jsPay.refundAccount')}: ${data.payoutDetails ? data.payoutDetails.masked : t('jsPay.refundAccountNone')}`}
        onPress={() => router.push(routes.payout)}
        style={[styles.card, styles.accountRow]}
        testID="payments-payout"
      >
        <View style={[styles.tick, { backgroundColor: colors.blue100 }]}>
          <Icon name="refund" size={22} color={colors.blue} />
        </View>
        <View style={styles.flex}>
          <Text variant="muted">{t('jsPay.refundAccount')}</Text>
          <Text variant="bodyStrong" testID="payments-payout-saved">
            {data.payoutDetails ? `${data.payoutDetails.type === 'upi' ? 'UPI' : t('pay.bank')} · ${data.payoutDetails.masked}` : t('jsPay.refundAccountNone')}
          </Text>
          {waiting ? <Text variant="small" style={styles.body} testID="payments-payout-waiting">{t('jsPay.usableFrom', { date: formatDayIst(data.payoutDetails!.activeFrom as string) })}</Text> : null}
        </View>
        <Text style={styles.link} testID="payments-payout-change">{data.payoutDetails ? t('jsPay.change') : t('jsPay.add')}</Text>
      </Pressable>
      {/* 21 Dec 2026: a change still in its 48-hour wait can be cancelled (PIN or code). */}
      <PayoutChangeCancel profileId={profileId} cancellable={Boolean(data.payoutDetails?.changeCancellable)} onCancelled={onChanged} testID="payments-cancel-change" />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 10 },
  gapSmall: { gap: 6 },
  hero: { backgroundColor: colors.navy, borderRadius: radius.card, padding: 18, flexDirection: 'row', alignItems: 'center', gap: 14 },
  heroTile: { width: 52, height: 52, borderRadius: 16, backgroundColor: '#0E3D8C', alignItems: 'center', justifyContent: 'center' },
  heroAmount: { fontFamily: fonts.display800, fontSize: 26, color: colors.white },
  heroSub: { color: colors.navSoft, fontSize: 14 },
  head: { marginTop: 6, marginHorizontal: 4 },
  card: { backgroundColor: colors.surface, borderRadius: radius.card, overflow: 'hidden' },
  pad: { padding: 16 },
  historyRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, minHeight: 44 },
  line: { borderBottomWidth: 1, borderBottomColor: colors.border },
  tick: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.green100, alignItems: 'center', justifyContent: 'center' },
  right: { alignItems: 'flex-end' },
  link: { color: colors.blue, fontFamily: fonts.body700, fontSize: 13 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  body: { color: colors.soft },
  accountRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, minHeight: 44 },
});
