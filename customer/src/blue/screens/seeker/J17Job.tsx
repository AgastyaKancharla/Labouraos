import { Share, View } from 'react-native';
import { say } from '../../data/core';
import { useJob } from '../../data/useJobs';
import { useMeetings } from '../../data/useMeetings';
import { useJobBusiness, useOpenJob } from '../../data/useOpenJobs';
import { useDetails } from '../../data/useSeeker';
import { extraWords, hoursWords, kmWords, shiftWords, yearsWords } from '../../data/words';
import { t } from '../../i18n';
import { back, useScreenName } from '../../nav';

import { C, G } from '../../theme';
import { Body, Btn, Card, ErrorBox, Foot, Gold, Grid, Icon, IconBtn, Li, Loading, Note, Photo, Row, Screen, Stack, Tile, toast, Txt, useRoom, type IconName } from '../../ui';
import { Gone, rangeOf, titleOf, Waits, whereOf, APPLY_LABEL, applyState, useApply, useJobId, useMine } from './common';

interface Fact {
  icon: IconName;
  name: string;
  value: string;
}

function Facts({ facts }: { facts: Fact[] }) {
  return (
    <Grid cols={2} gap={14}>
      {facts.map((f) => (
        <Row key={f.name} gap={10}>
          <Tile n={f.icon} shape="round" />
          <View style={{ flex: 1 }}>
            <Txt v="small">{f.name}</Txt>
            <Txt raw style={{ fontSize: 15, fontWeight: '800' }}>
              {f.value}
            </Txt>
          </View>
        </Row>
      ))}
    </Grid>
  );
}

