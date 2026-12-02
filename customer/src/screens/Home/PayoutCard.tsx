import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { Banner, Button, Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { openSecureSheet } from '@/sheet/openSheet';

/**
 * 3 Dec 2026 (deep check item 28). Laboura owes this job seeker or business
 * money (the ₹499 refund, the joining reward or a business refund) and has no
 * UPI ID or bank account for them. The button gets this person's own payout
 * link (the same page the payout_details_link WhatsApp opens) and opens it in
 * the secure sheet; the code still goes to the number on the profile.
 */
export function PayoutCard({ profileId }: { profileId: string }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);

  const open = async () => {
    setBusy(true);
    setProblem(false);
    try {
      const link = await api.sheetLink(profileId, 'payout');
      await openSecureSheet(link.url);
      await client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card title={t('payout.cardTitle')} accent="good" emoji="💸" testID="home-payout-card">
      <View style={styles.gap}>
        <Text>{t('payout.cardBody')}</Text>
        {problem ? <Banner tone="warn" message={t('payout.problem')} testID="home-payout-problem" /> : null}
        <Button label={t('payout.cardButton')} onPress={() => void open()} loading={busy} testID="home-payout-open" />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ gap: { gap: 10 } });
