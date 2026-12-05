import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { useAfterSave } from '@/api/refresh';
import type { InterviewChangeOptions, InterviewView } from '@/api/endpoints';
import { Banner, Button, Card, TextField } from '@/components';
import { addDays, DateField, formatClock, nowClockIst, RadioGroup, SelectField, TimeField, todayKeyIst } from '@/components/form';
import { useOfflineQueue } from '@/device/offline-queue';
import { useI18n } from '@/i18n';
import type { MessageKey } from '@/i18n';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { useSellingRoutes } from '@/navigation/useFlow';
import { ErrorBanner, Note } from './index';

/** A booked in-person interview lasts an hour (server: BOOKED_SLOT_MINUTES). */
const IN_PERSON_MINUTES = 60;
/** How far ahead a new time can be (server: RESCHEDULE_DAYS_AHEAD). */
const DAYS_AHEAD = 14;
/** "The job seeker doesn't want it" is not a cancel: his no to the offer (a hit). */
export const DECLINE_REASON = 'job_seeker_does_not_want';
/** Cancel reasons with a text (staff's five, and the system's two). */
const KNOWN_CANCEL_REASONS = [
  'business_filled_elsewhere', 'business_closed_or_unavailable', 'vacancy_changed', 'booked_by_mistake', 'job_seeker_does_not_want',
  'business_suspended', 'offer_not_followed_up',
] as const;

