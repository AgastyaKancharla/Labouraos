import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import type { Application } from '../../data/useApplications';
import { t } from '../../i18n';
import { dayTime } from '../../i18n/format';
import { go, replace, useScreenName } from '../../nav';
import { C } from '../../theme';
import { Ask, Body, Btn, Card, ErrorBox, Foot, Note, Photo, Screen, TextBtn, Timeline, toast, Top, Txt, type TimeStep } from '../../ui';
import { Gone, HELP, JobRow, rangeOf, titleOf, Waits, whereOf, useApplication, useMine } from './common';
import { accepted } from './J31Applications';

const ANY: Application['state'][] = ['pick_time', 'sent', 'times_coming', 'booked', 'pay_left', 'id_left', 'id_with_team', 'being_fixed'];

function steps(a: Application): TimeStep[] {
  const taken = !['sent', 'held', 'invited', 'updating'].includes(a.state);
  const booked = a.state === 'booked';
  return [
    { title: 'You applied', state: 'done' },
    taken ? { title: 'Business accepted you', state: 'done' } : { title: 'Business accepts you', sub: 'Waiting for their answer', state: 'now' },
    booked
      ? { title: 'Interview booked', sub: a.startsAt ? dayTime(a.startsAt) : undefined, rawSub: true, state: 'now' }
      : taken
        ? { title: 'Interview', sub: a.state === 'pick_time' ? 'Pick your time' : a.state === 'pay_left' ? 'Pay to keep your time' : a.state === 'id_left' ? 'Check your ID' : a.state === 'times_coming' ? 'The business now gives the times' : 'Being fixed', state: 'now' }
        : { title: 'Interview booked', state: 'todo' },
    { title: 'Result', state: 'todo' },
  ];
}

/** J33 accepted, J33b waiting, J33c booked (the server says which), J33d all who accepted. */
export default function J33Application() {
  const name = useScreenName() ?? 'J33-ApplicationStatus';
  const { apps } = useMine();
  const a = useApplication(apps, ANY);
  const [ask, setAsk] = useState(false);

  if (name === 'J33d-Compare') {
    const many = accepted(apps);
    return (
      <Screen top={<Top title="Compare" back="J31-Applications" right={HELP} />}>
        <Body gap={12}>
          {apps.error ? <ErrorBox words={say(apps.error)} onRetry={apps.retry} /> : null}
          {many.length ? (
            <>
              <Txt v="h1">{many.length === 1 ? '1 business accepted you' : t('{n} businesses accepted you', { n: many.length })}</Txt>
              <Txt v="sub">Meet one or all. Take the job you like best.</Txt>
            </>
          ) : !apps.loading ? (
            <Txt v="sub">No business has accepted yet. We tell you here.</Txt>
          ) : null}
          {many.map((x, i) => (
            <Card key={x.key} gap={10} style={{ padding: 12 }}>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                <Photo work={x.job.trade} width={80} height={80} />
                <View style={{ flex: 1, gap: 2 }}>
                  {i === 0 && many.length > 1 ? <Txt style={{ color: C.good, fontWeight: '800', fontSize: 12.5 }}>Highest pay</Txt> : null}
                  <Txt v="b">{titleOf(x.job)}</Txt>
                  <Txt raw style={{ fontSize: 18, fontWeight: '800', color: C.royal }}>
                    {rangeOf(x.job)}
                  </Txt>
                  <Txt raw v="small">
                    {whereOf({ area: x.job.area })}
                  </Txt>
                </View>
              </View>
              {x.state === 'booked' && x.startsAt ? <Btn sm kind="soft" icon="cal" raw label={dayTime(x.startsAt)} style={{ alignSelf: 'stretch' }} onPress={() => x.to && go(x.to.name, x.to.params)} /> : <Btn sm label={x.state === 'pick_time' ? 'Pick a time' : 'See what is left'} style={{ alignSelf: 'stretch' }} onPress={() => x.to && go(x.to.name, x.to.params)} />}
            </Card>
          ))}
          <Note tone="good">Saying no is not a hit.</Note>
        </Body>
      </Screen>
    );
  }

  if (!a) {
    if (apps.loading || apps.error) return <Waits title="Application" load={apps} />;
    return <Gone title="Application" words="This application is not here any more." />;
  }
  const canTakeBack = (a.state === 'sent' || a.state === 'held') && a.jobId !== null;
  const takeBack = async () => {
    const out = await apps.takeBack.run(a.jobId ?? '');
    setAsk(false);
    if (out.ok) {
      toast('Taken back');
      replace('J31-Applications');
    } else if (out.problem) toast(say(out.problem), true);
  };
  const foot = (
    <Foot>
      {a.state === 'pick_time' || a.state === 'offer' ? <Btn label="Pick a time" to="J34-PickTime" params={a.to?.params ?? { job: a.jobId ?? '' }} testID="j33-pick" /> : null}
      {a.state === 'pay_left' || a.state === 'id_left' || a.state === 'how_was_it' || a.state === 'selected' || a.state === 'joined' ? <Btn label={a.state === 'pay_left' ? 'See what is left' : a.state === 'id_left' ? 'Check my ID' : a.state === 'how_was_it' ? 'Tell us how it went' : 'See my job'} onPress={() => a.to && go(a.to.name, a.to.params)} /> : null}
      {a.state === 'booked' ? <Btn label="See interview" to="J35-Interview" params={a.to?.params} testID="j33-see" /> : null}
      {a.state === 'sent' || a.state === 'times_coming' || a.state === 'id_with_team' || a.state === 'being_fixed' || a.state === 'waiting_answer' || a.state === 'check' || a.state === 'not_selected' || a.state === 'closed' ? <Btn label="See more jobs" to="J14-Jobs" /> : null}
      {canTakeBack ? <TextBtn tone="red" label="Take back application" onPress={() => setAsk(true)} /> : null}
      {a.state === 'pick_time' ? <TextBtn tone="soft" label="No, not interested" to="J34d-SayNo" params={a.to?.params} /> : null}
    </Foot>
  );
  return (
    <Screen top={<Top title="Application" back="J31-Applications" right={HELP} />} foot={foot} over={<Ask open={ask} title="Take back this application?" sub="The business will not see it any more." yes="Take back" red busy={apps.takeBack.pending} onYes={() => void takeBack()} onNo={() => setAsk(false)} />}>
      <Body>
        <JobRow job={a.job} to={a.jobId ? 'J17-JobDetails' : undefined} params={a.jobId ? { job: a.jobId } : undefined} />
        <Timeline steps={steps(a)} />
        {a.payBy && (a.state === 'pick_time' || a.state === 'pay_left' || a.state === 'id_left') ? <Note tone="warn" icon="clock">{t('Answer by {time}', { time: dayTime(a.payBy) })}</Note> : null}
      </Body>
    </Screen>
  );
}
