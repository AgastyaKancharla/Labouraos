import { useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { SvgXml } from 'react-native-svg';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import type { FirstHirePayment, FirstHirePlan, FirstHireStatus } from '@/api/types';
import { useAuth } from '@/auth/AuthProvider';
import { AppHeader, Banner, Button, Card, EmptyState, ErrorState, Icon, LoadingState, Screen, StatusChip, Text } from '@/components';
import { useI18n } from '@/i18n';
import { formatDayIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { accents, colors, fonts, radius, shadow } from '@/theme';

/** The example salary on the 15% card (₹15,000 a month), as in the agreement's own example. */
const EXAMPLE_SALARY_PAISE = 1_500_000;

/**
 * The business's first hire (owner, 1–2 Dec 2026). As per company policy the first hire is ₹499:
 * one suitable person, no replacement, no refund once given (refunded if no one is selected in
 * time). Or 15% of the first month's salary with the guarantee; the ₹499 counts toward it and the
 * rest is paid at selection. The ₹499 is paid after the agreement is signed. Every number comes
 * from the server (Settings, frozen at signing); police checks are not offered for now.
 */
export default function FirstHire() {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const { activeProfile } = useAuth();
  const profileId = activeProfile?.kind === 'business' ? activeProfile.id : null;
  // Only the owner (who signs the agreement) chooses and pays; a manager or branch contact can look (server: 403).
  const isOwner = activeProfile?.kind === 'business' && (activeProfile.businessRole ?? 'owner') === 'owner' && !activeProfile.branchName;
  const query = useQuery({
    queryKey: queryKeys.firstHire(profileId ?? ''),
    queryFn: () => api.firstHire(profileId!),
    enabled: Boolean(profileId),
    // Always fresh on opening: signing the agreement just before changes what this screen shows.
    refetchOnMount: 'always',
    // While a payment waits for the bank, look again every 15 seconds.
    refetchInterval: (q) => (q.state.data?.payment?.status === 'pending' || q.state.data?.firstPlacement?.upgradePayment?.status === 'pending' ? 15_000 : false),
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [noUpiApp, setNoUpiApp] = useState(false);

  const header = <AppHeader title={t('firstHire.title')} onBack={() => (router.canGoBack() ? router.back() : router.replace(routes.home))} />;
  if (!profileId) {
    return (
      <View style={styles.flex}>
        {header}
        <Screen>
          <EmptyState title={t('firstHire.businessOnly')} />
        </Screen>
      </View>
    );
  }
  if (query.isLoading) return <LoadingState />;
  if (query.isError || !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  const s = query.data;

  const run = async (key: string, action: () => Promise<FirstHireStatus>) => {
    setBusy(key);
    setProblem(null);
    try {
      const next = await action();
      client.setQueryData(queryKeys.firstHire(profileId), next);
      void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    } catch (err) {
      setProblem(errorText(t, err));
    } finally {
      setBusy(null);
    }
  };
  const openUpi = async (payment: FirstHirePayment) => {
    if (!payment.upiUri) return;
    setNoUpiApp(false);
    try {
      await Linking.openURL(payment.upiUri);
    } catch {
      setNoUpiApp(true);
    }
  };

  const amount = rupees(s.firstHireFeePaise);
  const fee = s.laterHireFeePercent;
  const gstOn = s.gstPercent > 0;
  const exampleTotal = Math.round((EXAMPLE_SALARY_PAISE * fee) / 100);
  const exampleRest = Math.max(0, exampleTotal - s.firstHireFeePaise);
  const choose = (plan: FirstHirePlan) => {
    if (plan === s.plan || s.planLocked || !isOwner) return;
    void run(`plan-${plan}`, () => api.chooseFirstHirePlan(profileId, plan));
  };

  const options: { plan: FirstHirePlan; price: string; title: string; badge: string; points: string[]; accent: 'gold' | 'good' }[] = [
    {
      plan: 'starter',
      price: amount,
      title: t('firstHire.starterTitle'),
      badge: t('firstHire.policyBadge'),
      accent: 'gold',
      points: [
        t('firstHire.starterPoint1'),
        t('firstHire.starterPoint2'),
        t('firstHire.starterPoint3', { days: s.refund.days, count: s.refund.turnDowns, amount }),
      ],
    },
    {
      plan: 'guarantee',
      price: gstOn ? t('firstHire.guaranteePriceGst', { fee, gst: s.gstPercent }) : t('firstHire.guaranteePrice', { fee }),
      title: t('firstHire.guaranteeTitle'),
      badge: t('firstHire.guaranteeBadge'),
      accent: 'good',
      points: [
        t('firstHire.guaranteePoint1'),
        t('firstHire.guaranteePoint2', { count: s.guarantee.freeReplacements, days: s.guarantee.windowDays }),
        t('firstHire.guaranteePoint3', { days: s.guarantee.searchDays }),
        t('firstHire.guaranteePoint4', { amount }),
      ],
    },
  ];

  const payment = s.payment;
  const first = s.firstPlacement;
  const upgrade = first?.upgradePayment ?? null;

  return (
    <View style={styles.flex} testID="first-hire">
      {header}
      <Screen>
        <View style={styles.policy} testID="first-hire-policy">
          <View style={styles.policyIcon}>
            <Icon name="star" size={22} color={colors.navy} />
          </View>
          <View style={styles.policyText}>
            <Text style={styles.policyTitle}>{t('firstHire.policy', { amount })}</Text>
            <Text style={styles.policyBody}>{t('firstHire.policyBody')}</Text>
          </View>
        </View>

        {s.planLocked ? <Banner tone="info" message={t('firstHire.planLocked')} testID="first-hire-locked" /> : <Text variant="h2">{t('firstHire.choose')}</Text>}

        {options.map((o) => {
          const selected = s.plan === o.plan;
          const a = accents[o.accent];
          return (
            <Pressable
              key={o.plan}
              onPress={() => choose(o.plan)}
              disabled={s.planLocked || !isOwner || busy !== null}
              accessibilityRole="radio"
              accessibilityState={{ selected, disabled: s.planLocked }}
              accessibilityLabel={`${o.title}, ${o.price}. ${o.points.join(' ')}`}
              style={({ pressed }) => [styles.option, selected && { borderColor: a.raw }, pressed && styles.pressed]}
              testID={`first-hire-plan-${o.plan}${selected ? '-selected' : ''}`}
            >
              <View style={styles.optionTop}>
                <View style={[styles.badge, { backgroundColor: a.bg }]}>
                  <Text style={[styles.badgeText, { color: a.fg }]}>{o.badge}</Text>
                </View>
                <View style={[styles.radio, selected && { borderColor: a.raw }]}>{selected ? <View style={[styles.radioDot, { backgroundColor: a.raw }]} /> : null}</View>
              </View>
              <Text style={[styles.price, o.price.length > 10 && styles.priceLong]}>{o.price}</Text>
              <Text style={styles.optionTitle}>{o.title}</Text>
              <View style={styles.points}>
                {o.points.map((p) => (
                  <View key={p} style={styles.point}>
                    <Icon name="check" size={16} color={a.fg} />
                    <Text variant="small" style={styles.pointText}>
                      {p}
                    </Text>
                  </View>
                ))}
              </View>
              {o.plan === 'guarantee' ? (
                <Text variant="muted" testID="first-hire-example">
                  {gstOn
                    ? t('firstHire.exampleGst', { salary: rupees(EXAMPLE_SALARY_PAISE), total: rupees(exampleTotal), amount, rest: rupees(exampleRest) })
                    : t('firstHire.example', { salary: rupees(EXAMPLE_SALARY_PAISE), total: rupees(exampleTotal), amount, rest: rupees(exampleRest) })}
                </Text>
              ) : null}
            </Pressable>
          );
        })}

        <Text variant="muted" testID="first-hire-later">
          {gstOn ? t('firstHire.laterGst', { fee, gst: s.gstPercent }) : t('firstHire.later', { fee })}
        </Text>

        {problem ? <Banner tone="error" message={problem} testID="first-hire-error" /> : null}
        {!isOwner && !s.paid ? <Banner tone="info" message={t('firstHire.ownerOnly')} testID="first-hire-owner-only" /> : null}

        {/* Paying the ₹499: after the agreement is signed. */}
        {s.paid ? (
          <Card accent="good" testID="first-hire-paid">
            <View style={styles.gap}>
              <StatusChip label={t('firstHire.paidChip', { amount })} tone="green" icon="check" />
              <Text variant="bodyStrong">{s.paidAt ? t('firstHire.paidOn', { amount, day: formatDayIst(s.paidAt) }) : t('firstHire.paidOutside', { amount })}</Text>
              <Text variant="muted">{t('firstHire.paidNext')}</Text>
              {s.refund.after && !first ? <Text variant="muted">{t('firstHire.refundBy', { day: formatDayIst(s.refund.after), amount, count: s.refund.turnDowns })}</Text> : null}
            </View>
          </Card>
        ) : !isOwner ? null : !s.agreementSigned ? (
          <Card accent="navy" testID="first-hire-sign-first">
            <View style={styles.gap}>
              <Text variant="bodyStrong">{t('firstHire.signFirst', { amount })}</Text>
              <Button label={t('bizHome.signAgreement')} onPress={() => router.push(routes.verify('business_agreement', profileId))} testID="first-hire-sign" />
            </View>
          </Card>
        ) : !s.required ? (
          <Banner tone="info" message={t('firstHire.notAsked')} testID="first-hire-not-asked" />
        ) : s.plan === 'full_at_selection' ? null : s.heldForReview && s.plan === 'starter' && payment?.status !== 'pending' ? (
          <Banner tone="info" message={t('firstHire.heldSameAddress', { amount, fee })} testID="first-hire-held" />
        ) : payment?.status === 'pending' && payment.qrSvg ? (
          <Card accent="gold" testID="first-hire-qr">
            <View style={styles.gap}>
              <Text variant="bodyStrong" align="center">
                {t('firstHire.scanToPay', { amount: rupees(payment.amountPaise ?? s.firstHireFeePaise) })}
              </Text>
              <View style={styles.qr} accessible accessibilityLabel={t('pay.qrLabel', { amount: rupees(payment.amountPaise ?? s.firstHireFeePaise) })}>
                <SvgXml xml={payment.qrSvg} width={220} height={220} />
              </View>
              <Button label={t('pay.payUpi')} onPress={() => void openUpi(payment)} testID="first-hire-upi" />
              {noUpiApp ? <Banner tone="warn" message={t('pay.noUpiApp')} testID="first-hire-no-upi" /> : null}
              <Text variant="muted" align="center">
                {t('firstHire.waitingBank')}
              </Text>
              <Button label={t('firstHire.checkAgain')} variant="secondary" loading={query.isFetching} onPress={() => void query.refetch()} testID="first-hire-check" />
            </View>
          </Card>
        ) : (
          <Button label={t('firstHire.payButton', { amount })} loading={busy === 'pay'} disabled={busy !== null} onPress={() => void run('pay', () => api.payFirstHire(profileId))} testID="first-hire-pay" />
        )}

        {/* Adding the guarantee to a ₹499 first hire, while the worker is still in the job. */}
        {first && first.plan === 'starter' && isOwner ? (
          <Card title={t('firstHire.addTitle')} accent="good" testID="first-hire-add">
            <View style={styles.gap}>
              {first.canUpgrade ? (
                <>
                  <Text variant="body">{t('firstHire.addBody', { count: s.guarantee.freeReplacements, days: s.guarantee.windowDays })}</Text>
                  {first.upgradeDuePaise !== null ? <Text variant="bodyStrong">{t('firstHire.addDue', { amount: rupees(first.upgradeDuePaise), credit: amount })}</Text> : null}
                  {upgrade?.status === 'pending' && upgrade.qrSvg ? (
                    <>
                      <View style={styles.qr}>
                        <SvgXml xml={upgrade.qrSvg} width={200} height={200} />
                      </View>
                      <Button label={t('pay.payUpi')} onPress={() => void openUpi(upgrade)} testID="first-hire-add-upi" />
                    </>
                  ) : (
                    <Button label={t('firstHire.addButton')} loading={busy === 'add'} disabled={busy !== null} onPress={() => void run('add', () => api.addFirstHireGuarantee(profileId))} testID="first-hire-add-button" />
                  )}
                </>
              ) : (
                <Text variant="muted">{t('firstHire.addClosed')}</Text>
              )}
            </View>
          </Card>
        ) : null}
      </Screen>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 10 },
  policy: { flexDirection: 'row', gap: 12, padding: 16, borderRadius: radius.card, backgroundColor: colors.navy, alignItems: 'center' },
  policyIcon: { width: 44, height: 44, borderRadius: 14, backgroundColor: colors.goldRaw, alignItems: 'center', justifyContent: 'center' },
  policyText: { flex: 1, gap: 4 },
  policyTitle: { fontFamily: fonts.display700, fontSize: 17, lineHeight: 23, color: colors.white },
  policyBody: { fontFamily: fonts.body400, fontSize: 14, lineHeight: 20, color: colors.navSoft },
  option: { borderRadius: radius.card, borderWidth: 2, borderColor: colors.border, backgroundColor: colors.surface, padding: 16, gap: 6, ...shadow.card },
  pressed: { opacity: 0.92 },
  optionTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  badge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontFamily: fonts.body700, fontSize: 12 },
  radio: { width: 24, height: 24, borderRadius: 12, borderWidth: 2, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 12, height: 12, borderRadius: 6 },
  price: { fontFamily: fonts.display800, fontSize: 28, color: colors.navy, marginTop: 4 },
  priceLong: { fontSize: 21, lineHeight: 27 },
  optionTitle: { fontFamily: fonts.display700, fontSize: 17, color: colors.navy },
  points: { gap: 6, marginTop: 4 },
  point: { flexDirection: 'row', gap: 8, alignItems: 'flex-start' },
  pointText: { flex: 1 },
  qr: { alignItems: 'center', paddingVertical: 8 },
});
