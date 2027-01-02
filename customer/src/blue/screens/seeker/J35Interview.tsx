import { useState } from 'react';
import { Linking, View } from 'react-native';
import { useNow } from '@/lib/useNow';
import { say } from '../../data/core';
import { useFlags } from '../../data/useFlags';
import { nextFixed } from '../../data/useMeetings';
import { useCall } from '../../data/useRequests';
import { nextMeeting } from '../../data/useSeeker';
import { useSupport } from '../../data/useSupport';
import { useTeamMessage } from '../../data/useTeamMessage';
import { directionsUrl } from '../../data/words';
import { t, tIn } from '../../i18n';
import { day, dayTime, time } from '../../i18n/format';
import { go, replace, useParams, useScreenName, type ScreenName } from '../../nav';
import { C, G } from '../../theme';
import { Body, Btn, Card, ErrorBox, Foot, Icon, Input, Li, Note, Photo, Radio, Row, Screen, Stack, Tag, Tap, TextBtn, Tile, toast, Top, Txt, Gold, type IconName } from '../../ui';
import { Gone, HELP, Waits, useApplication, useMine } from './common';
import type { Application } from '../../data/useApplications';

const STATES: Application['state'][] = ['booked', 'how_was_it'];
const PROBLEMS: readonly [key: string, icon: IconName, words: string, urgent: boolean][] = [
  ['change', 'cal', 'Change time', false],
  ['late', 'clock', 'I am late', false],
  ['cannot', 'close', 'I cannot go', false],
  ['closed', 'shop', 'Shop is closed', false],
  ['money', 'rupee', 'They asked me for money', true],
  ['unsafe', 'shield', 'I feel unsafe', true],
];
const when = (at: string) => `${day(at)}, ${time(at)}`;

