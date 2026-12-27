import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SuitableJob } from '@/api/interest';
import type { Match } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import type { JobSeekerHome } from '@/api/types';
import { useI18n } from '@/i18n';
import { useNow } from '@/lib/useNow';
import { useSupport } from '@/screens/shared/useSupport';
import { View } from 'react-native';
import { asTyped, t2, t2Join } from '../i18n';
import { useNav, type V2Params, type V2Route } from '../nav';
import { RateLink } from '../board';
import { Btn, Note, Screen, Sec, Tabs, Txt } from '../ui';
import { DeletionCard, TermsChangedCard } from './accountParts';
import { payLine } from './bizParts';
import { Calm, JobBoard, JobFoundHero, JobRow, Latest, NewsPlate, NextInterview, RefundPart, idWords, nextMeeting, useLatest } from './designSeeker';
import { HomeTop } from './homeTop';
import { AlmostCards, JobsWaitingCard, ProblemLine, interestProblem, isFeatureOff, listProblem, useJobInterest, useJobsAndPeople, useSuitableJobs } from './interestParts';
import { plainError, useMyJobSeeker } from './jobSeekerForm';
import { leftWords, whenIst } from './journeyParts';
import { fixedNext, interviewTold, matchWords, needsYou, useMatches } from './matchParts';

/**
 * Job seeker home, connected (GET /me/profiles/:id/home), in the Wanted Board look: whose Home it is on top, then the one
 * thing that needs an answer on a navy plate, the first job that suits as a big blue board with its Interested button
 * (or the board of the fixed interview), more jobs as boards in a row, the latest alerts and the ways on. Every value is
 * the person's own or the server's; a piece without one is not drawn. There is no list of sign-up steps and no fee here
 * (owner, 25 and 26 Dec 2026): what is still to do (permission, photo, ID check) is one plate, and the fee is asked only
 * by an interview that waits. The page has one gold button: the first of the plate, the board and the way to the interview.
 */

interface Go {
  screen: V2Route;
  params?: V2Params;
}

export interface HomeNews {
  /** The card's testID, and the button's. */
  id: string;
  buttonId?: string;
  title: string;
  about?: string | null;
  body: string | null;
  tone?: 'good' | 'due';
  /** How long there is for it. */
  when?: string | null;
  label?: string;
  to?: Go;
}

/** What Home itself reports and the person has to see first. Null: nothing. An interview, a job and a refund have cards of their own. */
export function newsOf(home: JobSeekerHome): HomeNews | null {
  if (home.guarantee.status === 'deactivated') {
    return { id: 'j2-news', title: 'Your profile is paused', body: t2('Interview offers stop after {n} warnings. Talk to Laboura to know what to do next.', { n: home.guarantee.maxHits }), tone: 'due', label: 'Talk to Laboura', to: { screen: 'X2Help' }, buttonId: 'j2-news-help' };
  }
  if (home.offer) {
    return {
      id: 'j2-news', title: 'A business wants to meet you', body: t2('Interview time: {when}. Say yes or no under Interviews.', { when: whenIst(home.offer.startsAt) }), tone: 'due',
      when: t2('Reply by {when}', { when: whenIst(home.offer.replyDueAt) }), label: 'Answer the offer', to: { screen: 'J5Requests' }, buttonId: 'j2-answer',
    };
  }
  if (home.interviewAccepted) {
    return { id: 'j2-news', title: 'You said yes to an interview', body: t2('{when}. The details of the business are on their way.', { when: whenIst(home.interviewAccepted.startsAt) }), tone: 'good' };
  }
  if (home.interviewTimePassed) return { id: 'j2-news', title: 'Your interview needs a new time', body: 'You said yes after its time had passed. Our team will call you with a new time.', tone: 'due' };
  // The server's note about why is for staff, and is never shown.
  if (home.stuckReason && home.guarantee.status !== 'placed') return { id: 'j2-news', title: 'We would like to talk to you', body: 'Open Help to call Laboura or to ask for a call.', tone: 'due', label: 'Talk to Laboura', to: { screen: 'X2Help' }, buttonId: 'j2-news-help' };
  return null;
}

const stateOf = (m: Match): string => m.meeting?.state ?? 'none';
const endOf = (m: Match): number => (m.meeting?.payBy ? Date.parse(m.meeting.payBy) || Infinity : Infinity);
/** A match where the other side, or our team, is next. */
const WAITS = ['none', 'waiting_business', 'waiting_other_answer', 'check', 'selected'];

