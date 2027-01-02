/** B14: every vacancy on one card (b: the first one is live, c: nothing posted, d: the closed ones). */
import { useState } from 'react';
import { Share, View } from 'react-native';
import type { Match } from '@/api/meetings';
import type { HiringVacancy } from '@/api/v3b';
import { say } from '../../data/core';
import { isOver, notLive, useBusiness, useStaff, VACANCY_WORDS } from '../../data/useBusiness';
import { firstName, stateOf, useMeetings } from '../../data/useMeetings';
import { usePeopleCounts } from '../../data/usePeople';
import { useVacancy } from '../../data/useVacancyForm';
import { extraWords, payWords } from '../../data/words';
import { t } from '../../i18n';
import { clock, day, dayTime } from '../../i18n/format';
import { go, useScreenName } from '../../nav';
import { useSignUpDraft } from '../../state';
import { C, G } from '../../theme';
import { BlueTop, Body, Btn, Chip, Dots, ErrorBox, FactGrid, Foot, IconBtn, Loading, Photo, Row, Screen, Stack, Tag, Tap, Txt, Icon, type IconName } from '../../ui';
import { Mini, useBizMe } from './parts';

const at = (key: string) => `${key.slice(0, 10)}T06:00:00Z`;

export default function B14Jobs() {
  const name = useScreenName();
  const me = useBizMe();
  const pid = me.profileId;
  const biz = useBusiness(pid);
  const counts = usePeopleCounts(pid);
  const meetings = useMeetings(pid);
  const staff = useStaff(pid);
  const [tab, setTab] = useState<'open' | 'closed'>(name === 'B14d-Closed' ? 'closed' : 'open');
  const open = biz.vacancies.filter((v) => !isOver(v));
  const closed = biz.vacancies.filter(isOver);
  const shown = tab === 'open' ? open : closed;
  const loading = !biz.home.data || biz.hiring.loading;
  const failed = me.error ?? biz.home.error ?? biz.hiring.error;
  const total =
    loading || failed
      ? ''
      : biz.vacancies.length === 0
        ? t('Nothing posted yet')
        : [t('{n} open', { n: open.length }), counts.data && counts.applied > 0 ? t(counts.applied === 1 ? '1 person applied' : '{n} people applied', { n: counts.applied }) : null].filter(Boolean).join(', ');
  return (
    <Screen tabs={['biz', 'jobs']} foot={<Foot><Btn label="Post a vacancy, free" icon="plus" to="B11-PostJob" testID="b14-post" /></Foot>}>
      <BlueTop style={{ paddingBottom: 18, paddingHorizontal: 20 }}>
        <Row between>
          <Stack gap={4} style={{ flex: 1 }}>
            <Txt v="h1" style={{ fontSize: 28, color: C.white }}>
              My vacancies
            </Txt>
            <Txt raw style={{ color: C.onBlue }}>
              {total}
            </Txt>
          </Stack>
          <IconBtn n="bell" size={24} color={C.white} label="Notifications" to="B40-Notifications" />
        </Row>
      </BlueTop>
      <Body gap={16}>
        {failed ? <ErrorBox words={say(failed)} onRetry={() => (me.error ? me.retry() : (biz.home.retry(), biz.hiring.retry()))} /> : loading ? <Loading kind="card" rows={2} /> : null}
        {!loading && !failed && closed.length > 0 ? (
          <Row gap={8}>
            <Chip on={tab === 'open'} onPress={() => setTab('open')} testID="b14-open">
              {t('Open, {n}', { n: open.length })}
            </Chip>
            <Chip on={tab === 'closed'} onPress={() => setTab('closed')} testID="b14-closed">
              {t('Closed, {n}', { n: closed.length })}
            </Chip>
          </Row>
        ) : null}
        {!loading && !failed
          ? shown.map((v) => (
              <VacancyCard
                key={v.id}
                profileId={pid}
                v={v}
                applied={counts.of(v.id) ? counts.of(v.id)!.theyInterested + counts.of(v.id)!.both : counts.data ? 0 : null}
                suit={counts.of(v.id)?.suit ?? 0}
                matches={meetings.matches.filter((m) => m.vacancyId === v.id)}
                joinedName={staff.data?.find((s) => s.vacancyCode !== null && s.vacancyCode === v.code && s.state === 'working') ?? null}
              />
            ))
          : null}
        {!loading && !failed && shown.length === 0 ? (
          <View style={{ alignItems: 'center', gap: 10, paddingVertical: 24 }}>
            <View style={{ width: 176, height: 176, borderRadius: 88, alignItems: 'center', justifyContent: 'center', backgroundImage: G.blue }}>
              <Dots shape="paper" size={130} />
            </View>
            <Txt v="h2" center>
              {biz.vacancies.length === 0 ? 'Who do you need?' : tab === 'open' ? 'No open vacancy now' : 'Nothing is closed'}
            </Txt>
            {biz.vacancies.length === 0 ? (
              <Txt v="sub" center>
                Post your first vacancy. It is free, and people near you can see it.
              </Txt>
            ) : null}
          </View>
        ) : null}
      </Body>
    </Screen>
  );
}

