import { useState } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import type { SuitableJob } from '@/api/interest';
import { useI18n } from '@/i18n';
import { t2 } from '../i18n';
import { useNav } from '../nav';
import { Btn, C, Col, Header, Note, Screen, Seg, Tabs, Txt } from '../ui';
import { LoadingBody } from './accountParts';
import { Calm, JobBoard, seekerFacts, useSeekerDetails } from './designSeeker';
import { AlmostCards, TeamLooks, JobsWaitingCard, ShowMore, hoursWords, isFeatureOff, listProblem, useJobsAndPeople, useSuitableJobs } from './interestParts';
import { useMyJobSeeker } from './jobSeekerForm';

/**
 * "Jobs", connected: the open jobs that suit the person by the server's own rules, nearest first, a page at a time, each
 * a WANTED board with where "Interested" stands on it. A job whose business already wants the person is the blue board.
 * The business is not named and nothing is made up: a detail the server did not send is not drawn.
 * There is no search and there are no filters, because the server has none and one on the loaded jobs alone would hide
 * others. The order can be changed: it hides nothing, and while more pages wait it says which jobs it covers.
 */

const SORTS = ['Nearest', 'Highest pay'] as const;

/** The jobs in the chosen order. "Nearest" is the server's own order. */
export function inOrder(jobs: readonly SuitableJob[], sort: string): SuitableJob[] {
  const top = (job: SuitableJob) => job.salaryMaxPaise ?? job.salaryMinPaise ?? 0;
  return sort === 'Highest pay' ? [...jobs].sort((a, b) => top(b) - top(a)) : [...jobs];
}

/** One job of the list: its board, with the hours and the weekly day off when the server sent them. */
export function JobCard({ job, onOpen }: { job: SuitableJob; onOpen: () => void }) {
  const when = [hoursWords(job.workingHours), job.weeklyOff ? t2('Weekly off: {day}', { day: t2(job.weeklyOff) }) : null].filter(Boolean).join(' · ');
  return (
    <JobBoard job={job} tone={job.interest === 'other_side' ? 'blue' : 'white'} onOpen={onOpen} testID={`j3-job-${job.id}`}>
      {when ? <Txt>{when}</Txt> : null}
      <Txt v="link" style={{ marginTop: 8 }}>See this job</Txt>
    </JobBoard>
  );
}

export default function LiveJ3Jobs() {
  const nav = useNav();
  const { t } = useI18n();
  const me = useMyJobSeeker();
  const profileId = me.profile?.id ?? '';
  const feature = useJobsAndPeople();
  const { list, first, jobs } = useSuitableJobs(profileId, feature === 'on');
  const wanted = seekerFacts(useSeekerDetails(profileId)).pay;
  const [sort, setSort] = useState<string>(SORTS[0]);

  const off = feature === 'off' || isFeatureOff(list.error);
  const failed = me.error ?? (!off && first === null ? list.error : null);
  const loading = failed === null && !off && first === null;
  const shown = !off && failed === null && first !== null && first.waiting === null && jobs.length > 0 ? first : null;

  return (
    <Screen testID="j3-jobs-live" header={<Header title="Jobs" logo={false} />} tabs={<Tabs kind="js" active="jobs" plain />}>
      {shown ? (
        <Txt w={600} testID="j3-count">{shown.total === 1 ? '1 job suits you' : t2('{n} jobs suit you', { n: shown.total })}</Txt>
      ) : null}
      {loading ? <LoadingBody /> : null}

      {failed !== null ? (
        <>
          <Note tone="bad">{listProblem(t, failed)}</Note>
          <Btn label="Try again" variant="line" onPress={() => (me.error !== null ? me.retry() : void list.refetch())} testID="j3-retry" />
        </>
      ) : null}

      {off && me.error === null ? <TeamLooks side="job_seeker" testID="j3-soon" /> : null}

      {!off && failed === null && first !== null && first.waiting !== null ? <JobsWaitingCard waiting={first.waiting} testID="j3-waiting" /> : null}

      {!off && failed === null && first !== null && first.waiting === null ? (
        <>
          {!first.canSayInterested && jobs.length > 0 ? (
            <Col gap={8} testID="j3-preview">
              <Txt>You can look at these jobs now. To say you are interested, finish your sign-up first.</Txt>
              <Btn label="Finish my sign-up" onPress={() => nav.go('J9Verify')} testID="j3-finish" />
            </Col>
          ) : null}

          {jobs.length === 0 ? <AlmostCards almost={first.almost ?? []} testID="j3-almost" /> : null}
          {jobs.length === 0 ? (
            <Calm title="No job suits you right now" body="New jobs that suit your work, pay and area will show here. Tap Interested on the ones you like: it is free." testID="j3-empty">
              <Btn label="Edit my details" variant="line" onPress={() => nav.go('J2fSalaryNudge')} style={{ marginTop: 6 }} testID="j3-details" />
            </Calm>
          ) : (
            <>
              {jobs.length > 1 ? (
                <Col gap={6}>
                  <Txt v="lbl">Sort by</Txt>
                  <Seg options={SORTS} value={sort} onChange={setSort} />
                  {list.hasNextPage && sort !== SORTS[0] ? (
                    <Txt v="tiny" muted testID="j3-sort-covers">{t2('This order is for the {n} jobs shown here. Tap "Show more jobs" to add the others.', { n: jobs.length })}</Txt>
                  ) : null}
                </Col>
              ) : null}
              {inOrder(jobs, sort).map((job) => (
                <JobCard key={job.id} job={job} onOpen={() => nav.go('J4Job', { jobId: job.id })} />
              ))}
              <ShowMore list={list} label="Show more jobs" testID="j3-more" />
              <Txt v="tiny" muted>You see the name and the place of the business when the interview is fixed.</Txt>
            </>
          )}

          {wanted ? (
            <Pressable onPress={() => nav.go('J2fSalaryNudge', { first: 'minSalary' })} accessibilityRole="button" style={styles.wanted} testID="j3-salary">
              <Col gap={2} style={{ flex: 1 }}>
                <Txt v="small" muted>Salary you want</Txt>
                <Txt w={700}>{wanted}</Txt>
              </Col>
              <Txt v="link">Change</Txt>
            </Pressable>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  wanted: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 10, borderTopWidth: 2, borderTopColor: C.navy },
});
