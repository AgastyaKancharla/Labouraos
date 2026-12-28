import { StyleSheet, View } from 'react-native';
import { useI18n } from '@/i18n';
import { fonts } from '@/theme';
import { t2 } from '../i18n';
import { useNav, useParams } from '../nav';
import { Pic, kindPic, type PicName } from '../pictures';
import { Btn, C, Card, Col, Fact, Header, Icon, Note, Num, Pill, Row, SHADOW, Screen, Txt, ic } from '../ui';
import { Text } from '../words';
import { LoadingBody } from './accountParts';
import { Pairs, fitLines, payRange, paysEnough, seekerFacts, useSeekerDetails } from './designSeeker';
import {
  AddWorkButton,
  NoteTags,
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
  jobTitle,
  listProblem,
  shiftOnce, areaWords, tidy,
  useJobInterest,
  useJobsAndPeople,
  useKeepLooking,
  useSuitableJobs,
} from './interestParts';
import { useMyJobSeeker } from './jobSeekerForm';

/** The design's icons for the facts of a job. */
const FACT_ICON = {
  shift: 'M12 3v2M12 19v2M5 12H3M21 12h-2M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  food: 'M7 3v8M5 3v4a2 2 0 0 0 4 0V3M7 11v10M17 3c-2 0-3 2-3 5s1 4 3 4v9',
  accommodation: 'M3 11l9-7 9 7M5 10v10h14V10',
} as const;
const extraIcon = (extra: string): string => (extra === 'food' ? FACT_ICON.food : extra === 'accommodation' ? FACT_ICON.accommodation : ic.check);

/** What follows after "Interested", in three lines. No fee is named here: it is asked only when an interview waits. */
const NEXT: readonly { n: string; title: string; body: string }[] = [
  { n: '1', title: 'You tap Interested', body: 'It is free. You can take it back until the business also says yes.' },
  { n: '2', title: 'The business says yes too', body: 'Then the next step shows under Interviews.' },
  { n: '3', title: 'The interview is fixed', body: 'You see the name of the business, the place and the time.' },
];

/** One of the boxes at the top: a small coloured label, the value, and a line under it. */
function Glance({ label, value, sub, fg }: { label: string; value: string; sub?: string | null; fg: string }) {
  return (
    <View style={styles.glance}>
      <Txt v="tiny" w={700} size={13} color={fg}>{label}</Txt>
      <Txt v="h2">{value}</Txt>
      {sub ? <Txt v="tiny" muted>{sub}</Txt> : null}
    </View>
  );
}

