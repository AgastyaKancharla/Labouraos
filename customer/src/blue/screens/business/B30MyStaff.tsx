/** B30: my staff. B31: one worker. B32: the worker left. B33: where the replacement stands. */
import { useState } from 'react';
import { View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import type { StaffMember } from '@/api/v3b';
import { claimEnd, claimSteps, reasonWords, useStaff } from '../../data/useBusiness';
import { say } from '../../data/core';
import { addDays, dayKey } from '../../data/when';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { day } from '../../i18n/format';
import { replace, useScreenName } from '../../nav';
import { C } from '../../theme';
import { Body, Btn, Card, Empty, Foot, Note, Row, Screen, Select, Stack, Tag, Tap, Timeline, Top, Txt } from '../../ui';
import { Choice, Face, Loaded, Pair, Plain, Problems, useBizMe, useHelp, useParam } from './parts';

const dayWords = (key: string) => day(`${key.slice(0, 10)}T06:00:00Z`);

const STATES: Record<StaffMember['state'], { word: string; tone: 'good' | 'warn' | 'sky' }> = {
  fee_due: { word: 'Payment due', tone: 'warn' },
  joining_soon: { word: 'Joining soon', tone: 'sky' },
  working: { word: 'Working', tone: 'good' },
  left: { word: 'Left', tone: 'warn' },
  replaced: { word: 'Replaced', tone: 'sky' },
  completed: { word: 'Completed', tone: 'sky' },
};

export default function B30MyStaff() {
  const name = useScreenName();
  const me = useBizMe();
  const staff = useStaff(me.profileId);
  const id = useParam('placement');
  if (name === 'B30-MyStaff') return <List staff={staff} />;
  const one = staff.find(id);
  if (!one) {
    if (staff.data) return <Plain title="My staff" head="This worker is not on your list now." button="See my staff" to="B30-MyStaff" back="B30-MyStaff" />;
    return (
      <Screen top={<Top title="My staff" back="B30-MyStaff" />}>
        <Body>
          <Loaded load={staff}>{() => null}</Loaded>
        </Body>
      </Screen>
    );
  }
  if (name === 'B32-WorkerLeft') return <Left one={one} staff={staff} />;
  if (name === 'B33-ReplacementStatus') return <Status one={one} />;
  return <Worker one={one} staff={staff} />;
}

type Staff = ReturnType<typeof useStaff>;

const dates = (s: StaffMember) => (s.joinedOn ? t('Joined {day}', { day: dayWords(s.joinedOn) }) : s.joiningOn ? t('Joins {day}', { day: dayWords(s.joiningOn) }) : '');

function List({ staff }: { staff: Staff }) {
  return (
    <Screen
      tabs={['biz', 'people']}
      top={<Top title="My staff" back="B34-Profile" />}
      foot={
        <Foot>
          <Btn kind="ghost" label="Hire more" icon="plus" to="B11-PostJob" />
        </Foot>
      }
    >
      <Body gap={12}>
        <Loaded load={staff}>
          {(rows) =>
            rows.length === 0 ? (
              <Empty shape="paper" title="No staff yet" sub="People you hire with Laboura show here." action={<Btn label="See people" to="B17-Applicants" />} />
            ) : (
              <>
                {rows.map((s) => (
                  <Tap key={s.placementId} to="B31-Worker" params={{ placement: s.placementId }} label={s.firstName} testID={`b30-${s.placementId}`}>
                    <Card row gap={12}>
                      <Face name={s.firstName} size={52} />
                      <View style={{ flex: 1, gap: 3, alignItems: 'flex-start' }}>
                        <Txt raw v="h3">
                          {s.firstName}
                        </Txt>
                        <Txt raw v="small">
                          {[t(s.trade), dates(s)].filter(Boolean).join(', ')}
                        </Txt>
                        <Tag tone={STATES[s.state].tone}>{STATES[s.state].word}</Tag>
                        {s.guarantee && s.guarantee.day !== null && s.guarantee.of > s.guarantee.day ? (
                          <Txt raw v="small">
                            {t('{n} days of free replacement left', { n: s.guarantee.of - s.guarantee.day })}
                          </Txt>
                        ) : null}
                      </View>
                    </Card>
                  </Tap>
                ))}
              </>
            )
          }
        </Loaded>
      </Body>
    </Screen>
  );
}

function Ring({ done, of }: { done: number; of: number }) {
  const round = 2 * Math.PI * 58;
  return (
    <View style={{ width: 140, height: 140, alignSelf: 'center', alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={140} height={140} viewBox="0 0 140 140" style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx="70" cy="70" r="58" stroke={C.sky} strokeWidth="12" fill="none" />
        <Circle cx="70" cy="70" r="58" stroke={C.royal} strokeWidth="12" fill="none" strokeLinecap="round" strokeDasharray={`${round}`} strokeDashoffset={round * (1 - Math.min(1, done / Math.max(1, of)))} />
      </Svg>
      <Txt raw style={{ fontSize: 30, fontWeight: '800', color: C.deep }}>
        {String(done)}
      </Txt>
      <Txt raw v="small">
        {t('of {n} days', { n: of })}
      </Txt>
    </View>
  );
}

function Worker({ one: s, staff }: { one: StaffMember; staff: Staff }) {
  const help = useHelp();
  const report = !s.claim && staff.workers.data?.open === true && (s.canReportLeft || staff.canReport(s.placementId));
  return (
    <Screen
      top={<Top title="One worker" back="B30-MyStaff" right={help.right} />}
      foot={
        <Foot>
          {s.claim ? <Btn label="See the replacement" to="B33-ReplacementStatus" params={{ placement: s.placementId }} /> : null}
          {s.state === 'fee_due' ? <Btn label="See payments" to="B36-Payments" /> : null}
          {report ? <Btn kind="line" label="This worker left" to="B32-WorkerLeft" params={{ placement: s.placementId }} testID="b31-left" /> : null}
          <Btn kind="ghost" icon="chat" label="Message us" to={help.to} />
        </Foot>
      }
    >
      <Body gap={14}>
        <View style={{ alignItems: 'center', gap: 8 }}>
          <Face name={s.firstName} size={90} />
          <Txt raw v="h1">
            {s.firstName}
          </Txt>
          <Txt raw v="small">
            {t(s.trade)}
          </Txt>
          <Tag tone={STATES[s.state].tone}>{STATES[s.state].word}</Tag>
        </View>
        {s.guarantee && s.guarantee.day !== null && s.state === 'working' ? <Ring done={s.guarantee.day} of={s.guarantee.of} /> : null}
        <Card gap={2}>
          {s.joinedOn ? <Pair label={t('Joined')} value={dayWords(s.joinedOn)} /> : s.joiningOn ? <Pair label={t('First day')} value={dayWords(s.joiningOn)} /> : null}
          {s.salaryPaise ? <Pair label={t('Pay')} value={amount(s.salaryPaise)} /> : null}
          {s.guarantee?.endsOn ? <Pair label={t('Free replacement until')} value={dayWords(s.guarantee.endsOn)} /> : null}
          {typeof s.guarantee?.replacementsLeft === 'number' ? <Pair label={t('Replacements left')} value={String(s.guarantee.replacementsLeft)} /> : null}
        </Card>
        {s.guaranteeEnded ? <Note icon="info">The time for a free replacement is over.</Note> : null}
      </Body>
    </Screen>
  );
}

function Left({ one: s, staff }: { one: StaffMember; staff: Staff }) {
  const [last, setLast] = useState('');
  const [reason, setReason] = useState<string | null>(null);
  const answer = staff.workers.data;
  const today = dayKey();
  const back = Array.from({ length: 45 }, (_, i) => addDays(today, -i)).filter((d) => !s.joinedOn || d >= s.joinedOn.slice(0, 10));
  const send = async () => {
    if (!last || !reason) return;
    const out = await staff.left.run(s.placementId, { workerLeftOn: last, reason, note: null });
    if (out.ok) replace('B33-ReplacementStatus', { placement: s.placementId });
  };
  const group = (title: string, list: string[]) =>
    list.length ? (
      <Stack gap={8}>
        <Txt v="h3">{title}</Txt>
        {list.map((r) => (
          <Choice key={r} title={reasonWords(r)} on={reason === r} onPress={() => setReason(r)} testID={`b32-${r}`} />
        ))}
      </Stack>
    ) : null;
  return (
    <Screen
      top={<Top title="This worker left" back="B31-Worker" />}
      foot={
        answer?.open ? (
          <Foot>
            <Btn label="Send" disabled={!last || !reason} busy={staff.left.pending} onPress={() => void send()} testID="b32-send" />
          </Foot>
        ) : undefined
      }
    >
      <Body gap={14}>
        <Loaded load={staff.workers}>
          {(w) =>
            !w.open ? (
              <Empty shape="paper" title="This is not open in the app yet." sub="Message us and tell us." action={<Btn label="Message us" to="H04-Chat" />} />
            ) : (
              <>
                <Txt v="h2">{t('Tell us about {name}', { name: s.firstName })}</Txt>
                <Select label="Last working day" value={last} options={back.map((d) => ({ value: d, label: dayWords(d), raw: true }))} onChange={setLast} placeholder="Pick the day" testID="b32-day" />
                {group('A free replacement is given for', w.reasons.covered)}
                {group('No free replacement for', w.reasons.notCovered)}
                {group('Did not join', w.reasons.neverJoined)}
                <Problems problem={staff.left.error} />
              </>
            )
          }
        </Loaded>
      </Body>
    </Screen>
  );
}

function Status({ one: s }: { one: StaffMember }) {
  const help = useHelp();
  const claim = s.claim;
  const end = claim ? claimEnd(claim) : null;
  return (
    <Screen
      top={<Top title="Replacement status" back="B30-MyStaff" />}
      foot={
        <Foot>
          <Btn kind="ghost" icon="chat" label="Message us" to={help.to} />
        </Foot>
      }
    >
      <Body gap={14}>
        <Txt raw v="h2">
          {s.firstName}
        </Txt>
        {!claim ? (
          <Note icon="info">We have it. Our team looks at it and tells you what comes next.</Note>
        ) : end ? (
          <Note icon="info">{say(end)}</Note>
        ) : (
          <Timeline steps={claimSteps(claim).map((step, i, all) => ({ title: step.text.text, sub: step.by ? t(step.done ? 'On {day}' : 'By {day}', { day: dayWords(step.by) }) : undefined, rawSub: true, state: step.done ? ('done' as const) : i === all.findIndex((x) => !x.done) ? ('now' as const) : ('todo' as const) }))} />
        )}
        <Row>
          <Txt v="small">Our team shows you the new person. You do not have to look for one.</Txt>
        </Row>
      </Body>
    </Screen>
  );
}
