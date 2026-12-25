import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { ProfileHome } from '@/api/types';
import { Button, Card, Text } from '@/components';
import { useI18n, type MessageKey } from '@/i18n';
import { rupees } from '@/lib/money';
import { routes } from '@/navigation/routes';
import { colors } from '@/theme';

const TIPS: MessageKey[] = ['tips.one', 'tips.two', 'tips.three', 'tips.four'];
const HOW: MessageKey[] = ['how.one', 'how.two', 'how.three', 'how.four'];

/**
 * App v3 (6 Dec 2026): one useful card at the foot of Home.
 * Job seeker: interview tips and the safety card ("Laboura never asks for
 * money outside the app", as Apna and Indeed warn). Business: how Laboura
 * works, until the first person is hired. A partner's share card is already
 * on his Home.
 */
export function HelpfulCard({ home }: { home: ProfileHome }) {
  const { t } = useI18n();
  if (home.kind === 'job_seeker') {
    return (
      <>
        {home.guarantee.status === 'running' || home.interview || home.offer ? (
          <Card title={t('tips.title')} accent="gold" emoji="💡" testID="home-tips">
            <View style={styles.gap}>
              {TIPS.map((k, i) => (
                <Text key={k}>{`${i + 1}. ${t(k)}`}</Text>
              ))}
            </View>
          </Card>
        ) : null}
        <Card title={t('safety.title')} accent="royal" emoji="🛡️" testID="home-safety">
          <View style={styles.gap}>
            <Text variant="bodyStrong" color={colors.navy}>
              {t('safety.body', { amount: rupees(home.payment.amountPaise) })}
            </Text>
            <Text variant="muted">{t('safety.never')}</Text>
            <Button label={t('safety.report')} variant="secondary" onPress={() => router.push(routes.helpTopic('other'))} testID="home-safety-report" />
          </View>
        </Card>
      </>
    );
  }
  if (home.kind === 'business' && home.counts.placements === 0) {
    return (
      <Card title={t('how.title')} accent="navy" emoji="🧭" testID="home-how">
        <View style={styles.gap}>
          {HOW.map((k, i) => (
            <Text key={k}>{`${i + 1}. ${t(k)}`}</Text>
          ))}
        </View>
      </Card>
    );
  }
  return null;
}

const styles = StyleSheet.create({ gap: { gap: 8 } });
