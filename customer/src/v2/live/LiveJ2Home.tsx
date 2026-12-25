import { useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { JobSeekerHome } from '@/api/types';
import { useI18n } from '@/i18n';
import { rupees } from '@/lib/money';
import { t2, t2Join } from '../i18n';
import { formatDayIst, formatTimeIst } from '../i18n/format';
import { useNav } from '../nav';
import { Btn, Card, Header, IconBtn, Li, List, Note, Screen, Sec, Tabs, Txt, ic } from '../ui';
import { DeletionCard, TermsChangedCard } from './accountParts';
import { JobsWaitingCard, isFeatureOff, listProblem, useJobsAndPeople, useSuitableJobs } from './interestParts';
import { plainError, useMyJobSeeker } from './jobSeekerForm';
import { JobCard } from './LiveJ3Jobs';
import { interviewTold, MatchNews, useMatches } from './matchParts';
import { useMeetingsOn, usePaySwitch } from './payParts';

/**
 * Job seeker home, connected (the remade J2Home on Laboura's real server): the normal home with its tabs, from the
 * first minute after sign-up (owner, 25 Dec 2026: no "sign-up not finished" list here, and no call button; the
 * call-back is under Help). It shows an offer or interview when there is one, the jobs that suit the person,
 * and the way to interviews and My jobs. What is still to do (permission, photo, ID check) is one small line; the ID
 * check itself is still needed before anyone goes to a business. Nothing made up: an empty part says it is empty.
 */

const when = (iso: string) => `${formatDayIst(iso)}, ${formatTimeIst(iso)}`;

export interface HomeNews {
  title: string;
  body: string | null;
  tone: 'good' | 'due';
}

/** What the person has to see first, from the server's own answer. Null: nothing has happened yet. */
export function newsOf(home: JobSeekerHome): HomeNews | null {
  if (home.interview) {
    return { title: 'Your interview is booked', body: `${when(home.interview.startsAt)} · ${home.interview.businessName} · ${home.interview.address}`, tone: 'good' };
  }
  if (home.offer) {
    return { title: 'A business wants to meet you', body: t2('Interview time: {when}. Say yes or no under Interviews.', { when: when(home.offer.startsAt) }), tone: 'due' };
  }
  if (home.interviewAccepted) {
    return { title: 'You said yes to an interview', body: t2('{when}. The details of the business are on their way.', { when: when(home.interviewAccepted.startsAt) }), tone: 'good' };
  }
  if (home.guarantee.status === 'placed') return { title: 'You have joined a job', body: null, tone: 'good' };
  if (home.guarantee.status === 'deactivated') {
    return { title: 'Your profile is paused', body: t2('Interview offers stop after {n} warnings. Talk to Laboura to know what to do next.', { n: home.guarantee.maxHits }), tone: 'due' };
  }
  // The server's note about why is for staff, and is never shown.
  if (home.stuckReason) return { title: 'Our team needs to talk to you', body: 'Open Help to call Laboura or to ask for a call.', tone: 'due' };
  return null;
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

/** The one small line about what is still to do. Null: nothing is. `payOn`: the fee can be paid in this app now. */
export function leftToDo(home: JobSeekerHome, payOn = false, feeWithInterview = false): SmallLine | null {
  if (home.guarantee.status === 'placed') return null;
  const left: string[] = [];
  if (home.steps.consent !== 'done') left.push('permission');
  if (home.steps.selfie !== 'done') left.push('photo');
  if (home.steps.idCheck !== 'done' && !idBeingChecked(home)) left.push('ID check');
  if (left.length > 0) {
    const last = t2(left[left.length - 1]!);
    const things = left.length > 1 ? t2('{first} and {last}', { first: t2Join(left.slice(0, -1)), last }) : last;
    return { title: t2('Your {things}', { things }), sub: feeWithInterview ? 'Do it now, and no interview has to wait for it' : 'Needed before you go to any business', to: 'J9Verify' };
  }
  if (idBeingChecked(home)) return { title: 'We have your ID', sub: 'You can use the app as usual. We tell you if anything else is needed.', to: null };
  if (home.payment.status === 'not_paid' && feeWithInterview) return null;
  if (home.payment.status === 'not_paid') return { title: t2('Your fee of {amount}', { amount: rupees(home.payment.amountPaise) }), sub: payOn ? 'Tap to see how to pay by UPI' : "Laboura's team will tell you how to pay. Nothing is charged in the app.", to: 'P1Pay' };
  if (home.payment.status === 'confirming') return { title: 'Your payment is being checked', sub: "Do not pay again. Our team is looking for it in Laboura's bank.", to: 'P1Pay' };
  return null;
}

/** Every step the server asks for before the team looks for a job (the fee counts from when it is being confirmed). */
export function stepsDone(home: JobSeekerHome): boolean {
  const s = home.steps;
  return s.consent === 'done' && s.selfie === 'done' && s.idCheck === 'done' && (s.payment === 'done' || home.payment.status !== 'not_paid');
}

/** How many jobs the home shows before "See all". */
const HOME_JOBS = 3;

function JobsPart({ profileId, paused, ready }: { profileId: string; paused: boolean; ready: boolean }) {
  const nav = useNav();
  const { t } = useI18n();
  const feature = useJobsAndPeople();
  const { list, first, jobs } = useSuitableJobs(profileId, feature === 'on');
  const off = feature === 'off' || isFeatureOff(list.error);
  const all = () => nav.replace('J3Jobs');

  // No offer comes to a paused profile, so nothing here says that jobs are being looked for. The card above says why.
  if (paused) return null;

  if (off) {
    return (
      <>
        <Sec title="Jobs for you" />
        <Card gap={6} testID="j2-jobs-off">
          <Txt v="lbl">No jobs to look through yet</Txt>
          <Txt v="small" muted>
            {ready
              ? 'Jobs that suit you will show here. When a business wants to meet you, it shows under Interviews.'
              : 'Jobs that suit you will show here when your sign-up steps below are done.'}
          </Txt>
        </Card>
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
  if (jobs.length === 0) {
    return (
      <>
        <Sec title="Jobs for you" />
        <Card gap={6} testID="j2-jobs-empty">
          <Txt v="lbl">No job suits you right now</Txt>
          <Txt v="small" muted>New jobs that suit your work, pay and area will show here.</Txt>
        </Card>
      </>
    );
  }
  return (
    <>
      <Sec title="Jobs for you" link={t2('See all {n}', { n: first.total })} onLink={all} />
      {jobs.slice(0, HOME_JOBS).map((job) => (
        <JobCard key={job.id} job={job} onOpen={() => nav.go('J4Job', { jobId: job.id })} />
      ))}
    </>
  );
}

export default function LiveJ2Home() {
  const payOn = usePaySwitch() === 'on';
  const feeWithInterview = useMeetingsOn();
  const nav = useNav();
  const { t } = useI18n();
  const api = useCustomerApi();
  const me = useMyJobSeeker();
  const profileId = me.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' });

  const data = home.data && home.data.kind === 'job_seeker' ? home.data : null;
  const wrongKind = home.data !== undefined && data === null;
  const loading = me.loading || (profileId !== '' && home.isLoading);
  const failed = !loading && (me.error !== null || home.isError || wrongKind);
  const code = data?.code ?? me.profile?.code ?? null;
  // A fixed interview of a match has its own card, with the details a tap away: it is not said twice.
  const { matches } = useMatches(profileId);
  // The jobs part already says "You have a job", with the way to it.
  const told = feeWithInterview && data?.guarantee.status === 'placed' && !data.interview && !data.offer;
  const news = data && !told ? newsOf(interviewTold(matches) ? { ...data, interview: null, interviewAccepted: null } : data) : null;
  // With paid interviews on, the fee is asked for only when an interview waits (its own card), never here.
  const line = data ? leftToDo(data, payOn, feeWithInterview) : null;
  const interview = data?.interview ?? null;

  return (
    <Screen
      testID="j2-home"
      tabs={<Tabs kind="js" active="home" plain />}
      header={
        <Header
          title={data ? t2('Hello, {name}', { name: data.firstName }) : 'Home'}
          sub={code ? t2('Laboura ID {code}', { code }) : undefined}
          right={
            <>
              <IconBtn d={ic.help} label="Help" onPress={() => nav.go('X2Help')} />
              <IconBtn d={ic.bell} label="Alerts" onPress={() => nav.go('X1Alerts')} />
            </>
          }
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
          <MatchNews side="job_seeker" profileId={profileId} testID="j2-match" />
          {news ? (
            <Card variant="focus" tone={news.tone} gap={6} testID="j2-news">
              <Txt v="h2">{news.title}</Txt>
              {news.body ? <Txt v="small" muted>{news.body}</Txt> : null}
              {interview ? (
                <Btn label="See your interview" size="sm" style={{ marginTop: 6 }} onPress={() => nav.go('J6Interview', interview.id ? { interviewId: interview.id } : undefined)} testID="j2-interview" />
              ) : data.offer ? (
                <Btn label="Answer the offer" size="sm" style={{ marginTop: 6 }} onPress={() => nav.go('J5Requests')} testID="j2-answer" />
              ) : null}
            </Card>
          ) : null}

          <JobsPart profileId={profileId} paused={data.guarantee.status === 'deactivated'} ready={stepsDone(data)} />

          <Sec title="Your interviews" />
          <List>
            <Li title="Interviews" sub="Your matches and interviews" chevron onPress={() => nav.go('J5Requests')} testID="j2-offers" />
            <Li title="My jobs" sub="Your offers, interviews and results" chevron last onPress={() => nav.go('J7MyJobs')} testID="j2-my-jobs" />
          </List>

          <List>
            {line ? <Li title={line.title} sub={line.sub} chevron={line.to !== null} onPress={line.to !== null ? () => nav.go(line.to!) : undefined} testID="j2-left" /> : null}
            <Li title="Talk to Laboura" sub="Help, phone and email" chevron last onPress={() => nav.go('X2Help')} testID="j2-help" />
          </List>
        </>
      ) : null}
    </Screen>
  );
}