/** J17 a job, J18 the business with its name hidden, J18b the name after the interview is fixed. */
export default function J17Job() {
  const name = useScreenName() ?? 'J17-JobDetails';
  const room = useRoom();
  const { profileId, apps } = useMine();
  const jobId = useJobId(apps);
  const apply = useApply(apps);
  const details = useDetails(profileId);
  const single = useOpenJob(profileId, jobId);
  const listed = useJob(profileId, jobId);
  const business = useJobBusiness(profileId, name === 'J17-JobDetails' ? undefined : jobId);
  const job = single.data ?? listed.job;
  const title = name === 'J17-JobDetails' ? 'Job details' : 'The business';

  if (name === 'J18b-BusinessOpen') return <Open profileId={profileId} jobId={jobId} />;
  if (!job) {
    if (single.loading || listed.loading) return <Waits title={title} load={{ loading: true, error: null, retry: listed.retry }} />;
    if (listed.error) return <Waits title={title} load={{ loading: false, error: listed.error, retry: listed.retry }} />;
    return <Gone title={title} words="This job is closed now. Look at other jobs." to="J14-Jobs" label="See all jobs" />;
  }

  const state = applyState(apps, job);
  const mine = (details.data?.values.trades as unknown as { trade: string; years: number | null }[] | null | undefined) ?? [];
  const needsWork = (single.data?.mine === false || apply.error?.code === 'WORK_NOT_ADDED') && !mine.some((w) => w.trade === job.trade);
  const extras = job.extras.map(extraWords).join(', ');
  const hours = hoursWords(job.workingHours);
  const shift = shiftWords(job.shift);
  const facts: Fact[] = [
    ...(job.experienceYears === null ? [] : [{ icon: 'star' as const, name: 'Experience', value: job.experienceYears === 0 ? t('No experience needed') : (yearsWords(job.experienceYears) ?? '') }]),
    ...(shift ? [{ icon: 'sun' as const, name: 'Shift', value: shift }] : []),
    ...(hours ? [{ icon: 'clock' as const, name: 'Work time', value: hours }] : []),
    ...(job.weeklyOff ? [{ icon: 'cal' as const, name: 'Weekly off', value: t(job.weeklyOff) }] : []),
    ...(job.openings ? [{ icon: 'users' as const, name: 'People needed', value: String(job.openings) }] : []),
    ...(extras ? [{ icon: 'gift' as const, name: 'You also get', value: extras }] : []),
  ];
  const addWork = async () => {
    const out = await details.save.run({ trades: [...mine.map((w) => ({ trade: w.trade, years: w.years ?? 0 })), { trade: job.trade, years: 0 }] as never });
    if (!out.ok && out.problem) toast(say(out.problem), true);
    else apps.applyTo.clear();
  };
  const foot = (
    <Foot>
      {needsWork ? (
        <>
          <Txt v="small" center>
            Add this work to your profile first. Then you can apply.
          </Txt>
          {mine.length >= 3 ? <Btn label="Change my works" to="J46-EditProfile" /> : <Btn label="Add this work" busy={details.save.pending} onPress={() => void addWork()} testID="j17-add-work" />}
        </>
      ) : (
        <Btn
          label={state === 'apply' ? (name === 'J18-Business' ? t('Apply for {job}', { job: t(titleOf(job)) }) : 'Apply Now') : APPLY_LABEL[state]}
          raw={state === 'apply' && name === 'J18-Business'}
          busy={apply.busy}
          onPress={() => (state === 'apply' ? void apply.run(job.id) : undefined)}
          to={state === 'answer' ? 'J44-BusinessWantsYou' : state === 'sent' ? 'J33b-Waiting' : state === 'waiting' ? 'J30-ApplicationSent' : undefined}
          params={{ job: job.id }}
          testID="j17-apply"
        />
      )}
    </Foot>
  );

  if (name === 'J18-Business') {
    const b = business.data;
    const kind = b?.kind ?? job.businessKind;
    const six: Fact[] = [
      ...(job.distanceKm === null ? [] : [{ icon: 'pin' as const, name: 'From your area', value: kmWords(job.distanceKm) ?? '' }]),
      ...facts.filter((f) => f.icon !== 'star' && f.icon !== 'users'),
      ...(b?.staffBand ? [{ icon: 'users' as const, name: 'Work here', value: b.staffBand }] : []),
    ];
    return (
      <Screen foot={foot}>
        <View style={{ height: room.top + 210, backgroundImage: 'linear-gradient(180deg, #8EC0FF, #D7E8FF)', alignItems: 'center', justifyContent: 'flex-end' }}>
          <View style={{ position: 'absolute', left: 12, top: room.top + 4 }}>
            <IconBtn n="back" label="Back" onPress={() => back('J17-JobDetails')} style={{ backgroundColor: C.white, borderRadius: 14 }} />
          </View>
          <View style={{ width: 260 }}>
            <Row gap={8} style={{ justifyContent: 'center', backgroundColor: C.deep, paddingVertical: 12, borderTopLeftRadius: 8, borderTopRightRadius: 8 }}>
              <Icon n="lock" size={18} color={C.white} />
              <Txt style={{ color: C.white, fontWeight: '800' }}>Name opens later</Txt>
            </Row>
            <View style={{ height: 96, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
              <Icon n="shop" size={62} color={C.royal} />
            </View>
          </View>
        </View>
        <Body gap={14}>
          <Row between>
            <Txt raw v="h2" style={{ flex: 1 }}>
              {kind ? t(kind) : t('A business')}
            </Txt>
            {b?.checked ? <Gold /> : null}
          </Row>
          <Txt raw v="sub">
            {whereOf({ area: job.area })}
          </Txt>
          {business.error ? <ErrorBox words={say(business.error)} onRetry={business.retry} /> : null}
          {business.loading ? <Loading rows={2} /> : null}
          <Grid cols={2} gap={10}>
            {six.map((f) => (
              <Card key={f.name} kind="tint" gap={4} style={{ padding: 12 }}>
                <Icon n={f.icon} size={22} color={C.royal} />
                <Txt raw v="b">
                  {f.value}
                </Txt>
                <Txt v="small">{f.name}</Txt>
              </Card>
            ))}
          </Grid>
          {b?.checked && b.checks ? (
            <View style={{ borderRadius: 20, padding: 16, gap: 10, backgroundImage: G.blue }}>
              <Txt style={{ color: C.white, fontWeight: '800', fontSize: 17 }}>Laboura checked this business</Txt>
              {([['realPlace', 'Real place'], ['ownerNumber', "Owner's number"]] as const).map(([key, words]) =>
                b.checks?.[key] ? (
                  <Row key={key} gap={8}>
                    <Icon n="check" size={18} color="#7BE0A8" />
                    <Txt style={{ color: C.white }}>{words}</Txt>
                  </Row>
                ) : null,
              )}
            </View>
          ) : null}
          <Note tone="warn">Never pay anyone at the interview.</Note>
          {b?.jobsHere.length ? (
            <Stack gap={10}>
              <Txt v="h2">Jobs here</Txt>
              {b.jobsHere.map((j) => (
                <Card key={j.id} row gap={12} to="J17-JobDetails" params={{ job: j.id }} style={{ padding: 12 }}>
                  <Photo work={j.trade} width={66} height={66} />
                  <View style={{ flex: 1 }}>
                    <Txt v="b">{titleOf(j)}</Txt>
                    <Txt raw style={{ color: C.royal, fontWeight: '800' }}>
                      {rangeOf(j)}
                    </Txt>
                  </View>
                </Card>
              ))}
            </Stack>
          ) : null}
          <Note icon="lock">The name and full address open when your interview is fixed.</Note>
        </Body>
      </Screen>
    );
  }

  const share = () => void Share.share({ message: t('{job} in {area}. See it on Laboura.', { job: t(titleOf(job)), area: job.area ?? t('your city') }) }).catch(() => undefined);
  return (
    <Screen foot={foot}>
      <View>
        <Photo work={job.trade || job.roleTitle} width="100%" height={room.top + 230} radius={0} />
        <View style={{ position: 'absolute', left: 12, right: 12, top: room.top + 4, flexDirection: 'row', justifyContent: 'space-between' }}>
          <IconBtn n="back" glass label="Back" onPress={() => back('J14-Jobs')} />
          <IconBtn n="share" glass label="Share" onPress={share} />
        </View>
      </View>
      <View style={{ marginTop: -20, borderTopLeftRadius: 24, borderTopRightRadius: 24, backgroundColor: C.white }}>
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
            <Txt style={{ fontSize: 14, color: C.soft }}>{'\u00A0/\u00A0month'}</Txt>
          </Txt>
          {facts.length ? (
            <>
              <Txt v="h2">Job Details</Txt>
              <Facts facts={facts} />
            </>
          ) : null}
          {single.data?.about ? (
            <>
              <Txt v="h2">About the job</Txt>
              <Txt raw v="sub">
                {single.data.about}
              </Txt>
            </>
          ) : null}
          <Card kind="tint">
            <Li icon="shop" title="See the business" to="J18-Business" params={{ job: job.id }} last />
          </Card>
          <Note icon="lock">You see the business name and address when your interview is fixed.</Note>
          {apply.error && !needsWork ? <ErrorBox words={say(apply.error)} /> : null}
        </Body>
      </View>
    </Screen>
  );
}

function Open({ profileId, jobId }: { profileId: string; jobId: string | undefined }) {
  const meetings = useMeetings(profileId);
  const room = useRoom();
  const match = meetings.matches.find((m) => m.vacancyId === jobId && m.place) ?? null;
  const place = match?.place;
  if (!place) {
    if (meetings.loading || meetings.error) return <Waits title="The business" load={meetings} />;
    return <Gone title="The business" words="The name and full address open when your interview is fixed." />;
  }
  return (
    <Screen foot={<Foot><Btn label="See my interview" to="J35-Interview" params={{ job: jobId }} /></Foot>}>
      <View>
        <Photo uri={place.photoUrl} work={match.job.trade} width="100%" height={room.top + 220} radius={0} />
        <View style={{ position: 'absolute', left: 12, top: room.top + 4 }}>
          <IconBtn n="back" glass label="Back" onPress={() => back('J35-Interview')} />
        </View>
      </View>
      <Body gap={12}>
        <Txt raw v="h1">
          {place.name}
        </Txt>
        <Txt raw v="sub">
          {place.address ?? place.area ?? ''}
        </Txt>
        {place.contactPerson ? <Li icon="user" title={place.contactPerson} raw sub="Ask for" rawSub={false} last /> : null}
        <Note tone="warn">Never pay anyone at the interview.</Note>
      </Body>
    </Screen>
  );
}
