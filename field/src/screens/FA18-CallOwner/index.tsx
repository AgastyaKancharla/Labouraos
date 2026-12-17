import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useAfterSave } from '@/api/refresh';
import type { BusinessDetail } from '@/api/endpoints';
import { Banner, Button, Icon, IconTile, Screen, Text, TextField } from '@/components';
import { addDays, DateField, RadioGroup, TimeField, todayKeyIst } from '@/components/form';
import { useOfflineQueue } from '@/device/offline-queue';
import { useI18n } from '@/i18n';
import { formatCountdown , shownNumber } from '@/lib/format';
import { useSellingRoutes } from '@/navigation/useFlow';
import { colors, fonts, radius } from '@/theme';
import { AppHeader } from '../_shared/AppHeader';
import { ErrorBanner, Note, QueryView, useParam } from '../_selling';
import { CallTestButtons } from '../_shared/CallTestButtons';

const ROLE_KEYS = { owner: 'fa17b.role.owner', manager: 'fa17b.role.manager', hr: 'fa17b.role.hr', supervisor: 'fa17b.role.supervisor' } as const;
export function roleKey(role: string | null) {
  return ROLE_KEYS[(role ?? '') as keyof typeof ROLE_KEYS] ?? 'fa17b.role.other';
}

type Outcome = 'needs_staff' | 'happy' | 'callback' | 'complaint';
const IST_OFFSET_MS = 330 * 60_000;

/** "2026-11-16" + "11:00" IST → ISO instant. */
export function istIso(dateKey: string, hhmm: string): string {
  return new Date(Date.parse(`${dateKey}T${hhmm}:00.000Z`) - IST_OFFSET_MS).toISOString();
}

/**
 * FA18 — Call the owner: a masked, recorded call to one of the agent's
 * businesses (POST /calls — needs signal), ending with an outcome from the
 * list: needs more staff (→ add a vacancy), happy, call back later (date and
 * time), or a complaint (goes to the Team Lead with this recording). The
 * outcome is saved on the phone if the signal drops after the call.
 */
export default function CallOwnerScreen() {
  const { t } = useI18n();
  const businessId = useParam('businessId');
  const { selling } = useEndpoints();
  const business = useQuery({ queryKey: queryKeys.sellingBusiness(businessId), queryFn: () => selling.business(businessId), enabled: !!businessId });
  return (
    <View style={styles.flex}>
      <AppHeader title={t('fa03.headerTitle')} subtitle={t('fa15e.subtitle')} />
      <Screen testID="screen-FA18">
        {/* businessId missing means a stale link or a flow opened out of order, never a case to
            keep waiting for (field QA pass, 14 Dec 2026: this spun on "Loading…" forever). */}
        <QueryView query={business} ready={!!businessId}>{(b) => <CallOwner business={b} />}</QueryView>
      </Screen>
    </View>
  );
}