/**
 * One job, connected (the remade J4Job on Laboura's real server), drawn as in the approved design: its details as the
 * server sends them, why it suits the person (his own saved details held next to the job's), "I'm interested", and taking it back until the business also says yes. The business's name and address
 * are not shown, because Laboura shares them when the interview is fixed. Nothing is called, booked or
 * paid here, and someone whose sign-up is not finished can look but not answer.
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

  const listed = jobs.find((row) => row.id === jobId) ?? null;
  // A job of another work: close work, or any while none is open in the person's own.
  const other = listed === null ? (first?.otherOpenings?.find((row) => row.id === jobId) ?? null) : null;
  const found = listed ?? other;
  const kept = interest.kept?.id === jobId ? interest.kept : null;
  const mine = seekerFacts(useSeekerDetails(profileId));
  const looking = useKeepLooking(list, jobId !== '' && first !== null && first.waiting === null && found === null && kept === null);
  const job = found ?? kept;

  const off = feature === 'off' || isFeatureOff(list.error);
  const failed = me.error ?? (!off && job === null && !looking ? list.error : null);
  const problem = interest.error === null ? null : <ProblemLine text={interestProblem(t, interest.error, 'job_seeker')} testID="j4-problem" />;
  const where = job ? [businessKindWords(job.businessKind), areaWords(job.area), distanceWords(job.distanceKm)].filter(Boolean).join(' · ') : '';
  const pay = job ? payRange(job) : null;
  const header = (
    <Header back title={job ? jobTitle(job) : 'Job'} sub={where || undefined}>
      {job && pay ? (
        <View style={styles.salary} testID="j4-pay">
          <Col style={{ flexShrink: 1 }}>
            <Text style={styles.salaryLabel}>{t2('Salary every month')}</Text>
            <Text style={styles.salaryValue}>{pay}</Text>
          </Col>
          {paysEnough(job, mine) ? <Pill tone="green">Pays what you want</Pill> : null}
        </View>
      ) : null}
    </Header>
  );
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

  const shift = shiftOnce(job);
  const hours = hoursWords(job.workingHours);
  const kind = businessKindWords(job.businessKind);
  const facts: { k: string; v: string; d: string; pic?: PicName }[] = [
    ...(shift ? [{ k: 'Shift', v: shift, d: FACT_ICON.shift }] : []),
    ...(job.weeklyOff ? [{ k: 'Weekly off', v: t2(tidy(job.weeklyOff)), d: ic.cal }] : []),
    ...(kind ? [{ k: 'Business', v: kind, d: ic.briefcase, pic: kindPic(job.businessKind) }] : []),
    ...(job.area ? [{ k: 'Area', v: areaWords(job.area) ?? job.area, d: ic.pin }] : []),
    ...job.extras.map((extra) => ({ k: extraWords(extra), v: 'Given', d: extraIcon(extra) })),
  ];
  const [gives, ...others] = job.extras;
  const fits = fitLines(job, mine);
  const canSay = other === null && first !== null && first.waiting === null && first.canSayInterested;
  // The only thing in the way is the person's own sign-up: its button takes the place of "I'm interested".
  const finishFirst = other === null && first !== null && first.waiting === null && !first.canSayInterested && (job.interest === 'none' || job.interest === 'other_side');

  return (
    <Screen
      testID="j4-job-live"
      header={header}
      footer={
        other ? (
          <AddWorkButton trade={other.trade} size="lg" testID="j4-add-work" />
        ) : job.interest === 'both' ? undefined : finishFirst ? (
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
      <InterestCard interest={job.interest} side="job_seeker" testID="j4-state" />
      <NoteTags notes={job.notes} testID="j4-notes" />
      {job.interest === 'both' ? <Btn label="See the next step" onPress={() => nav.go('J5Requests')} testID="j4-next" /> : null}
      {hours || gives || job.distanceKm !== null ? (
        <View testID="j4-glance">
          <Pairs gap={8} fill>
            {hours ? <Glance label="Timing" value={hours} fg={C.blue} /> : null}
            {gives ? <Glance label="You get" value={extraWords(gives)} sub={others.map(extraWords).join(', ')} fg={C.orangeText} /> : null}
            {job.distanceKm !== null ? <Glance label="Distance" value={t2('{n} km', { n: Math.round(job.distanceKm * 10) / 10 })} sub="From the place you gave us" fg={C.greenText} /> : null}
          </Pairs>
        </View>
      ) : null}
      {facts.length > 0 ? (
        <View testID="j4-facts">
          <Pairs fill>
            {facts.map((fact) => (
              <Fact key={fact.k} label={fact.k} value={fact.v} d={fact.d} pic={fact.pic} />
            ))}
          </Pairs>
        </View>
      ) : null}
      {fits.length > 0 && job.fits !== false && !other ? (
        <Card testID="j4-fits">
          <Txt v="h2">Why it suits you</Txt>
          {fits.map((line) => (
            <Row key={line} gap={10} align="flex-start">
              <Icon d={ic.check} size={18} color={C.green} sw={2.6} />
              <Txt v="small" style={{ flex: 1 }}>{line}</Txt>
            </Row>
          ))}
        </Card>
      ) : null}
      <Card variant="dash" row>
        <Pic name="privacy" size={44} />
        <Col grow>
          <Txt v="small" w={600} testID="j4-name-later">
            The name of the business is not shown yet. You see it when the interview is fixed.
          </Txt>
        </Col>
      </Card>
      {job.interest === 'both' || other ? null : (
        <Card variant="soft" testID="j4-next-steps">
          <Txt v="h2">What happens next</Txt>
          {NEXT.map((step) => (
            <Row key={step.n} gap={12} align="flex-start">
              <Num>{step.n}</Num>
              <Col grow gap={2}>
                <Txt v="small" w={700}>{step.title}</Txt>
                <Txt v="tiny" muted>{step.body}</Txt>
              </Col>
            </Row>
          ))}
        </Card>
      )}
      <Txt v="link" center onPress={() => nav.go('X2Help', { report: `${jobTitle(job)} · ${job.id.slice(0, 8)}` })} style={{ paddingVertical: 11 }} testID="j4-report">Report this job</Txt>
    </Screen>
  );
}

const styles = StyleSheet.create({
  salary: { marginTop: 14, backgroundColor: C.white, borderRadius: 18, paddingVertical: 12, paddingHorizontal: 14, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  salaryLabel: { fontFamily: fonts.body600, fontSize: 12.5, color: '#55678C' },
  salaryValue: { fontFamily: fonts.display700, fontSize: 25, color: C.green },
  glance: { backgroundColor: C.white, borderRadius: 14, paddingVertical: 11, paddingHorizontal: 12, flexGrow: 1, ...SHADOW.card },
});
