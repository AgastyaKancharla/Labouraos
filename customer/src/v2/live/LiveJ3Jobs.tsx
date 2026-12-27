import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { SuitableJob } from '@/api/interest';
import { useI18n } from '@/i18n';
import { fonts } from '@/theme';
import { t2 } from '../i18n';
import { useNav } from '../nav';
import { Pic } from '../pictures';
import { Between, Btn, C, Card, Col, Header, Note, Pill, Row, Screen, Sec, Seg, Tabs, Tag, Txt, ic } from '../ui';
import { Text } from '../words';
import { LoadingBody } from './accountParts';
import { IconTile, payRange, seekerFacts, useSeekerDetails } from './designSeeker';
import { AddWorkButton, AlmostCards, NoteTags, TeamLooks, hasNote, otherWorkTitle, splitFits, InterestPill, JobsWaitingCard, ShowMore, businessKindWords, distanceWords, extraWords, hoursWords, isFeatureOff, jobTitle, listProblem, shiftName, useJobsAndPeople, useSuitableJobs } from './interestParts';
import { useMyJobSeeker } from './jobSeekerForm';

/**
 * "Jobs", connected (the remade J3Jobs on Laboura's real server), drawn as in the approved design: the open jobs that
 * suit the person by the server's own rules, nearest first, a page at a time, and where "Interested" stands on each.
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

/** A white word on the green pay band; long words go on a second line. */
function WhiteTag({ label }: { label: string }) {
  return (
    <View style={styles.whiteTag}>
      <Text style={styles.whiteTagText}>{label}</Text>
    </View>
  );
}

export function JobCard({ job, onOpen }: { job: SuitableJob; onOpen: () => void }) {
  const where = [businessKindWords(job.businessKind), job.area].filter(Boolean).join(' · ');
  const distance = hasNote(job, 'distance') ? null : distanceWords(job.distanceKm);
  const when = [hoursWords(job.workingHours), job.weeklyOff ? t2('Weekly off: {day}', { day: t2(job.weeklyOff) }) : null].filter(Boolean).join(' · ');
  const pay = payRange(job);
  const shift = hasNote(job, 'shift') ? null : shiftName(job.shift);
  return (
    <Card gap={0} onPress={onOpen} style={styles.job} testID={`j3-job-${job.id}`}>
      <Col gap={6} style={styles.top}>
        <InterestPill interest={job.interest} full />
        <Between align="flex-end" style={styles.wrap}>
          <Col gap={4} style={{ flexShrink: 1 }}>
            <Txt size={21} style={{ fontFamily: fonts.display700 }}>{jobTitle(job)}</Txt>
            {where ? <Txt v="small" muted>{where}</Txt> : null}
          </Col>
          {distance ? (
            <View style={styles.km}>
              <Text style={styles.kmText}>{distance}</Text>
            </View>
          ) : null}
        </Between>
        <NoteTags notes={job.notes} testID={`j3-note-${job.id}`} />
      </Col>
      {pay ? (
        <View style={styles.band}>
          <Col style={{ flexShrink: 1 }}>
            <Txt v="cap" w={700} color={C.greenText}>Salary every month</Txt>
            <Txt color="#0B5F42" size={21} style={{ fontFamily: fonts.display700 }}>{pay}</Txt>
          </Col>
          {shift ? <WhiteTag label={shift} /> : null}
        </View>
      ) : null}
      <Col gap={8} style={styles.bottom}>
        {!pay && shift ? <Txt v="small">{shift}</Txt> : null}
        {when ? <Txt v="small">{when}</Txt> : null}
        {job.extras.length > 0 ? (
          <Row wrap gap={6}>
            {job.extras.map((extra) => (
              <Tag key={extra}>{extraWords(extra)}</Tag>
            ))}
          </Row>
        ) : null}
        <Txt v="link">See this job</Txt>
      </Col>
    </Card>
  );
}