/** J35 the interview, J35b/J35c the call (only behind its switch), J36 help, J37 how did it go. */
export default function J35Interview() {
  const name = useScreenName() ?? 'J35-Interview';
  const { did, id } = useParams();
  const now = useNow(30_000);
  const { profileId, home, apps } = useMine();
  const picked = useApplication(apps, STATES);
  const support = useSupport();
  const { flags } = useFlags();
  const teamChat = useTeamMessage(profileId);
  const next = nextMeeting(home.data, nextFixed(apps.meetings.matches, now), now);
  const a = picked ?? null;
  const match = a?.match ?? null;
  const meeting = match?.meeting ?? null;
  const call = useCall(profileId, meeting?.id);
  const staffId = a?.entry?.interviewId ?? home.data?.interview?.id ?? id ?? null;
  const startsAt = a?.startsAt ?? next?.startsAt ?? null;
  const business = a?.business ?? a?.entry?.businessName ?? next?.business ?? null;
  const trade = a?.job.trade || next?.trade || '';
  const place = match?.place ?? null;
  const address = place?.address ?? place?.area ?? a?.entry?.address ?? next?.address ?? null;
  const map = place ? directionsUrl(place) : a?.entry ? directionsUrl(a.entry) : (next?.map ?? null);
  const ids = { job: a?.jobId ?? undefined, meeting: meeting?.id, id: a?.entry?.interviewId ?? undefined };
  const person = place?.contactPerson ?? null;
  const ring = () => (support.phone ? void support.call() : go('H04-Chat'));

  if (!startsAt) {
    if (home.loading || apps.loading) return <Waits title="Your interview" load={apps} />;
    return <Gone title="Your interview" words="No interview yet. It shows here when they say yes." />;
  }
  const over = Date.parse(startsAt) <= now;

  if (name === 'J35b-Call' || name === 'J35c-Calling') return <Call business={business ?? ''} call={call} phone={support.phone} ring={ring} ids={ids} />;
  if (name === 'J36-InterviewProblem') return <Problem ids={ids} trade={trade} at={startsAt} staffId={staffId} apps={apps} send={teamChat} initial={did === '1' ? 'closed' : undefined} />;

  if (name === 'J37-HowDidItGo') {
    const canAnswer = meeting !== null && (a?.state === 'how_was_it' || (a?.state === 'booked' && over));
    const answer = async (v: 'selected' | 'not_selected') => {
      if (!meeting) return;
      const out = await apps.meetings.answer.run(meeting.id, { answer: v });
      if (out.ok) replace(v === 'selected' ? 'J39-Selected' : 'J38-NotSelected', ids);
      else if (out.problem) toast(say(out.problem), true);
    };
    // Servers with the answer "it did not happen" keep it; the others take it as a message to our team (J36).
    const notHeld = async () => {
      if (!meeting) return;
      const out = await apps.meetings.answer.run(meeting.id, { answer: 'did_not_happen' });
      if (out.ok) {
        toast('Sent. Our team answers in the chat.');
        replace('J31-Applications');
      } else if (out.problem) toast(say(out.problem), true);
    };
    const choice = (icon: IconName, tone: 'good' | 'sky' | 'warn', title: string, sub: string, onPress: () => void, testID: string) => (
      <Card row gap={12} onPress={onPress} style={{ padding: 14 }} testID={testID}>
        <Tile n={icon} tone={tone} shape="round" size={52} />
        <View style={{ flex: 1 }}>
          <Txt v="b">{title}</Txt>
          <Txt v="small">{sub}</Txt>
        </View>
        <Icon n="chev" size={18} color={C.arrow} />
      </Card>
    );
    return (
      <Screen top={<Top title="Your interview" back="J35-Interview" />}>
        <Body gap={12}>
          <View style={{ borderRadius: 20, overflow: 'hidden' }}>
            <Photo work={trade} width="100%" height={160} radius={20} />
            <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, justifyContent: 'flex-end', padding: 14, backgroundImage: 'linear-gradient(180deg, rgba(4,13,48,0) 40%, rgba(4,13,48,.9))' }}>
              <Txt raw style={{ color: C.white, fontWeight: '800', fontSize: 18 }}>
                {[t(trade), business].filter(Boolean).join(', ')}
              </Txt>
              <Txt raw style={{ color: C.white }}>
                {dayTime(startsAt)}
              </Txt>
            </View>
          </View>
          {canAnswer ? (
            <>
              <Txt v="h1" center>
                How did it go?
              </Txt>
              <Txt v="sub" center>
                Tap one. It helps us help you.
              </Txt>
              {choice('check', 'good', 'Selected', 'They want me to join', () => void answer('selected'), 'j37-yes')}
              {choice('close', 'sky', 'Not selected', 'They did not take me', () => void answer('not_selected'), 'j37-no')}
              {choice('help', 'warn', 'It did not happen', 'It was closed, or I could not go', () => (flags.appRequests ? void notHeld() : go('J36-InterviewProblem', { ...ids, did: '1' })), 'j37-none')}
            </>
          ) : (
            <>
              <Note icon="info">{over ? 'Our team asks the business and tells you.' : 'You can tell us after the interview time.'}</Note>
              <Btn label="My Applications" to="J31-Applications" />
              <TextBtn label="I have a problem" to="J36-InterviewProblem" params={ids} />
            </>
          )}
        </Body>
      </Screen>
    );
  }

  return (
    <Screen
      top={<Top title="Your interview" back="J10-Home" right={HELP} />}
      foot={
        <Foot>
          {map ? <Btn icon="pin" label="Directions" onPress={() => void Linking.openURL(map)} /> : null}
          <Row between>
            <TextBtn label="Change time" to={meeting ? 'J34b-MyFreeTime' : 'J36-InterviewProblem'} params={ids} />
            <TextBtn label="I have a problem" to="J36-InterviewProblem" params={ids} />
          </Row>
        </Foot>
      }
    >
      <Body gap={14}>
        {apps.meetings.error ? <ErrorBox words={say(apps.meetings.error)} onRetry={apps.meetings.retry} /> : null}
        <View style={{ borderRadius: 20, padding: 18, alignItems: 'center', backgroundImage: G.blue }}>
          <Txt raw style={{ color: C.white, fontWeight: '800' }}>
            {day(startsAt)}
          </Txt>
          <Txt raw style={{ color: C.white, fontSize: 40, fontWeight: '800', lineHeight: 1.25 }}>
            {time(startsAt)}
          </Txt>
          <Txt style={{ color: C.onBlue }}>{trade ? t('{work} interview', { work: t(trade) }) : 'Your interview'}</Txt>
        </View>
        <Card gap={8}>
          <Txt raw v="h2">
            {business ?? ''}
          </Txt>
          {address ? <Txt raw>{address}</Txt> : null}
          {map ? <TextBtn icon="pin" label="Open in Google Maps" onPress={() => void Linking.openURL(map)} style={{ alignSelf: 'flex-start' }} /> : null}
          {match?.place ? <TextBtn label="See the business" to="J18b-BusinessOpen" params={ids} style={{ alignSelf: 'flex-start' }} /> : null}
        </Card>
        <Card row gap={12}>
          <View style={{ flex: 1 }}>
            {person ? (
              <>
                <Txt v="small">Ask for</Txt>
                <Txt raw v="b">
                  {person}
                </Txt>
              </>
            ) : (
              <Txt v="b">Your number stays hidden.</Txt>
            )}
          </View>
          <Btn sm icon="phone" label={call.available ? 'Call' : support.phone ? 'Call Laboura' : 'Message us'} onPress={() => (call.available ? go('J35b-Call', ids) : ring())} testID="j35-call" />
        </Card>
        <Stack gap={8}>
          <Txt v="h2">What to bring</Txt>
          <Row gap={8} wrap>
            <Tag icon="id">Your ID</Tag>
            <Tag icon="phone">Your phone</Tag>
          </Row>
        </Stack>
        {home.data ? (
          <Card kind="tint" gap={6}>
            <Txt v="small">Show this card when you reach</Txt>
            <Row gap={10}>
              <View style={{ flex: 1 }}>
                <Txt raw v="b">
                  {home.data.firstName}
                </Txt>
                {home.data.code ? <Txt raw v="small">{`Laboura ID ${home.data.code}`}</Txt> : null}
              </View>
              {home.data.steps.idCheck === 'done' ? <Gold /> : null}
            </Row>
          </Card>
        ) : null}
        {over ? (
          <Tap to="J37-HowDidItGo" params={ids} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.edge }} testID="j35-over">
            <Icon n="check" size={20} color={C.royal} />
            <Txt v="b" style={{ flex: 1 }}>
              Interview is over
            </Txt>
            <Icon n="chev" size={18} color={C.royal} />
          </Tap>
        ) : null}
        <Note tone="warn">Never pay anyone at the interview.</Note>
      </Body>
    </Screen>
  );
}