/** The match that comes first: one that waits for this person (an answer to give, then the shortest time left), else one that is on its way. */
export function matchNews(matches: Match[], now: number, placed = false): HomeNews | null {
  const jobOf = ({ job }: Match): string | null => {
    const pay = payLine({ ...job, salaryPeriod: job.salaryPeriod === 'daily' ? 'daily' : 'monthly' });
    return t2Join([job.trade, job.area, pay], ' · ') || null;
  };
  const first = (m: Match) => (stateOf(m) === 'answer_due' ? 0 : 1);
  const due = matches.filter((m) => needsYou(m, 'job_seeker')).sort((a, b) => first(a) - first(b) || (endOf(a) === endOf(b) ? 0 : endOf(a) - endOf(b)))[0];
  if (due) {
    const answer = stateOf(due) === 'answer_due';
    const needs = due.meeting?.needs;
    const confirm = stateOf(due) === 'accepted' && (needs?.payment === true || needs?.idCheck === true);
    return {
      id: 'j2-match', buttonId: 'j2-match-go', tone: 'due', about: jobOf(due), to: { screen: 'J5Requests' },
      title: answer ? 'How did the interview go?' : confirm ? 'Confirm your interview' : 'An interview is waiting for you',
      body: answer ? 'Tell us: Selected or Not selected.' : (matchWords('job_seeker', due, now).body ?? 'See what to do next.'),
      when: answer ? null : leftWords(due.meeting?.payBy ?? null, now),
      label: answer ? 'Give your answer' : 'See the next step',
    };
  }
  const waits = matches.find((m) => WAITS.includes(stateOf(m)) && !(placed && stateOf(m) === 'selected'));
  if (!waits) return null;
  const words = matchWords('job_seeker', waits, now);
  return { id: 'j2-match-waiting', buttonId: 'j2-match-go', tone: 'good', title: words.pill, about: jobOf(waits), body: words.body, label: 'See my interviews', to: { screen: 'J5Requests' } };
}

/** A Team Lead is looking at the ID: the person has done their part. */
function idBeingChecked(home: JobSeekerHome): boolean {
  return home.steps.idCheck !== 'done' && (home.idWaitingForTeamLead === true || home.idPartlyVerified === true) && home.anotherIdRequested !== true;
}

export interface SmallLine {
  title: string;
  sub: string;
  to: 'J9Verify' | 'P1Pay' | null;
}

/** The one small line about what is still to do. Null: nothing is. A fee that is not paid is never "to do": only an interview that waits asks for it. */
export function leftToDo(home: JobSeekerHome): SmallLine | null {
  if (home.guarantee.status === 'placed') return null;
  const left: string[] = [];
  if (home.steps.consent !== 'done') left.push('permission');
  if (home.steps.selfie !== 'done') left.push('photo');
  if (home.steps.idCheck !== 'done' && !idBeingChecked(home)) left.push('ID check');
  if (left.length > 0) {
    const last = t2(left[left.length - 1]!);
    const things = left.length > 1 ? t2('{first} and {last}', { first: t2Join(left.slice(0, -1)), last }) : last;
    return { title: t2('Your {things}', { things }), sub: 'Finish it now and be ready for your first interview', to: 'J9Verify' };
  }
  if (idBeingChecked(home)) return { title: 'Your ID is being checked', sub: home.idPartlyVerified ? 'Your Aadhaar is genuine. Its name is written differently from the name you gave, so our team is checking it.' : 'Our team is checking the ID you sent. We tell you here when it is done.', to: null };
  if (home.payment.status === 'confirming') return { title: 'Your payment is being checked', sub: "Do not pay again. Our team is looking for it in Laboura's bank.", to: 'P1Pay' };
  return null;
}

/** How many jobs the home shows before "See all": the big board and three in the row. */
const HOME_JOBS = 4;

/** The jobs part while there is no job to paint: switched off, none that suits, loading, an error, or a step that is needed first. */
function NoJobs({ profileId, off, suitable, quiet }: { profileId: string; off: boolean; suitable: ReturnType<typeof useSuitableJobs>; quiet: boolean }) {
  const nav = useNav();
  const { t } = useI18n();
  const { list, first, jobs } = suitable;
  if (profileId === '') return null;

  if (off || (first !== null && first.waiting === null && jobs.length === 0)) {
    return (
      <>
        <Sec title="Jobs for you" />
        {off ? null : <AlmostCards almost={first?.almost ?? []} testID="j2-almost" />}
        <Calm
          title={off ? 'Jobs that suit you will show here' : 'No job suits you right now'}
          body={off ? 'When a business wants to meet you, we tell you.' : 'New jobs that suit your work, pay and area will show here.'}
          testID={off ? 'j2-jobs-off' : 'j2-jobs-empty'}
        >
          {off ? null : <Btn label="Edit my details" variant="line" onPress={() => nav.go('J2fSalaryNudge')} style={{ marginTop: 6 }} testID="j2-jobs-details" />}
        </Calm>
      </>
    );
  }
  if (first === null) {
    return (
      <>
        <Sec title="Jobs for you" />
        {list.error !== null ? (
          <>
            <Note tone="bad">{listProblem(t, list.error)}</Note>
            <Btn label="Try again" variant="line" onPress={() => void list.refetch()} testID="j2-jobs-retry" />
          </>
        ) : (
          <Txt v="note" testID="j2-jobs-loading">Loading…</Txt>
        )}
      </>
    );
  }
  if (first.waiting !== null) {
    return (
      <>
        <Sec title="Jobs for you" />
        <JobsWaitingCard waiting={first.waiting} quiet={quiet} testID="j2-jobs-waiting" />
      </>
    );
  }
  return null;
}

