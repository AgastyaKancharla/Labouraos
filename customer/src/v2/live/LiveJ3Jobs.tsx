import type { SuitableJob } from '@/api/interest';
import { useI18n } from '@/i18n';
import { t2 } from '../i18n';
import { useNav } from '../nav';
import { Between, Btn, Card, Header, Note, Row, Screen, Tabs, Tag, Txt } from '../ui';
import { LoadingBody } from './accountParts';
import { ComingSoon, InterestPill, JobsWaitingCard, ShowMore, businessKindWords, distanceWords, extraWords, hoursWords, isFeatureOff, jobPay, jobTitle, listProblem, shiftName, useJobsAndPeople, useSuitableJobs } from './interestParts';
import { useMyJobSeeker } from './jobSeekerForm';

/**
 * "Jobs for you", connected (the remade J3Jobs on Laboura's real server): the open jobs that suit the
 * person by the server's own rules, nearest first, a page at a time, and where "Interested" stands on
 * each. The business is not named and nothing is made up: a detail the server did not send is not drawn.
 * There are no filters, because the server has none and a filter on the loaded jobs alone would hide others.
 */

export function JobCard({ job, onOpen }: { job: SuitableJob; onOpen: () => void }) {
  const where = [businessKindWords(job.businessKind), job.area, distanceWords(job.distanceKm)].filter(Boolean).join(' · ');
  const when = [shiftName(job.shift), hoursWords(job.workingHours), job.weeklyOff ? t2('Weekly off: {day}', { day: t2(job.weeklyOff) }) : null].filter(Boolean).join(' · ');
  const pay = jobPay(job);
  return (
    <Card gap={6} onPress={onOpen} testID={`j3-job-${job.id}`}>
      <Between style={{ flexWrap: 'wrap' }}>
        <Txt v="title" style={{ flexShrink: 1 }}>
          {jobTitle(job)}
        </Txt>
        <InterestPill interest={job.interest} />
      </Between>
      {where ? (
        <Txt v="small" muted>
          {where}
        </Txt>
      ) : null}
      {pay ? <Txt v="money">{pay}</Txt> : null}
      {when ? <Txt v="small">{when}</Txt> : null}
      {job.extras.length > 0 ? (
        <Row wrap gap={6}>
          {job.extras.map((extra) => (
            <Tag key={extra}>{extraWords(extra)}</Tag>
          ))}
        </Row>
      ) : null}
      <Txt v="link" size={14}>
        See this job
      </Txt>
    </Card>
  );
}

export default function LiveJ3Jobs() {
  const nav = useNav();
  const { t } = useI18n();
  const me = useMyJobSeeker();
  const feature = useJobsAndPeople();
  const { list, first, jobs } = useSuitableJobs(me.profile?.id ?? '', feature === 'on');

  const off = feature === 'off' || isFeatureOff(list.error);
  const failed = me.error ?? (!off && first === null ? list.error : null);
  const loading = failed === null && !off && first === null;

  return (
    <Screen testID="j3-jobs-live" header={<Header title="Jobs for you" sub={off ? undefined : 'Nearest first'} />} tabs={<Tabs kind="js" active="jobs" plain />}>
      {loading ? <LoadingBody /> : null}

      {failed !== null ? (
        <>
          <Note tone="bad">{listProblem(t, failed)}</Note>
          <Btn label="Try again" variant="line" onPress={() => (me.error !== null ? me.retry() : void list.refetch())} testID="j3-retry" />
        </>
      ) : null}

      {off && me.error === null ? <ComingSoon side="job_seeker" testID="j3-soon" /> : null}

      {!off && failed === null && first !== null ? (
        first.waiting !== null ? (
          <JobsWaitingCard waiting={first.waiting} testID="j3-waiting" />
        ) : jobs.length === 0 ? (
          <Card gap={6} testID="j3-empty">
            <Txt v="h2">No job suits you right now</Txt>
            <Txt v="small" muted>
              {"New jobs that suit your work, pay and area will show here. Laboura's team also finds jobs and sends interview offers."}
            </Txt>
          </Card>
        ) : (
          <>
            <Txt v="small" w={700} testID="j3-count">
              {first.total === 1 ? '1 job suits you' : t2('{n} jobs suit you', { n: first.total })}
            </Txt>
            {!first.canSayInterested ? (
              <Card variant="soft" gap={6} testID="j3-preview">
                <Txt v="small">You can look at these jobs now. To say you are interested, finish your sign-up first.</Txt>
                <Btn label="Finish my sign-up" size="sm" onPress={() => nav.go('J9Verify')} testID="j3-finish" />
              </Card>
            ) : null}
            {jobs.map((job) => (
              <JobCard key={job.id} job={job} onOpen={() => nav.go('J4Job', { jobId: job.id })} />
            ))}
            <ShowMore list={list} label="Show more jobs" testID="j3-more" />
          </>
        )
      ) : null}
    </Screen>
  );
}