interface CardProps {
  profileId: string;
  v: HiringVacancy;
  applied: number | null;
  suit: number;
  matches: Match[];
  joinedName: { firstName: string; placementId: string } | null;
}

function VacancyCard({ profileId, v, applied, suit, matches, joinedName }: CardProps) {
  // Hours and what is given are on the vacancy's own page only.
  const more = useVacancy(profileId, notLive(v) ? '' : v.id).data;
  const { patch } = useSignUpDraft('vacancy');
  const over = isOver(v);
  const title = v.role || v.trade;
  const booked = matches.find((m) => stateOf(m) === 'booked' && m.meeting?.startsAt);
  const due = matches.find((m) => stateOf(m) === 'answer_due');
  const meets = Math.max(v.counts.interviews, matches.filter((m) => ['booked', 'waiting_seeker', 'accepted', 'answer_due'].includes(stateOf(m))).length);
  const left = Math.max(0, v.openings - v.filled);
  const pay = payWords(v);
  const facts: { n: IconName; text: string; raw: boolean }[] = [
    ...(more?.shiftStart && more.shiftEnd ? [{ n: 'sun' as const, text: t('{from} to {to}', { from: clock(more.shiftStart), to: clock(more.shiftEnd) }), raw: true }] : []),
    ...(more?.extras?.length ? [{ n: 'food' as const, text: more.extras.map(extraWords).join(', '), raw: true }] : []),
    ...(v.startDate ? [{ n: 'cal' as const, text: t('Starts {day}', { day: day(at(v.startDate)) }), raw: true }] : []),
  ];
  const open = () => go('B15-OneJob', { vacancy: v.id });
  const next = over
    ? joinedName
      ? { title: t('{name} is working', { name: joinedName.firstName }), sub: '', go: () => go('B31-Worker', { placement: joinedName.placementId }) }
      : null
    : notLive(v)
      ? null
      : due
        ? { title: t('How did it go with {name}?', { name: firstName(due) }), sub: t('Tell us the result.'), go: () => go('B26-Result', { vacancy: v.id, ref: due.person?.ref, meeting: due.meeting?.id }) }
        : booked
          ? { title: `${firstName(booked)}, ${dayTime(booked.meeting!.startsAt!)}`, sub: t('Interview is fixed'), go: () => go('B25-Interview', { vacancy: v.id, ref: booked.person?.ref, meeting: booked.meeting?.id }) }
          : (applied ?? 0) > 0
            ? { title: t('No interview fixed yet'), sub: t('Pick someone and call them for interview'), go: () => go('B17-Applicants', { vacancy: v.id }) }
            : suit > 0
              ? { title: t('No one applied yet'), sub: t(suit === 1 ? '1 person near you suits this' : '{n} people near you suit this', { n: suit }), go: () => go('B17b-PeopleWhoSuit', { vacancy: v.id }) }
              : null;
  const button = over
    ? { label: t('Post again'), go: () => { patch({ work: v.trade, people: v.openings, payMin: v.salaryMinPaise ? v.salaryMinPaise / 100 : null, payMax: v.salaryMaxPaise ? v.salaryMaxPaise / 100 : null }); go('B11-PostJob'); } }
    : notLive(v)
      ? { label: t('Make it live'), go: open }
      : (applied ?? 0) > 0
        ? { label: applied === 1 ? t('See 1 person') : t('See {n} people', { n: applied! }), go: () => go('B17-Applicants', { vacancy: v.id }) }
        : suit > 0
          ? { label: suit === 1 ? t('See 1 person') : t('See {n} people', { n: suit }), go: () => go('B17b-PeopleWhoSuit', { vacancy: v.id }) }
          : { label: t('Open'), go: open };
  const share = () => {
    const words = [t('We need {work}.', { work: t(v.trade) }), pay, t('Look on the Laboura app.')].filter(Boolean).join(' ');
    void Share.share({ message: words }).catch(() => undefined);
  };
  const status = VACANCY_WORDS[v.status];
  return (
    <View style={{ borderRadius: 22, borderWidth: 1.5, borderColor: C.line, backgroundColor: C.white, overflow: 'hidden' }} testID={`b14-card-${v.id}`}>
      <Tap onPress={open} label={title}>
        <View>
          <Photo work={v.trade} height={132} radius={0} />
          <View style={{ position: 'absolute', top: 10, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
            <Tag tone={status.tone === 'good' ? 'good' : status.tone === 'warn' ? 'warn' : 'sky'}>{status.word}</Tag>
            {!over ? <Tag tone="navy">{t(left === 1 ? '1 more needed' : '{n} more needed', { n: left })}</Tag> : null}
          </View>
        </View>
        <View style={{ paddingHorizontal: 14, paddingTop: 10, gap: 2 }}>
          <Txt v="h2" style={{ fontSize: 19 }}>
            {title}
          </Txt>
          {pay ? (
            <Txt raw style={{ fontSize: 16, fontWeight: '800', color: C.royal }}>
              {pay}
            </Txt>
          ) : null}
        </View>
      </Tap>
      <View style={{ padding: 14, gap: 10 }}>
        {facts.length ? <FactGrid facts={facts} /> : null}
        <Row gap={0} style={{ alignItems: 'stretch' }}>
          {[
            ...(applied === null ? [] : [{ n: String(applied), label: 'Applied', go: () => go('B17-Applicants', { vacancy: v.id }) }]),
            { n: String(meets), label: 'Interviews', go: () => go('B24-Interviews') },
            { n: t('{k} of {n}', { k: v.filled, n: v.openings }), label: 'Hired', go: () => go('B30-MyStaff') },
          ].map((x) => (
            <Tap key={x.label} onPress={x.go} style={{ flex: 1, alignItems: 'center', minHeight: 48, justifyContent: 'center' }}>
              <Txt raw style={{ fontSize: 18, fontWeight: '800', color: C.deep }}>
                {x.n}
              </Txt>
              <Txt v="small">{x.label}</Txt>
            </Tap>
          ))}
        </Row>
        {next ? (
          <Tap onPress={next.go} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 54, padding: 10, borderRadius: 14, backgroundColor: C.sky }}>
            <Icon n="cal" size={20} color={C.royal} />
            <View style={{ flex: 1 }}>
              <Txt raw v="b" style={{ fontSize: 15 }}>
                {next.title}
              </Txt>
              {next.sub ? (
                <Txt raw v="small">
                  {next.sub}
                </Txt>
              ) : null}
            </View>
            <Icon n="chev" size={18} color={C.arrow} />
          </Tap>
        ) : null}
        <Row gap={8}>
          <View style={{ flex: 1 }}>
            <Btn raw label={button.label} onPress={button.go} testID={`b14-go-${v.id}`} />
          </View>
          {v.status === 'open' ? <Mini n="share" label="Share" onPress={share} /> : null}
          {v.status === 'open' && more?.canEdit ? <Mini n="edit" label="Edit" onPress={() => go('B11-PostJob', { vacancy: v.id })} /> : null}
        </Row>
      </View>
    </View>
  );
}
