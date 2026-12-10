import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Trade } from '@/api/types';
import { Text, TextField } from '@/components';
import { ChoicePills, SectionLabel, Stepper } from '@/components/wizard';
import { DateField, MoneyField, addDays } from '@/components/form';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { colors, fonts, radius } from '@/theme';
import { EXPERIENCE_NEEDED } from '../shared/choices';
import { OTHER_STAFF_TRADE, staffTradeName, type StaffRow } from './form';

type StartKind = 'today' | 'tomorrow' | 'week' | 'pick';
const SHIFTS = ['day', 'night', 'rotational', 'any'] as const;

export function FieldError({ message, testID }: { message?: string | null; testID?: string }) {
  if (!message) return null;
  return (
    <Text variant="small" color={colors.tomato} accessibilityRole="alert" testID={testID}>
      {message}
    </Text>
  );
}

interface Props {
  row: StaffRow;
  index: number;
  /** The server's trade (for the usual-pay hint); missing for an old draft's own word. */
  trade: Trade | undefined;
  today: string;
  err: (key: string) => string | null;
  onChange: (patch: Partial<StaffRow>) => void;
  onRemove: () => void;
}

/** One role the business needs: how many, experience, pay, shift and start (the old row, one card per job). */
export function StaffRoleCard({ row, index: i, trade, today, err, onChange, onRemove }: Props) {
  const { t } = useI18n();
  const [picking, setPicking] = useState(false);
  const dateOf: Record<Exclude<StartKind, 'pick'>, string> = { today, tomorrow: addDays(today, 1), week: addDays(today, 7) };
  const matched = (Object.keys(dateOf) as (keyof typeof dateOf)[]).find((k) => dateOf[k] === row.startDate);
  const startNow: StartKind | null = picking ? 'pick' : (matched ?? (row.startDate ? 'pick' : null));
  const showDate = picking || (!matched && !!row.startDate);
  const startOptions = [
    { value: 'today', label: t('wizbiz.today') },
    { value: 'tomorrow', label: t('wizbiz.tomorrow') },
    { value: 'week', label: t('wizbiz.inWeek') },
    { value: 'pick', label: t('form.pickDate') },
  ];
  return (
    <View style={styles.card} testID={`biz-staff-card-${i}`}>
      <View style={styles.head}>
        <Text variant="h2" style={styles.flex}>{staffTradeName(row) || t('wizbiz.tradeOther')}</Text>
        <Text style={styles.remove} accessibilityRole="button" onPress={onRemove} testID={`biz-staff-remove-${i}`}>
          {t('form.remove')}
        </Text>
      </View>

      {row.trade === OTHER_STAFF_TRADE ? (
        <>
          <TextField label={t('wizbiz.tradeOtherLabel')} value={row.otherName ?? ''} onChangeText={(v) => onChange({ otherName: v })} error={err(`staffOther${i}`)} required testID={`biz-staff-other-${i}`} />
        </>
      ) : null}

      <Stepper label={t('business.howMany')} value={row.count} onChange={(v) => onChange({ count: v })} min={1} max={99} unit={t('wizbiz.people')} testID={`biz-staff-count-${i}`} />
      <FieldError message={err(`staffCount${i}`)} />

      <SectionLabel>{t('experience.label')}</SectionLabel>
      <ChoicePills
        values={row.experience ? [row.experience] : []}
        onChange={(v) => onChange({ experience: v[0] ?? '' })}
        options={EXPERIENCE_NEEDED.map((x) => ({ value: x.value, label: t(`experience.${x.value}`) }))}
        testID={`biz-staff-experience-${i}`}
      />
      <FieldError message={err(`staffExperience${i}`)} testID={`biz-staff-experience-${i}-error`} />

      {trade && trade.salaryMinPaise > 0 && trade.salaryMaxPaise > 0 ? (
        <View style={styles.hint} testID={`biz-staff-range-${i}`}>
          <Text variant="small">{t('jobSeeker.marketRange', { trade: trade.name, min: rupees(trade.salaryMinPaise), max: rupees(trade.salaryMaxPaise) })}</Text>
        </View>
      ) : null}
      <View style={styles.pair}>
        <View style={styles.flex}>
          <MoneyField label={t('vacancy.salaryMin')} valuePaise={row.salaryMinPaise} onChange={(v) => onChange({ salaryMinPaise: v })} required error={err(`staffMin${i}`)} testID={`biz-staff-min-${i}`} />
        </View>
        <View style={styles.flex}>
          <MoneyField label={t('vacancy.salaryMax')} valuePaise={row.salaryMaxPaise} onChange={(v) => onChange({ salaryMaxPaise: v })} required error={err(`staffSalary${i}`)} testID={`biz-staff-max-${i}`} />
        </View>
      </View>

      <SectionLabel>{t('form.shift')}</SectionLabel>
      <ChoicePills values={[row.shift]} onChange={(v) => onChange({ shift: (v[0] ?? 'day') as StaffRow['shift'] })} options={SHIFTS.map((s) => ({ value: s, label: t(`shift.${s}`) }))} testID={`biz-staff-shift-${i}`} />

      <SectionLabel>{t('vacancy.startDate')}</SectionLabel>
      <ChoicePills
        values={startNow ? [startNow] : []}
        onChange={(v) => {
          const pick = (v[0] ?? 'pick') as StartKind;
          if (pick === 'pick') return setPicking(true);
          setPicking(false);
          onChange({ startDate: dateOf[pick] });
        }}
        options={startOptions}
        testID={`biz-staff-startpills-${i}`}
      />
      {showDate ? (
        <DateField label={t('vacancy.startDate')} value={row.startDate} onChange={(v) => onChange({ startDate: v })} min={today} max={addDays(today, 180)} required error={err(`staffStart${i}`)} testID={`biz-staff-start-${i}`} />
      ) : (
        <FieldError message={err(`staffStart${i}`)} testID={`biz-staff-startpills-${i}-error`} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  card: { backgroundColor: colors.surface, borderRadius: radius.lg, padding: 14, gap: 10, borderWidth: 1, borderColor: colors.border },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  remove: { color: colors.tomato, fontFamily: fonts.body600, fontSize: 14, paddingVertical: 6, paddingHorizontal: 4 },
  hint: { backgroundColor: colors.blue100, borderRadius: radius.md, padding: 10 },
  pair: { flexDirection: 'row', gap: 10 },
});
