import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { errorCode, type PageVacancy, type SavedVacancy } from '@/api/endpoints';
import { isApiError } from '@/api/errors';
import { Banner, Button, Card, Text } from '@/components';
import { Checkbox, DateField, MoneyField, SelectField, todayKeyIst } from '@/components/form';
import { useOfflineQueue } from '@/device/offline-queue';
import { useQuickOnboarding } from '@/api/serverFeatures';
import { useI18n } from '@/i18n';
import { formatRupees } from '../_selling';
import { HEADCOUNTS } from '../FA17-AddVacancy/payload';

/**
 * Edit a vacancy (owner decision, 29 Nov): people, salary and the date it is
 * needed from. PATCH /vacancies/:id runs every check again (the legal minimum,
 * with the owner-told tick when the new pay is below it) and an open vacancy
 * goes back to waiting for the owner: only a new code or link confirms the
 * new details. Sent live, never queued.
 */
export function VacancyEdit({ row, onDone, onCancel, onFailed }: {
  row: PageVacancy;
  /** Saved: the server's answer (an open vacancy is back to awaiting_confirmation). */
  onDone: (saved: SavedVacancy) => void;
  onCancel: () => void;
  /** Not saved, or not known (no signal, timed out, changed meanwhile): the screen reads the vacancy again. */
  onFailed?: () => void;
}) {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const queue = useOfflineQueue();
  // Owner, 21 Dec 2026: with quick onboarding an open vacancy the agent changes stays open (the server decides).
  const quick = useQuickOnboarding();
  const staysOpen = quick && (row.status === 'open' || row.status === 'pending_tl_check');
  const [headcount, setHeadcount] = useState(String(Math.min(row.headcount, 5)));
  const [salaryMin, setSalaryMin] = useState<number | null>(row.salaryMinPaise);
  const [salaryMax, setSalaryMax] = useState<number | null>(row.salaryMaxPaise);
  const [startDate, setStartDate] = useState<string>(row.startDate ? String(row.startDate).slice(0, 10) : '');
  const [needsTick, setNeedsTick] = useState<number | null>(null);
  const [told, setTold] = useState(false);
  const save = useMutation({
    mutationFn: () =>
      queue.live(() =>
        selling.updateVacancy(row.id, {
          headcount: Number(headcount),
          salaryMinPaise: salaryMin,
          salaryMaxPaise: salaryMax,
          ...(startDate ? { startDate } : {}),
          ...(told ? { ownerToldMinimumWage: true } : {}),
          reason: 'Changed by the field agent with the owner',
        }),
      ),
    onSuccess: (saved) => onDone(saved),
    onError: (e) => {
      if (errorCode(e) === 'MINIMUM_WAGE_TICK_REQUIRED') {
        setNeedsTick(legalMinimumFrom(e));
        return;
      }
      // 4 Dec: the save may still have reached the server (a slow answer, a 409 because it
      // changed meanwhile): never keep showing details the server no longer has.
      onFailed?.();
    },
  });
  const salaryWrong = salaryMin !== null && salaryMax !== null && salaryMin > salaryMax;
  const ready = !!salaryMin && salaryMin > 0 && !salaryWrong && (needsTick === null || told);
  const code = save.error ? errorCode(save.error) : null;
  return (
    <Card stripe accent="royal" testID="vacancy-edit">
      <Text variant="bodyStrong">{t('vacEdit.title')}</Text>
      <Text variant="muted">{staysOpen ? t('vacEdit.bodyOpen') : t('vacEdit.body')}</Text>
      <SelectField
        label={t('vacEdit.people')}
        required
        value={headcount}
        choices={HEADCOUNTS.map((h) => ({ value: h, label: h === '5' ? '5+' : h }))}
        onChange={setHeadcount}
        testID="vacancy-edit-headcount"
      />
      <MoneyField label={t('fa17.salaryFrom')} required valuePaise={salaryMin} onChange={setSalaryMin} testID="vacancy-edit-salary-min" />
      <MoneyField label={t('fa17.salaryTo')} valuePaise={salaryMax} onChange={setSalaryMax} error={salaryWrong ? t('fa17.err.salaryOrder') : null} testID="vacancy-edit-salary-max" />
      <DateField label={t('fa17.neededFrom')} value={startDate} onChange={setStartDate} min={todayKeyIst()} testID="vacancy-edit-start" />
      {needsTick !== null ? (
        <>
          <Banner tone="warn" title={t('fa17.belowTitle')} message={needsTick ? t('fa17.belowBody', { amount: formatRupees(needsTick) }) : undefined} testID="vacancy-edit-below" />
          <Checkbox label={t('fa17.ownerTold')} checked={told} onChange={setTold} testID="vacancy-edit-told" />
        </>
      ) : null}
      {save.error && code !== 'MINIMUM_WAGE_TICK_REQUIRED' ? (
        <Banner tone="error" message={isApiError(save.error) ? save.error.message : t('common.error')} testID="vacancy-edit-error" />
      ) : null}
      <View style={styles.row}>
        <Button label={t('common.cancel')} variant="secondary" style={styles.flex} onPress={onCancel} testID="vacancy-edit-cancel" />
        <Button label={staysOpen ? t('vacEdit.saveOpen') : t('vacEdit.save')} style={styles.flex} disabled={!ready} loading={save.isPending} onPress={() => save.mutate()} testID="vacancy-edit-save" />
      </View>
    </Card>
  );
}

/** The legal minimum the server sent with MINIMUM_WAGE_TICK_REQUIRED (under details, or at the top). */
function legalMinimumFrom(error: unknown): number {
  const body = (error as { body?: unknown } | null)?.body as { details?: { legalMinimumPaise?: unknown }; legalMinimumPaise?: unknown } | undefined;
  const value = body?.details?.legalMinimumPaise ?? body?.legalMinimumPaise;
  return typeof value === 'number' ? value : 0;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  flex: { flex: 1 },
});
