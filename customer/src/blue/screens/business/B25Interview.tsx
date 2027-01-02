/** B25: one interview. B25b: the same page while our team connects the call. Numbers stay hidden. */
import { useState } from 'react';
import { Linking, View } from 'react-native';
import type { Match } from '@/api/meetings';
import type { BusinessHome } from '@/api/types';
import { useBusiness } from '../../data/useBusiness';
import { firstName, stateOf, stateWords, useMeetings, type MeetingsNow } from '../../data/useMeetings';
import { useCall } from '../../data/useRequests';
import { useSupport } from '../../data/useSupport';
import { useTeamMessage } from '../../data/useTeamMessage';
import { directionsUrl } from '../../data/words';
import { say } from '../../data/core';
import { t } from '../../i18n';
import { dayTime } from '../../i18n/format';
import { replace, useScreenName } from '../../nav';
import { useNow } from '@/lib/useNow';
import { Ask, Body, Btn, Card, Foot, Note, Screen, Stack, Tag, TextBtn, Top, Txt, toast } from '../../ui';
import { Face, Loaded, Plain, Point, Problems, useBizMe, useHelp, useParam } from './parts';

export default function B25Interview() {
  const me = useBizMe();
  const vacancyId = useParam('vacancy');
  const ref = useParam('ref');
  const meetingId = useParam('meeting');
  const interview = useParam('interview');
  const meetings = useMeetings(me.profileId);
  const biz = useBusiness(me.profileId);
  const match = meetingId || (vacancyId && ref) ? meetings.find({ meetingId: meetingId || undefined, vacancyId, ref }) : null;
  const visit = interview ? (biz.home.data?.interviews.find((i) => i.id === interview) ?? null) : null;
  const load = interview ? biz.home : meetings;
  if (match) return <App m={match} meetings={meetings} />;
  if (visit) return <Visit i={visit} />;
  if (load.data) return <Plain title="One interview" head="This interview is not there now." button="See interviews" to="B24-Interviews" back="B24-Interviews" />;
  return (
    <Screen top={<Top title="One interview" back="B24-Interviews" />}>
      <Body>
        <Loaded load={meetings}>{() => null}</Loaded>
        {interview ? <Loaded load={biz.home}>{() => null}</Loaded> : null}
      </Body>
    </Screen>
  );
}

/** "Call Laboura", or "Message us" when there is no phone number to call. */
function CallUs({ meetingId }: { meetingId: string }) {
  const me = useBizMe();
  const name = useScreenName();
  const help = useHelp();
  const call = useCall(me.profileId, meetingId);
  const support = useSupport();
  const [asked, setAsked] = useState(name === 'B25b-Call');
  const ask = async () => {
    const out = await call.call.run();
    if (out.ok) setAsked(true);
  };
  return (
    <Stack gap={8}>
      {call.available && meetingId ? (
        asked ? (
          <Note tone="good" icon="phone">
            Our team calls you both.
          </Note>
        ) : (
          <Btn label="Call through Laboura" icon="phone" busy={call.call.pending} onPress={() => void ask()} testID="b25-call" />
        )
      ) : support.phone ? (
        <Btn label="Call Laboura" icon="phone" onPress={() => support.call()} testID="b25-call" />
      ) : (
        <Btn label="Message us" icon="chat" to={help.to} />
      )}
      <Problems problem={call.call.error} />
      <Txt v="small" center>
        Your number stays hidden. Our team connects you.
      </Txt>
    </Stack>
  );
}