export default function LiveJ2Home() {
  const nav = useNav();
  const { t } = useI18n();
  const api = useCustomerApi();
  const now = useNow();
  const me = useMyJobSeeker();
  const support = useSupport();
  const profileId = me.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' });
  const latest = useLatest(profileId);
  const { matches } = useMatches(profileId);
  const feature = useJobsAndPeople();
  const suitable = useSuitableJobs(profileId, feature === 'on');
  const interest = useJobInterest(profileId);

  const data = home.data && home.data.kind === 'job_seeker' ? home.data : null;
  const wrongKind = home.data !== undefined && data === null;
  const loading = me.loading || (profileId !== '' && home.isLoading);
  const failed = !loading && (me.error !== null || home.isError || wrongKind);
  const code = data?.code ?? me.profile?.code ?? null;

  const placed = data?.guarantee.status === 'placed';
  const paused = data?.guarantee.status === 'deactivated';
  // A fixed interview of a match says everything about itself: what Home reports about the same one is not said twice.
  const told = interviewTold(matches);
  const seen = data && told ? { ...data, interview: null, interviewAccepted: null } : data;
  const meeting = seen ? nextMeeting(seen, fixedNext(matches)) : null;
  const interviewId = seen?.interview?.id;
  const news = seen ? [matchNews(matches, now, placed), newsOf(seen)].filter((x): x is HomeNews => x !== null) : [];

  const off = feature === 'off' || isFeatureOff(suitable.list.error);
  const { first, jobs } = suitable;
  const listed = !off && !paused && !placed && first !== null && first.waiting === null && jobs.length > 0;
  const quiet = data !== null && news.length === 0 && meeting === null && !placed && !data.refund;
  const canLook = quiet && listed && first.canSayInterested;
  const total = first?.total ?? jobs.length;
  // The job a business already wants this person for comes first, then one that still waits for an answer.
  const wantsYou = canLook ? (jobs.find((job) => job.interest === 'other_side') ?? null) : null;
  // A job just answered here stays in front, so the board does not change under the finger.
  const answered = interest.kept ? jobs.find((job) => job.id === interest.kept?.id) : undefined;
  const front = listed ? (answered ?? wantsYou ?? (canLook ? jobs.find((job) => job.interest === 'none') : undefined) ?? jobs[0] ?? null) : null;
  const more = listed ? jobs.filter((job) => job !== front).slice(0, HOME_JOBS - 1) : [];
  const canSay = canLook && front !== null && (front.interest === 'none' || front.interest === 'other_side');

  const line = data ? leftToDo(data) : null;
  const hits = data?.guarantee.hits ?? 0;
  const go = (to: Go) => nav.go(to.screen, to.params);
  const openJob = (job: SuitableJob) => nav.go('J4Job', { jobId: job.id });

  // One gold button on the page: the first of these that is there.
  const gold = news.some((n) => n.tone === 'due' && n.label && n.to) ? 'news' : line?.to === 'J9Verify' ? 'left' : canSay ? 'job' : meeting ? 'interview' : null;
  const firstNews = news.find((n) => n.tone === 'due' && n.label && n.to)?.id;

  return (
    <Screen
      testID="j2-home"
      tabs={<Tabs kind="js" active="home" plain />}
      header={
        <HomeTop
          name={data ? t2('Hello, {name}', { name: data.firstName }) : t2('Home')}
          sub={data ? [t2(idWords(data.steps.idCheck === 'done', idBeingChecked(data))), code ? t2('ID {code}', { code }) : null].filter(Boolean).join(' · ') : null}
          onPress={data ? () => nav.go('J2fSalaryNudge') : undefined}
          testID="j2-id-card"
        />
      }
    >
      {loading ? <Txt v="note" testID="j2-loading">Loading…</Txt> : null}

      {failed ? (
        <>
          <Note tone="bad">{plainError(t, me.error ?? home.error)}</Note>
          <Btn label="Try again" variant="line" onPress={() => (me.error !== null ? me.retry() : void home.refetch())} testID="j2-retry" />
        </>
      ) : null}

      {data ? (
        <>
          <DeletionCard />
          <TermsChangedCard kind="job_seeker" needed={home.data?.legal?.needsReconsent === true} />

          {/* A person who got the job sees that first. */}
          {placed ? <JobFoundHero profileId={profileId} /> : null}

          {news.map(({ id, buttonId, label, to, tone, ...card }) => (
            <NewsPlate
              key={id}
              {...card}
              pill={tone !== 'due' ? undefined : paused && id === 'j2-news' ? 'Paused' : 'Needs you now'}
              stopped={paused && id === 'j2-news'}
              calm={tone !== 'due'}
              main={gold === 'news' && id === firstNews}
              testID={id}
              button={label && to ? { label, onPress: () => go(to), testID: buttonId ?? `${id}-go` } : null}
            />
          ))}
          {/* What is still to do comes near the top with its own button, and what is done has a tick (owner, 26 Dec 2026). */}
          {line && line.to === null ? (
            <NewsPlate
              calm
              title={line.title}
              body={line.sub}
              done={[...(data.steps.selfie === 'done' ? ['Photo done'] : []), 'ID received']}
              button={{ label: 'Talk to Laboura', onPress: () => nav.go('X2Help'), testID: 'j2-left-help' }}
              testID="j2-left"
            />
          ) : null}
          {line?.to === 'J9Verify' ? (
            <NewsPlate
              pill="Do this first"
              title={line.title}
              body={line.sub}
              done={data.steps.selfie === 'done' ? ['Photo done'] : []}
              main={gold === 'left'}
              button={{ label: 'Do it now', onPress: () => nav.go('J9Verify'), testID: 'j2-left-go' }}
              testID="j2-left"
            />
          ) : null}

          {meeting ? (
            <NextInterview
              meeting={meeting}
              main={gold === 'interview'}
              onAll={() => nav.go('J7MyJobs')}
              onOpen={() => (seen?.interview && !told ? nav.go('J6Interview', interviewId ? { interviewId } : undefined) : nav.go('J5Requests'))}
              testID="j2-interview"
            />
          ) : null}

          {/* No offer comes to a paused profile, and a person with a job is shown no other: the plates above say why. */}
          {front ? (
            <>
              <View style={{ gap: 10 }} testID={front === wantsYou ? 'j2-wants-you' : canLook ? 'j2-next' : undefined}>
                <JobBoard job={front} big onOpen={() => openJob(front)} testID={`j2-job-${front.id}`}>
                  {canSay ? (
                    <View style={{ gap: 8, marginTop: 12 }}>
                      <Btn label={interest.busy ? 'Sending…' : "I'm interested"} variant={gold === 'job' ? 'primary' : 'line'} disabled={interest.busy} onPress={() => interest.say(front)} testID="j2-interested" />
                      <Txt v="tiny">It is free. You can take it back until the business also says yes.</Txt>
                    </View>
                  ) : (
                    <Txt v="link" style={{ marginTop: 10 }}>See this job</Txt>
                  )}
                </JobBoard>
                {interest.error === null ? null : <ProblemLine text={interestProblem(t, interest.error, 'job_seeker')} testID="j2-problem" />}
              </View>
              {more.length > 0 || total > 1 ? (
                <Sec title={more.length > 0 ? t2(total - 1 === 1 ? '1 more job suits you' : '{n} more jobs suit you', { n: total - 1 }) : t2('Jobs for you')} link={t2('See all {n}', { n: total })} onLink={() => nav.replace('J3Jobs')} />
              ) : null}
              {more.length > 0 ? <JobRow jobs={more} onOpen={openJob} /> : null}
            </>
          ) : paused || placed || (meeting !== null && first?.waiting === 'offer_open') ? null : (
            <NoJobs profileId={profileId} off={off} suitable={suitable} quiet={gold !== null} />
          )}

          {latest ? <Latest items={latest.items} onAll={() => nav.go('X1Alerts')} /> : null}

          {data.refund ? <RefundPart refund={data.refund} /> : null}

          <View style={{ marginTop: 6 }}>
            {line?.to === 'P1Pay' ? <RateLink k={line.title} onPress={() => nav.go('P1Pay')} testID="j2-left" /> : null}
            {line?.to === 'P1Pay' ? <Txt v="tiny" muted>{line.sub}</Txt> : null}
            {hits > 0 && !paused ? <RateLink k={t2('Warnings: {n} of {max}', { n: hits, max: data.guarantee.maxHits })} onPress={() => nav.go('J7MyJobs')} testID="j2-warnings" /> : null}
            <RateLink k="Talk to Laboura" v={support.phone ? asTyped(support.phone) : undefined} onPress={() => nav.go('X2Help')} testID="j2-help" />
          </View>
        </>
      ) : null}
    </Screen>
  );
}
