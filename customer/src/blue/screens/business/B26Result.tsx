/** B26: how did it go. B27: pay and first day. B28: hired. B29: why not. */
import { useState } from 'react';
import { View } from 'react-native';
import type { Match } from '@/api/meetings';
import { useStaff, usePlans } from '../../data/useBusiness';
import { firstName, stateOf, useMeetingPlans, useMeetings, type MeetingsNow } from '../../data/useMeetings';
import { useSayJoined } from '../../data/useRequests';
import { addDays, dayKey } from '../../data/when';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { day } from '../../i18n/format';
import { replace, useScreenName } from '../../nav';
import { C, G } from '../../theme';
import { Body, Btn, Field, Foot, Icon, Input, Note, Screen, Select, Stack, TextBtn, Top, Txt, useRoom } from '../../ui';
import { Choice, Loaded, Plain, Problems, Who, useBizMe, useHelp, useParam } from './parts';

const dayWords = (key: string) => day(`${key.slice(0, 10)}T06:00:00Z`);

export default function B26Result() {
  const name = useScreenName();
  const me = useBizMe();
  const vacancyId = useParam('vacancy');
  const ref = useParam('ref');
  const meetingId = useParam('meeting');
  const interview = useParam('interview');
  const meetings = useMeetings(me.profileId);
  const help = useHelp();
  const match = meetingId || (vacancyId && ref) ? meetings.find({ meetingId: meetingId || undefined, vacancyId, ref }) : null;
  // Our team takes the result of an interview it set up: the app has no place to send it.
  if (interview) return <Plain title="How did it go?" head="Tell our team how it went." button="Message us" to={help.to} back="B24-Interviews" />;
  if (!match) {
    if (meetings.data) return <Plain title="How did it go?" head="This interview is not there now." button="See interviews" to="B24-Interviews" back="B24-Interviews" />;
    return (
      <Screen top={<Top title="How did it go?" back="B24-Interviews" />}>
        <Body>
          <Loaded load={meetings}>{() => null}</Loaded>
        </Body>
      </Screen>
    );
  }
  if (name === 'B28-Hired') return <Hired m={match} />;
  if (name === 'B29-NotSelected') return <Why m={match} meetings={meetings} />;
  const state = stateOf(match);
  if (state !== 'answer_due' && state !== 'booked') {
    return <Plain title="How did it go?" head={state === 'waiting_other_answer' ? 'Your answer is saved' : state === 'selected' ? 'This person is hired.' : 'There is nothing to tell now.'} button={state === 'selected' ? 'See my staff' : 'See interviews'} to={state === 'selected' ? 'B30-MyStaff' : 'B24-Interviews'} back="B24-Interviews" />;
  }
  return name === 'B27-FirstDay' ? <FirstDay m={match} meetings={meetings} /> : <How m={match} />;
}

const argsOf = (m: Match) => ({ vacancy: m.vacancyId, ref: m.person?.ref, meeting: m.meeting?.id });
const who = (m: Match) => <Who name={m.person?.fullName || firstName(m)} sub={m.job.trade ? t(m.job.trade) : ''} clear={m.person?.photoUrl} />;

function How({ m }: { m: Match }) {
  return (
    <Screen top={<Top title="How did it go?" back="B24-Interviews" />}>
      <Body gap={12}>
        {who(m)}
        <Txt v="h2">{t('How did it go with {name}?', { name: firstName(m) })}</Txt>
        <Btn label="Selected" icon="check" to="B27-FirstDay" params={argsOf(m)} testID="b26-yes" />
        <Btn kind="ghost" label="Not selected" onPress={() => replace('B29-NotSelected', argsOf(m))} testID="b26-no" />
        <Btn kind="ghost" label="Did not come" onPress={() => replace('B29-NotSelected', { ...argsOf(m), came: 'no' })} testID="b26-noshow" />
      </Body>
    </Screen>
  );
}

function FirstDay({ m, meetings }: { m: Match; meetings: MeetingsNow }) {
  const [pay, setPay] = useState('');
  const [date, setDate] = useState('');
  const today = dayKey();
  const days = Array.from({ length: 60 }, (_, i) => addDays(today, i));
  const rupees = Number(pay);
  const send = async () => {
    if (!m.meeting) return;
    const out = await meetings.answer.run(m.meeting.id, { answer: 'selected', salaryPaise: rupees * 100, joiningDate: date });
    if (out.ok) replace('B28-Hired', argsOf(m));
  };
  return (
    <Screen
      top={<Top title="Pay and first day" back="B26-Result" />}
      foot={
        <Foot>
          <Btn label="Confirm first day" disabled={!(rupees >= 1000) || !date} busy={meetings.answer.pending} onPress={() => void send()} testID="b27-confirm" />
        </Foot>
      }
    >
      <Body gap={14}>
        {who(m)}
        <Note tone="good" icon="check">
          Nothing more to pay for this person.
        </Note>
        <Field label={m.job.salaryPeriod === 'daily' ? 'Pay a day' : 'Monthly pay'}>
          <Input value={pay} onChange={(v) => setPay(v.replace(/\D/g, '').slice(0, 7))} label="Monthly pay" keyboard="number-pad" max={7} testID="b27-pay" />
        </Field>
        <Select label="First day" value={date} options={days.map((d) => ({ value: d, label: dayWords(d), raw: true }))} onChange={setDate} placeholder="Pick the day" testID="b27-day" />
        <Note tone="warn">Check both. They cannot be changed after you confirm.</Note>
        <Problems problem={meetings.answer.error} />
      </Body>
    </Screen>
  );
}

