import { Pressable, StyleSheet, View } from 'react-native';
import { colors, fonts, radius, space } from '@/theme';
import { Icon } from '../Icon';
import { Text } from '../Text';

/** The question on a step, big, with an optional line under it. */
export function StepHeading({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <View style={styles.heading}>
      <Text variant="h1" accessibilityRole="header">{title}</Text>
      {subtitle ? <Text variant="muted">{subtitle}</Text> : null}
    </View>
  );
}

export function SectionLabel({ children }: { children: string }) {
  return <Text variant="label" style={styles.sectionLabel}>{children}</Text>;
}

export interface Opt {
  value: string;
  label: string;
  hint?: string;
  emoji?: string;
}

/** One choice per row, big, with a tick (job type, "You are a person / a business"). */
export function ChoiceCards({ value, onChange, options, testID }: { value: string | null; onChange: (v: string) => void; options: Opt[]; testID?: string }) {
  return (
    <View style={styles.gap} accessibilityRole="radiogroup" testID={testID}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={o.label} onPress={() => onChange(o.value)} style={[styles.card, on && styles.cardOn]} testID={testID ? `${testID}-${o.value}` : undefined}>
            <View style={styles.flex}>
              <Text variant="bodyStrong">{o.label}</Text>
              {o.hint ? <Text variant="small" color={colors.soft}>{o.hint}</Text> : null}
            </View>
            <View style={[styles.tick, on && styles.tickOn]}>{on ? <Icon name="check" size={14} color={colors.white} /> : null}</View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Round chips: one pick (`multi` off) or several, up to `max`. */
export function ChoicePills({ values, onChange, options, multi = false, max, testID }: { values: string[]; onChange: (v: string[]) => void; options: Opt[]; multi?: boolean; max?: number; testID?: string }) {
  const toggle = (v: string) => {
    if (!multi) return onChange([v]);
    if (values.includes(v)) return onChange(values.filter((x) => x !== v));
    if (max && values.length >= max) return;
    onChange([...values, v]);
  };
  return (
    <View style={styles.wrap} testID={testID}>
      {options.map((o) => {
        const on = values.includes(o.value);
        return (
          <Pressable key={o.value} accessibilityRole={multi ? 'checkbox' : 'radio'} accessibilityState={{ checked: on }} accessibilityLabel={o.label} onPress={() => toggle(o.value)} style={[styles.pill, on && styles.pillOn]} testID={testID ? `${testID}-${o.value}` : undefined}>
            {on && multi ? <Icon name="check" size={14} color={colors.blue} /> : null}
            <Text style={[styles.pillText, on && styles.pillTextOn]}>{o.emoji ? `${o.emoji} ` : ''}{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Square picture tiles, three across (the work you want, the kind of business). */
export function TileGrid({ values, onChange, options, max, testID }: { values: string[]; onChange: (v: string[]) => void; options: Opt[]; max?: number; testID?: string }) {
  const toggle = (v: string) => {
    if (values.includes(v)) return onChange(values.filter((x) => x !== v));
    if (max === 1) return onChange([v]);
    if (max && values.length >= max) return;
    onChange([...values, v]);
  };
  return (
    <View style={styles.grid} testID={testID}>
      {options.map((o) => {
        const on = values.includes(o.value);
        return (
          <Pressable key={o.value} accessibilityRole="checkbox" accessibilityState={{ checked: on }} accessibilityLabel={o.label} onPress={() => toggle(o.value)} style={[styles.tile, on && styles.tileOn]} testID={testID ? `${testID}-${o.value}` : undefined}>
            {on ? (
              <View style={styles.tileTick}>
                <Icon name="check" size={12} color={colors.white} />
              </View>
            ) : null}
            <Text style={styles.emoji}>{o.emoji ?? '•'}</Text>
            <Text style={[styles.tileText, on && styles.tileTextOn]} numberOfLines={2}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** − / + with the number between: years, people. */
export function Stepper({ label, value, onChange, min = 0, max = 50, unit, testID }: { label: string; value: number | null; onChange: (v: number) => void; min?: number; max?: number; unit: string; testID?: string }) {
  const n = value ?? min;
  const btn = (sign: '−' | '+', next: number, off: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={sign === '−' ? `${label} −` : `${label} +`} disabled={off} onPress={() => onChange(next)} style={[styles.stepBtn, off && styles.off]} testID={testID ? `${testID}-${sign === '−' ? 'minus' : 'plus'}` : undefined}>
      <Text style={styles.stepSign}>{sign}</Text>
    </Pressable>
  );
  return (
    <View style={styles.stepper} testID={testID}>
      <Text variant="bodyStrong" style={styles.flex}>{label}</Text>
      {btn('−', Math.max(min, n - 1), n <= min)}
      <View style={styles.stepValue}>
        <Text style={styles.stepNum} testID={testID ? `${testID}-value` : undefined}>{value === null ? '–' : n}</Text>
        <Text variant="tiny" color={colors.faint}>{unit}</Text>
      </View>
      {btn('+', Math.min(max, n + 1), n >= max)}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  gap: { gap: 10 },
  heading: { gap: 6, marginBottom: 4 },
  sectionLabel: { marginTop: 10, textTransform: 'uppercase', letterSpacing: 0.6 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface, padding: 14, minHeight: 56 },
  cardOn: { borderColor: colors.blue, backgroundColor: colors.blue100 },
  tick: { width: 24, height: 24, borderRadius: 12, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  tickOn: { backgroundColor: colors.blue, borderColor: colors.blue },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 16, borderRadius: radius.pill, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  pillOn: { borderColor: colors.blue, backgroundColor: colors.blue100 },
  pillText: { fontFamily: fonts.body600, fontSize: 15, color: colors.ink },
  pillTextOn: { color: colors.blue },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  tile: { width: '31%', flexGrow: 1, minHeight: 96, borderRadius: radius.lg, borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 6, paddingVertical: 10 },
  tileOn: { borderColor: colors.blue, backgroundColor: colors.blue100 },
  tileTick: { position: 'absolute', top: 8, right: 8, width: 20, height: 20, borderRadius: 10, backgroundColor: colors.blue, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 30, lineHeight: 36 },
  tileText: { fontFamily: fonts.body600, fontSize: 14, textAlign: 'center', color: colors.ink },
  tileTextOn: { color: colors.navy },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.surface, borderRadius: radius.lg, padding: 12 },
  stepBtn: { width: 44, height: 44, borderRadius: radius.md, borderWidth: 1.5, borderColor: colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  stepSign: { fontSize: 24, fontFamily: fonts.body600, color: colors.blue, lineHeight: 28 },
  off: { opacity: 0.4 },
  stepValue: { width: 56, alignItems: 'center' },
  stepNum: { fontSize: 20, fontFamily: fonts.body700, color: colors.ink },
});
