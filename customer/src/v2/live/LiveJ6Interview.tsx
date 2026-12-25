import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { JourneyEntry } from '@/api/types';
import { useI18n } from '@/i18n';
import { useNow } from '@/lib/useNow';
import { asTyped, t2 } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav, useParams } from '../nav';
import { Btn, C, Card, Col, DL, Header, Hero, Input, Note, Pill, Row, Screen, Txt, ic } from '../ui';
import { addressOf, businessOf, directionsUrl, interviewKind, leftWords, salaryWords, timeChangeError, upcomingInterviews, useMyJourney, waitingOf } from './journeyParts';
import { useMeetingsOn, usePaySwitch } from './payParts';
import { plainError } from './jobSeekerForm';

/**
 * One booked interview, connected (the remade J6Interview on Laboura's real server): its time, the
 * business and its address as the server sends them once the interview is booked, directions to that
 * address, and a real "ask to change the time" (a request to Laboura's team, who call back; the time
 * does not change by itself). There is no map, check-in, list of things to bring or person to ask for:
 * the server sends none of them.
 */

/** The longest request the server keeps (the old app's limit). */
const WORDS_MAX = 300;

function TimeChange({ profileId, e }: { profileId: string; e: JourneyEntry }) {
  const { t } = useI18n();
  const api = useCustomerApi();
  const client = useQueryClient();
  const [open, setOpen] = useState(false);
  const [words, setWords] = useState('');
  const interviewId = e.interviewId;
  const ask = useMutation({
    mutationFn: () => {
      const text = words.trim();
      if (!interviewId) return Promise.reject(new Error('This interview cannot be changed from here'));
      return text ? api.askInterviewTimeChange(profileId, interviewId, text) : api.askInterviewTimeChange(profileId, interviewId);
    },
    onSuccess: () => {
      setOpen(false);
      void client.invalidateQueries({ queryKey: queryKeys.journey(profileId) });
      void client.invalidateQueries({ queryKey: queryKeys.home(profileId) });
    },
  });

  if (e.timeChangeRequested || ask.isSuccess) {
    return <Note tone="info">You asked to change the time. Our team will call you. Your time stays the same until then.</Note>;
  }
  if (!interviewId || !e.canAskTimeChange) return null;
  if (!open) return <Btn label="Cannot go? Ask to change the time" variant="line" onPress={() => setOpen(true)} testID="j6-change" />;
  return (
    <Card gap={10} testID="j6-change-form">
      <Txt v="h2">Ask to change the time</Txt>
      <Txt v="small" muted>Our team will call you to fix a new time. Your time stays the same until then.</Txt>
      <Input label="Tell us more (you can leave this empty)" value={words} onChangeText={setWords} maxLength={WORDS_MAX} multiline testID="j6-change-words" />
      {ask.isError ? <Note tone="bad">{timeChangeError(t, ask.error)}</Note> : null}
      <Row gap={8}>
        <Btn label="Go back" variant="line" flex disabled={ask.isPending} onPress={() => setOpen(false)} testID="j6-change-back" />
        <Btn label={ask.isPending ? 'Sending…' : 'Send request'} flex disabled={ask.isPending} onPress={() => ask.mutate()} testID="j6-change-send" />
      </Row>
    </Card>
  );
}