function Hired({ m }: { m: Match }) {
  const room = useRoom();
  const me = useBizMe();
  const staff = useStaff(me.profileId);
  const joined = useSayJoined(me.profileId);
  const name = firstName(m);
  const row = staff.data?.find((s) => s.firstName === name && (s.state === 'joining_soon' || s.state === 'working' || s.state === 'fee_due')) ?? null;
  const first = row?.joiningOn ?? row?.joinedOn ?? null;
  const paid = m.meeting?.position?.paid ? m.meeting.position.totalPaise : null;
  const canSay = joined.available && row?.state === 'joining_soon' && first !== null && first.slice(0, 10) <= dayKey();
  return (
    <Screen
      foot={
        <Foot>
          <Btn label="See my staff" to="B30-MyStaff" testID="b28-staff" />
          <TextBtn label="Hire more" to="B11-PostJob" />
        </Foot>
      }
    >
      <View style={{ paddingTop: room.top + 40, paddingBottom: 30, paddingHorizontal: 24, alignItems: 'center', gap: 12, backgroundImage: G.blue, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 }}>
        <View style={{ width: 88, height: 88, borderRadius: 44, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
          <Icon n="users" size={44} color={C.royal} />
        </View>
        <Txt v="h1" center style={{ color: C.white, fontSize: 28 }}>
          {t('{name} is hired', { name })}
        </Txt>
      </View>
      <Body gap={12}>
        {who(m)}
        {first ? <Note icon="cal">{t('First day: {day}', { day: dayWords(first) })}</Note> : null}
        {row?.guarantee?.endsOn ? (
          <Note tone="good" icon="shield">
            {t('Free replacement until {day}', { day: dayWords(row.guarantee.endsOn) })}
          </Note>
        ) : null}
        {paid ? <Txt raw v="small">{t('You paid {amount} for this position.', { amount: amount(paid) })}</Txt> : null}
        {canSay ? <Btn kind="ghost" label="Yes, they came on the first day" busy={joined.pending} onPress={() => void joined.run(row.placementId, first.slice(0, 10))} /> : null}
        <Problems problem={joined.error} />
      </Body>
    </Screen>
  );
}

const REASONS: { key: string; title: string; reason: string }[] = [
  { key: 'exp', title: 'Not enough experience', reason: 'experience' },
  { key: 'pay', title: 'Wanted more pay', reason: 'salary_expectation' },
  { key: 'time', title: 'Timing does not suit', reason: 'not_suitable' },
  { key: 'other', title: 'Other reason', reason: 'other' },
];

function Why({ m, meetings }: { m: Match; meetings: MeetingsNow }) {
  const me = useBizMe();
  const noShow = useParam('came') === 'no';
  const [picked, setPicked] = useState<string | null>(null);
  const plans = useMeetingPlans(me.profileId, m.vacancyId, m.person?.ref ?? '');
  const percent = usePlans(me.profileId).data?.laterHireFeePercent;
  const state = stateOf(m);
  const sent = !['answer_due', 'booked'].includes(state);
  const left = plans.data?.covered?.peopleLeft ?? 0;
  const single = m.meeting?.position?.plan === 'single';
  const send = async () => {
    if (!m.meeting) return;
    const reason = REASONS.find((r) => r.key === picked)?.reason;
    await meetings.answer.run(m.meeting.id, noShow ? { answer: 'no_show' } : { answer: 'not_selected', reason });
  };
  return (
    <Screen
      top={<Top title={noShow ? 'Did not come' : 'Tell us why'} back="B26-Result" />}
      foot={
        <Foot>
          {sent ? (
            <Btn label="See more people" to="B17-Applicants" params={{ vacancy: m.vacancyId }} testID="b29-more" />
          ) : (
            <Btn label="Send" disabled={!noShow && !picked} busy={meetings.answer.pending} onPress={() => void send()} testID="b29-send" />
          )}
        </Foot>
      }
    >
      <Body gap={10}>
        {who(m)}
        {sent ? (
          <Stack gap={10}>
            <Note tone="good" icon="check">
              Your answer is saved
            </Note>
            {left > 0 ? (
              <Note tone="good" icon="users">
                Meet more people, nothing more to pay.
              </Note>
            ) : single ? (
              <Note icon="info">This plan covered one person.</Note>
            ) : null}
            {left === 0 && single && percent ? <Note icon="info">{t('For the next person you can pick the {percent}% plan, with replacement.', { percent })}</Note> : null}
          </Stack>
        ) : noShow ? (
          <Note icon="info">We save that the person did not come.</Note>
        ) : (
          <>
            <Txt v="h2">{t('Why not {name}?', { name: firstName(m) })}</Txt>
            {REASONS.map((r) => (
              <Choice key={r.key} title={r.title} on={picked === r.key} onPress={() => setPicked(r.key)} testID={`b29-${r.key}`} />
            ))}
          </>
        )}
        <Problems problem={meetings.answer.error} />
      </Body>
    </Screen>
  );
}
