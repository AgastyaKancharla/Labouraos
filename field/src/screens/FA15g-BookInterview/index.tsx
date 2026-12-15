import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useEndpoints } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import { useAfterSave } from '@/api/refresh';
import type { BookingContext } from '@/api/endpoints';
import { Button, Card, HeroCard, Screen, Banner } from '@/components';
import { Checkbox, DateField, formatClock, formatDateKey, nowClockIst, SelectField, TimeField, todayKeyIst } from '@/components/form';
import { useOfflineQueue } from '@/device/offline-queue';
import { useI18n } from '@/i18n';
import { useSellingRoutes } from '@/navigation/useFlow';
import { colors } from '@/theme';
import { AppHeader } from '../_shared/AppHeader';
import { ErrorBanner, Note, QueryView, useParam, useSellingSettings } from '../_selling';

type InterviewType = 'at_shop' | 'walk_in' | 'phone' | 'laboura_office';

/** A booked in-person interview lasts an hour (server: BOOKED_SLOT_MINUTES). */
const IN_PERSON_MINUTES = 60;

const toMinutes = (hhmm: string) => {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const toClock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/**
 * 4 Dec (live test): the time list offered in-person interviews up to 9 PM (the phone interview hours).
 * Interviews are walk-in, 10:30 AM–6:00 PM by default (§6): an in-person interview starts
 * inside the walk-in hours and its hour ends by their end (the server refuses anything else).
 * Phone interviews keep their own hours, 9 AM–9 PM (staff calls have no time window since
 * 5 Dec 2026, but a phone interview is an appointment with the owner and the candidate).
 */
export function timeRange(type: InterviewType, ctx: BookingContext, phone: { start: string; end: string }): { from: string; to: string } {
  if (type === 'phone') return { from: phone.start, to: phone.end };
  if (ctx.inPersonTimes) return ctx.inPersonTimes;
  const start = toMinutes(ctx.walkInStart);
  const end = toMinutes(ctx.walkInEnd);
  if (start === null || end === null || end - IN_PERSON_MINUTES < start) return { from: ctx.walkInStart, to: ctx.walkInStart };
  return { from: ctx.walkInStart, to: toClock(end - IN_PERSON_MINUTES) };
}

/** The interview (date and clock in India time) starts before `hours` from now: he must reply before it. */
export function interviewBeforeReplyEnds(date: string, clock: string, hours: number, now: number = Date.now()): boolean {
  return Date.parse(`${date}T${clock}:00+05:30`) < now + hours * 3_600_000;
}

/**
 * FA15g — Book interview. Date and time from a calendar and a clock (never
 * typed); type: at the shop, walk-in window, or a phone interview where
 * Laboura calls both at the set time (only when the calling company's 3-way
 * calls are on). "I will attend" — ticked and locked for a first interview
 * with the business. Booking sends the offer, so it needs signal. From the
 * owner's "Wants to meet" (from=interview) the in-shop talk ends first.
 */
export default function BookInterviewScreen() {
  const { t } = useI18n();
  const vacancyId = useParam('vacancyId');
  const jobSeekerId = useParam('jobSeekerId');
  const { selling } = useEndpoints();
  const ctx = useQuery({
    queryKey: queryKeys.sellingBooking(vacancyId, jobSeekerId),
    queryFn: () => selling.booking(vacancyId, jobSeekerId),
    enabled: !!vacancyId && !!jobSeekerId,
  });
  return (
    <View style={styles.flex}>
      <AppHeader title={t('fa03.headerTitle')} subtitle={t('fa15g.subtitle')} />
      <Screen testID="screen-FA15g">
        {/* vacancyId and jobSeekerId missing means a stale link or a flow opened out of order,
            never a case to keep waiting for (field QA pass, 14 Dec 2026). */}
        <QueryView query={ctx} ready={!!vacancyId && !!jobSeekerId}>{(c) => <Book ctx={c} jobSeekerId={jobSeekerId} />}</QueryView>
      </Screen>
    </View>
  );
}

function Book({ ctx, jobSeekerId }: { ctx: BookingContext; jobSeekerId: string }) {
  const sr = useSellingRoutes();
  const { t } = useI18n();
  const from = useParam('from');
  const { selling } = useEndpoints();
  const queue = useOfflineQueue();
  const afterSave = useAfterSave();
  const settings = useSellingSettings();
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  // 3 Dec (bug 9 of 2 Dec): for today, offer only times that have not passed.
  const after = date && date === todayKeyIst() ? nowClockIst() : undefined;
  const pickDate = (d: string) => {
    setDate(d);
    if (d === todayKeyIst() && time && time <= nowClockIst()) setTime('');
  };
  // 25 Nov (rev 212, B9f): a home workplace's first interview never takes the candidate to the home.
  const homeFirst = Boolean(ctx.workplaceIsHome && ctx.firstInterviewHere);
  const [type, setTypeOnly] = useState<InterviewType>(homeFirst ? 'laboura_office' : 'at_shop');
  const hours = settings.data;
  const phoneHours = {
    start: hours?.phoneInterviewStart ?? hours?.callingHoursStart ?? '09:00',
    end: hours?.phoneInterviewEnd ?? hours?.callingHoursEnd ?? '21:00',
  };
  const range = timeRange(type, ctx, phoneHours);
  // A time picked for a phone interview may be outside the walk-in hours: pick it again.
  const setType = (next: InterviewType) => {
    setTypeOnly(next);
    const r = timeRange(next, ctx, phoneHours);
    if (time && (time < r.from || time > r.to)) setTime('');
  };
  const [attend, setAttend] = useState(ctx.attendanceRequired);
  const willAttend = ctx.attendanceRequired || attend;
  const book = useMutation({
    mutationFn: () => {
      const body = { date, time: type === 'walk_in' ? ctx.walkInStart : time, type, agentWillAttend: willAttend };
      return queue.live(() => (from ? selling.meet(from, body) : selling.book({ ...body, vacancyId: ctx.vacancyId, jobSeekerId })));
    },
    onSuccess: (r) => {
      afterSave(['selling']);
      router.replace(sr.booked(r.interviewId));
    },
  });
  const ready = !!date && (type === 'walk_in' || !!time);
  // 4 Dec: he has offerReplyHours (48) to reply, but an interview that comes sooner needs his
  // answer before it: say that instead of a reply window that runs past the interview.
  const replyHours = hours?.offerReplyHours ?? 48;
  const startClock = type === 'walk_in' ? ctx.walkInStart : time;
  const beforeInterview = !!date && !!startClock && interviewBeforeReplyEnds(date, startClock, replyHours);
  return (
    <>
      <HeroCard title={t('fa15g.title')} subtitle={t('fa15g.who', { name: ctx.candidateFirstName, business: ctx.businessName, trade: ctx.trade })} emoji="📅" />
      {ctx.workplaceIsHome ? <Banner tone="info" message={t('fa15g.homeWorkplace')} testID="fa15g-home-workplace" /> : null}
      <Card stripe accent="cyan">
        <View style={styles.gap}>
          <DateField label={t('fa15g.date')} required value={date} onChange={pickDate} min={todayKeyIst()} testID="date" />
          {type !== 'walk_in' ? (
            <TimeField
              label={t('fa15g.time')}
              required
              value={time}
              onChange={setTime}
              from={range.from}
              to={range.to}
              after={after}
              testID="time"
            />
          ) : null}
          <SelectField
            label={t('fa15g.type')}
            required
            value={type}
            onChange={setType}
            testID="type"
            choices={[
              ...(homeFirst
                ? []
                : [
                    { value: 'at_shop' as const, label: t('fa15g.atShop') },
                    { value: 'walk_in' as const, label: t('fa15g.walkIn', { start: formatClock(ctx.walkInStart), end: formatClock(ctx.walkInEnd) }) },
                  ]),
              { value: 'laboura_office' as const, label: t('fa15g.type.laboura_office') },
              ...(ctx.threeWayCalls ? [{ value: 'phone' as const, label: t('fa15g.phone') }] : []),
            ]}
            hint={ctx.threeWayCalls ? undefined : t('fa15g.phoneOff')}
          />
          <Checkbox
            label={ctx.attendanceRequired ? t('fa15g.attendFirst') : t('fa15g.attend')}
            checked={willAttend}
            disabled={ctx.attendanceRequired}
            onChange={setAttend}
            testID="attend"
          />
        </View>
      </Card>
      <Button label={t('fa15g.book')} disabled={!ready} loading={book.isPending} onPress={() => book.mutate()} testID="book" />
      <ErrorBanner error={book.error} />
      <Note testID="fa15g-note">
        {beforeInterview
          ? t('fa15g.noteBeforeInterview', { when: `${formatDateKey(date)}, ${formatClock(startClock)}` })
          : t('fa15g.note', { hours: replyHours })}
      </Note>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.bg },
  gap: { gap: 12 },
});
