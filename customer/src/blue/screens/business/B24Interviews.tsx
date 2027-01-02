/** B24: every interview: waiting, fixed and done. */
import { useState } from 'react';
import type { Match } from '@/api/meetings';
import { useBusiness } from '../../data/useBusiness';
import { businessTab, firstName, stateOf, stateWords, useMeetings } from '../../data/useMeetings';
import { t } from '../../i18n';
import { dayTime } from '../../i18n/format';
import { go } from '../../nav';
import { say } from '../../data/core';
import { useNow } from '@/lib/useNow';
import { Body, Btn, Card, Chip, Chips, Empty, ErrorBox, Loading, Row, Screen, Tag, Tap, Top, Txt } from '../../ui';
import { Face, Off, useBizMe } from './parts';

type Tab = 'waiting' | 'fixed' | 'done';

export default function B24Interviews() {
  const me = useBizMe();
  const meetings = useMeetings(me.profileId);
  const biz = useBusiness(me.profileId);
  const now = useNow();
  const [chosen, setTab] = useState<Tab | null>(null);
  const mine = meetings.matches.filter((m) => m.meeting && businessTab(m) !== 'new');
  const visits = (biz.home.data?.interviews ?? []).map((i) => ({ ...i, tab: (i.state === 'result_sent' ? 'done' : i.state === 'waiting_for_candidate' ? 'waiting' : 'fixed') as Tab }));
  const count = (tab: Tab) => mine.filter((m) => businessTab(m) === tab).length + visits.filter((v) => v.tab === tab).length;
  const tab = chosen ?? (count('fixed') ? 'fixed' : count('waiting') ? 'waiting' : count('done') ? 'done' : 'fixed');
  const loading = (meetings.loading && !meetings.data) || (!biz.home.data && biz.home.loading);
  const failed = meetings.error ?? biz.home.error;
  const empty = !loading && !failed && count(tab) === 0;
  return (
    <Screen tabs={['biz', 'profile']} top={<Top title="Interviews" back="B34-Profile" />}>
      <Body gap={12}>
        <Chips>
          {(['waiting', 'fixed', 'done'] as const).map((key) => (
            <Chip key={key} raw on={tab === key} onPress={() => setTab(key)} testID={`b24-${key}`}>
              {t(key === 'waiting' ? 'Waiting, {n}' : key === 'fixed' ? 'Fixed, {n}' : 'Done, {n}', { n: count(key) })}
            </Chip>
          ))}
        </Chips>
        {failed ? <ErrorBox words={say(failed)} onRetry={() => (meetings.retry(), biz.home.retry())} /> : null}
        {loading ? <Loading rows={3} kind="card" /> : null}
        {!meetings.available && !visits.length ? <Off reason={meetings.reason} /> : null}
        {!loading
          ? mine.filter((m) => businessTab(m) === tab).map((m) => <Meet key={m.key} m={m} now={now} />)
          : null}
        {visits
          .filter((v) => v.tab === tab)
          .map((v) => (
            <Tap key={v.id} onPress={() => go(v.state === 'result_due' ? 'B26-Result' : 'B25-Interview', { interview: v.id })} label={v.candidate.firstName}>
              <Card row gap={12}>
                <Face name={v.candidate.firstName} clear={v.candidate.photoUrl} />
                <Row style={{ flex: 1, flexDirection: 'column', alignItems: 'flex-start' }} gap={2}>
                  <Txt raw v="h3">
                    {v.candidate.firstName}
                  </Txt>
                  <Txt raw v="small">
                    {[t(v.trade), dayTime(v.startsAt)].join(', ')}
                  </Txt>
                  <Tag tone={v.state === 'result_due' ? 'warn' : 'sky'}>{v.state === 'result_due' ? 'How did it go?' : v.state === 'result_sent' ? 'Your answer is saved' : v.state === 'upcoming' ? 'Interview fixed' : 'Waiting for the person'}</Tag>
                </Row>
              </Card>
            </Tap>
          ))}
        {empty && meetings.available ? <Empty shape="paper" title={tab === 'done' ? 'Nothing is done yet' : tab === 'waiting' ? 'No one is waiting' : 'No interview is fixed'} action={<Btn label="See people" to="B17-Applicants" />} /> : null}
      </Body>
    </Screen>
  );
}

function Meet({ m, now }: { m: Match; now: number }) {
  const state = stateOf(m);
  const words = stateWords(m, 'business', now);
  const args = { vacancy: m.vacancyId, ref: m.person?.ref, meeting: m.meeting?.id };
  const open = () => go('B25-Interview', args);
  const name = m.person?.fullName || firstName(m);
  const action =
    state === 'answer_due'
      ? { label: 'Tell us how it went', go: () => go('B26-Result', args) }
      : state === 'needs_times'
        ? { label: 'Pick new times', go: () => go(m.meeting?.freeTimes?.length ? 'B23b-AskedNewTime' : 'B23-InterviewTime', args) }
        : state === 'waiting_payment'
          ? { label: 'Go to payment', go: () => go('B21-Pay', args) }
          : null;
  return (
    <Card gap={10} testID={`b24-card-${m.key}`}>
      <Tap onPress={open} label={name}>
        <Row gap={12}>
          <Face name={name} clear={m.person?.photoUrl} />
          <Row gap={2} style={{ flex: 1, flexDirection: 'column', alignItems: 'flex-start' }}>
            <Txt raw v="h3">
              {name}
            </Txt>
            <Txt raw v="small">
              {[m.job.trade ? t(m.job.trade) : null, m.meeting?.startsAt ? dayTime(m.meeting.startsAt) : null].filter(Boolean).join(', ')}
            </Txt>
            <Tag tone={words.tone === 'good' ? 'good' : words.tone === 'warn' ? 'warn' : words.tone === 'bad' ? 'bad' : 'sky'}>{say(words.title)}</Tag>
          </Row>
        </Row>
      </Tap>
      {action ? <Btn label={action.label} onPress={action.go} /> : null}
    </Card>
  );
}
