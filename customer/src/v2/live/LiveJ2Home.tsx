import { useMutation, useQuery } from '@tanstack/react-query';
import { useCustomerApi } from '@/api/ApiProvider';
import { queryKeys } from '@/api/queryClient';
import type { JobSeekerHome, StepState } from '@/api/types';
import { useI18n } from '@/i18n';
import { formatDayIst, formatTimeIst } from '@/lib/format';
import { rupees } from '@/lib/money';
import { useNav } from '../nav';
import { Btn, Card, Col, DL, Header, IconBtn, Li, List, Note, Screen, Txt, ic } from '../ui';
import { useJobsAndPeople } from './interestParts';
import { plainError, useMyJobSeeker } from './jobSeekerForm';

/**
 * Job seeker home, connected (the remade J2Home on Laboura's real server), and modest: the person's
 * name and Laboura ID, where the sign-up stands as the server says it, what happens next, a real
 * "Request a call back", and the way to Jobs for you, Interview offers, My jobs, Me and Help. No jobs, counts,
 * badges or money are drawn here: the jobs are on their own screen, and nothing is paid in this build.
 */

/** The server's "in progress" only means "this is the next step": nothing was saved for it yet. */
const STEP_WORDS: Record<StepState, string> = { done: 'Done', in_progress: 'Not done yet', not_started: 'Not done yet' };

/** The ID check, with the one state that really is under way: a Team Lead is looking at it. */
function idBeingChecked(home: JobSeekerHome): boolean {
  return home.steps.idCheck !== 'done' && (home.idWaitingForTeamLead === true || home.idPartlyVerified === true) && home.anotherIdRequested !== true;
}
const FEE_WORDS: Record<Exclude<JobSeekerHome['payment']['status'], 'not_paid'>, string> = { confirming: 'Being confirmed', paid: 'Paid' };

const when = (iso: string) => `${formatDayIst(iso)}, ${formatTimeIst(iso)}`;

interface Standing {
  title: string;
  body: string | null;
  tone: 'good' | 'due' | undefined;
}

/** Permission, photo and ID check can be done in the app; true while one of them is left. */
export function canFinishHere(home: JobSeekerHome): boolean {
  const s = home.steps;
  return s.consent !== 'done' || s.selfie !== 'done' || (s.idCheck !== 'done' && !idBeingChecked(home));
}

/** Where the person stands, in plain words, from the server's own answer. */
export function standingOf(home: JobSeekerHome, teamWillCall: boolean): Standing {
  if (home.interview) {
    return { title: 'Your interview is booked', body: `${when(home.interview.startsAt)} · ${home.interview.businessName} · ${home.interview.address}`, tone: 'good' };
  }
  if (home.offer) {
    return { title: 'A business wants to meet you', body: `Interview time: ${when(home.offer.startsAt)}. Say yes or no under Interview offers.`, tone: 'due' };
  }
  if (home.interviewAccepted) {
    return { title: 'You said yes to an interview', body: `${when(home.interviewAccepted.startsAt)}. The details of the business are on their way.`, tone: 'good' };
  }
  if (home.guarantee.status === 'placed') return { title: 'You have joined a job', body: null, tone: 'good' };
  const s = home.steps;
  if (!canFinishHere(home) && idBeingChecked(home)) {
    return { title: 'Laboura is checking your ID', body: 'You have done your part. Our team looks at your ID and will tell you if they need anything else.', tone: 'good' };
  }
  if (!canFinishHere(home) && s.profile === 'done') {
    if (home.payment.status === 'not_paid') {
      return { title: 'Only the fee is left', body: 'Paying in this app is coming soon, so nothing is paid here. Ask for a call below and our team will tell you the next step.', tone: 'due' };
    }
    return { title: 'Your sign-up is complete', body: null, tone: 'good' };
  }
  if (home.stuckReason) {
    return { title: 'Our team needs to talk to you', body: 'Something in your sign-up needs a call with our team. Ask for a call below.', tone: 'due' };
  }
  return {
    title: 'Your sign-up is not finished yet',
    body: teamWillCall
      ? 'Finish your permission, photo and ID check here. Laboura\'s team can also help you on a call.'
      : 'Finish your permission, photo and ID check here. If you get stuck, ask for a call below.',
    tone: undefined,
  };
}

