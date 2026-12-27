import { View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import type { SuitableJob } from '@/api/interest';
import type { Match } from '@/api/meetings';
import { queryKeys } from '@/api/queryClient';
import type { JobSeekerHome } from '@/api/types';
import { useI18n } from '@/i18n';
import { useNow } from '@/lib/useNow';
import { useSupport } from '@/screens/shared/useSupport';
import { asTyped, t2, t2Join } from '../i18n';
import { useNav, type V2Params, type V2Route } from '../nav';
import { Btn, Header, IconBtn, Li, List, Note, Screen, Sec, Tabs, Txt, ic } from '../ui';
import { DeletionCard, TermsChangedCard } from './accountParts';
import { payLine } from './bizParts';
import {
  EmptyCard, Happening, HomeJobCard, IconTile, JobFoundHero, Latest, NextInterview, Pairs, RefundPart, SeekerIdCard, nextMeeting, payRange, seekerFacts, useLatest, useSeekerDetails,
} from './designSeeker';
import { AddWorkButton, AlmostCards, JobsWaitingCard, isFeatureOff, jobTitle, listProblem, otherWorkTitle, splitFits, WaitsForYou, areaWords, useJobsAndPeople, useSuitableJobs } from './interestParts';
import { plainError, useMyJobSeeker } from './jobSeekerForm';
import { leftWords, whenIst } from './journeyParts';
import { fixedNext, interviewTold, matchWords, needsYou, useMatches } from './matchParts';
import { ProfileCard } from './profileCard';

/**
 * Job seeker home, connected (the remade J2Home on Laboura's real server), drawn as in the approved design: the ID card
 * in the header, "What's happening", the next interview, the latest alerts, a job found or a refund, the jobs that suit
 * the person in two columns, and the way to Laboura. Every value is the person's own or the server's; a piece without
 * one is not drawn. There is no list of sign-up steps and no fee here (owner, 25 and 26 Dec 2026): what is still to do
 * (permission, photo, ID check) is one small line, and the fee is asked only by the card of an interview that waits.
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

/** How many jobs the home shows before "See all": two rows of two. */
const HOME_JOBS = 4;

function JobsPart({ profileId, off, suitable, works }: { profileId: string; off: boolean; suitable: ReturnType<typeof useSuitableJobs>; works: readonly string[] }) {
  const nav = useNav();
  const { t } = useI18n();
  const { list, first, jobs } = suitable;
  if (profileId === '') return null;

  const card = (job: SuitableJob) => <HomeJobCard key={job.id} job={job} onOpen={() => nav.go('J4Job', { jobId: job.id })} />;

  // Nothing open in the person's work: the open jobs of other works, so Home is never a dead end.
  const others = jobs.length === 0 ? (first?.otherOpenings ?? []) : [];
  if (!off && first !== null && first.waiting === null && others.length > 0) {
    return (
      <>
        <Sec title="Jobs for you" link={t2('See all {n}', { n: others.length })} onLink={() => nav.replace('J3Jobs')} />
        <Txt v="small" w={700} testID="j2-other-title">{otherWorkTitle(works)}</Txt>
        <Pairs>
          {others.slice(0, HOME_JOBS).map((job) => (
            <View key={job.id} style={{ gap: 8, flexGrow: 1 }}>
              {card(job)}
              <AddWorkButton trade={job.trade} testID={`j2-add-${job.id}`} />
            </View>
          ))}
        </Pairs>
      </>
    );
  }

  if (off || (first !== null && first.waiting === null && jobs.length === 0)) {
    return (
      <>
        <Sec title="Jobs for you" />
        {off ? null : <AlmostCards almost={first?.almost ?? []} testID="j2-almost" />}
        <EmptyCard
          d={ic.briefcase}
          title={off ? 'Jobs that suit you will show here' : 'No job suits you right now'}
          body={off ? 'When a business wants to meet you, we tell you.' : first?.otherOpenings ? 'New jobs in your work will show here. We send you an alert.' : 'New jobs that suit your work, pay and area will show here.'}
          testID={off ? 'j2-jobs-off' : 'j2-jobs-empty'}
        >
          {off ? null : <Btn label="Edit my details" variant="line" size="sm" onPress={() => nav.go('J2fSalaryNudge')} testID="j2-jobs-details" />}
        </EmptyCard>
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
            <Btn label="Try again" variant="line" size="sm" onPress={() => void list.refetch()} testID="j2-jobs-retry" />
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
        <JobsWaitingCard waiting={first.waiting} testID="j2-jobs-waiting" />
      </>
    );
  }
  const [fitting, more] = splitFits(jobs);
  const top = fitting.slice(0, HOME_JOBS);
  const rest = more.slice(0, HOME_JOBS - top.length);
  const similar = (first.otherOpenings ?? []).slice(0, 2);
  return (
    <>
      <Sec title="Jobs for you" link={t2('See all {n}', { n: first.total })} onLink={() => nav.replace('J3Jobs')} />
      {/* The jobs are here on Home, so no card above sends the person to them (owner, 28 Dec 2026). */}
      {first.canSayInterested ? (
        <Txt v="small" muted testID="j2-jobs-free">
          {more.length > 0
            ? first.total === 1 ? '1 job open in your work. Looking and Interested are free.' : t2('{n} jobs open in your work. Looking and Interested are free.', { n: first.total })
            : first.total === 1 ? '1 job suits you. Looking and Interested are free.' : t2('{n} jobs suit you. Looking and Interested are free.', { n: first.total })}
        </Txt>
      ) : null}
      {top.length > 0 ? <Pairs>{top.map(card)}</Pairs> : null}
      {rest.length > 0 ? (
        <>
          {top.length > 0 ? <Sec title="More jobs in your work" /> : null}
          <Pairs>{rest.map(card)}</Pairs>
        </>
      ) : null}
      {similar.length > 0 ? (
        <>
          <Txt v="h2" testID="j2-similar">Similar work you can do</Txt>
          <Pairs>
            {similar.map((job) => (
              <View key={job.id} style={{ gap: 8, flexGrow: 1 }}>
                {card(job)}
                <AddWorkButton trade={job.trade} testID={`j2-add-${job.id}`} />
              </View>
            ))}
          </Pairs>
        </>
      ) : null}
    </>
  );
}

/** "Cook · BTM Layout · ₹15,000–18,000 a month": the job a card is about. */
function aboutJob(job: SuitableJob): string {
  const pay = payRange(job);
  return [jobTitle(job), areaWords(job.area), pay ? t2('{amount} a month', { amount: pay }) : null].filter(Boolean).join(' · ');
}

const HEADSET = 'M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1z';

export default function LiveJ2Home() {
  const nav = useNav();
  const { t } = useI18n();
  const api = useCustomerApi();
  const now = useNow();
  const me = useMyJobSeeker();
  const support = useSupport();
  const profileId = me.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' });
  const facts = seekerFacts(useSeekerDetails(profileId));
  const latest = useLatest(profileId);
  const { matches } = useMatches(profileId);
  const feature = useJobsAndPeople();
  const suitable = useSuitableJobs(profileId, feature === 'on');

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
  // Whatever else is on Home: a business that waits for this person's answer is always seen.
  const wantYou = off || placed || paused || !first?.canSayInterested ? [] : jobs.filter((job) => job.interest === 'other_side');

  const line = data ? leftToDo(data) : null;
  const hits = data?.guarantee.hits ?? 0;
  const talk = [support.phone, code ? t2('ID {code}', { code }) : null].filter(Boolean).join(' · ');
  // The pictures of the last list are larger when it has one row.
  const rowPic = line?.to === 'P1Pay' || (hits > 0 && !paused) ? 38 : 50;
  const go = (to: Go) => nav.go(to.screen, to.params);

  return (
    <Screen
      testID="j2-home"
      tabs={<Tabs kind="js" active="home" plain />}
      header={
        <Header
          title={data ? t2('Hello, {name}', { name: data.firstName }) : 'Home'}
          inline
          right={
            <>
              <IconBtn d={ic.help} label="Help" onPress={() => nav.go('X2Help')} />
              <IconBtn d={ic.bell} label="Alerts" dot={(latest?.unread ?? 0) > 0} onPress={() => nav.go('X1Alerts')} />
            </>
          }
        >
          {data ? (
            <>
              <SeekerIdCard
                name={facts.name ?? (data.firstName || (me.profile?.displayName ?? ''))}
                code={code}
                facts={facts}
                verified={data.steps.idCheck === 'done'}
                checking={idBeingChecked(data)}
                hasPhoto={data.steps.selfie === 'done'}
                photoUrl={data.photoUrl ?? null}
                onPress={() => nav.go('J2fSalaryNudge')}
              />
            </>
          ) : null}
        </Header>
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

          {wantYou[0] ? (
            <WaitsForYou
              pic="shop"
              title={wantYou.length === 1 ? 'A business is interested in you' : t2('{n} businesses are interested in you', { n: wantYou.length })}
              sub={wantYou.length === 1 ? aboutJob(wantYou[0]) : 'Tap to see the jobs'}
              onPress={() => (wantYou.length === 1 && wantYou[0] ? nav.go('J4Job', { jobId: wantYou[0].id }) : nav.replace('J3Jobs'))}
              testID="j2-wants-you"
            />
          ) : null}

          {/* A person who got the job sees that first. */}
          {placed ? <JobFoundHero profileId={profileId} /> : null}

          {news.map(({ id, buttonId, label, to, ...card }) => (
            <Happening key={id} {...card} testID={id} button={label && to ? { label, onPress: () => go(to), testID: buttonId ?? `${id}-go` } : null} />
          ))}
          {/* What is still to do comes near the top with its own button, and what is done has a tick (owner, 26 Dec 2026). */}
          {line && line.to === null ? (
            <Happening
              pill="Nothing to do now"
              waiting
              title={line.title}
              body={line.sub}
              done={[...(data.steps.selfie === 'done' ? ['Photo done'] : []), 'ID received']}
              button={{ label: 'Talk to Laboura', onPress: () => nav.go('X2Help'), testID: 'j2-left-help' }}
              testID="j2-left"
            />
          ) : null}
          {line?.to === 'J9Verify' ? (
            <Happening
              pill="Do this first"
              title={line.title}
              body={line.sub}
              done={data.steps.selfie === 'done' ? ['Photo done'] : []}
              button={{ label: 'Do it now', onPress: () => nav.go('J9Verify'), testID: 'j2-left-go' }}
              testID="j2-left"
            />
          ) : null}
          <ProfileCard profileId={profileId} home={data} detailsMissing={suitable.first?.waiting === 'details'} checking={idBeingChecked(data)} />

          {meeting ? (
            <NextInterview
              meeting={meeting}
              onAll={() => nav.go('J7MyJobs')}
              onOpen={() => (seen?.interview && !told ? nav.go('J6Interview', interviewId ? { interviewId } : undefined) : nav.go('J5Requests'))}
              testID="j2-interview"
            />
          ) : null}

          {latest ? <Latest items={latest.items} onAll={() => nav.go('X1Alerts')} /> : null}

          {data.refund ? <RefundPart refund={data.refund} /> : null}

          {/* No offer comes to a paused profile, and a person with a job is shown no other: the cards above say why. */}
          {paused || placed ? null : <JobsPart profileId={profileId} off={off} suitable={suitable} works={facts.trades} />}

          <List>
            {line?.to === 'P1Pay' ? (
              <Li left={<IconTile d={ic.rupee} tone="amber" size={rowPic} />} title={line.title} sub={line.sub} chevron onPress={() => nav.go('P1Pay')} testID="j2-left" />
            ) : null}
            {hits > 0 && !paused ? (
              <Li left={<IconTile d={ic.warn} tone="orange" size={rowPic} />} title={t2('Warnings: {n} of {max}', { n: hits, max: data.guarantee.maxHits })} sub="My jobs shows each one and its date" chevron onPress={() => nav.go('J7MyJobs')} testID="j2-warnings" />
            ) : null}
            <Li left={<IconTile d={HEADSET} size={rowPic} />} title="Talk to Laboura" sub={talk ? asTyped(talk) : 'Help, phone and email'} chevron last onPress={() => nav.go('X2Help')} testID="j2-help" />
          </List>
        </>
      ) : null}
    </Screen>
  );
}
