import { useState } from 'react';
import { View } from 'react-native';
import { DAY_PARTS, DECLINE_REASONS, type DayPart, type FreeTime } from '@/api/meetings';
import { useNow } from '@/lib/useNow';
import { say } from '../../data/core';
import { useFlags } from '../../data/useFlags';
import { hitsOf, type Application } from '../../data/useApplications';
import { clash } from '../../data/useMeetings';
import { useTeamMessage } from '../../data/useTeamMessage';
import { addDays, dayKey } from '../../data/when';
import { t, tIn } from '../../i18n';
import { day, dayTime, time } from '../../i18n/format';
import { replace, useParams, useScreenName } from '../../nav';
import { C, G } from '../../theme';
import { Ask, Body, Btn, Card, Chip, ErrorBox, Foot, Icon, Note, Radio, Row, Screen, Sheet, Tap, TextBtn, Timeline, toast, Top, Txt, useRoom } from '../../ui';
import { Gone, HELP, JobRow, Waits, useApplication, useMine } from './common';

const PART: Record<DayPart, string> = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };
const REASON: Record<(typeof DECLINE_REASONS)[number], string> = { better_pay: 'I found better pay', too_far: 'It is too far', by_mistake: 'I applied by mistake', other: 'Something else' };
const ASKED: Application['state'][] = ['pick_time', 'offer'];

