import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { colors, radius } from '@/theme';
import { Icon, type IconName } from './Icon';
import { Text } from './Text';

export type BannerTone = 'warn' | 'ok' | 'error' | 'info';

interface Props {
  tone?: BannerTone;
  title?: string;
  message?: string;
  /** Right side, e.g. the green Login button on FA03. */
  action?: ReactNode;
  testID?: string;
}

/** A message in a flat tinted box: orange-tinted (wait), green-tinted (good), red-tinted (wrong) or pale (to know). */
export function Banner({ tone = 'warn', title, message, action, testID }: Props) {
  const t = toneStyles[tone];
  return (
    <View style={[styles.box, t.box]} testID={testID} accessibilityRole={tone === 'error' ? 'alert' : undefined}>
      <View style={styles.icon}>
        <Icon name={t.icon} size={20} color={t.iconColor} />
      </View>
      <View style={styles.text}>
        {title ? (
          <Text variant="bodyStrong" color={t.title}>
            {title}
          </Text>
        ) : null}
        {message ? <Text variant="small">{message}</Text> : null}
      </View>
      {action}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10, borderRadius: radius.md, paddingVertical: 11, paddingHorizontal: 12 },
  icon: { paddingTop: 1 },
  text: { flex: 1, gap: 2, alignSelf: 'center' },
});

const toneStyles: Record<BannerTone, { box: object; title: string; icon: IconName; iconColor: string }> = {
  warn: { box: { backgroundColor: colors.amber100 }, title: colors.navy, icon: 'clock', iconColor: colors.navy },
  ok: { box: { backgroundColor: colors.green100 }, title: colors.navy, icon: 'check', iconColor: colors.green },
  error: { box: { backgroundColor: colors.tomato100 }, title: colors.tomato, icon: 'info', iconColor: colors.tomato },
  info: { box: { backgroundColor: colors.blue100 }, title: colors.navy, icon: 'info', iconColor: colors.navy },
};
