import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Card, Text } from '@/components';
import { useI18n } from '@/i18n';
import { colors, fonts } from '@/theme';
import { htmlToText } from '@/lib/html';
import { t2 } from '@/v2/i18n';
import { summaryReading } from '@/v2/i18n/reading';
import { shortRows, type ShortKind } from '@/v2/i18n/shortRows';
import { LegalRead, ShortRows, type LegalReadProps } from '@/v2/live/consentParts';

/**
 * The legal text as the guide shows it everywhere (rev 176): short picture rows when the server's "In short" is the one they
 * were written for (else "In short" itself), then the full text in its own window. Server HTML comes from its own
 * templates and is shown as plain words. In Hindi or Kannada the "In short" lines are read in that
 * language first (a draft, i18n/lines/legal.ts), with the English text, which is what is agreed to, one tap away.
 * With `onReadEnd` it says when the end of the text was reached, so the ticks can open.
 */
export function LegalBox({ summaryHtml, bodyHtml, version, kind, testID, ...gate }: Omit<LegalReadProps, 'testID'> & { kind?: ShortKind; testID: string }) {
  const { t } = useI18n();
  const [english, setEnglish] = useState(false);
  const rows = kind ? shortRows(kind, summaryHtml) !== null : false;
  const reading = rows ? null : summaryReading(summaryHtml);
  return (
    <View style={styles.gap} testID={testID}>
      {rows && kind ? <ShortRows kind={kind} summaryHtml={summaryHtml} testID={`${testID}-short`} /> : null}
      {reading ? (
        <Card title={t('verify.inShort')} accent="royal" testID={`${testID}-reading`}>
          <Text>{reading.map((line) => `• ${line}`).join('\n')}</Text>
          <Text variant="muted">{t2('This is the English text in your language, to help you read it. You agree to the English text.')}</Text>
          <Pressable accessibilityRole="button" onPress={() => setEnglish((v) => !v)} testID={`${testID}-english`}>
            <Text style={styles.link}>{t2(english ? 'Hide the English text' : 'See the English text')}</Text>
          </Pressable>
        </Card>
      ) : null}
      {!rows && summaryHtml && (!reading || english) ? (
        <Card title={reading ? 'In short' : t('verify.inShort')} accent="royal" testID={`${testID}-short`}>
          <Text>{htmlToText(summaryHtml).replace(/^In short\n/, '')}</Text>
        </Card>
      ) : null}
      <LegalRead summaryHtml={summaryHtml} bodyHtml={bodyHtml} version={version} testID={testID} {...gate} />
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 10 },
  link: { color: colors.blue, fontFamily: fonts.body700, textDecorationLine: 'underline' },
});
