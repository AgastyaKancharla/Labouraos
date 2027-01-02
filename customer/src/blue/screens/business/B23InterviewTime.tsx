/** B23: one to three interview times. B23b: the person gave the times when they are free. */
import { useState } from 'react';
import type { MeetingTime, PositionPlan } from '@/api/meetings';
import { useBusiness } from '../../data/useBusiness';
import { firstName, stateOf, useMeetingPlans, useMeetings } from '../../data/useMeetings';
import { pickable } from '../../data/when';
import { t } from '../../i18n';
import { clock, day } from '../../i18n/format';
import { replace, useScreenName } from '../../nav';
import { useNow } from '@/lib/useNow';
import { Body, Btn, Card, Chip, Chips, Foot, Note, Screen, Stack, TextBtn, Top, Txt, toast } from '../../ui';
import { Choice, Loaded, Plain, Point, Problems, useBizMe, useHelp, useParam } from './parts';

const label = (x: MeetingTime) => `${day(`${x.date}T06:00:00Z`)}, ${clock(x.time)}`;
const dayLabel = (date: string) => day(`${date}T06:00:00Z`);

export default function B23InterviewTime() {
  const name = useScreenName();
  const me = useBizMe();
  const vacancyId = useParam('vacancy');
  const ref = useParam('ref');
  if (!vacancyId || !ref) return <Plain title="Pick interview times" head="Pick a person first." button="See people" to="B17-Applicants" back="B24-Interviews" />;
  return name === 'B23b-AskedNewTime' ? <Asked pid={me.profileId} vacancyId={vacancyId} ref_={ref} /> : <Pick pid={me.profileId} vacancyId={vacancyId} ref_={ref} />;
}

function Pick({ pid, vacancyId, ref_ }: { pid: string; vacancyId: string; ref_: string }) {
  const chosen = useParam('plan') as PositionPlan | '';
  const help = useHelp();
  const plans = useMeetingPlans(pid, vacancyId, ref_);
  const meetings = useMeetings(pid);
  const biz = useBusiness(pid);
  const now = useNow();
  const [picked, setPicked] = useState<MeetingTime[]>([]);
  const [onDay, setDay] = useState('');
  const match = meetings.find({ vacancyId, ref: ref_ });
  const state = match ? stateOf(match) : 'none';
  const again = (state === 'needs_times' || state === 'waiting_payment') && Boolean(match?.meeting);
  const data = plans.data;
  const person = match ? firstName(match) : t('this person');
  const args = { vacancy: vacancyId, ref: ref_ };
  const blocked = data && !again && (plans.before !== null || (!data.covered && !chosen));
  const times = data ? pickable(data.times, now) : null;
  const date = onDay || times?.days[0] || '';
  const most = data?.times.max ?? 1;
  const same = (a: MeetingTime, b: MeetingTime) => a.date === b.date && a.time === b.time;
  const toggle = (x: MeetingTime) => setPicked((old) => (old.some((p) => same(p, x)) ? old.filter((p) => !same(p, x)) : old.length >= most ? [...old.slice(1), x] : [...old, x]));
  const send = async () => {
    if (again && match?.meeting) {
      const out = await meetings.offerTimes.run(match.meeting.id, picked);
      if (!out.ok) return;
      if (state === 'waiting_payment') return replace('B21-Pay', args);
    } else {
      const out = await plans.start.run({ plan: chosen || undefined, times: picked });
      if (!out.ok) return;
      if (out.value.payPageToken) return replace('B21-Pay', args);
    }
    toast(t('Sent to {name}', { name: person }), true);
    replace('B24-Interviews');
  };
  const details = biz.details.data?.values;
  const where = [details?.street, details?.locality].filter((x): x is string => typeof x === 'string' && x !== '').join(', ');
  const ask = [details?.ownerName].find((x): x is string => typeof x === 'string' && x !== '') ?? '';
  return (
    <Screen
      top={<Top title="Pick interview times" back="B24-Interviews" right={help.right} />}
      foot={
        data && !blocked ? (
          <Foot>
            <Btn raw label={t('Send to {name}', { name: person })} disabled={picked.length === 0} busy={plans.start.pending || meetings.offerTimes.pending} onPress={() => void send()} testID="b23-send" />
          </Foot>
        ) : undefined
      }
    >
      <Body gap={14}>
        <Loaded load={plans}>
          {(d) =>
            blocked ? (
              <Stack gap={12}>
                <Note icon="info">One step comes before the interview times.</Note>
                <Btn label="Continue" to="B20-ChoosePlan" params={args} />
              </Stack>
            ) : (
              <>
                {again ? <Note tone="good" icon="check">You do not pay again.</Note> : null}
                <Txt v="h2">{most > 1 ? t('Pick up to {n} times. {name} takes one.', { n: most, name: person }) : t('Pick a time.')}</Txt>
                <Txt v="h3">Day</Txt>
                <Chips>
                  {times!.days.map((x) => (
                    <Chip key={x} raw on={x === date} onPress={() => setDay(x)} testID={`b23-day-${x}`}>
                      {dayLabel(x)}
                    </Chip>
                  ))}
                </Chips>
                <Txt v="h3">Time</Txt>
                <Chips>
                  {times!.clocks
                    .filter((time) => times!.open({ date, time }))
                    .map((time) => (
                      <Chip key={time} raw on={picked.some((p) => same(p, { date, time }))} onPress={() => toggle({ date, time })} testID={`b23-time-${time}`}>
                        {clock(time)}
                      </Chip>
                    ))}
                </Chips>
                {picked.length ? (
                  <Card kind="tint" gap={4}>
                    <Txt v="b">Your times</Txt>
                    {picked.map((p) => (
                      <Txt key={p.date + p.time} raw>
                        {label(p)}
                      </Txt>
                    ))}
                  </Card>
                ) : null}
                {where ? <Point n="pin" title="Where to come" sub={where} raw={false} /> : null}
                {ask ? <Point n="user" title="Who to ask for" sub={ask} raw={false} /> : null}
                {d.seekerHours ? <Txt v="small">{t('{name} has {n} hours to answer.', { name: person, n: d.seekerHours })}</Txt> : null}
                <Problems problem={plans.start.error ?? meetings.offerTimes.error} />
              </>
            )
          }
        </Loaded>
      </Body>
    </Screen>
  );
}

