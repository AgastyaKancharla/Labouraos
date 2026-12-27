import { View } from 'react-native';
import { useI18n } from '@/i18n';
import { useNav, useParams } from '../nav';
import { Btn, C, Col, DL, Header, Icon, Note, Num, Pill, Row, Screen, Sec, Txt, ic, solid } from '../ui';
import { LoadingBody } from './accountParts';
import { Calm, JobBoard, fitLines, paysEnough, seekerFacts, useSeekerDetails } from './designSeeker';
import {
  TeamLooks,
  InterestButtons,
  InterestCard,
  JobsWaitingCard,
  ProblemLine,
  extraWords,
  businessKindWords,
  distanceWords,
  hoursWords,
  interestProblem,
  isFeatureOff,
  listProblem,
  shiftName,
  useJobInterest,
  useJobsAndPeople,
  useKeepLooking,
  useSuitableJobs,
} from './interestParts';
import { useMyJobSeeker } from './jobSeekerForm';

/** What follows after "Interested", in three lines. No fee is named here: it is asked only when an interview waits. */
const NEXT: readonly { n: string; title: string; body: string }[] = [
  { n: '1', title: 'You tap Interested', body: 'It is free. You can take it back until the business also says yes.' },
  { n: '2', title: 'The business says yes too', body: 'Then the next step shows under Interviews.' },
  { n: '3', title: 'The interview is fixed', body: 'You see the name of the business, the place and the time.' },
];

/**
 * One job, connected: the job as a WANTED board, its details as the server sends them in the lines of a rate list, why
 * it suits the person (his own saved details held next to the job's), "I'm interested", and taking it back until the
 * business also says yes. The business's name and address are not shown, because Laboura shares them when the interview
 * is fixed. Nothing is called, booked or paid here, and someone whose sign-up is not finished can look but not answer.
 */