/** Behind the server's switch only (plan 2.13): honest words; it says "Calling" for nothing that is not a joined call. */
function Call({ business, call, phone, ring, ids }: { business: string; call: ReturnType<typeof useCall>; phone: string | null; ring: () => void; ids: Record<string, string | undefined> }) {
  const joined = call.way === 'joined_call';
  const asked = call.call.done;
  const foot = (
    <Foot>
      {call.available && !asked ? <Btn label={joined ? 'Ring me' : 'Ask for the call'} busy={call.call.pending} onPress={() => void call.call.run()} testID="j35b-ask" /> : null}
      {!call.available && !call.loading ? <Btn label={phone ? 'Call Laboura' : 'Message us'} onPress={ring} /> : null}
      <TextBtn label="Back to my interview" onPress={() => replace('J35-Interview' as ScreenName, ids)} />
    </Foot>
  );
  return (
    <Screen top={<Top title="Call through Laboura" back="J35-Interview" />} foot={foot}>
      <Body center gap={14}>
        <Tile n="phone" shape="big" />
        <Txt raw v="h1" center>
          {business}
        </Txt>
        <Txt v="sub" center>
          Your number stays hidden.
        </Txt>
        {call.available ? (
          <Note icon="phone">{asked ? (joined ? 'Your phone rings soon. Pick up and we connect you.' : 'We have told our team. Keep your phone near you.') : joined ? 'We ring you, then connect you' : 'Our team calls you both'}</Note>
        ) : call.loading ? null : (
          <Note icon="info">Calling through the app is not open yet. Our team connects you.</Note>
        )}
        {call.error ?? call.call.error ? <ErrorBox words={say(call.error ?? call.call.error)} /> : null}
      </Body>
    </Screen>
  );
}

function Problem({ ids, trade, at, staffId, apps, send, initial }: { ids: Record<string, string | undefined>; trade: string; at: string; staffId: string | null; apps: ReturnType<typeof useMine>['apps']; send: ReturnType<typeof useTeamMessage>; initial?: string }) {
  const [what, setWhat] = useState(initial ?? 'late');
  const [more, setMore] = useState('');
  const support = useSupport();
  const picked = PROBLEMS.find((p) => p[0] === what) ?? PROBLEMS[0]!;
  const meeting = ids.meeting;
  const press = async () => {
    // A time change of an interview our team fixed goes to its own place.
    if (what === 'change' && !meeting && staffId) {
      const out = await apps.askNewTime.run(staffId, more.trim() || undefined);
      if (out.ok) {
        toast('We told our team');
        replace('J35-Interview', ids);
      } else if (out.problem) toast(say(out.problem), true);
      return;
    }
    const out = await send.send.run(`Interview problem: ${tIn('en', picked[2])} (${tIn('en', trade)}, ${when(at)})`, more);
    if (out.ok) replace('H04-Chat');
    else if (out.problem) toast(say(out.problem), true);
  };
  return (
    <Screen
      top={<Top title="Interview help" back="J35-Interview" />}
      foot={
        <Foot>
          {what === 'change' && meeting ? <Btn label="Tell when you are free" onPress={() => replace('J34b-MyFreeTime', ids)} /> : send.available || (what === 'change' && staffId) ? <Btn label="Send" busy={send.send.pending || apps.askNewTime.pending} onPress={() => void press()} testID="j36-send" /> : <Btn label="Contact us" to="H03-Contact" />}
        </Foot>
      }
    >
      <Body gap={8}>
        <Txt v="h1">What is wrong?</Txt>
        <Txt v="sub">Pick one. We will help you.</Txt>
        {PROBLEMS.map(([key, icon, words, urgent]) => (
          <Li key={key} icon={icon} tone={urgent ? 'warn' : 'sky'} title={words} onPress={() => setWhat(key)} right={<Radio on={what === key} />} />
        ))}
        <Txt v="b">Write more, if you want</Txt>
        <Input label="Write more, if you want" placeholder="Tell us what happened" value={more} onChange={setMore} lines={3} max={500} />
        {picked[3] || what === 'late' ? (
          <Card row gap={12} onPress={() => void support.emergency()} style={{ backgroundColor: C.badBg }}>
            <Tile n="phone" tone="bad" shape="round" />
            <View style={{ flex: 1 }}>
              <Txt v="b">In danger? Call 112</Txt>
              <Txt v="small">Free emergency number</Txt>
            </View>
          </Card>
        ) : null}
        {picked[3] && support.phone ? <TextBtn icon="phone" label="Call Laboura" onPress={() => void support.call()} /> : null}
      </Body>
    </Screen>
  );
}
