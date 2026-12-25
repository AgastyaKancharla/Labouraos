import { useI18n } from '@/i18n';
import { t2Join } from '../i18n';
import { useNav, useParams } from '../nav';
import { Btn, Card, Col, DL, Header, Note, Screen, Txt } from '../ui';
import { LoadingBody } from './accountParts';
import {
  TeamLooks,
  InterestButtons,
  InterestCard,
  JobsWaitingCard,
  ProblemLine,
  businessKindWords,
  distanceWords,
  extraWords,
  hoursWords,
  interestProblem,
  isFeatureOff,
  jobPay,
  jobTitle,
  listProblem,
  shiftName,
  useJobInterest,
  useJobsAndPeople,
  useKeepLooking,
  useSuitableJobs,
} from './interestParts';
import { useMyJobSeeker } from './jobSeekerForm';
import { usePaySwitch } from './payParts';

/**
 * One job, connected (the remade J4Job on Laboura's real server): its details as the server sends them,
 * "I'm interested", and taking it back until the business also says yes. The business's name and address
 * are not shown, because Laboura shares them when the interview is fixed. Nothing is called, booked or
 * paid here, and someone whose sign-up is not finished can look but not answer.
 */
export default function LiveJ4Job() {
  const payOn = usePaySwitch() === 'on';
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
  const looking = useKeepLooking(list, jobId !== '' && first !== null && first.waiting === null && found === null && kept === null);
  const job = found ?? kept;

  const off = feature === 'off' || isFeatureOff(list.error);
  const failed = me.error ?? (!off && job === null && !looking ? list.error : null);
  const problem = interest.error === null ? null : <ProblemLine text={interestProblem(t, interest.error, 'job_seeker')} testID="j4-problem" />;
  const header = <Header back title={job ? jobTitle(job) : 'Job'} sub={job ? [businessKindWords(job.businessKind), job.area, distanceWords(job.distanceKm)].filter(Boolean).join(' · ') || undefined : undefined} />;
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
        <Txt v="note" testID="j4-no-job">
          Open a job from Jobs for you to see it here.
        </Txt>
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
          <Txt v="note" testID="j4-gone">
            This job is not in the list of jobs that suit you any more.
          </Txt>
        )}
      </Screen>
    );
  }

  const pay = jobPay(job);
  const shift = shiftName(job.shift);
  const hours = hoursWords(job.workingHours);
  const facts: { k: string; v: string }[] = [
    ...(pay ? [{ k: 'Pay', v: pay }] : []),
    ...(shift ? [{ k: 'Shift', v: shift }] : []),
    ...(hours ? [{ k: 'Hours', v: hours }] : []),
    ...(job.weeklyOff ? [{ k: 'Weekly off', v: job.weeklyOff }] : []),
    ...(job.extras.length > 0 ? [{ k: 'Also given', v: job.extras.map(extraWords).join(', ') }] : []),
  ];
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
              {t2Join(['To say you are interested, your sign-up, ID check and fee are needed first.', payOn ? null : "Laboura's team will tell you how to pay the fee."], ' ')}
            </Txt>
          </>
        ) : canSay || job.interest === 'you' ? (
          <InterestButtons interest={job.interest} canSay={canSay} busy={interest.busy} onSay={() => interest.say(job)} onTakeBack={() => interest.takeBack(job)} testID="j4" />
        ) : undefined
      }
    >
      {problem}
      <InterestCard interest={job.interest} side="job_seeker" testID="j4-state" />
      {facts.length > 0 ? (
        <Card gap={0} testID="j4-facts">
          <Col>
            {facts.map((fact, i) => (
              <DL key={fact.k} k={fact.k} v={fact.v} last={i === facts.length - 1} />
            ))}
          </Col>
        </Card>
      ) : null}
      <Txt v="note" testID="j4-name-later">
        The name of the business is not shown yet. Laboura shares it when the interview is fixed.
      </Txt>
    </Screen>
  );
}
