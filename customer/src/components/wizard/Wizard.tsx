import { useCallback, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useI18n } from '@/i18n';
import { colors, fonts, space } from '@/theme';
import { AppHeader } from '../AppHeader';
import { Button } from '../Button';
import { Text } from '../Text';

/**
 * 7 Dec 2026 (owner): registration one small step at a time, like the big apps — a progress
 * bar, one question or group per screen, one big button at the bottom. The forms keep their
 * own draft, validation and submit; this only paces them.
 */
export interface WizardStep {
  key: string;
  /** Short name shown next to "Step 2 of 8". */
  title: string;
  /** Error keys (or key prefixes, like `staffTrade`) from the form's validator that belong to this step. */
  fields: string[];
  render: () => ReactNode;
  /** An optional step: a second "Skip for now" button moves on without checking. */
  skippable?: boolean;
}

interface Props {
  /** Header title (for example "Register for a job"). */
  title: string;
  steps: WizardStep[];
  index: number;
  onIndex: (index: number) => void;
  /** The form's whole validator; the wizard asks which steps still have a problem. */
  validate: () => Record<string, string | undefined>;
  /** Called when Continue is pressed, so the form starts showing its red messages. */
  onTry: () => void;
  /** Called on the last step once every step is fine. */
  onFinish: () => void;
  finishLabel: string;
  /** Back on the first step. */
  onExit: () => void;
  busy?: boolean;
  /** Something above the step (a banner). */
  top?: ReactNode;
  testID?: string;
}

export const stepHasError = (step: WizardStep, errors: Record<string, string | undefined>): boolean =>
  Object.keys(errors).some((key) => errors[key] && step.fields.some((f) => key === f || key.startsWith(f)));

export function Wizard({ title, steps, index, onIndex, validate, onTry, onFinish, finishLabel, onExit, busy, top, testID = 'wizard' }: Props) {
  const { t } = useI18n();
  const insets = useSafeAreaInsets();
  const step = steps[index]!;
  const last = index === steps.length - 1;

  const next = useCallback(() => {
    onTry();
    const found = validate();
    if (stepHasError(step, found)) return;
    if (!last) return onIndex(index + 1);
    // The last step: send the person back to the first step that still has a problem.
    const bad = steps.findIndex((s) => stepHasError(s, found));
    if (bad >= 0) return onIndex(bad);
    onFinish();
  }, [index, last, onFinish, onIndex, onTry, step, steps, validate]);

  return (
    <View style={styles.flex} testID={testID}>
      <AppHeader title={title} subtitle={t('wizard.step', { n: index + 1, total: steps.length, title: step.title })} onBack={index === 0 ? onExit : () => onIndex(index - 1)} />
      <View style={styles.bars} accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: steps.length, now: index + 1 }} testID={`${testID}-progress`}>
        {steps.map((s, i) => (
          <View key={s.key} style={[styles.bar, i <= index && styles.barOn]} />
        ))}
      </View>
      <ScrollView key={step.key} style={styles.flex} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" testID={`${testID}-body`}>
        {top}
        {step.render()}
      </ScrollView>
      <View style={[styles.bottom, { paddingBottom: space.md + insets.bottom }]}>
        <Button label={last ? finishLabel : t('common.continue')} loading={busy} onPress={next} fullWidth testID={`${testID}-next`} />
        {step.skippable && !last ? (
          <Text style={styles.skip} accessibilityRole="button" onPress={() => onIndex(index + 1)} testID={`${testID}-skip`}>
            {t('wizard.skip')}
          </Text>
        ) : null}
        <Text variant="tiny" style={styles.saved}>{t('wizard.saved')}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  bars: { flexDirection: 'row', gap: 4, paddingHorizontal: space.lg, paddingTop: space.md, backgroundColor: colors.bg },
  bar: { flex: 1, height: 6, backgroundColor: colors.unlit },
  barOn: { backgroundColor: colors.blue },
  content: { padding: space.lg, paddingBottom: space.xl, gap: 14 },
  bottom: { backgroundColor: colors.surface, borderTopWidth: 2, borderTopColor: colors.navy, paddingHorizontal: space.lg, paddingTop: space.md, gap: 8 },
  skip: { textAlign: 'center', color: colors.navy, fontFamily: fonts.body700, fontSize: 16, textDecorationLine: 'underline', paddingVertical: 12 },
  saved: { textAlign: 'center', color: colors.faint },
});