export default function LiveJ3Jobs() {
  const nav = useNav();
  const { t } = useI18n();
  const me = useMyJobSeeker();
  const profileId = me.profile?.id ?? '';
  const feature = useJobsAndPeople();
  const { list, first, jobs } = useSuitableJobs(profileId, feature === 'on');
  const mine = seekerFacts(useSeekerDetails(profileId));
  const wanted = mine.pay;
  const [sort, setSort] = useState<string>(SORTS[0]);

  const off = feature === 'off' || isFeatureOff(list.error);
  const failed = me.error ?? (!off && first === null ? list.error : null);
  const loading = failed === null && !off && first === null;
  const shown = !off && failed === null && first !== null && first.waiting === null && jobs.length > 0 ? first : null;
  const [fitting, more] = splitFits(jobs);
  // With no job in the person's work, the open jobs of other works take the place of an empty page.
  const others = jobs.length === 0 ? (first?.otherOpenings ?? []) : [];
  const open = more.length > 0 || others.length > 0;
  const card = (job: SuitableJob) => <JobCard key={job.id} job={job} onOpen={() => nav.go('J4Job', { jobId: job.id })} />;

  return (
    <Screen
      testID="j3-jobs-live"
      header={
        <Header
          title="Jobs"
          inline
          sub={off ? undefined : open ? 'Open jobs in your work' : 'Jobs that suit your work, pay and area'}
          right={
            shown ? (
              <View style={styles.count} testID="j3-count">
                <Pill tone="white">
                  {more.length > 0 ? (shown.total === 1 ? '1 job open in your work' : t2('{n} jobs open in your work', { n: shown.total })) : shown.total === 1 ? '1 job suits you' : t2('{n} jobs suit you', { n: shown.total })}
                </Pill>
              </View>
            ) : undefined
          }
        />
      }
      tabs={<Tabs kind="js" active="jobs" plain />}
    >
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
            <Card variant="soft" testID="j3-preview">
              <Txt v="small">You can look at these jobs now. To say you are interested, finish your sign-up first.</Txt>
              <Btn label="Finish my sign-up" size="sm" onPress={() => nav.go('J9Verify')} testID="j3-finish" />
            </Card>
          ) : null}

          {wanted ? (
            <Card row onPress={() => nav.go('J2fSalaryNudge', { first: 'minSalary' })} testID="j3-salary">
              <IconTile d={ic.rupee} tone="green" size={44} />
              <Col grow gap={2}>
                <Txt v="tiny" muted w={600}>Salary you want</Txt>
                <Txt v="small" w={700}>{wanted}</Txt>
              </Col>
              <Txt v="link">Change</Txt>
            </Card>
          ) : null}

          {jobs.length === 0 && others.length === 0 ? <AlmostCards almost={first.almost ?? []} testID="j3-almost" /> : null}
          {others.length > 0 ? (
            <>
              <Txt v="h2" testID="j3-other-title">{otherWorkTitle(mine.trades)}</Txt>
              {others.map((job) => (
                <Col key={job.id} gap={8}>
                  {card(job)}
                  <AddWorkButton trade={job.trade} testID={`j3-add-${job.id}`} />
                </Col>
              ))}
              <Txt v="note" center>You see the name and the place of the business when the interview is fixed.</Txt>
            </>
          ) : jobs.length === 0 ? (
            <Card style={styles.empty} testID="j3-empty">
              <Pic name="find" size={64} tile="B" />
              <Txt v="h2" center>No job suits you right now</Txt>
              <Txt v="note" center>
                {first.otherOpenings ? 'New jobs in your work will show here. We send you an alert.' : 'New jobs that suit your work, pay and area will show here. Tap Interested on the ones you like: it is free.'}
              </Txt>
              <Btn label="Edit my details" variant="line" onPress={() => nav.go('J2fSalaryNudge')} testID="j3-details" />
            </Card>
          ) : (
            <>
              {jobs.length > 1 ? (
                <Col gap={6}>
                  <Txt v="small" muted w={600}>Sort by</Txt>
                  <Seg options={SORTS} value={sort} onChange={setSort} />
                  {list.hasNextPage && sort !== SORTS[0] ? (
                    <Txt v="tiny" muted testID="j3-sort-covers">{t2('This order is for the {n} jobs shown here. Tap "Show more jobs" to add the others.', { n: jobs.length })}</Txt>
                  ) : null}
                </Col>
              ) : null}
              {inOrder(fitting, sort).map(card)}
              {more.length > 0 ? <Sec title="More jobs in your work" /> : null}
              {inOrder(more, sort).map(card)}
              <ShowMore list={list} label="Show more jobs" testID="j3-more" />
              <Txt v="note" center>You see the name and the place of the business when the interview is fixed.</Txt>
            </>
          )}
        </>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  wrap: { flexWrap: 'wrap' },
  count: { maxWidth: 170, flexShrink: 1 },
  empty: { alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20 },
  job: { padding: 0, overflow: 'hidden' },
  top: { paddingTop: 12, paddingHorizontal: 14, paddingBottom: 10 },
  bottom: { paddingVertical: 10, paddingHorizontal: 14 },
  km: { alignSelf: 'flex-start', marginTop: 2, borderRadius: 999, paddingVertical: 5, paddingHorizontal: 10, backgroundColor: C.blue100 },
  kmText: { fontFamily: fonts.body700, fontSize: 13, color: C.blue },
  band: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, backgroundColor: C.green100, paddingVertical: 10, paddingHorizontal: 14 },
  whiteTag: { minHeight: 28, justifyContent: 'center', paddingVertical: 3, paddingHorizontal: 10, borderRadius: 14, backgroundColor: C.white, maxWidth: '100%' },
  whiteTagText: { fontFamily: fonts.body600, fontSize: 14, color: C.greyDark },
});
