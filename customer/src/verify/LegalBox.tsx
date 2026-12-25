import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { colors, fonts } from '@/theme';
import { htmlToText } from '@/lib/html';
import { t2 } from '@/v2/i18n';
import { summaryReading } from '@/v2/i18n/reading';

/**
 * The legal text as the guide shows it everywhere (rev 176): "In short"
 * first, then "Read the full terms". Server HTML comes from its own
 * templates and is shown as plain words. In Hindi or Kannada the "In short" lines are read in that
 * language first (a draft, i18n/lines/legal.ts), with the English text, which is what is agreed to, one tap away.
 */
export function LegalBox({ summaryHtml, bodyHtml, version, testID }: { summaryHtml?: string | null; bodyHtml?: string | null; version?: string | null; testID: string }) {
  const { t } = useI18n();
  const [full, setFull] = useState(false);
  const [english, setEnglish] = useState(false);
  const reading = summaryReading(summaryHtml);
  return (
    <View style={styles.gap} testID={testID}>
      {reading ? (
        <Card title={t('verify.inShort')} accent="royal" testID={`${testID}-reading`}>
          <Text>{reading.map((line) => `• ${line}`).join('\n')}</Text>
          <Text variant="muted">{t2('This is the English text in your language, to help you read it. You agree to the English text.')}</Text>
          <Pressable accessibilityRole="button" onPress={() => setEnglish((v) => !v)} testID={`${testID}-english`}>
            <Text style={styles.link}>{t2(english ? 'Hide the English text' : 'See the English text')}</Text>
          </Pressable>
        </Card>
      ) : null}
      {summaryHtml && (!reading || english) ? (
        <Card title={reading ? 'In short' : t('verify.inShort')} accent="royal" testID={`${testID}-short`}>
          <Text>{htmlToText(summaryHtml).replace(/^In short\n/, '')}</Text>
        </Card>
      ) : null}
      {bodyHtml ? (
        <>
          <Pressable accessibilityRole="button" onPress={() => setFull((v) => !v)} testID={`${testID}-toggle`}>
            <Text style={styles.link}>{full ? t('verify.hideFull') : t('verify.readFull')}</Text>
          </Pressable>
          {full ? (
            <Card testID={`${testID}-full`}>
              <Text variant="muted">{htmlToText(bodyHtml)}</Text>
            </Card>
          ) : null}
        </>
      ) : null}
      {version ? <Text variant="muted">{t('verify.version', { version })}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 10 },
  link: { color: colors.blue, fontFamily: fonts.body700, textDecorationLine: 'underline' },
});
