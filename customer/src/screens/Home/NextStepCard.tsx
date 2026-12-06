import { useState } from 'react';
import { Share, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import type { ProfileHome } from '@/api/types';
import { Button, Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { countdown } from '@/lib/countdown';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { ReadAloudButton } from '@/lib/readAloud';
import { colors } from '@/theme';
import { nextStepFor } from './nextStep';

/**
 * App v3 (6 Dec 2026): Home's top card — the one thing to do next, by when,
 * and one big button. Replaces the four quick buttons that repeated the tab
 * bar. A speaker button reads it aloud.
 */
export function NextStepCard({ profileId, home, now }: { profileId: string; home: ProfileHome; now?: number }) {
  const { t } = useI18n();
  // The clock is read once when the card mounts (react-hooks/purity: no Date.now() during render).
  const [mountedAt] = useState(() => Date.now());
  const next = nextStepFor(home, profileId, t);
  const left = countdown(next.deadline, now ?? mountedAt);
  const by = next.deadline ? t('next.by', { day: formatDayIst(next.deadline), time: formatTimeIst(next.deadline) }) : null;
  const spoken = [next.title, next.body, by].filter(Boolean).join('. ');
  const shareLink = home.kind === 'referral_partner' ? home.shareLink : null;
  const shareMessage = home.kind === 'referral_partner' && shareLink ? home.shareText || t('refHome.shareText', { link: shareLink }) : '';
  return (
    <Card title={t('next.title')} accent={next.calm ? 'navy' : 'orange'} testID={`next-step-${next.id}`}>
      <View style={styles.gap}>
        <Text variant="h2" testID="next-step-title">
          {next.title}
        </Text>
        {next.body ? <Text testID="next-step-body">{next.body}</Text> : null}
        {by ? (
          <Text variant="bodyStrong" color={next.calm ? colors.navy : colors.crit} testID="next-step-deadline">
            {left ? `${by} · ${t(left.key, left.params)}` : by}
          </Text>
        ) : null}
        <ReadAloudButton text={spoken} testID="next-step-listen" />
        {next.button ? (
          <Button
            label={next.button.label}
            variant={next.calm ? 'secondary' : 'primary'}
            onPress={() => {
              if (next.share && shareMessage) {
                void Share.share({ message: shareMessage }).catch(() => undefined);
                return;
              }
              router.push(next.button!.route);
            }}
            testID="next-step-button"
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({ gap: { gap: 10 } });
