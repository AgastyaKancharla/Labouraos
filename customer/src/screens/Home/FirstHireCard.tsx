import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { Icon, StatusChip, Text } from '@/components';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { colors, fonts, radius, shadow } from '@/theme';

/**
 * Business Home: the ₹499 first hire (owner, 1–2 Dec 2026). Until it is paid, a gold card says
 * "As per company policy, your first hire is ₹499" and opens the choice and payment; once paid,
 * a short green line. Hidden for a business whose agreement does not ask for it (signed before 1.3)
 * and once the first person is selected on the 15% plan.
 */
export function FirstHireCard({ profileId }: { profileId: string }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const query = useQuery({ queryKey: queryKeys.firstHire(profileId), queryFn: () => api.firstHire(profileId), retry: false, refetchOnMount: 'always' });
  const s = query.data;
  if (!s) return null;
  if (s.agreementSigned && !s.required) return null;
  const amount = rupees(s.firstHireFeePaise);
  const open = () => router.push(routes.firstHire);
  if (s.paid) {
    return (
      <Pressable onPress={open} accessibilityRole="button" style={({ pressed }) => [styles.paid, pressed && styles.pressed]} testID="biz-first-hire-paid">
        <StatusChip label={t('firstHire.paidChip', { amount })} tone="green" icon="check" />
        <Text variant="small" style={styles.flex}>
          {s.plan === 'guarantee' ? t('firstHire.homePaidGuarantee', { fee: s.laterHireFeePercent }) : t('firstHire.homePaid')}
        </Text>
        <Icon name="chevron-right" size={18} color={colors.soft} />
      </Pressable>
    );
  }
  return (
    <Pressable onPress={open} accessibilityRole="button" style={({ pressed }) => [styles.card, pressed && styles.pressed]} testID="biz-first-hire">
      <View style={styles.coin}>
        <Text style={styles.coinText}>{amount}</Text>
      </View>
      <View style={styles.flex}>
        <Text style={styles.title}>{t('firstHire.policy', { amount })}</Text>
        <Text style={styles.body}>
          {s.agreementSigned
            ? s.payment?.status === 'pending'
              ? t('firstHire.homeWaiting')
              : t('firstHire.homePayNow', { amount })
            : t('firstHire.homeSignFirst', { amount })}
        </Text>
      </View>
      <Icon name="chevron-right" size={20} color={colors.navy} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.9 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: radius.card, backgroundColor: colors.amber100, borderWidth: 1.5, borderColor: colors.amberBorder, ...shadow.card },
  coin: { minWidth: 62, height: 62, paddingHorizontal: 6, borderRadius: 31, backgroundColor: colors.goldRaw, alignItems: 'center', justifyContent: 'center' },
  coinText: { fontFamily: fonts.display800, fontSize: 16, color: colors.navy },
  title: { fontFamily: fonts.display700, fontSize: 16, lineHeight: 21, color: colors.navy },
  body: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: colors.ink, marginTop: 2 },
  paid: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: radius.lg, backgroundColor: colors.surface, ...shadow.card },
});
