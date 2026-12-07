import type { ReactNode } from 'react';
import { Image, Pressable, StyleSheet, View } from 'react-native';
import { Card, Icon, Text } from '@/components';
import { colors, fonts, radius } from '@/theme';

/**
 * Small pieces the redesigned business and referral partner screens share (owner-approved
 * prototype, 7 Dec 2026): the navy block under the header, a round initial, the numbered step
 * tracker, filter chips, a segmented progress bar and label/value rows. Colours are the theme's.
 */

/** The navy block that carries on from the header (the page body pads 16 on each side). */
export function NavyTop({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View style={styles.navy} testID={testID}>
      {children}
    </View>
  );
}

/** A card pulled up over the bottom of the navy block. */
export function Overlap({ children }: { children: ReactNode }) {
  return <View style={styles.overlap}>{children}</View>;
}

/** White text on navy. */
export function NavyText({ children, variant = 'body', testID }: { children: ReactNode; variant?: 'label' | 'body' | 'big' | 'stat'; testID?: string }) {
  return (
    <Text style={[styles.navyText, variant === 'label' && styles.navyLabel, variant === 'big' && styles.navyBig, variant === 'stat' && styles.navyStat]} testID={testID}>
      {children}
    </Text>
  );
}

/** A first-name initial (or the candidate's photo) in a circle. */
export function Avatar({ name, photoUrl, size = 40, tone = 'blue' }: { name: string; photoUrl?: string | null; size?: number; tone?: 'blue' | 'green' | 'gold' | 'grey' }) {
  const box = { width: size, height: size, borderRadius: size / 2 };
  if (photoUrl) return <Image source={{ uri: photoUrl }} style={[box, styles.avatar]} accessibilityIgnoresInvertColors />;
  const bg = tone === 'green' ? colors.green100 : tone === 'gold' ? colors.amber100 : tone === 'grey' ? colors.neutral100 : colors.blue100;
  const fg = tone === 'green' ? colors.green : tone === 'gold' ? colors.amber : tone === 'grey' ? colors.soft : colors.blue;
  return (
    <View style={[box, styles.avatar, { backgroundColor: bg }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Text style={[styles.avatarText, { color: fg, fontSize: size * 0.42 }]}>{(name.trim().charAt(0) || '?').toUpperCase()}</Text>
    </View>
  );
}

export type TrackState = 'done' | 'current' | 'todo';
export interface TrackStep {
  key: string;
  label: string;
  sub?: string | null;
  state: TrackState;
}

/** The numbered step tracker: a green tick when done, the number otherwise; the current one in blue. */
export function Tracker({ steps, testID }: { steps: TrackStep[]; testID?: string }) {
  return (
    <View style={styles.tracker} testID={testID} accessibilityRole="list">
      {steps.map((s, i) => (
        <View key={s.key} style={styles.step} testID={testID ? `${testID}-${s.key}-${s.state}` : undefined} accessible accessibilityLabel={`${i + 1}. ${s.label}${s.sub ? `. ${s.sub}` : ''}`}>
          <View style={[styles.dot, s.state === 'done' && styles.dotDone, s.state === 'current' && styles.dotCurrent]}>
            {s.state === 'done' ? <Icon name="check" size={14} color={colors.white} /> : <Text style={[styles.dotText, s.state === 'current' && styles.dotTextOn]}>{i + 1}</Text>}
          </View>
          <View style={styles.stepText}>
            <Text variant="bodyStrong" style={s.state === 'todo' ? styles.todo : undefined}>
              {s.label}
            </Text>
            {s.sub ? <Text variant="muted">{s.sub}</Text> : null}
          </View>
        </View>
      ))}
    </View>
  );
}

/** A filter chip (44 px tall at least). */
export function FilterChip({ label, selected, onPress, testID }: { label: string; selected: boolean; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityState={{ selected }} style={[styles.chip, selected && styles.chipOn]} hitSlop={4} testID={testID}>
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return <View style={styles.chipRow}>{children}</View>;
}

/** A bar of equal parts, the first `filled` coloured (a person's progress). Read out as "label". */
export function SegBar({ parts, filled, color = colors.blue, label, testID }: { parts: number; filled: number; color?: string; label: string; testID?: string }) {
  return (
    <View style={styles.seg} accessible accessibilityLabel={label} testID={testID}>
      {Array.from({ length: parts }, (_, i) => (
        <View key={i} style={[styles.segPart, { backgroundColor: i < filled ? color : colors.navy100 }]} />
      ))}
    </View>
  );
}

/** "Label ........ value". */
export function ValueRow({ label, value, strong, testID }: { label: string; value: string; strong?: boolean; testID?: string }) {
  return (
    <View style={styles.valueRow} testID={testID}>
      <Text variant={strong ? 'bodyStrong' : 'body'} style={styles.flex}>
        {label}
      </Text>
      <Text variant={strong ? 'bodyStrong' : 'body'}>{value}</Text>
    </View>
  );
}

/** A heading with an optional link on the right ("All", "See all"). */
export function SectionHead({ title, action, onAction, testID }: { title: string; action?: string; onAction?: () => void; testID?: string }) {
  return (
    <View style={styles.sectionHead}>
      <Text variant="h2" accessibilityRole="header" style={styles.flex}>
        {title}
      </Text>
      {action && onAction ? (
        <Pressable onPress={onAction} accessibilityRole="link" style={styles.link} hitSlop={8} testID={testID}>
          <Text style={styles.linkText}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

/** A whole-card button ("Share your link or send a lead ›"). */
export function LinkCard({ title, body, onPress, testID }: { title: string; body?: string; onPress: () => void; testID?: string }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={body ? `${title}. ${body}` : title} testID={testID}>
      <Card>
        <View style={styles.linkCard}>
          <View style={styles.flex}>
            <Text variant="bodyStrong">{title}</Text>
            {body ? <Text variant="muted">{body}</Text> : null}
          </View>
          <Icon name="chevron-right" size={20} color={colors.soft} />
        </View>
      </Card>
    </Pressable>
  );
}

/** The rare "paused" card (business paused by Laboura, partner referrals paused). */
export function PausedCard({ title, body, action, testID }: { title: string; body: string; action?: ReactNode; testID?: string }) {
  return (
    <Card style={styles.paused} testID={testID}>
      <View style={styles.pausedRow}>
        <View style={styles.pausedMark} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Text style={styles.pausedMarkText}>!</Text>
        </View>
        <View style={styles.flex}>
          <Text variant="bodyStrong" accessibilityRole="header">
            {title}
          </Text>
          <Text variant="muted">{body}</Text>
          {action}
        </View>
      </View>
    </Card>
  );
}

export const kitStyles = StyleSheet.create({
  gap: { gap: 12 },
  gap6: { gap: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  flex: { flex: 1 },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border, paddingTop: 12 },
});

const styles = StyleSheet.create({
  flex: { flex: 1 },
  navy: { backgroundColor: colors.navy, marginHorizontal: -16, marginTop: -16, paddingHorizontal: 20, paddingTop: 6, paddingBottom: 64, gap: 8 },
  overlap: { marginTop: -52 },
  navyText: { color: colors.navSoft, fontFamily: fonts.body500, fontSize: 14 },
  navyLabel: { fontSize: 13 },
  navyBig: { color: colors.white, fontFamily: fonts.display800, fontSize: 34 },
  navyStat: { color: colors.white, fontFamily: fonts.display700, fontSize: 22 },
  avatar: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.blue100 },
  avatarText: { fontFamily: fonts.display700 },
  tracker: { gap: 14 },
  step: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  dot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.white },
  dotDone: { backgroundColor: colors.green, borderColor: colors.green },
  dotCurrent: { backgroundColor: colors.blue, borderColor: colors.blue },
  dotText: { fontFamily: fonts.body700, fontSize: 13, color: colors.soft },
  dotTextOn: { color: colors.white },
  stepText: { flex: 1, gap: 2 },
  todo: { color: colors.soft },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' },
  chipOn: { backgroundColor: colors.navy, borderColor: colors.navy },
  chipText: { fontFamily: fonts.body600, fontSize: 14, color: colors.ink },
  chipTextOn: { color: colors.white },
  seg: { flexDirection: 'row', gap: 4 },
  segPart: { flex: 1, height: 6, borderRadius: 3 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  link: { minHeight: 44, minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  linkText: { fontFamily: fonts.body700, fontSize: 15, color: colors.blue },
  linkCard: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  paused: { borderWidth: 1, borderColor: colors.amberBorder },
  pausedRow: { flexDirection: 'row', gap: 12 },
  pausedMark: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.amber100, alignItems: 'center', justifyContent: 'center' },
  pausedMarkText: { fontFamily: fonts.display800, fontSize: 16, color: colors.amber },
});
