import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { errorText } from '@/api/errorText';
import { queryKeys } from '@/api/queryClient';
import { Banner, Button, TextField } from '@/components';
import { useI18n } from '@/i18n';

/** The longest request text the server keeps (TIME_CHANGE_NOTE_MAX). */
const TEXT_MAX = 300;

/**
 * 4 Dec 2026 (owner): "Ask to change the time" on an upcoming interview, for the job seeker and
 * for the business. It only asks: a follow-up task goes to the agent, who calls and changes the
 * time; nothing changes on the interview until then. Shown only while the server says the
 * interview can still change (`canAskTimeChange`); an open request just says so.
 */
export function AskTimeChange({ profileId, interviewId, canAsk, requested, testID }: {
  profileId: string;
  interviewId: string | undefined;
  canAsk: boolean | undefined;
  requested: boolean | undefined;
  testID: string;
}) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const ask = useMutation({
    mutationFn: () => api.askInterviewTimeChange(profileId, interviewId!, text),
    onSuccess: () => {
      setOpen(false);
      void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    },
  });
  if (requested || ask.isSuccess) return <Banner tone="info" message={t('ivChange.asked')} testID={`${testID}-asked`} />;
  if (!interviewId || !canAsk) return null;
  if (!open) {
    return <Button label={t('ivChange.ask')} variant="secondary" onPress={() => setOpen(true)} testID={testID} />;
  }
  return (
    <View style={styles.form} testID={`${testID}-form`}>
      <TextField
        label={t('ivChange.textLabel')}
        value={text}
        onChangeText={setText}
        placeholder={t('ivChange.textPlaceholder')}
        maxLength={TEXT_MAX}
        multiline
        testID={`${testID}-text`}
      />
      {ask.error ? <Banner tone="error" message={errorText(t, ask.error)} testID={`${testID}-error`} /> : null}
      <View style={styles.row}>
        <Button label={t('ivChange.send')} loading={ask.isPending} onPress={() => ask.mutate()} style={styles.flex} testID={`${testID}-send`} />
        <Button label={t('ivChange.back')} variant="secondary" onPress={() => setOpen(false)} style={styles.flex} testID={`${testID}-back`} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 10 },
  row: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
});
