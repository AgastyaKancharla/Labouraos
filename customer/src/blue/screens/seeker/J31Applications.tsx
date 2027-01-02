import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import type { AppState, Application, ApplicationsNow } from '../../data/useApplications';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { day, dayTime } from '../../i18n/format';
import { go, useScreenName } from '../../nav';
import { C, G } from '../../theme';
import { BlueTop, Btn, Card, ErrorBox, IconBtn, Loading, Photo, Row, Screen, Skyline, Tag, Tap, Tile, Top, Txt, Icon, type Tone } from '../../ui';
import { rangeOf, titleOf, useMine, whereOf } from './common';

const INTERVIEW: readonly AppState[] = ['times_coming', 'pick_time', 'pay_left', 'id_left', 'id_with_team', 'being_fixed', 'booked', 'offer', 'moved'];
const SENT: readonly AppState[] = ['held', 'sent', 'invited'];
const tabOf = (a: Application): 'sent' | 'interview' | 'results' => (SENT.includes(a.state) ? 'sent' : INTERVIEW.includes(a.state) ? 'interview' : 'results');

const LOOK: Record<AppState, [tag: string, tone: Tone, next: string, button: string | null]> = {
  held: ['Not sent yet', 'warn', 'Finish the steps and it goes to the business.', 'Finish and send'],
  sent: ['Sent', 'warn', 'Waiting for the business to accept', null],
  invited: ['A business wants you', 'good', 'Please answer.', 'Answer now'],
  times_coming: ['Business accepted', 'good', 'The business now gives the interview times.', null],
  pick_time: ['Business accepted', 'good', 'Next: pick your interview time.', 'Pick a time'],
  pay_left: ['Business accepted', 'good', 'Next: pay, so your time is kept.', 'See what is left'],
  id_left: ['Business accepted', 'good', 'Next: check your ID.', 'Check my ID'],
  id_with_team: ['Business accepted', 'good', 'Our team is checking your ID.', null],
  being_fixed: ['Business accepted', 'good', 'Your interview is being fixed.', null],
  booked: ['Interview', 'sky', '', 'See interview'],
  how_was_it: ['Interview', 'sky', 'Tell us how it went.', 'Tell us how it went'],
  waiting_answer: ['Interview', 'sky', 'Waiting for the result.', null],
  check: ['Interview', 'sky', 'Our team asks you both.', null],
  selected: ['Selected', 'good', 'You got the job!', 'See my job'],
  joined: ['Selected', 'good', 'You joined this job.', 'See my job'],
  not_selected: ['Not this time', 'navy', 'The business took someone else.', null],
  no_show: ['Did not come', 'bad', 'You missed this interview. If this is wrong, tell us.', null],
  not_taken: ['Ended', 'navy', 'The time to take this interview is over.', null],
  declined: ['Ended', 'navy', 'You said no.', null],
  cancelled: ['Cancelled', 'navy', 'This interview does not happen.', null],
  moved: ['Interview', 'sky', 'The time was changed.', null],
  closed: ['Ended', 'navy', 'This job is closed now.', null],
  offer: ['Interview', 'sky', 'A time is waiting for your answer.', 'Answer now'],
  updating: ['Sent', 'warn', 'Being updated', null],
};
const STEP: Record<AppState, number> = { held: 0, sent: 1, invited: 1, times_coming: 2, pick_time: 2, pay_left: 2, id_left: 2, id_with_team: 2, being_fixed: 2, booked: 2, offer: 2, moved: 2, how_was_it: 3, waiting_answer: 3, check: 3, selected: 4, joined: 4, not_selected: 4, no_show: 4, not_taken: 4, declined: 4, cancelled: 4, closed: 4, updating: 1 };

const open = (a: Application) => (a.to ? () => go(a.to!.name, a.to!.params) : undefined);

function Row1({ a }: { a: Application }) {
  const [tag, tone, next, button] = LOOK[a.state];
  const step = STEP[a.state];
  const hot = a.group === 'now';
  return (
    <Card gap={10} style={{ padding: 14, borderWidth: hot ? 2 : 1, borderColor: hot ? C.royal : C.line }} testID={`app-${a.state}`}>
      <Tap onPress={open(a)} disabled={!a.to} style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
        <Photo work={a.job.trade} width={70} height={70} />
        <View style={{ flex: 1, gap: 2 }}>
          <Row>
            <Tag tone={tone}>{tag}</Tag>
          </Row>
          <Txt v="b" lines={2}>
            {titleOf(a.job)}
          </Txt>
          <Txt v="small" raw lines={1}>
            {a.business ?? whereOf({ area: a.job.area })}
          </Txt>
          <Txt raw style={{ fontWeight: '800', color: C.royal }}>
            {rangeOf(a.job)}
          </Txt>
        </View>
        {a.to ? <Icon n="chev" size={18} color={C.arrow} /> : null}
      </Tap>
      <Row gap={6} style={{ alignItems: 'flex-start' }}>
        {['Applied', 'Accepted', 'Interview', 'Result'].map((label, i) => (
          <View key={label} style={{ flex: 1, gap: 4 }}>
            <View style={{ height: 5, borderRadius: 3, backgroundColor: i < step ? C.good : i === step ? C.royal : '#DCE6F8' }} />
            <Txt lines={2} style={{ fontSize: 12, fontWeight: '700', color: i < step ? C.good : i === step ? C.royal : C.soft }}>
              {label}
            </Txt>
          </View>
        ))}
      </Row>
      {a.state === 'booked' && a.startsAt ? (
        <Txt raw v="b">
          {dayTime(a.startsAt)}
        </Txt>
      ) : next ? (
        <Txt v="small">{next}</Txt>
      ) : null}
      {button && a.to ? <Btn sm kind={a.state === 'booked' ? 'ghost' : 'primary'} label={button} onPress={open(a)} style={{ alignSelf: 'stretch' }} /> : null}
    </Card>
  );
}