const toMinutes = (hhmm: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const toClock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** The start times the server accepts for a type: phone in the phone interview hours (9 AM–9 PM); in person (walk-in too) from the walk-in start to an hour before its end. */
export function changeTimeRange(type: string, o: Pick<InterviewChangeOptions, 'walkInStart' | 'walkInEnd' | 'callingHoursStart' | 'callingHoursEnd'>): { from: string; to: string } {
  if (type === 'phone') {
    const end = toMinutes(o.callingHoursEnd);
    return { from: o.callingHoursStart, to: end === null ? o.callingHoursEnd : toClock(end - 30) };
  }
  const start = toMinutes(o.walkInStart);
  const end = toMinutes(o.walkInEnd);
  if (start === null || end === null || end - IN_PERSON_MINUTES < start) return { from: o.walkInStart, to: o.walkInStart };
  return { from: o.walkInStart, to: toClock(end - IN_PERSON_MINUTES) };
}

/**
 * 4 Dec 2026 (owner): "Change time" and "Cancel interview" in Laboura Field, on the booked
 * interview (FA15h) and the interview day (FA16). The field agent may change interviews only at
 * his own businesses, and one interview at most 2 times (then a Team Lead, Manager or the CEO);
 * the server checks all of it on every write. Also says when the interview was moved, cancelled,
 * or waits for a new time.
 */
export function InterviewChangeSection({ interview: i }: { interview: InterviewView }) {
  const { t } = useI18n();
  const sr = useSellingRoutes();
  const [open, setOpen] = useState<'change' | 'cancel' | null>(null);
  const [done, setDone] = useState<{ text: string; newId?: string } | null>(null);

  if (i.status === 'rescheduled') {
    return (
      <>
        <Banner
          tone="info"
          message={i.rescheduledTo ? t('ivc.movedTo', { when: `${formatDayIst(i.rescheduledTo.slotStartsAt)} ${formatTimeIst(i.rescheduledTo.slotStartsAt)}` }) : t('ivc.moved')}
          testID="ivc-moved"
        />
        {i.rescheduledTo ? (
          <Button label={t('ivc.openNew')} variant="secondary" onPress={() => router.replace(sr.booked(i.rescheduledTo!.id))} testID="ivc-open-new" />
        ) : null}
      </>
    );
  }
  if (i.status === 'cancelled') {
    const known = i.cancelReason && (KNOWN_CANCEL_REASONS as readonly string[]).includes(i.cancelReason);
    return (
      <Banner
        tone="warn"
        message={known ? t('ivc.cancelledBecause', { reason: t(`ivc.reason.${i.cancelReason}` as MessageKey) }) : t('ivc.cancelled')}
        testID="ivc-cancelled"
      />
    );
  }
  if (done) {
    return (
      <>
        <Banner tone="ok" message={done.text} testID="ivc-done" />
        {done.newId ? <Button label={t('ivc.openNew')} variant="secondary" onPress={() => router.replace(sr.booked(done.newId!))} testID="ivc-open-new" /> : null}
      </>
    );
  }
  if (!i.canChange) return null;
  return (
    <>
      {i.needsNewTime ? <Banner tone="warn" message={t('ivc.needsNewTime', { name: i.candidate.firstName })} testID="ivc-needs-new-time" /> : null}
      <Card title={t('ivc.title')} icon="calendar" accent="gold">
        <View style={styles.row}>
          <Button label={t('ivc.change')} variant={open === 'change' ? 'navy' : 'secondary'} style={styles.flex1} onPress={() => setOpen(open === 'change' ? null : 'change')} testID="ivc-change" />
          <Button label={t('ivc.cancel')} variant="danger" style={styles.flex1} onPress={() => setOpen(open === 'cancel' ? null : 'cancel')} testID="ivc-cancel" />
        </View>
        {open ? <ChangeForms interview={i} mode={open} onDone={(text, newId) => { setOpen(null); setDone({ text, newId }); }} /> : null}
      </Card>
    </>
  );
}

function ChangeForms({ interview: i, mode, onDone }: { interview: InterviewView; mode: 'change' | 'cancel'; onDone: (text: string, newId?: string) => void }) {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const options = useQuery({ queryKey: ['selling', 'interview', i.id, 'change-options'], queryFn: () => selling.changeOptions(i.id) });
  if (options.isPending) return <Note>{t('ivc.loading')}</Note>;
  if (options.error) return <ErrorBanner error={options.error} />;
  const o = options.data;
  if (!o.canChange) return <Banner tone="warn" message={o.blockedReason ?? t('ivc.notChangeable')} testID="ivc-blocked" />;
  if (mode === 'change' && o.needsSenior) {
    return <Banner tone="warn" message={t('ivc.limit', { count: o.rescheduleCount })} testID="ivc-limit" />;
  }
  return mode === 'change' ? <ChangeTimeForm interview={i} options={o} onDone={onDone} /> : <CancelForm interview={i} options={o} onDone={onDone} />;
}

function ChangeTimeForm({ interview: i, options: o, onDone }: { interview: InterviewView; options: InterviewChangeOptions; onDone: (text: string, newId?: string) => void }) {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const queue = useOfflineQueue();
  const afterSave = useAfterSave();
  const [type, setTypeOnly] = useState<string>(o.currentType && o.types.includes(o.currentType) ? o.currentType : (o.types[0] ?? 'at_shop'));
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [askedBy, setAskedBy] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const range = changeTimeRange(type, o);
  const today = todayKeyIst();
  const after = date && date === today ? nowClockIst() : undefined;
  const setType = (next: string) => {
    setTypeOnly(next);
    const r = changeTimeRange(next, o);
    if (time && (time < r.from || time > r.to)) setTime('');
  };
  const save = useMutation({
    mutationFn: () => queue.live(() => selling.reschedule(i.id, { date, ...(time ? { time } : {}), type, askedBy: askedBy ?? '', reason: reason.trim() })),
    onSuccess: (r) => {
      afterSave(['selling']);
      const parts = [r.messageSent ? t('ivc.changed') : t('ivc.changedNotSent')];
      if (r.callOwner) parts.push(t('ivc.callOwner'));
      onDone(parts.join(' '), r.interview.id);
    },
  });
  const ready = !!date && !!askedBy && !!reason.trim() && (type === 'walk_in' || !!time);
  return (
    <View style={styles.gap}>
      <SelectField
        label={t('ivc.type')}
        required
        value={type}
        onChange={setType}
        testID="ivc-type"
        choices={o.types.map((value) => ({
          value,
          label: value === 'walk_in' ? t('ivc.type.walk_in', { start: formatClock(o.walkInStart), end: formatClock(o.walkInEnd) }) : t(`ivc.type.${value}` as MessageKey),
        }))}
      />
      <DateField label={t('ivc.date')} required value={date} onChange={(d) => { setDate(d); if (d === today && time && time <= nowClockIst()) setTime(''); }} min={today} max={addDays(today, DAYS_AHEAD)} testID="ivc-date" />
      <TimeField
        label={type === 'walk_in' ? t('ivc.timeWalkIn') : t('ivc.time')}
        required={type !== 'walk_in'}
        value={time}
        onChange={setTime}
        from={range.from}
        to={range.to}
        after={after}
        testID="ivc-time"
      />
      <RadioGroup
        label={t('ivc.askedBy')}
        value={askedBy}
        onChange={setAskedBy}
        testID="ivc-asked"
        options={o.askedBy.map((value) => ({ value, label: t(`ivc.askedBy.${value}` as MessageKey) }))}
      />
      <TextField label={t('ivc.reason')} value={reason} onChangeText={setReason} maxLength={300} multiline numberOfLines={3} testID="ivc-reason" />
      <Note>{t('ivc.changeNote', { count: o.agentLimit })}</Note>
      <Button label={t('ivc.changeSave')} disabled={!ready} loading={save.isPending} onPress={() => save.mutate()} testID="ivc-change-save" />
      <ErrorBanner error={save.error} />
    </View>
  );
}

function CancelForm({ interview: i, options: o, onDone }: { interview: InterviewView; options: InterviewChangeOptions; onDone: (text: string) => void }) {
  const { t } = useI18n();
  const { selling } = useEndpoints();
  const queue = useOfflineQueue();
  const afterSave = useAfterSave();
  const [reason, setReason] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const declines = reason === DECLINE_REASON;
  const save = useMutation({
    mutationFn: () => queue.live(() => selling.cancelInterview(i.id, { reason: reason ?? '', ...(note.trim() ? { note: note.trim() } : {}) })),
    onSuccess: (r) => {
      afterSave(['selling']);
      const parts = [r.status === 'declined' ? t('ivc.declinedDone') : t('ivc.cancelledDone')];
      if (r.callJobSeeker) parts.push(t('ivc.callJobSeeker'));
      if (r.callOwner) parts.push(t('ivc.callOwner'));
      onDone(parts.join(' '));
    },
  });
  return (
    <View style={styles.gap}>
      <RadioGroup
        label={t('ivc.cancelWhy')}
        value={reason}
        onChange={setReason}
        testID="ivc-reason"
        options={o.cancelReasons.map((value) => ({ value, label: t(`ivc.reason.${value}` as MessageKey), ...(value === DECLINE_REASON ? { tone: 'bad' as const } : {}) }))}
      />
      {declines ? (
        <Banner tone="warn" message={t('ivc.declineWarning')} testID="ivc-decline-warning" />
      ) : reason ? (
        <Note testID="ivc-no-hit">{reason === 'booked_by_mistake' ? `${t('ivc.noHit')} ${t('ivc.mistakeNote')}` : t('ivc.noHit')}</Note>
      ) : null}
      <TextField label={t('ivc.note')} value={note} onChangeText={setNote} maxLength={300} multiline numberOfLines={2} testID="ivc-note" />
      <Button label={declines ? t('ivc.declineSave') : t('ivc.cancelSave')} variant="danger" disabled={!reason} loading={save.isPending} onPress={() => save.mutate()} testID="ivc-cancel-save" />
      <ErrorBanner error={save.error} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 10 },
  flex1: { flex: 1 },
  gap: { gap: 12 },
});
