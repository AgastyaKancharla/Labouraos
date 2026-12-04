import { useEffect, useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import { useI18n } from '@/i18n';
import { colors, fonts, touch } from '@/theme';
import { WhenSmsCodes } from '@/api/serverFeatures';
import { Text } from './Text';

/** Codes go on WhatsApp first; "Send by SMS" is offered this long after a code was sent (rev 211). */
export const SEND_BY_SMS_AFTER_MS = 30_000;

/**
 * The small "Send by SMS" on a code screen (Master Guide rev 211): hidden until
 * 30 seconds after the code went (on WhatsApp first), then asks for the code by
 * SMS instead. On a code screen it shows only while the server has SMS on
 * (`smsCodes` on GET /health).
 */
export function SendBySms({
  sentAt,
  onPress,
  disabled,
  testID = 'send-by-sms',
  kind = 'code',
}: {
  sentAt: number | null;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
  /** 'code' (default): a code screen, shown only while SMS is on; 'link': a link sent by SMS (unchanged). */
  kind?: 'code' | 'link';
}) {
  const { t } = useI18n();
  const [now, setNow] = useState(() => Date.now());
  const ready = sentAt !== null && now - sentAt >= SEND_BY_SMS_AFTER_MS;
  useEffect(() => {
    if (sentAt === null || ready) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [sentAt, ready]);
  if (!ready) return null;
  const button = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('otp.sendBySms')}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.sms, pressed ? styles.pressed : null]}
      testID={testID}
    >
      <Text style={styles.text}>{t('otp.sendBySms')}</Text>
    </Pressable>
  );
  // Production (4 Dec): SMS off, codes go on WhatsApp only, so a code screen offers no "Send by SMS".
  return kind === 'code' ? <WhenSmsCodes>{button}</WhenSmsCodes> : button;
}

const styles = StyleSheet.create({
  sms: { minHeight: touch.min, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  text: { fontFamily: fonts.body700, fontSize: 13, color: colors.blue, textDecorationLine: 'underline' },
});