/** The ones whose business said yes, the best paid first (J33d). */
export function accepted(apps: ApplicationsNow): Application[] {
  const rows = apps.all.filter((a) => ['pick_time', 'pay_left', 'id_left', 'id_with_team', 'being_fixed', 'booked', 'offer'].includes(a.state));
  return [...rows].sort((a, b) => (b.job.salaryMaxPaise ?? 0) - (a.job.salaryMaxPaise ?? 0));
}

/** J31 all applications, J32 none yet. */
export default function J31Applications() {
  const name = useScreenName() ?? 'J31-Applications';
  const { home, apps } = useMine();
  const [tab, setTab] = useState<'all' | 'sent' | 'interview' | 'results'>('all');
  const rows = apps.all.filter((a) => tab === 'all' || tabOf(a) === tab);
  const count = (k: typeof tab) => apps.all.filter((a) => k === 'all' || tabOf(a) === k).length;
  const many = accepted(apps);
  const g = home.data?.guarantee;
  const left = g?.status === 'running' && g.day !== null ? Math.max(0, g.totalDays - g.day + 1) : null;
  const notSent = apps.notSent[0];
  const emptyPage = (name === 'J32-ApplicationsEmpty' || apps.all.length === 0) && !apps.loading && !apps.error;

  if (emptyPage && apps.all.length === 0) {
    return (
      <Screen top={<Top title="My Applications" back={null} />} tabs={['js', 'apps']}>
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}>
          <Photo work="Delivery" width={240} height={240} radius={120} />
          <Txt v="h1" center>
            No applications yet
          </Txt>
          <Txt v="sub" center>
            Jobs you apply for will show here.
          </Txt>
          <Btn label="Find Jobs" to="J14-Jobs" style={{ minWidth: 200 }} />
        </View>
      </Screen>
    );
  }

  return (
    <Screen tabs={['js', 'apps']}>
      <BlueTop style={{ paddingBottom: 46, gap: 10 }}>
        <Skyline opacity={0.18} />
        <Row between style={{ paddingHorizontal: 18, paddingTop: 8 }}>
          <Txt v="h1" style={{ color: C.white, flex: 1 }} accessibilityRole="header">
            My Applications
          </Txt>
          <IconBtn n="bell" glass label="Notifications" to="J48-Notifications" />
        </Row>
        {left !== null && g ? (
          <Row gap={14} style={{ paddingHorizontal: 20 }}>
            <View style={{ width: 84, height: 84, borderRadius: 42, borderWidth: 6, borderColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
              <Txt raw style={{ fontSize: 30, fontWeight: '800', color: C.white }}>
                {left}
              </Txt>
            </View>
            <View style={{ flex: 1 }}>
              <Txt style={{ color: C.white, fontWeight: '800', fontSize: 18 }}>{t('{n} days left', { n: left })}</Txt>
              {g.endsOn && home.data ? <Txt style={{ color: C.onBlue, fontSize: 14 }}>{t('No suitable offer by {date}? You can get {fee} back.', { date: day(g.endsOn), fee: amount(home.data.payment.amountPaise) })}</Txt> : null}
            </View>
          </Row>
        ) : null}
      </BlueTop>
      <View style={{ marginTop: -34, marginHorizontal: 16, flexDirection: 'row', padding: 8, gap: 4, borderRadius: 20, backgroundColor: C.white, boxShadow: '0px 14px 26px -18px rgba(7,27,77,.6)' }}>
        {(
          [
            ['all', 'All'],
            ['sent', 'Sent'],
            ['interview', 'Interview'],
            ['results', 'Results'],
          ] as const
        ).map(([key, label]) => (
          <Tap key={key} role="radio" on={tab === key} onPress={() => setTab(key)} style={{ flex: 1, minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 14, backgroundColor: tab === key ? C.royal : 'transparent', backgroundImage: tab === key ? G.tile : 'none' }}>
            <Txt raw style={{ fontSize: 20, fontWeight: '800', color: tab === key ? C.white : C.navy }}>
              {count(key)}
            </Txt>
            <Txt lines={1} style={{ fontSize: 12.5, fontWeight: '700', color: tab === key ? C.white : C.soft }}>
              {label}
            </Txt>
          </Tap>
        ))}
      </View>
      <View style={{ padding: 16, gap: 12 }}>
        {apps.error ? <ErrorBox words={say(apps.error)} onRetry={apps.retry} /> : null}
        {apps.loading ? <Loading rows={3} /> : null}
        {notSent ? (
          <Card kind="tint" gap={4}>
            <Txt v="b">An application could not be sent</Txt>
            <Txt v="small">The job is closed, or its work is not on your profile.</Txt>
          </Card>
        ) : null}
        {many.length > 1 && tab === 'all' ? (
          <Card row gap={12} to="J33d-Compare" style={{ backgroundColor: C.goodBg, padding: 12 }}>
            <Tile n="star" tone="good" shape="round" />
            <View style={{ flex: 1 }}>
              <Txt v="b" style={{ color: C.goodInk }}>
                {t('{n} businesses accepted you', { n: many.length })}
              </Txt>
              <Txt v="small">Compare the pay and choose</Txt>
            </View>
            <Icon n="chev" size={18} color={C.good} />
          </Card>
        ) : null}
        {rows.map((a) => (
          <Row1 key={a.key} a={a} />
        ))}
        {!apps.loading && rows.length === 0 && apps.all.length > 0 ? (
          <Txt v="sub" center style={{ paddingVertical: 24 }}>
            Nothing here yet.
          </Txt>
        ) : null}

      </View>
    </Screen>
  );
}

