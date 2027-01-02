import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import { useJob } from '../../data/useJobs';
import { amount, noteWords, shiftWords } from '../../data/words';
import { t } from '../../i18n';
import { back, replace } from '../../nav';
import { C } from '../../theme';
import { Ask, Body, Btn, ErrorBox, Foot, Icon, IconBtn, Note, Photo, Row, Screen, Stack, TextBtn, toast, Txt, useRoom } from '../../ui';
import { Gone, rangeOf, titleOf, Waits, whereOf, useApply, useJobId, useMine } from './common';

/** J44: a business picked a person who did not apply. Yes goes the same road as Apply; no is never a hit. */
export default function J44Invite() {
  const room = useRoom();
  const { profileId, home, apps } = useMine();
  const wanted = useJobId(apps) ?? apps.jobs.invites[0]?.id;
  const listed = useJob(profileId, wanted);
  const apply = useApply(apps);
  const [ask, setAsk] = useState(false);
  const job = listed.job;
  if (!job) {
    if (listed.loading || listed.error) return <Waits title="A business wants you" load={{ loading: listed.loading, error: listed.error, retry: listed.retry }} />;
    return <Gone title="A business wants you" words="This job is closed now. Look at other jobs." to="J14-Jobs" label="See all jobs" />;
  }
  const answered = job.interest !== 'other_side';
  const paid = home.data?.steps.payment === 'done';
  const why = [
    t('{work} work', { work: t(job.trade) }),
    job.distanceKm === null ? null : t('{n} km away', { n: Math.max(1, Math.round(job.distanceKm)) }),
    shiftWords(job.shift),
  ].filter((x): x is string => x !== null);
  const no = async () => {
    const out = await apps.jobs.sayNo.run(job.id, true);
    setAsk(false);
    if (out.ok) replace('J31-Applications');
    else if (out.problem) toast(say(out.problem), true);
  };
  return (
    <Screen
      over={<Ask open={ask} title="Say no to this business?" sub="Saying no is not a hit." yes="No, thanks" busy={apps.jobs.sayNo.pending} onYes={() => void no()} onNo={() => setAsk(false)} />}
      foot={
        <Foot>
          {answered ? (
            <Btn label="See my application" onPress={() => replace('J33b-Waiting', { job: job.id })} />
          ) : (
            <>
              <Btn label="Yes, I want this job" busy={apply.busy} onPress={() => void apply.run(job.id)} testID="j44-yes" />
              <TextBtn tone="soft" label="No, thanks" onPress={() => setAsk(true)} />
            </>
          )}
        </Foot>
      }
    >
      <View>
        <Photo work={job.trade || job.roleTitle} width="100%" height={room.top + 220} radius={0} />
        <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'flex-end', padding: 20, gap: 6, backgroundImage: 'linear-gradient(180deg, rgba(4,13,48,.35), rgba(4,13,48,0) 35%, rgba(4,13,48,.9))' }}>
          <Row>
            <View style={{ paddingHorizontal: 12, paddingVertical: 3, borderRadius: 14, backgroundColor: C.white }}>
              <Txt style={{ fontSize: 13, fontWeight: '800', color: C.deep }}>You did not apply. They picked you.</Txt>
            </View>
          </Row>
          <Txt v="h1" style={{ color: C.white, fontSize: 30 }}>
            A business wants you
          </Txt>
        </View>
        <View style={{ position: 'absolute', left: 12, top: room.top + 4 }}>
          <IconBtn n="back" glass label="Back" onPress={() => back('J10-Home')} />
        </View>
      </View>
      <Body gap={12}>
        <Txt v="h1">{titleOf(job)}</Txt>
        <Row gap={6}>
          <Icon n="pin" size={17} color={C.soft} />
          <Txt raw v="sub" style={{ flex: 1 }}>
            {whereOf(job)}
          </Txt>
        </Row>
        <Txt raw style={{ fontSize: 24, fontWeight: '800', color: C.royal }}>
          {rangeOf(job)}
        </Txt>
        <Stack gap={8} style={{ padding: 14, borderRadius: 18, backgroundColor: C.sky }}>
          <Txt v="b">{job.fits ? 'Why it suits you' : 'About this job'}</Txt>
          {why.map((w) => (
            <Row key={w} gap={8}>
              <Icon n="check" size={16} color={C.good} />
              <Txt raw v="b" style={{ flex: 1 }}>
                {w}
              </Txt>
            </Row>
          ))}
        </Stack>
        {job.notes.map((n) => (
          <Note key={n.code} tone="warn" raw>
            {noteWords(n, 'job_seeker')}
          </Note>
        ))}
        {paid && home.data ? <Note tone="good" icon="rupee">{t('Nothing to pay. Your {fee} covers this too.', { fee: amount(home.data.payment.amountPaise) })}</Note> : null}
        <Note tone="warn" icon="clock">You can say no. That is not a hit.</Note>
        {listed.error ? <ErrorBox words={say(listed.error)} onRetry={listed.retry} /> : null}
      </Body>
    </Screen>
  );
}
