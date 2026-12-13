import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { isApiError } from '@/api/errors';
import { Banner, Button, Text, TextField } from '@/components';
import { useOfflineQueue } from '@/device/offline-queue';
import { useI18n } from '@/i18n';
import { Script } from '../_selling';

/** The shortest note that says anything. */
export const CALL_NOTE_MIN = 3;

/**
 * NO_CODE_PROOF (13 Dec 2026): the owner confirms the vacancy on the agent's own recorded call (FA18,
 * "Call the owner" — field calls go through Laboura and are recorded). The agent reads the details out,
 * writes what the owner said and saves; the server accepts it only after the agent's own answered call
 * to this business that came after the last change to the vacancy (it checks the call, not this screen).
 */
export function VacancyCallConfirm({ vacancyId, details, acceptBelowMinimum, onBlocked, onDone, testID = 'vacancy-call' }: {
  vacancyId: string;
  details: string;
  /** The owner's own tick for a salary below the legal minimum (undefined: not needed). */
  acceptBelowMinimum?: boolean;
  /** Called first; returns a message when something must be ticked before saving. */
  onBlocked?: () => string | null;
  onDone: () => Promise<void> | void;
  testID?: string;
}) {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const queue = useOfflineQueue();
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const [blocked, setBlocked] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: async () => {
      await queue.live(() => selling.confirmVacancyOnCall(vacancyId, note.trim(), acceptBelowMinimum));
      await onDone();
    },
  });
  const tooShort = note.trim().length < CALL_NOTE_MIN;
  return (
    <View style={styles.gap} testID={testID}>
      <Text variant="bodyStrong">{t('vacProof.title')}</Text>
      <Text variant="muted">{t('vacProof.help')}</Text>
      <Script testID={`${testID}-script`}>{t('vacProof.script', { details })}</Script>
      <TextField
        label={t('vacProof.note')}
        hint={t('vacProof.noteHint')}
        value={note}
        onChangeText={setNote}
        maxLength={300}
        error={tried && tooShort ? t('vacProof.noteTooShort') : null}
        testID={`${testID}-note`}
      />
      <Button
        label={t('vacProof.save')}
        loading={save.isPending}
        onPress={() => {
          setTried(true);
          const message = onBlocked?.() ?? null;
          setBlocked(message);
          if (message || tooShort) return;
          save.mutate();
        }}
        testID={`${testID}-save`}
      />
      <Text variant="muted">{t('vacProof.needCall')}</Text>
      {blocked ? <Banner tone="warn" message={blocked} testID={`${testID}-blocked`} /> : null}
      {save.error ? <Banner tone="error" message={isApiError(save.error) ? save.error.message : t('common.error')} testID={`${testID}-error`} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 10 },
});