export default function LiveJ2Home() {
  const nav = useNav();
  const { t } = useI18n();
  const api = useCustomerApi();
  const me = useMyJobSeeker();
  const jobs = useJobsAndPeople();
  const profileId = me.profile?.id ?? '';
  const home = useQuery({ queryKey: queryKeys.home(profileId), queryFn: () => api.home(profileId), enabled: profileId !== '' });
  // A real request to Laboura's team (POST /me/callback-requests); one open request at a time on the server.
  const callback = useMutation({ mutationFn: () => api.requestCallback({ profileId, topic: 'registration', when: 'now', from: null, to: null }) });

  const data = home.data && home.data.kind === 'job_seeker' ? home.data : null;
  const wrongKind = home.data !== undefined && data === null;
  const loading = me.loading || (profileId !== '' && home.isLoading);
  const failed = !loading && (me.error !== null || home.isError || wrongKind);
  const code = data?.code ?? me.profile?.code ?? null;
  const standing = data ? standingOf(data, me.account?.contactMe === true) : null;
  const interview = data?.interview ?? null;

  return (
    <Screen
      testID="j2-home"
      header={
        <Header
          title={data ? `Hello, ${data.firstName}` : 'Home'}
          sub={code ? `Laboura ID ${code}` : undefined}
          right={
            <>
              <IconBtn d={ic.help} label="Help" onPress={() => nav.go('X2Help')} />
              <IconBtn d={ic.user} label="Me" onPress={() => nav.go('J8Me')} />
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

      {data && standing ? (
        <>
          <Card variant="focus" tone={standing.tone} gap={6} testID="j2-standing">
            <Txt v="h2">{standing.title}</Txt>
            {standing.body ? <Txt v="small" muted>{standing.body}</Txt> : null}
            {interview ? (
              <Btn label="See your interview" size="sm" style={{ marginTop: 6 }} onPress={() => nav.go('J6Interview', interview.id ? { interviewId: interview.id } : undefined)} testID="j2-interview" />
            ) : data.offer ? (
              <Btn label="Answer the offer" size="sm" style={{ marginTop: 6 }} onPress={() => nav.go('J5Requests')} testID="j2-answer" />
            ) : canFinishHere(data) && data.guarantee.status !== 'placed' ? (
              <Btn label="Finish my sign-up" size="sm" style={{ marginTop: 6 }} onPress={() => nav.go('J9Verify')} testID="j2-finish" />
            ) : null}
          </Card>

          <Card gap={0} testID="j2-steps">
            <Txt v="lbl" style={{ marginBottom: 4 }}>Where your sign-up stands</Txt>
            <DL k="Your details" v={STEP_WORDS[data.steps.profile]} />
            <DL k="Permission" v={STEP_WORDS[data.steps.consent]} />
            <DL k="Photo" v={STEP_WORDS[data.steps.selfie]} />
            <DL k="ID check" v={idBeingChecked(data) ? 'Being checked' : STEP_WORDS[data.steps.idCheck]} last={data.payment.status === 'not_paid'} />
            {data.payment.status !== 'not_paid' ? <DL k={`Fee of ${rupees(data.payment.amountPaise)}`} v={FEE_WORDS[data.payment.status]} last /> : null}
          </Card>

          <Col gap={8}>
            {callback.isSuccess ? (
              <Note tone="ok">We got your request. Our team will call you.</Note>
            ) : (
              <Btn label={callback.isPending ? 'Sending…' : 'Request a call back'} d={ic.phone} disabled={callback.isPending} onPress={() => callback.mutate()} testID="j2-callback" />
            )}
            {callback.isError ? <Note tone="bad">{plainError(t, callback.error)}</Note> : null}
          </Col>

          <List>
            <Li title="Jobs for you" sub={jobs === 'off' ? 'Coming soon in the app' : 'Jobs that suit your work and area'} chevron onPress={() => nav.go('J3Jobs')} testID="j2-jobs" />
            <Li title="Interview offers" sub="Say yes or no to an interview" chevron onPress={() => nav.go('J5Requests')} testID="j2-offers" />
            <Li title="My jobs" sub="Your offers, interviews and results" chevron onPress={() => nav.go('J7MyJobs')} testID="j2-my-jobs" />
            <Li title="Me" sub="Your details, privacy, log out" chevron onPress={() => nav.go('J8Me')} testID="j2-me" />
            <Li title="Help" sub="Talk to Laboura" chevron last onPress={() => nav.go('X2Help')} testID="j2-help" />
          </List>
        </>
      ) : null}
    </Screen>
  );
}