function CallOwner({ business }: { business: BusinessDetail }) {
  const sr = useSellingRoutes();
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const queue = useOfflineQueue();
  const afterSave = useAfterSave();
  const [callId, setCallId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [note, setNote] = useState('');
  const [saved, setSaved] = useState<'sent' | 'queued' | null>(null);

  const place = useMutation({
    mutationFn: () => queue.live(() => selling.placeCall({ subjectType: 'business', subjectId: business.id, purpose: 'check_in' })),
    onSuccess: (r) => {
      setCallId(r.callRecordId);
      setStartedAt(Date.now());
    },
  });
  // 29 Nov (browser test): the owner's answer is saved only on an answered call (the server
  // refuses otherwise), so the screen waits for "answered" like the other calls.
  const status = useQuery({
    queryKey: queryKeys.call(callId ?? ''),
    queryFn: () => selling.call(callId!),
    enabled: !!callId,
    // 30 Nov: keep checking until the call ends, so the header can say "Call over" (it kept counting).
    refetchInterval: (q) => (q.state.data?.endedAt ? false : 3_000),
  });
  const answered = status.data?.answered === true;
  const endedAt = status.data?.endedAt ?? null;
  const ended = Boolean(endedAt);
  useEffect(() => {
    if (!callId || ended) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [callId, ended]);
  const save = useMutation({
    mutationFn: (andAddVacancy: boolean) =>
      queue
        .submit(t('fa18.queuedLabel', { business: business.name }), {
          method: 'POST',
          path: `/field-selling/owner-calls/${encodeURIComponent(callId!)}/outcome`,
          json: {
            outcome,
            ...(outcome === 'callback' ? { callbackAt: istIso(date, time) } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
          },
        })
        .then((r) => ({ r, andAddVacancy })),
    onSuccess: ({ r, andAddVacancy }) => {
      setSaved(r.status);
      afterSave(['selling']);
      if (andAddVacancy) router.replace(sr.addVacancy(business.id));
    },
  });
  const ready = answered && !!outcome && (outcome !== 'callback' || (!!date && !!time)) && (outcome !== 'complaint' || !!note.trim());
  const contact = [business.contactName, business.contactRole ? t(roleKey(business.contactRole)) : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      {callId ? (
        <View style={styles.live} testID="on-call">
          <IconTile icon="phone" accent="green" size={38} />
          <View style={styles.liveText}>
            <Text style={styles.liveTitle} testID="call-title">
              {endedAt
                ? t(answered ? 'fa18.over' : 'fa18.notAnswered', { time: formatCountdown(status.data?.durationSec != null ? status.data.durationSec * 1000 : now - startedAt) })
                : t(answered ? 'fa18.onCall' : 'fa18.ringing', { time: formatCountdown(now - startedAt) })}
            </Text>
            <Text style={styles.liveSub}>{`${business.name}${contact ? ` · ${contact}` : ''}`}</Text>
          </View>
        </View>
      ) : (
        <>
          <View style={styles.head}>
            <IconTile icon="store" accent="royal" size={40} />
            <View style={styles.liveText}>
              <Text variant="h2" style={styles.title}>{business.name}</Text>
              <Text variant="muted">{t('fa18.masked', { last4: shownNumber(business.contactPhone, business.contactPhoneLast4) })}</Text>
            </View>
          </View>
          <Button label={t('fa18.call', { name: business.contactName ?? t('fa15f.owner') })} icon={<Icon name="phone" color={colors.white} />} loading={place.isPending} onPress={() => place.mutate()} testID="call-owner" />
          <ErrorBanner error={place.error} />
        </>
      )}
      <CallTestButtons callId={saved ? null : callId} />
      {callId && !saved && !answered ? <Note testID="wait-answer">{t('fa18.waitAnswer')}</Note> : null}
      {callId && !saved ? (
        <>
          <RadioGroup
            label={t('fa18.what')}
            value={outcome}
            onChange={setOutcome}
            testID="outcome"
            options={[
              { value: 'needs_staff', label: t('fa18.needsStaff') },
              { value: 'happy', label: t('fa18.happy') },
              { value: 'callback', label: t('fa18.callback') },
              { value: 'complaint', label: t('fa18.complaint'), tone: 'bad', hint: t('fa18.complaintHint') },
            ]}
          />
          {outcome === 'callback' ? (
            <View style={styles.row}>
              <View style={styles.flex1}>
                <DateField label={t('fa18.date')} required value={date} onChange={setDate} min={todayKeyIst()} max={addDays(todayKeyIst(), 60)} testID="callback-date" />
              </View>
              <View style={styles.flex1}>
                <TimeField label={t('fa18.time')} required value={time} onChange={setTime} testID="callback-time" />
              </View>
            </View>
          ) : null}
          {outcome === 'complaint' || outcome === 'callback' ? (
            <TextField label={t('fa18.note')} value={note} onChangeText={setNote} multiline testID="note" />
          ) : null}
          <ErrorBanner error={save.error} />
          {outcome === 'needs_staff' ? (
            <Button label={t('fa18.saveAndAdd')} disabled={!ready} loading={save.isPending} onPress={() => save.mutate(true)} testID="save-add" />
          ) : null}
          <Button label={t('fa18.save')} variant={outcome === 'needs_staff' ? 'secondary' : 'primary'} disabled={!ready} loading={save.isPending} onPress={() => save.mutate(false)} testID="save" />
        </>
      ) : null}
      {saved ? (
        <Banner tone={saved === 'sent' ? 'ok' : 'info'} message={saved === 'sent' ? t('fa18.saved') : t('fa03.waitingToSend')} testID="saved" />
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  flex1: { flex: 1 },
  row: { flexDirection: 'row', gap: 10 },
  title: { fontSize: 17 },
  live: { flexDirection: 'row', alignItems: 'center', gap: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: '#A9DEC7', borderLeftWidth: 4, borderLeftColor: colors.green, backgroundColor: colors.green100, padding: 14 },
  liveText: { flex: 1, gap: 2 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  liveTitle: { fontFamily: fonts.display700, color: colors.greenText, fontSize: 15 },
  liveSub: { color: colors.greenText, fontFamily: fonts.body600, fontSize: 12.5 },
});
