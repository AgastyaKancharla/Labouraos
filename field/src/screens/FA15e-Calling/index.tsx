import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useAfterSave } from '@/api/refresh';
import type { CandidateCard } from '@/api/endpoints';
import type { MissedCall } from '@/api/endpoints/selling';
import { useAuth } from '@/auth/AuthProvider';
import { Banner, Button, Icon, IconTile, Screen, Text } from '@/components';
import { RadioGroup, SelectField } from '@/components/form';
import { useOfflineQueue } from '@/device/offline-queue';
import { useI18n } from '@/i18n';
import { formatCountdown, formatDayIst, formatTimeIst, withArticle } from '@/lib/format';
import { useSellingRoutes } from '@/navigation/useFlow';
import { colors, fonts, radius } from '@/theme';
import { AppHeader } from '../_shared/AppHeader';
import { ErrorBanner, formatRupees, Note, QueryView, Script, SHIFT_KEYS, useParam } from '../_selling';
import { CallTestButtons } from '../_shared/CallTestButtons';

/** Reasons he can give for saying no on the call (stored with the hit). */
export const DECLINE_REASONS = ['too_far', 'salary_low', 'timing', 'not_interested', 'other'] as const;
const CALL_POLL_MS = 3000;

/**
 * FA15e — Calling the job seeker from the shop. First the agent asks the owner
 * if he is free to talk; then a masked, recorded call from the agent's own
 * phone (POST /field-selling/calls — needs signal). Whether it connected comes
 * only from the phone system. His answer: yes → "Handing phone to owner"
 * (same call); no → a hit (the job suits him on every count), next liked
 * candidate; no answer → next candidate, or book for later.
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
        <QueryView query={card}>{(c) => <Calling card={c} vacancyId={vacancyId} />}</QueryView>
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
  const [callId, setCallId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [answer, setAnswer] = useState<'yes' | 'no' | 'no_answer' | null>(null);
  const [reason, setReason] = useState<string>('');

  useEffect(() => {
    if (!startedAt) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [startedAt]);

  const status = useQuery({
    queryKey: queryKeys.call(callId ?? ''),
    queryFn: () => selling.call(callId!),
    enabled: !!callId,
    // 1 Dec: keep asking until it is answered or over (an unanswered call ends too).
    refetchInterval: (q) => (q.state.data?.answered || q.state.data?.endedAt ? false : CALL_POLL_MS),
  });

  // 1 Dec (owner): "No answer" shows what the system did by itself — the message and who calls next.
  const missedInfo = useQuery({
    queryKey: ['selling', 'missed-call', callId ?? ''],
    queryFn: () => selling.missedCall(callId!),
    enabled: !!callId && answer === 'no_answer',
    refetchInterval: (q) => (q.state.data?.final ? false : CALL_POLL_MS),
  });

  const place = useMutation({
    mutationFn: () => queue.live(() => selling.callCandidate(vacancyId, card.jobSeekerId)),
    onSuccess: (r) => {
      setCallId(r.callRecordId);
      setStartedAt(Date.now());
    },
  });

  const save = useMutation({
    mutationFn: async () => {
      if (!callId || (answer !== 'yes' && answer !== 'no')) throw new Error('no answer');
      const r = await queue.live(() => selling.answer(callId, answer, answer === 'no' ? reason : undefined));
      if (answer === 'yes') await queue.live(() => selling.handOver(r.interviewId));
      return r;
    },
    onSuccess: (r) => {
      afterSave(['selling']);
      if (answer === 'yes') router.push(sr.owner(r.interviewId));
      else router.back();
    },
  });

  const agent = (session?.staff.name ?? '').split(/\s+/)[0] ?? '';
  const shift = card.vacancy.shift ? (SHIFT_KEYS[card.vacancy.shift] ? t(SHIFT_KEYS[card.vacancy.shift]).toLowerCase() : card.vacancy.shift) : '';
  const salary = `${formatRupees(card.vacancy.salaryMinPaise)}–${formatRupees(card.vacancy.salaryMaxPaise ?? card.vacancy.salaryMinPaise).replace('₹', '')}`;
  const answered = status.data?.answered === true;
  // 1 Dec: an ended call stops the clock; an unanswered one says so (not "On call").
  const endedAt = status.data?.endedAt ? Date.parse(status.data.endedAt) : null;
  const missed = Boolean(endedAt) && !answered;
  const elapsed = startedAt ? formatCountdown(Math.max(0, (endedAt ?? now) - startedAt)) : '0:00';

  return (
    <>
      {callId ? (
        <View style={[styles.live, answered && styles.liveOn]} testID={missed ? 'call-missed' : 'on-call'}>
          <IconTile icon="phone" accent={answered ? 'green' : 'gold'} size={38} />
          <View style={styles.liveText}>
            <Text style={styles.liveTitle}>
              {t(missed ? 'fa15e.notAnswered' : endedAt ? 'fa15e.callEnded' : 'fa15e.onCallWith', { name: card.firstName, time: elapsed })}
            </Text>
            <Text style={styles.liveSub}>{missed ? t('fa15e.notAnsweredSub') : answered ? t('fa15e.recorded') : t('fa15e.ringing')}</Text>
          </View>
        </View>
      ) : null}
      <CallTestButtons callId={callId} />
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
      {!callId ? (
        <Button
          label={place.isPending ? t('fa15e.calling') : t('fa15e.call', { name: card.firstName })}
          icon={<Icon name="phone" color={colors.white} />}
          loading={place.isPending}
          onPress={() => place.mutate()}
          testID="place-call"
        />
      ) : (
        <>
          <RadioGroup
            label={t('fa15e.hisAnswer')}
            value={answer}
            onChange={setAnswer}
            testID="answer"
            options={[
              { value: 'yes', label: t('fa15e.yes') },
              { value: 'no', label: t('fa15e.no'), tone: 'bad' },
              { value: 'no_answer', label: t('fa15e.noAnswer') },
            ]}
          />
          {answer === 'no' ? (
            <SelectField
              label={t('fa15e.reason')}
              required
              value={reason}
              onChange={setReason}
              choices={DECLINE_REASONS.map((r) => ({ value: r, label: t(`fa15e.reason.${r}` as const) }))}
              testID="reason"
            />
          ) : null}
          {answer === 'yes' ? (
            <Button label={t('fa15e.handOver')} loading={save.isPending} onPress={() => save.mutate()} testID="hand-over" />
          ) : answer === 'no' ? (
            <Button label={t('fa15e.saveNo')} variant="navy" disabled={!reason} loading={save.isPending} onPress={() => save.mutate()} testID="save-no" />
          ) : answer === 'no_answer' ? (
            <>
            <MissedSummary data={missedInfo.data} name={card.firstName} />
            <View style={styles.row}>
              <Button label={t('fa15e.nextCandidate')} variant="secondary" style={styles.flex1} onPress={() => router.back()} testID="next-candidate" />
              <Button
                label={t('fa15e.bookLater')}
                style={styles.flex1}
                onPress={() => router.push(sr.book(vacancyId, card.jobSeekerId))}
                testID="book-later"
              />
            </View>
            </>
          ) : null}
        </>
      )}
      <ErrorBanner error={place.error ?? save.error} />
      <Note>{t('fa15e.rules')}</Note>
      <Button label={t('fa15e.ownerBusy')} variant="secondary" onPress={() => router.push(sr.book(vacancyId, card.jobSeekerId))} testID="owner-busy" />
      <Button label={t('fa15e.endCall')} variant="danger" onPress={() => router.back()} testID="end-call" />
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  row: { flexDirection: 'row', gap: 10 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: colors.amberBorder, borderLeftWidth: 4, borderLeftColor: colors.gold, backgroundColor: colors.amber100, padding: 14 },
  liveOn: { borderColor: '#A9DEC7', borderLeftColor: colors.green, backgroundColor: colors.green100 },
  liveText: { flex: 1, gap: 2 },
  liveTitle: { fontFamily: fonts.display700, color: colors.greenText, fontSize: 15 },
  liveSub: { color: colors.greenText, fontFamily: fonts.body600, fontSize: 12.5 },
});

/** 1 Dec: what happened after an unanswered call about a liked job. */
function MissedSummary({ data, name }: { data: MissedCall | undefined; name: string }) {
  const { t } = useI18n();
  if (!data?.final) return <Note>{t('fa15e.missedWaiting')}</Note>;
  const channels = data.messages.map((c) => (c === 'whatsapp' ? 'WhatsApp' : c.toUpperCase())).join(' and ');
  const when = data.retry ? `${formatDayIst(data.retry.dueAt)} ${formatTimeIst(data.retry.dueAt)}` : '';
  const lines = [
    channels ? t('fa15e.missedSent', { name, channels }) : null,
    data.retry
      ? data.retry.byMe || !data.retry.byName
        ? t('fa15e.missedMine', { when })
        : t('fa15e.missedAgent', { agent: data.retry.byName, when })
      : t('fa15e.missedNoRetry'),
  ].filter(Boolean);
  return <Banner tone="ok" title={t('fa15e.missedTitle', { name })} message={lines.join(' ')} testID="missed-summary" />;
}
