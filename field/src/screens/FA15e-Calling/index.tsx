import { useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useAfterSave } from '@/api/refresh';
import type { CandidateCard } from '@/api/endpoints';
import { useAuth } from '@/auth/AuthProvider';
import { Banner, Button, Icon, Screen, TextField } from '@/components';
import { RadioGroup } from '@/components/form';
import { useOfflineQueue } from '@/device/offline-queue';
import { useI18n } from '@/i18n';
import { withArticle } from '@/lib/format';
import { useSellingRoutes } from '@/navigation/useFlow';
import { colors } from '@/theme';
import { AppHeader } from '../_shared/AppHeader';
import { ErrorBanner, formatRupees, Note, QueryView, Script, SHIFT_KEYS, useParam } from '../_selling';

/** How the call went, in the agent's words (a note only: it never counts as a hit). */
export const DIALPAD_OUTCOMES = ['interested', 'not_interested', 'call_back_later'] as const;
type Outcome = (typeof DIALPAD_OUTCOMES)[number];

/**
 * FA15e — Calling the job seeker from the shop. First the agent asks the owner if he is free to talk;
 * then "Call" opens the phone's own dial pad with the number filled in (8 Dec, owner). When he is back
 * in the app: "Did you make the call?" No → nothing is saved but the fact. Yes → how it went
 * (interested / not interested / call back later) and a note. It is a note and never a hit: only the
 * phone system can report a no-pickup or a declined offer. Interested → book the interview.
 */
export default function CallingScreen() {
  const { t } = useI18n();
  const vacancyId = useParam('vacancyId');
  const jobSeekerId = useParam('jobSeekerId');
  const { selling } = useEndpoints();
  const card = useQuery({
    queryKey: queryKeys.sellingCandidate(jobSeekerId, vacancyId),
    queryFn: () => selling.candidate(jobSeekerId, vacancyId),
    enabled: !!jobSeekerId && !!vacancyId,
  });
  return (
    <View style={styles.flex}>
      <AppHeader title={t('fa03.headerTitle')} subtitle={t('fa15e.subtitle')} />
      <Screen testID="screen-FA15e">
        {/* vacancyId and jobSeekerId come from the candidate's "Call" button: missing here means a
            stale link or a flow opened out of order, never a case to keep waiting for (field QA, 14 Dec 2026). */}
        <QueryView query={card} ready={!!jobSeekerId && !!vacancyId}>{(c) => <Calling card={c} vacancyId={vacancyId} />}</QueryView>
      </Screen>
    </View>
  );
}

function Calling({ card, vacancyId }: { card: CandidateCard; vacancyId: string }) {
  const sr = useSellingRoutes();
  const { t } = useI18n();
  const { session } = useAuth();
  const { selling } = useEndpoints();
  const queue = useOfflineQueue();
  const afterSave = useAfterSave();
  const [dialpadCallId, setDialpadCallId] = useState<string | null>(null);
  const [made, setMade] = useState<'yes' | 'no' | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [note, setNote] = useState('');

  const open = useMutation({
    mutationFn: () => queue.live(() => selling.startDialpadCall(vacancyId, card.jobSeekerId)),
    onSuccess: (r) => {
      setDialpadCallId(r.dialpadCallId);
      setMade(null);
      setOutcome(null);
      setNote('');
      void Linking.openURL(`tel:${r.phone}`);
    },
  });

  const save = useMutation({
    mutationFn: () => queue.live(() => selling.dialpadResult(dialpadCallId!, { madeCall: made === 'yes', outcome: made === 'yes' ? outcome! : undefined, note: note.trim() || undefined })),
    onSuccess: () => {
      afterSave(['selling']);
      if (made === 'yes' && outcome === 'interested') router.push(sr.book(vacancyId, card.jobSeekerId));
      else if (made === 'yes') router.back();
      else {
        setDialpadCallId(null);
        setMade(null);
      }
    },
  });

  const agent = (session?.staff.name ?? '').split(/\s+/)[0] ?? '';
  const shift = card.vacancy.shift ? (SHIFT_KEYS[card.vacancy.shift] ? t(SHIFT_KEYS[card.vacancy.shift]).toLowerCase() : card.vacancy.shift) : '';
  const salary = `${formatRupees(card.vacancy.salaryMinPaise)}–${formatRupees(card.vacancy.salaryMaxPaise ?? card.vacancy.salaryMinPaise).replace('₹', '')}`;
  const canSave = made === 'no' || (made === 'yes' && outcome !== null);

  return (
    <>
      <Banner tone="warn" title={t('fa15e.beforeTitle')} message={t('fa15e.beforeBody')} testID="ask-owner" />
      <Script testID="script">
        {t('fa15e.script', {
          name: card.firstName,
          agent,
          // 29 Nov: "an electrician job", "a cook job".
          aTrade: withArticle(card.vacancy.trade.toLowerCase()),
          area: card.vacancy.locality ?? '',
          shift,
          salary,
        })}
      </Script>
      <Button
        label={open.isPending ? t('fa15e.calling') : dialpadCallId ? t('fa15e.callAgain', { name: card.firstName }) : t('fa15e.call', { name: card.firstName })}
        variant={dialpadCallId ? 'secondary' : 'primary'}
        icon={<Icon name="phone" color={dialpadCallId ? colors.navy : colors.white} />}
        loading={open.isPending}
        onPress={() => open.mutate()}
        testID="place-call"
      />
      {dialpadCallId ? (
        <>
          <RadioGroup
            label={t('fa15e.didYouCall')}
            value={made}
            onChange={setMade}
            testID="made"
            options={[
              { value: 'yes', label: t('fa15e.madeYes') },
              { value: 'no', label: t('fa15e.madeNo') },
            ]}
          />
          {made === 'yes' ? (
            <>
              <RadioGroup
                label={t('fa15e.howWent')}
                value={outcome}
                onChange={setOutcome}
                testID="outcome"
                options={[
                  { value: 'interested', label: t('fa15e.outcome.interested') },
                  { value: 'not_interested', label: t('fa15e.outcome.not_interested') },
                  { value: 'call_back_later', label: t('fa15e.outcome.call_back_later') },
                ]}
              />
              <TextField label={t('fa15e.note')} value={note} onChangeText={setNote} multiline maxLength={500} testID="note" />
            </>
          ) : null}
          {made ? (
            <Button
              label={made === 'yes' && outcome === 'interested' ? t('fa15e.saveBook') : t('fa15e.save')}
              disabled={!canSave}
              loading={save.isPending}
              onPress={() => save.mutate()}
              testID="save-result"
            />
          ) : null}
        </>
      ) : null}
      <ErrorBanner error={open.error ?? save.error} />
      <Note>{t('fa15e.rules')}</Note>
      <Button label={t('fa15e.ownerBusy')} variant="secondary" onPress={() => router.push(sr.book(vacancyId, card.jobSeekerId))} testID="owner-busy" />
      <Button label={t('fa15e.endCall')} variant="danger" onPress={() => router.back()} testID="end-call" />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
});
