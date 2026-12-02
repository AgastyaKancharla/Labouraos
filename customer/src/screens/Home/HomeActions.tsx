import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { ActionPurpose, ProfileHome } from '@/api/types';
import { Banner, Button, Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { openSecureSheet } from '@/sheet/openSheet';

/**
 * 3 Dec 2026 (deep check item 38): what used to work only from a WhatsApp link, inside the
 * app — a job seeker replies to an interview offer or says whether he was selected, and the
 * owner pays a fee. Each button gets this person's own link (the same page the message
 * opens) and shows it in the secure sheet; the code still goes to their number.
 */
export function HomeActions({ profileId, home }: { profileId: string; home: ProfileHome }) {
  const { t } = useI18n();
  return (
    <>
      {home.offer ? (
        <Card title={t('act.offerTitle')} accent="orange" emoji="📩" testID="home-offer">
          <View style={styles.gap}>
            <Text>{t('act.offerBody', { day: formatDayIst(home.offer.startsAt), time: formatTimeIst(home.offer.startsAt) })}</Text>
            {home.offer.replyDueAt ? <Text variant="muted">{t('act.replyBy', { day: formatDayIst(home.offer.replyDueAt), time: formatTimeIst(home.offer.replyDueAt) })}</Text> : null}
            <ActionButton profileId={profileId} purpose="offer_reply" id={home.offer.interviewId} label={t('act.offerButton')} testID="home-offer-reply" />
          </View>
        </Card>
      ) : null}
      {home.offerCheck ? (
        <Card title={t('act.checkTitle')} accent="royal" emoji="❓" testID="home-offer-check">
          <View style={styles.gap}>
            <Text>{t('act.checkBody', { business: home.offerCheck.businessName })}</Text>
            <ActionButton profileId={profileId} purpose="offer_check" id={home.offerCheck.interviewId} label={t('act.checkButton')} testID="home-offer-check-open" />
          </View>
        </Card>
      ) : null}
      {(home.feesDue ?? []).map((fee) => (
        <Card key={fee.placementId} title={t('act.feeTitle')} accent="gold" emoji="💳" testID={`home-fee-${fee.placementId}`}>
          <View style={styles.gap}>
            <Text>{t(fee.kind === 'replacement_upgrade' ? 'act.feeBodyUpgrade' : 'act.feeBody', { name: fee.candidateFirstName ?? t('act.theWorker') })}</Text>
            <ActionButton profileId={profileId} purpose="pay_fee" id={fee.placementId} label={t('act.feeButton', { amount: rupees(fee.amountPaise) })} testID={`home-fee-pay-${fee.placementId}`} />
          </View>
        </Card>
      ))}
    </>
  );
}

function ActionButton({ profileId, purpose, id, label, testID }: { profileId: string; purpose: ActionPurpose; id: string; label: string; testID: string }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const open = async () => {
    setBusy(true);
    setProblem(false);
    try {
      const link = await api.actionLink(profileId, purpose, id);
      await openSecureSheet(link.url);
      await client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    } catch {
      setProblem(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      {problem ? <Banner tone="warn" message={t('act.problem')} testID={`${testID}-problem`} /> : null}
      <Button label={label} onPress={() => void open()} loading={busy} testID={testID} />
    </>
  );
}

const styles = StyleSheet.create({ gap: { gap: 10 } });
