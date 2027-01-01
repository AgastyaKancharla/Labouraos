import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { JourneyEntry } from '@/api/types';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { useNow } from '@/lib/useNow';
import { asTyped, t2 } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav, useParams } from '../nav';
import { Btn, C, Card, Glass, Header, Hero, Input, Note, Pill, Row, Screen, Txt, ic } from '../ui';
import { EmptyVisits, FactRows, PlaceBlock, VisitHero } from './designVisits';
import { addressOf, businessOf, directionsUrl, interviewKind, jobLine, resultDue, salaryWords, timeChangeError, upcomingInterviews, useMyJourney, waitingOf, whenIst } from './journeyParts';
import { fixedNext, useMatches, visitOf } from './matchParts';
import { plainError } from './jobSeekerForm';

/**
 * One interview, connected (the remade J6Interview on Laboura's real server): the day and time, the place with
 * directions as the server sends it once the interview is booked, a real "ask to change the time" (a request to Laboura's
 * team, who call back; the time does not change by itself), and the result when the server has one. The server sends no
 * travel time, check-in or list of things to bring, so none is drawn.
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
  if (!open) return <Btn label="Cannot go? Ask to change the time" variant="line" d={ic.clock} onPress={() => setOpen(true)} testID="j6-change" />;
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

/** What came of the interview, as the server recorded it. */
function ResultPart({ e }: { e: JourneyEntry }) {
  const nav = useNav();
  if (e.result === 'selected') {
    return (
      <View testID="j6-result">
        <Hero tone="good" gap={12}>
          <Pill tone="white">Result</Pill>
          <Txt v="big" size={24} color={C.white}>You are selected</Txt>
          {e.joiningDate || e.selectedSalaryPaise ? (
            <Row gap={10} align="stretch">
              {e.joiningDate ? <Glass label="First day" value={formatDayIst(e.joiningDate)} /> : null}
              {e.selectedSalaryPaise ? <Glass label="Salary" value={rupees(e.selectedSalaryPaise)} /> : null}
            </Row>
          ) : null}
          <Txt v="hs">Congratulations! Laboura tells you the next step for joining.</Txt>
        </Hero>
      </View>
    );
  }
  return (
    <Card gap={10} testID="j6-result">
      <Pill tone={e.result === 'not_selected' ? 'grey' : 'amber'}>{e.result === 'not_selected' ? 'Not selected' : 'Waiting for the result'}</Pill>
      <Txt v="small" muted>{e.result === 'not_selected' ? 'Not selected this time. This is not a warning.' : 'The result shows here and under My jobs when the business gives it.'}</Txt>
      {e.result === 'not_selected' ? <Btn label="See jobs" variant="sec2" size="sm" onPress={() => nav.go('J3Jobs')} testID="j6-more-jobs" /> : null}
    </Card>
  );
}