const hours = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let h = Number(from.slice(0, 2)); h < Number(to.slice(0, 2)); h += 1) out.push(`${String(h).padStart(2, '0')}:${from.slice(3, 5)}`);
  return out;
};

function Asked({ pid, vacancyId, ref_ }: { pid: string; vacancyId: string; ref_: string }) {
  const meetings = useMeetings(pid);
  const [picked, setPicked] = useState<MeetingTime | null>(null);
  const match = meetings.find({ vacancyId, ref: ref_ });
  const free = match?.meeting?.freeTimes ?? [];
  const person = match ? firstName(match) : t('A person');
  const args = { vacancy: vacancyId, ref: ref_ };
  const book = async () => {
    if (!match?.meeting || !picked) return;
    const out = await meetings.offerTimes.run(match.meeting.id, [picked]);
    if (!out.ok) return;
    toast(t('Sent to {name}', { name: person }), true);
    replace('B24-Interviews');
  };
  return (
    <Screen
      top={<Top title="Another time" back="B24-Interviews" />}
      foot={
        <Foot>
          {free.length ? <Btn label="Book this time" disabled={!picked} busy={meetings.offerTimes.pending} onPress={() => void book()} testID="b23b-book" /> : null}
          <TextBtn label="Give new times" onPress={() => replace('B23-InterviewTime', args)} />
        </Foot>
      }
    >
      <Body gap={10}>
        <Loaded load={meetings}>
          {() =>
            free.length ? (
              <>
                <Txt v="h2">{t('{name} asked for another time', { name: person })}</Txt>
                <Txt v="sub">Pick one of these.</Txt>
                {free.flatMap((f) =>
                  hours(f.from, f.to).map((time) => (
                    <Choice key={f.date + time} raw title={label({ date: f.date, time })} on={picked?.date === f.date && picked.time === time} onPress={() => setPicked({ date: f.date, time })} />
                  )),
                )}
                <Problems problem={meetings.offerTimes.error} />
              </>
            ) : (
              <Note icon="info">There are no asked times now. You can give new times.</Note>
            )
          }
        </Loaded>
      </Body>
    </Screen>
  );
}