export default function LiveJ4Job() {
  const nav = useNav();
  const { t } = useI18n();
  const jobId = useParams().jobId ?? '';
  const me = useMyJobSeeker();
  const profileId = me.profile?.id ?? '';
  const feature = useJobsAndPeople();
  const { list, first, jobs } = useSuitableJobs(profileId, feature === 'on' && jobId !== '');
  const interest = useJobInterest(profileId);

  const found = jobs.find((row) => row.id === jobId) ?? null;
  const kept = interest.kept?.id === jobId ? interest.kept : null;
  const mine = seekerFacts(useSeekerDetails(profileId));
  const looking = useKeepLooking(list, jobId !== '' && first !== null && first.waiting === null && found === null && kept === null);
  const job = found ?? kept;

  const off = feature === 'off' || isFeatureOff(list.error);
  const failed = me.error ?? (!off && job === null && !looking ? list.error : null);
  const problem = interest.error === null ? null : <ProblemLine text={interestProblem(t, interest.error, 'job_seeker')} testID="j4-problem" />;
  const header = <Header back kicker={job ? 'Job' : undefined} title={job ? undefined : 'Job'} />;
  const toJobs = <Btn label="See the jobs that suit you" variant="line" onPress={() => nav.go('J3Jobs')} testID="j4-to-jobs" />;

  if (off && me.error === null) {
    return (
      <Screen testID="j4-job-live" header={header}>
        {problem}
        <TeamLooks side="job_seeker" testID="j4-soon" />
      </Screen>
    );
  }
  if (jobId === '') {
    return (
      <Screen testID="j4-job-live" header={header} footer={toJobs}>
        <Calm title="Open a job from Jobs for you to see it here." testID="j4-no-job" />
      </Screen>
    );
  }
  if (failed !== null) {
    const again = () => {
      if (me.error !== null) me.retry();
      else if (list.isFetchNextPageError) void list.fetchNextPage();
      else void list.refetch();
    };
    return (
      <Screen testID="j4-job-live" header={header}>
        <Note tone="bad">{listProblem(t, failed)}</Note>
        <Btn label="Try again" variant="line" onPress={again} testID="j4-retry" />
      </Screen>
    );
  }
  if (job === null) {
    if (first === null || looking) {
      return (
        <Screen testID="j4-job-live" header={header}>
          {problem}
          <LoadingBody />
        </Screen>
      );
    }
    return (
      <Screen testID="j4-job-live" header={header} footer={toJobs}>
        {problem}
        {first.waiting !== null ? (
          <JobsWaitingCard waiting={first.waiting} testID="j4-waiting" />
        ) : (
          <Calm title="This job is not in the list of jobs that suit you any more." testID="j4-gone" />
        )}
      </Screen>
    );
  }

  const shift = shiftName(job.shift);
  const hours = hoursWords(job.workingHours);
  const kind = businessKindWords(job.businessKind);
  const distance = distanceWords(job.distanceKm);
  const facts: { k: string; v: string }[] = [
    ...(hours ? [{ k: 'Timing', v: hours }] : []),
    ...(shift ? [{ k: 'Shift', v: shift }] : []),
    ...(job.weeklyOff ? [{ k: 'Weekly off', v: job.weeklyOff }] : []),
    ...(job.extras.length > 0 ? [{ k: 'You get', v: job.extras.map(extraWords).join(', ') }] : []),
    ...(kind ? [{ k: 'Business', v: kind }] : []),
    ...(job.area ? [{ k: 'Area', v: job.area }] : []),
    ...(distance ? [{ k: 'Distance', v: distance }] : []),
  ];
  const fits = fitLines(job, mine);
  const canSay = first !== null && first.waiting === null && first.canSayInterested;
  // The only thing in the way is the person's own sign-up: its button takes the place of "I'm interested".
  const finishFirst = first !== null && first.waiting === null && !first.canSayInterested && (job.interest === 'none' || job.interest === 'other_side');

  return (
    <Screen
      testID="j4-job-live"
      header={header}
      footer={
        job.interest === 'both' ? undefined : finishFirst ? (
          <>
            <Btn size="lg" label="Finish my sign-up" onPress={() => nav.go('J9Verify')} testID="j4-finish" />
            <Txt v="tiny" muted center testID="j4-why">
              Interested is free. Your permission and photo are needed first.
            </Txt>
          </>
        ) : canSay || job.interest === 'you' ? (
          <InterestButtons interest={job.interest} canSay={canSay} busy={interest.busy} onSay={() => interest.say(job)} onTakeBack={() => interest.takeBack(job)} testID="j4" />
        ) : undefined
      }
    >
      {problem}
      <JobBoard job={job} big brief testID="j4-board">
        {paysEnough(job, mine) ? (
          <View style={{ marginTop: 10 }}>
            <Pill tone="green">Pays what you want</Pill>
          </View>
        ) : null}
      </JobBoard>
      <InterestCard interest={job.interest} side="job_seeker" testID="j4-state" />
      {job.interest === 'both' ? <Btn label="See the next step" onPress={() => nav.go('J5Requests')} testID="j4-next" /> : null}
      {facts.length > 0 ? (
        <View testID="j4-facts">
          {facts.map((fact) => (
            <DL key={fact.k} k={fact.k} v={fact.v} />
          ))}
        </View>
      ) : null}
      <Row gap={10} align="flex-start">
        <Icon d={solid.lock} fill size={20} />
        <Txt v="tiny" style={{ flex: 1 }} testID="j4-name-later">The name of the business is not shown yet. You see it when the interview is fixed.</Txt>
      </Row>
      {fits.length > 0 ? (
        <>
          <Sec title="Why it suits you" />
          <Col gap={8} testID="j4-fits">
            {fits.map((line) => (
              <Row key={line} gap={10} align="flex-start">
                <Icon d={ic.check} size={18} color={C.green} sw={2.6} />
                <Txt v="small" style={{ flex: 1 }}>{line}</Txt>
              </Row>
            ))}
          </Col>
        </>
      ) : null}
      {job.interest === 'both' ? null : (
        <>
          <Sec title="What happens next" />
          <Col gap={12} testID="j4-next-steps">
            {NEXT.map((step) => (
              <Row key={step.n} gap={12} align="flex-start">
                <Num>{step.n}</Num>
                <Col grow gap={2}>
                  <Txt w={700}>{step.title}</Txt>
                  <Txt v="tiny" muted>{step.body}</Txt>
                </Col>
              </Row>
            ))}
          </Col>
        </>
      )}
    </Screen>
  );
}