/** J34 pick a time, J34b my free time, J34c sent, J34d say no. Saying no to a business is never a hit; a staff offer can be. */
export default function J34Times() {
  const name = useScreenName() ?? 'J34-PickTime';
  const now = useNow(60_000);
  const room = useRoom();
  const { flags } = useFlags();
  const { team } = useParams();
  const { profileId, apps } = useMine();
  const a = useApplication(apps, ASKED);
  const teamChat = useTeamMessage(profileId);
  const [picked, setPicked] = useState<string | null>(null);
  const [free, setFree] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState<string>('better_pay');
  const [hit, setHit] = useState<{ now: number; max: number } | null>(null);
  const match = a?.match ?? null;
  const meeting = match?.meeting ?? null;
  const offer = a?.entry?.kind === 'offer' ? a.entry : null;

  if (!a) {
    if (apps.loading || apps.error) return <Waits title="Pick a time" load={apps} />;
    return <Gone title="Pick a time" words="There is no time to pick now. We tell you when there is one." />;
  }
  const ids = { job: a.jobId ?? undefined, meeting: meeting?.id, id: offer?.interviewId ?? undefined };
  const jobRow = <JobRow job={a.job} />;
  const toast1 = (p: Parameters<typeof say>[0]) => p && toast(say(p), true);

  const saidNo = async (confirmHit?: boolean) => {
    if (offer?.interviewId) {
      const out = await apps.replyOffer.run(offer.interviewId, 'no', confirmHit);
      if (out.ok) replace('J31-Applications');
      else if (hitsOf(out.problem)) setHit(hitsOf(out.problem));
      else toast1(out.problem);
    } else if (meeting) {
      const out = await apps.meetings.decline.run(meeting.id, flags.appRequests ? reason : undefined);
      if (out.ok) replace('J31-Applications');
      else toast1(out.problem);
    }
  };

  if (name === 'J34d-SayNo') {
    const close = () => replace('J34-PickTime', ids);
    return (
      <Screen top={<Top title="Pick a time" back="J34-PickTime" />} over={
        <>
          <Sheet open={!hit} onClose={close} title={flags.appRequests && !offer ? 'Why no?' : 'Say no to this interview?'} foot={<Btn label="Say no" busy={apps.meetings.decline.pending || apps.replyOffer.pending} onPress={() => void saidNo()} testID="j34d-no" />}>
            {flags.appRequests && !offer
              ? DECLINE_REASONS.map((r) => (
                  <Tap key={r} role="radio" on={reason === r} onPress={() => setReason(r)} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: 1, borderBottomColor: C.line }}>
                    <Txt v="b" style={{ flex: 1 }}>
                      {REASON[r]}
                    </Txt>
                    <Radio on={reason === r} />
                  </Tap>
                ))
              : null}
            {offer ? <Note tone="warn">Our team fixed this interview. Saying no can count as a hit.</Note> : <Note tone="good">Saying no is not a hit. Your other applications stay.</Note>}
          </Sheet>
          <Ask open={hit !== null} title="This counts as a hit" sub={hit ? t('You have {now} of {max} hits now.', { now: hit.now, max: hit.max }) : ''} yes="Say no" red busy={apps.replyOffer.pending} onYes={() => void saidNo(true)} onNo={close} />
        </>
      }>
        <Body>{jobRow}</Body>
      </Screen>
    );
  }

  if (name === 'J34c-TimesSent') {
    const told = team === '1';
    return (
      <Screen foot={<Foot><Btn label="My Applications" to="J31-Applications" /></Foot>}>
        <View style={{ paddingTop: room.top + 18, paddingBottom: 42, alignItems: 'center', backgroundImage: G.blue, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }}>
          <Txt v="h1" center style={{ color: C.white, paddingHorizontal: 20 }}>
            {told ? 'We told our team' : 'Sent to the business'}
          </Txt>
        </View>
        <Body style={{ marginTop: -40 }}>
          {jobRow}
          <Timeline
            steps={[
              { title: 'You sent your free time', state: 'done' },
              { title: told ? 'Our team helps you both' : 'Business picks one time', state: 'now' },
              { title: 'Interview booked', state: 'todo' },
            ]}
          />
          {told && a.payBy ? <Note tone="warn" icon="clock">{t('This offer still ends at {time}.', { time: dayTime(a.payBy) })}</Note> : null}
        </Body>
      </Screen>
    );
  }

  if (name === 'J34b-MyFreeTime') {
    const days = [1, 2, 3, 4].map((n) => addDays(dayKey(now), n));
    const chosen: FreeTime[] = days.flatMap((date) => DAY_PARTS.filter((part) => free[`${date}|${part}`]).map((part) => ({ date, part })));
    const own = meeting?.canSendFreeTimes === true;
    const send = async () => {
      if (own && meeting) {
        const out = await apps.meetings.sendFreeTimes.run(meeting.id, chosen);
        if (out.ok) replace('J34c-TimesSent', { ...ids, team: out.value.teamCalls ? '1' : undefined });
        else toast1(out.problem);
      } else {
        const list = chosen.map((c) => `${c.date} ${tIn('en', PART[c.part])}`).join(', ');
        const out = await teamChat.send.run(`None of the interview times suit me (${tIn('en', a.job.trade)}). I am free: ${list}`);
        if (out.ok) replace('J34c-TimesSent', { ...ids, team: '1' });
        else toast1(out.problem);
      }
    };
    return (
      <Screen
        top={<Top title="My free time" back="J34-PickTime" right={HELP} />}
        foot={
          <Foot>
            {own || teamChat.available ? <Btn label={own ? 'Send to the business' : 'Send to our team'} disabled={!chosen.length} busy={apps.meetings.sendFreeTimes.pending || teamChat.send.pending} onPress={() => void send()} testID="j34b-send" /> : <Btn label="Contact us" to="H03-Contact" />}
          </Foot>
        }
      >
        <Body gap={12}>
          <Txt v="h1">When are you free?</Txt>
          <Txt v="sub">Tap all that suit you.</Txt>
          {days.map((date) => (
            <View key={date} style={{ gap: 8 }}>
              <Txt raw v="b">
                {day(`${date}T06:00:00Z`)}
              </Txt>
              <Row gap={8}>
                {DAY_PARTS.map((part) => (
                  <Chip key={part} square on={free[`${date}|${part}`] === true} onPress={() => setFree((f) => ({ ...f, [`${date}|${part}`]: !f[`${date}|${part}`] }))} style={{ flex: 1 }}>
                    {PART[part]}
                  </Chip>
                ))}
              </Row>
            </View>
          ))}
          <Note tone="good">Asking for another time is not a hit.</Note>
        </Body>
      </Screen>
    );
  }

  const times = offer?.startsAt ? [offer.startsAt] : (meeting?.timesOffered ?? []);
  const until = offer?.replyDueAt ?? meeting?.payBy ?? null;
  const confirm = async () => {
    if (!picked) return;
    if (offer?.interviewId) {
      const out = await apps.replyOffer.run(offer.interviewId, 'yes');
      if (out.ok) replace('J31-Applications');
      else toast1(out.problem);
    } else if (meeting) {
      const out = await apps.meetings.accept.run(meeting.id, picked);
      if (out.ok) replace(out.value ? 'J33c-Booked' : 'J33-ApplicationStatus', ids);
      else toast1(out.problem);
    }
  };
  const waiting = a.state !== 'pick_time' && a.state !== 'offer';
  return (
    <Screen
      top={<Top title="Pick a time" back="J31-Applications" right={HELP} />}
      foot={
        waiting ? (
          <Foot>
            <Btn label="See my application" onPress={() => replace('J33-ApplicationStatus', ids)} />
          </Foot>
        ) : (
          <Foot>
            <Btn label="Confirm time" disabled={!picked} busy={apps.meetings.accept.pending || apps.replyOffer.pending} onPress={() => void confirm()} testID="j34-confirm" />
            <TextBtn tone="soft" label="No, not interested" to="J34d-SayNo" params={ids} />
          </Foot>
        )
      }
    >
      <Body gap={12}>
        {jobRow}
        {apps.meetings.error ? <ErrorBox words={say(apps.meetings.error)} onRetry={apps.meetings.retry} /> : null}
        <Txt v="h1">{offer ? 'Can you come?' : 'When can you come?'}</Txt>
        <Txt v="sub">{offer ? 'Our team fixed this time for you.' : 'The business gave these times. You pick one.'}</Txt>
        {waiting
          ? null
          : times.map((at) => {
              const other = meeting ? clash(at, apps.meetings.matches, meeting.id) : null;
              const on = picked === at;
              return (
                <Card key={at} row on={on} onPress={other ? undefined : () => setPicked(at)} style={{ padding: 14, borderWidth: on ? 2 : 1, borderColor: on ? C.royal : C.line, backgroundColor: other ? '#F5F6FA' : on ? C.sky : C.white }} testID={`time-${at}`}>
                  <View style={{ flex: 1 }}>
                    <Txt raw v="small">
                      {day(at)}
                    </Txt>
                    <Txt raw style={{ fontSize: 20, fontWeight: '800', color: other ? C.soft : C.navy }}>
                      {time(at)}
                    </Txt>
                    {other ? <Txt style={{ fontSize: 12.5, fontWeight: '800', color: C.warn }}>You have another interview then</Txt> : null}
                  </View>
                  {other ? null : <Radio on={on} />}
                </Card>
              );
            })}
        {!offer && !waiting ? (
          <Tap to="J34b-MyFreeTime" params={ids} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.edge }}>
            <Icon n="cal" size={20} color={C.royal} />
            <Txt style={{ flex: 1 }}>None of these? Tell us when you are free</Txt>
            <Icon n="chev" size={18} color={C.royal} />
          </Tap>
        ) : null}
        {until ? (
          <Txt v="small" center>
            {t('Answer by {time}', { time: dayTime(until) })}
          </Txt>
        ) : null}
      </Body>
    </Screen>
  );
}