export default function LiveJ6Interview() {
  const nav = useNav();
  const { t } = useI18n();
  const params = useParams();
  const mine = useMyJourney();
  const now = useNow();

  const wanted = params.interviewId ?? null;
  const data = mine.data;
  const booked = data ? data.entries.filter((x) => x.kind === 'interview_booked') : [];
  // The interview asked for by its id; with no id, the next one ahead.
  const e = wanted ? (booked.find((x) => x.interviewId === wanted || x.id === wanted) ?? null) : data ? (upcomingInterviews(data, now)[0] ?? null) : null;
  const named = e ? businessOf(e) : null;
  const business = named === null ? null : asTyped(named);
  const address = e ? addressOf(e) : null;
  const all: [string, string | null][] = e
    ? [
        ['Job', e.trade],
        ['Salary', salaryWords(e)],
        ['Area', e.area],
        ['Address', address],
      ]
    : [];
  const facts = all.filter((row): row is [string, string] => !!row[1]);
  const kind = e ? interviewKind(e) : null;
  const directions = e ? directionsUrl(e) : null;
  const left = e ? leftWords(e.startsAt, now) : null;
  const payOn = usePaySwitch() === 'on';
  const meetings = useMeetingsOn();
  const waiting = waitingOf(mine.home, payOn, meetings);

  return (
    <Screen testID="j6-interview" header={<Header back kicker="Interview" title={business ?? e?.trade ?? 'Your interview'} />}>
      {mine.loading ? <Txt v="note" testID="j6-loading">Loading…</Txt> : null}

      {mine.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, mine.error)}</Note>
          <Btn label="Try again" variant="line" onPress={mine.retry} testID="j6-retry" />
        </>
      ) : null}

      {data && !e && mine.homeSettled ? (
        <>
          <Card gap={6} testID="j6-none">
            <Txt v="h2">{wanted ? 'This interview is not in your booked interviews now' : 'No interview is booked right now'}</Txt>
            <Txt v="small" muted>{wanted ? 'My jobs shows what happened to it.' : (waiting?.body ?? 'When you say yes to an interview offer, the interview shows here.')}</Txt>
          </Card>
          <Btn label="See my interviews" onPress={() => nav.go('J5Requests')} testID="j6-offers" />
          <Btn label="My jobs" variant="line" onPress={() => nav.go('J7MyJobs')} testID="j6-my-jobs" />
        </>
      ) : null}

      {e ? (
        <>
          <View testID="j6-when">
            <Hero gap={6}>
              {e.startsAt ? (
                <>
                  <Txt v="hs" w={600}>{formatDayIst(e.startsAt)}</Txt>
                  <Txt v="big" size={26} color={C.white}>{formatTimeIst(e.startsAt)}</Txt>
                  {left ? <Txt v="hs">{t2('Starts {left}', { left })}</Txt> : null}
                </>
              ) : (
                <Txt v="big" color={C.white}>The time is not fixed yet</Txt>
              )}
              {kind ? (
                <View style={{ alignSelf: 'flex-start', marginTop: 4 }}>
                  <Pill tone="white">{kind}</Pill>
                </View>
              ) : null}
            </Hero>
          </View>

          <Card gap={8} testID="j6-place">
            <Txt v="h2">{business ?? 'The details of the business are on their way'}</Txt>
            {facts.length > 0 ? (
              <Col>
                {facts.map(([k, v], i) => (
                  <DL key={k} k={k} v={v} last={i === facts.length - 1} />
                ))}
              </Col>
            ) : null}
            {e.interviewType === 'phone' && e.startsAt ? <Note tone="info">{t2('Keep your phone on and charged at {time}. No travel needed.', { time: formatTimeIst(e.startsAt) })}</Note> : null}
            {directions ? <Btn label="Directions" variant="sec2" d={ic.pin} onPress={() => void Linking.openURL(directions).catch(() => undefined)} testID="j6-directions" /> : null}
          </Card>

          <TimeChange profileId={mine.profileId} e={e} />

          <Txt v="tiny" muted center>If you cannot go, tell Laboura before the interview starts. Missing it without telling us counts as a warning.</Txt>

          <Btn label="I have a problem" variant="line" d={ic.warn} onPress={() => nav.go('Q3InterviewIssues')} testID="j6-problem" />
          <Btn label="Talk to Laboura" variant="line" d={ic.phone} onPress={() => nav.go('X2Help')} testID="j6-help" />
        </>
      ) : null}
    </Screen>
  );
}