function App({ m, meetings }: { m: Match; meetings: MeetingsNow }) {
  const me = useBizMe();
  const help = useHelp();
  const now = useNow();
  const team = useTeamMessage(me.profileId);
  const [asking, setAsking] = useState(false);
  const state = stateOf(m);
  const words = stateWords(m, 'business', now);
  const name = m.person?.fullName || firstName(m);
  const starts = m.meeting?.startsAt ?? null;
  const over = state === 'answer_due' || (state === 'booked' && starts !== null && Date.parse(starts) < now);
  const beforeFixed = ['waiting_business', 'waiting_payment', 'needs_times', 'waiting_seeker', 'accepted'].includes(state);
  const args = { vacancy: m.vacancyId, ref: m.person?.ref, meeting: m.meeting?.id };
  const changeTime = async () => {
    const out = await team.send.run(`Change the interview time (${m.job.trade}, ${firstName(m)}, ${starts ? dayTime(starts) : ''})`);
    if (out.ok) toast('Sent. The answer comes in your messages.');
  };
  const cancel = async () => {
    if (!m.meeting) return;
    const out = await meetings.cancel.run(m.meeting.id);
    setAsking(false);
    if (out.ok) replace('B24-Interviews');
  };
  const maps = m.place ? directionsUrl(m.place) : null;
  return (
    <Screen
      top={<Top title="One interview" back="B24-Interviews" right={help.right} />}
      foot={
        over ? (
          <Foot>
            <Btn label="Tell us how it went" to="B26-Result" params={args} testID="b25-result" />
          </Foot>
        ) : state === 'booked' ? (
          <Foot>
            <CallUs meetingId={m.meeting?.id ?? ''} />
          </Foot>
        ) : state === 'needs_times' ? (
          <Foot>
            <Btn label="Pick new times" to={m.meeting?.freeTimes?.length ? 'B23b-AskedNewTime' : 'B23-InterviewTime'} params={args} />
          </Foot>
        ) : state === 'waiting_payment' ? (
          <Foot>
            <Btn label="Go to payment" to="B21-Pay" params={args} />
          </Foot>
        ) : undefined
      }
    >
      <Body gap={14}>
        <View style={{ alignItems: 'center', gap: 8 }}>
          <Face name={name} clear={m.person?.photoUrl} size={96} />
          <Txt raw v="h1" center>
            {name}
          </Txt>
          <Tag tone={words.tone === 'good' ? 'good' : words.tone === 'warn' ? 'warn' : words.tone === 'bad' ? 'bad' : 'sky'}>{say(words.title)}</Tag>
        </View>
        {words.body ? <Note icon="info">{say(words.body)}</Note> : null}
        <Card gap={12}>
          {starts ? <Point n="cal" title="Time" sub={dayTime(starts)} raw={false} /> : null}
          {m.job.trade ? <Point n="bag" title="Work" sub={t(m.job.trade)} raw={false} /> : null}
          {m.place?.address ? <Point n="pin" title="Where to come" sub={m.place.address} raw={false} /> : null}
        </Card>
        {maps ? <TextBtn icon="pin" label="See on the map" onPress={() => void Linking.openURL(maps).catch(() => undefined)} /> : null}
        {state === 'booked' && !over ? <Btn kind="ghost" label="Change time" busy={team.send.pending} onPress={() => (team.available ? void changeTime() : replace('H03-Contact'))} /> : null}
        <Problems problem={team.send.error ?? meetings.cancel.error} />
        <TextBtn icon="help" label="I have a problem" to={help.to} />
        {beforeFixed ? <TextBtn tone="red" label="Cancel this interview" onPress={() => setAsking(true)} testID="b25-cancel" /> : null}
      </Body>
      <Ask open={asking} title="Cancel this interview?" sub="This person leaves this position. You can pick someone else." yes="Cancel this interview" no="Keep it" red busy={meetings.cancel.pending} onYes={() => void cancel()} onNo={() => setAsking(false)} />
    </Screen>
  );
}

/** An interview our team set up: it is on the home, not among the app's matches. */
function Visit({ i }: { i: BusinessHome['interviews'][number] }) {
  const me = useBizMe();
  const help = useHelp();
  const biz = useBusiness(me.profileId);
  const ask = async () => {
    const out = await biz.askNewTime.run(i.id);
    if (out.ok) toast('Sent. The answer comes in your messages.');
  };
  return (
    <Screen
      top={<Top title="One interview" back="B24-Interviews" right={help.right} />}
      foot={
        <Foot>
          {i.state === 'result_due' ? <Btn label="Tell us how it went" to="B26-Result" params={{ interview: i.id }} /> : <CallUs meetingId="" />}
        </Foot>
      }
    >
      <Body gap={14}>
        <View style={{ alignItems: 'center', gap: 8 }}>
          <Face name={i.candidate.firstName} clear={i.candidate.photoUrl} size={96} />
          <Txt raw v="h1" center>
            {i.candidate.firstName}
          </Txt>
        </View>
        <Card gap={12}>
          <Point n="cal" title="Time" sub={dayTime(i.startsAt)} raw={false} />
          <Point n="bag" title="Work" sub={t(i.trade)} raw={false} />
        </Card>
        {i.timeChangeRequested ? <Note icon="clock">You asked for another time. Our team gets back to you.</Note> : i.canAskTimeChange ? <Btn kind="ghost" label="Change time" busy={biz.askNewTime.pending} onPress={() => void ask()} /> : null}
        <Problems problem={biz.askNewTime.error} />
        <TextBtn icon="help" label="I have a problem" to={help.to} />
      </Body>
    </Screen>
  );
}