export default function LiveJ6Interview() {
  const nav = useNav();
  const { t } = useI18n();
  const params = useParams();
  const mine = useMyJourney();
  const { on: meetings, list, matches } = useMatches(mine.profileId);
  const now = useNow();

  const wanted = params.interviewId ?? null;
  // An interview opened from the card of a match is asked for by its time: the match does not carry the interview's id.
  const at = params.at ? Date.parse(params.at) : NaN;
  const data = mine.data;
  const booked = data ? data.entries.filter((x) => x.kind === 'interview_booked') : [];
  const matchAt = (ms: number) => matches.find((m) => m.meeting?.startsAt && Date.parse(m.meeting.startsAt) === ms) ?? null;
  const nextMatch = Number.isNaN(at) ? fixedNext(matches) : matchAt(at);
  const fromMatch = nextMatch ? visitOf(nextMatch) : null;
  const next = data ? (Number.isNaN(at) ? upcomingInterviews(data, now)[0] : booked.find((x) => x.startsAt && Date.parse(x.startsAt) === at)) : undefined;
  // The interview asked for; with no id and no time, the next one ahead.
  const e = !data ? null : wanted ? (booked.find((x) => x.interviewId === wanted || x.id === wanted) ?? null) : (next ?? fromMatch);
  const over = data && wanted && !e ? (data.entries.find((x) => x.kind === 'interview_done' && x.interviewId === wanted) ?? null) : null;
  const visit = e ?? over;
  const named = visit ? businessOf(visit) : null;
  const address = visit ? addressOf(visit) : null;
  const directions = e ? directionsUrl(e) : null;
  const contact = e?.startsAt ? (matchAt(Date.parse(e.startsAt))?.place?.contactPerson ?? null) : null;
  const ready = mine.homeSettled && !list.isLoading;
  const waiting = waitingOf(mine.home, meetings);
  const done = over !== null || (e !== null && resultDue(e, now));

  return (
    <Screen testID="j6-interview" header={<Header back kicker="Interview" title={visit ? jobLine(visit) : 'Your interview'} />}>
      {mine.loading ? <Txt v="note" testID="j6-loading">Loading…</Txt> : null}

      {mine.error !== null ? (
        <>
          <Note tone="bad">{plainError(t, mine.error)}</Note>
          <Btn label="Try again" variant="line" onPress={mine.retry} testID="j6-retry" />
        </>
      ) : null}

      {data && !visit && ready ? (
        <>
          <EmptyVisits
            waiting={wanted ? { ...waiting, paused: false, checks: null } : waiting}
            title={wanted ? 'This interview is not in your booked interviews now' : 'No interview is booked right now'}
            body={wanted ? 'My jobs shows what happened to it.' : undefined}
            testID="j6-none"
          />
          <Btn label="See my interviews" onPress={() => nav.go('J5Requests')} testID="j6-offers" />
          <Btn label="My jobs" variant="line" onPress={() => nav.go('J7MyJobs')} testID="j6-my-jobs" />
        </>
      ) : null}

      {visit ? (
        <>
          {done ? <ResultPart e={over ?? visit} /> : <VisitHero startsAt={visit.startsAt} kind={interviewKind(visit)} now={now} testID="j6-when" />}

          <Card gap={0} testID="j6-place">
            <PlaceBlock
              name={named === null ? 'The details of the business are on their way' : asTyped(named)}
              address={address}
              contact={contact}
              pin={visit.latitude !== null && visit.longitude !== null ? { latitude: visit.latitude, longitude: visit.longitude } : null}
              onDirections={directions ? () => void Linking.openURL(directions).catch(() => undefined) : undefined}
              directionsID="j6-directions"
              beside={<Btn label="Talk to Laboura" variant="green" size="sm" d={ic.phone} flex onPress={() => nav.go('X2Help')} testID="j6-help" />}
            />
          </Card>

          <View testID="j6-job">
            <FactRows
              rows={[
                { k: 'Job', v: visit.trade },
                { k: 'Salary', v: salaryWords(visit), pay: true },
                { k: 'Area', v: visit.area },
                { k: 'Interview', v: done && visit.startsAt ? whenIst(visit.startsAt) : null },
              ]}
            />
          </View>

          {e && !done ? (
            <>
              {e.interviewType === 'phone' && e.startsAt ? (
                <Card variant="soft">
                  <Txt v="h2">Good to know</Txt>
                  <Txt v="small">{t2('Keep your phone on and charged at {time}. No travel needed.', { time: formatTimeIst(e.startsAt) })}</Txt>
                </Card>
              ) : null}
              <TimeChange profileId={mine.profileId} e={e} />
              <Txt v="tiny" muted center>If you cannot go, tell Laboura before the interview starts. Missing it without telling us counts as a warning.</Txt>
            </>
          ) : null}
          <Btn label="I have a problem or feel unsafe" variant="lineDanger" d={ic.warn} onPress={() => nav.go('Q3InterviewIssues', visit.startsAt ? { at: visit.startsAt } : undefined)} testID="j6-problem" />
        </>
      ) : null}
    </Screen>
  );
}
