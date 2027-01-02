import { Linking, Share, View } from 'react-native';
import { say } from '../../data/core';
import { jobFound } from '../../data/useSeeker';
import { amount, directionsUrl } from '../../data/words';
import { t } from '../../i18n';
import { day, money } from '../../i18n/format';
import { useScreenName } from '../../nav';
import { C, G } from '../../theme';
import { Body, Btn, Card, ErrorBox, Foot, Icon, Li, Note, Row, Screen, Stack, TextBtn, Tile, Top, Txt, useRoom } from '../../ui';
import { titleOf, Waits, useApplication, useFormOptions, useMine } from './common';
import { SeekerJob } from './parts';
import type { Application } from '../../data/useApplications';

const STATES: Application['state'][] = ['selected', 'joined', 'waiting_answer', 'check'];

/** J38 not this time, J39 the job: the party only when the business said it too. */
export default function J39Result() {
  const name = useScreenName() ?? 'J39-Selected';
  const room = useRoom();
  const { home, apps } = useMine();
  const a = useApplication(apps, STATES);
  const options = useFormOptions();
  const fee = home.data ? amount(home.data.payment.amountPaise) : null;

  if (name === 'J38-NotSelected') {
    const more = apps.jobs.jobs.filter((j) => j.interest === 'none').slice(0, 3);
    return (
      <Screen top={<Top title="Interview result" back="J10-Home" />} foot={<Foot><Btn label="See more jobs" to="J14-Jobs" testID="j38-more" /></Foot>}>
        <Body gap={14}>
          <Tile n="heart" shape="big" />
          <Txt v="h1" center>
            Not this time
          </Txt>
          <Txt v="sub" center>
            That is okay. The next one can be a better fit for you.
          </Txt>
          <Note tone="good" icon="shield">
            {fee && home.data?.steps.payment === 'done' ? t('This is not a hit. Your {fee} still works. Apply to more jobs, nothing more to pay.', { fee }) : t('This is not a hit.')}
          </Note>
          {apps.error ? <ErrorBox words={say(apps.error)} onRetry={apps.retry} /> : null}
          {more.length ? (
            <Stack gap={10}>
              <Row between>
                <Txt v="h2">Jobs for you</Txt>
                <TextBtn label="Tell us how it went" to="H04-Chat" />
              </Row>
              {more.map((j) => (
                <SeekerJob key={j.id} job={j} apps={apps} />
              ))}
            </Stack>
          ) : null}
        </Body>
      </Screen>
    );
  }

  const found = jobFound(apps.journey.data);
  const sure = a?.state === 'selected' || a?.state === 'joined' || found !== null;
  if (!sure) {
    if (apps.loading) return <Waits title="Interview result" load={apps} />;
    const waiting = a?.state === 'waiting_answer' || a?.state === 'check';
    return (
      <Screen top={<Top title="Interview result" back="J10-Home" />} foot={<Foot><Btn label="My Applications" to="J31-Applications" /></Foot>}>
        <Body center gap={14}>
          <Tile n="clock" shape="big" />
          <Txt v="h1" center>
            {waiting ? (a?.state === 'check' ? 'Our team asks you both' : 'Your answer is saved') : 'No result yet'}
          </Txt>
          <Txt v="sub" center>
            {waiting ? (a?.state === 'check' ? 'The two answers are not the same, so our team calls both sides.' : 'We ask the business too.') : 'It shows here when the business tells us.'}
          </Txt>
        </Body>
      </Screen>
    );
  }
  const m = a?.match;
  const business = found?.business ?? a?.business ?? null;
  const pay = found?.salaryPaise ?? a?.selected?.salaryPaise ?? null;
  const first = found?.joiningDate ?? a?.selected?.joiningDate ?? null;
  const entry = apps.journey.data?.entries.find((e) => e.kind === 'joined' || (e.kind === 'interview_done' && e.result === 'selected'));
  const address = m?.place?.address ?? entry?.address ?? null;
  const map = found?.map ?? (m?.place ? directionsUrl(m.place) : null);
  const work = found?.trade ?? a?.job.trade ?? '';
  const reward = options.data?.referral?.rewardPaise ?? null;
  const news = () => void Share.share({ message: t('I got a {work} job through Laboura!', { work: t(work) }) }).catch(() => undefined);
  return (
    <Screen foot={<Foot>{map ? <Btn icon="pin" label="Directions" onPress={() => void Linking.openURL(map)} /> : <Btn label="Go to Home" to="J10-Home" />}</Foot>}>
      <View style={{ paddingTop: room.top + 20, paddingBottom: 56, paddingHorizontal: 20, alignItems: 'center', gap: 10, backgroundImage: G.blue, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
        <View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
          <Icon n="check" size={48} color={C.good} sw={2.6} />
        </View>
        <Txt v="h1" center style={{ color: C.white }}>
          You got the job!
        </Txt>
        {home.data ? <Txt center style={{ color: C.onBlue }}>{t('Well done, {name}. A fresh start.', { name: home.data.firstName })}</Txt> : null}
      </View>
      <Body gap={14} style={{ marginTop: -40 }}>
        <Card gap={10}>
          <Txt v="h2">{a ? titleOf(a.job) : work}</Txt>
          {business ? <Txt raw v="sub">{business}</Txt> : null}
          {pay ? (
            <Txt raw style={{ fontSize: 24, fontWeight: '800', color: C.royal }}>
              {money(pay)}
              <Txt style={{ fontSize: 14, color: C.soft }}>{'\u00A0/\u00A0month'}</Txt>
            </Txt>
          ) : null}
          {first ? <Li icon="cal" title={day(first)} raw sub="First day" rawSub={false} last={!address} /> : null}
          {address ? <Li icon="pin" title={address} raw sub="Where to go" rawSub={false} last /> : null}
        </Card>
        <Note tone="good">Nothing more to pay. Your salary is all yours.</Note>
        <Btn kind="ghost" icon="share" label="Share the news" onPress={news} />
        <Card kind="tint" row gap={12} to="R01-HowYouEarn">
          <Tile n="gift" shape="round" />
          <View style={{ flex: 1 }}>
            <Txt v="b">{reward ? t('Refer a friend, earn {fee}', { fee: amount(reward) }) : 'Refer and earn'}</Txt>
            <Txt v="small">Paid when your friend joins a job</Txt>
          </View>
          <Icon n="chev" size={18} color={C.arrow} />
        </Card>
        <TextBtn label="Problem at work" to="H05-Complaint" />
      </Body>
    </Screen>
  );
}
