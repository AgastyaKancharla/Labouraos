/** B10: the business Home, in every state (b: not on the map, c: no vacancy, d: first one live, e: result due, f: someone joins). */
import { useEffect } from 'react';
import { View } from 'react-native';
import type { Match } from '@/api/meetings';
import { useUnreadCount } from '@/push/unread';
import { all, box } from '../../css';
import { say } from '../../data/core';
import { businessNext, isOver, useBusiness, usePlans, useStaff } from '../../data/useBusiness';
import { firstName, nextFixed, stateOf, useMeetings } from '../../data/useMeetings';
import { usePeople, usePeopleCounts } from '../../data/usePeople';
import { useFormOptions } from '../../data/useRegister';
import { payWords, yearsWords, kmWords, personTitle } from '../../data/words';
import { daysFrom } from '../../data/when';
import { t } from '../../i18n';
import { day, leaf, time } from '../../i18n/format';
import { go, replace } from '../../nav';
import { C, G } from '../../theme';
import { Btn, Card, ErrorBox, Gold, IconBtn, IdCard, Icon, Line, Loading, Photo, Row, Screen, Stack, Tap, TextBtn, Txt, useRoom, type IconName } from '../../ui';
import { Face, Safety, useBizMe, useHelp } from './parts';

interface Meet {
  at: string | null;
  tag: string;
  title: string;
  sub: string;
  button: string | null;
  open: () => void;
}

export default function B10Home() {
  const room = useRoom();
  const unread = useUnreadCount();
  const me = useBizMe();
  const pid = me.profileId;
  const biz = useBusiness(pid);
  const counts = usePeopleCounts(pid);
  const meetings = useMeetings(pid);
  const staff = useStaff(pid);
  const plans = usePlans(me.owner ? pid : '');
  const options = useFormOptions();
  const help = useHelp();
  useEffect(() => {
    if (biz.first) replace(biz.first);
  }, [biz.first]);

  const home = biz.home.data;
  const ready = home !== null && !biz.hiring.loading && !biz.hiring.error;
  const live = biz.vacancies.filter((v) => !isOver(v));
  const ranked = [...live].sort((a, b) => (counts.of(b.id)?.theyInterested ?? 0) - (counts.of(a.id)?.theyInterested ?? 0));
  const top = ranked.find((v) => (counts.of(v.id)?.theyInterested ?? 0) > 0) ?? live[0] ?? null;
  const applied = top ? (counts.of(top.id)?.theyInterested ?? 0) : 0;
  const people = usePeople(pid, top && top.status === 'open' ? top.id : '', { applicants: Math.min(applied, 3) });
  const shown = (applied > 0 ? people.applied : people.suit).slice(0, 3);

  // A fixed time that is still to come; the server's own staff bookings count too.
  const now = Date.now();
  const fixed = nextFixed(meetings.matches, now);
  const due = meetings.matches.find((m) => stateOf(m) === 'answer_due') ?? null;
  const staffDue = home?.interviews.find((i) => i.state === 'result_due') ?? null;
  const staffNext = home?.interviews.find((i) => i.state === 'upcoming' && Date.parse(i.startsAt) > now) ?? null;
  const joining = (staff.data ?? []).find((s) => s.state === 'joining_soon') ?? null;

  const openMatch = (name: 'B25-Interview' | 'B26-Result', m: Match) => go(name, { vacancy: m.vacancyId, ref: m.person?.ref, meeting: m.meeting?.id });
  const resultSub = t('The interview is over. Tell us the result.');
  const meet: Meet = due
    ? { at: due.meeting?.startsAt ?? null, tag: 'Interview result', title: t('How did it go with {name}?', { name: firstName(due) }), sub: resultSub, button: 'Tell us', open: () => openMatch('B26-Result', due) }
    : staffDue
      ? { at: staffDue.startsAt, tag: 'Interview result', title: t('How did it go with {name}?', { name: staffDue.candidate.firstName }), sub: resultSub, button: 'Tell us', open: () => go('B26-Result', { interview: staffDue.id }) }
      : fixed?.meeting?.startsAt
        ? { at: fixed.meeting.startsAt, tag: 'Next interview', title: t('Meet {name}', { name: firstName(fixed) }), sub: `${daysFrom(fixed.meeting.startsAt, now) === 0 ? t('Today') : day(fixed.meeting.startsAt)}, ${time(fixed.meeting.startsAt)}`, button: 'See the interview', open: () => openMatch('B25-Interview', fixed) }
        : staffNext
          ? { at: staffNext.startsAt, tag: 'Next interview', title: t('Meet {name}', { name: staffNext.candidate.firstName }), sub: `${day(staffNext.startsAt)}, ${time(staffNext.startsAt)}`, button: 'See the interview', open: () => go('B25-Interview', { interview: staffNext.id }) }
          : joining
            ? { at: joining.joiningOn ? `${joining.joiningOn}T06:00:00Z` : null, tag: 'New staff', title: t('{name} is joining!', { name: joining.firstName }), sub: joining.joiningOn ? t('First day is {day}.', { day: day(`${joining.joiningOn}T06:00:00Z`) }) : t('The first day is not fixed yet.'), button: 'See my staff', open: () => go('B30-MyStaff') }
            : { at: null, tag: 'Next interview', title: t('No interview yet'), sub: t('It shows here when someone says yes.'), button: null, open: () => go('B24-Interviews') };
  const leafNow = meet.at ? leaf(meet.at) : null;

  // The one other thing that waits for the business.
  const next = ready ? businessNext({ home, matches: meetings.matches, vacancies: biz.vacancies, counts: counts.data, staff: staff.data ?? [], onMap: biz.shop.onMap, shopDue: biz.shop.next === 'photo' || biz.shop.next === 'proof', now }) : null;
  const pinNo = biz.shop.onMap === false;
  const photoNo = !pinNo && (biz.shop.next === 'photo' || biz.shop.next === 'proof') && biz.shop.data?.asked === true;
  const todo: { icon: IconName; title: string; sub: string; button: string; go: () => void } | null =
    next && next.button && ['pick_time', 'new_times', 'pay', 'again', 'not_live'].includes(next.key)
      ? { icon: next.key === 'pay' ? 'rupee' : next.key === 'not_live' ? 'bag' : 'cal', title: say(next.title), sub: '', button: next.button, go: () => go(next.to.name, next.to.params) }
      : pinNo
        ? { icon: 'pin', title: t('Put your business on the map'), sub: t('Your vacancy goes live only after this.'), button: 'Set my place now', go: () => go('B03d-SetPinLater') }
        : photoNo
          ? { icon: 'camera', title: t('Add a photo of your place'), sub: t('People trust a place they can see.'), button: 'Add photo', go: () => go('B04-ShopPhoto') }
          : null;

  const interviews = meetings.matches.filter((m) => ['waiting_seeker', 'accepted', 'booked', 'waiting_payment', 'needs_times'].includes(stateOf(m))).length + (home?.interviews.filter((i) => i.state === 'upcoming' || i.state === 'waiting_for_candidate').length ?? 0);
  const kept = (staff.data ?? []).filter((s) => s.guarantee?.plan === 'guarantee' && !s.guaranteeEnded).slice(0, 2);
  const days = kept[0]?.guarantee?.of ?? plans.data?.guarantee?.windowDays ?? null;
  const values = biz.details.data?.values ?? {};
  const kind = options.data?.business?.businessTypeGroups?.flatMap((g) => g.types).find((x) => x.value === values.businessType)?.label ?? t('Business');
  const failed = me.error ?? biz.home.error;

  return (
    <Screen tabs={['biz', 'home']}>
      <View style={[box('.top10'), { paddingTop: room.top - 2, paddingBottom: 50, backgroundImage: G.home }]}>
        <View style={[box('.hi10'), { marginBottom: 6 }]}>
          <Txt v="h1" lines={1} accessibilityRole="header" style={{ flex: 1, fontSize: 23, color: C.white }}>
            {home ? t('Hello, {name}', { name: (typeof values.ownerName === 'string' && values.ownerName.split(' ')[0]) || home.name }) : ' '}
          </Txt>
          <IconBtn n="bell" size={23} glass dot={unread > 0} label={unread > 0 ? 'Notifications, new' : 'Notifications'} to="B40-Notifications" testID="b10-bell" />
        </View>
        <View style={{ marginHorizontal: 14, minHeight: 204 }}>
          {home ? <IdCard to="B34-Profile" label="Open my business profile" name={home.name} work={kind} workIcon="shop" area={typeof values.locality === 'string' ? values.locality : null} code={home.code} verified={biz.verified} photoUri={biz.shop.data?.photoUrl ?? null} shape="store" /> : null}
        </View>
      </View>
      <View style={[box('.sheet10'), { flexGrow: 1 }]}>
        {failed && !home ? <ErrorBox words={say(failed)} onRetry={() => (me.error ? me.retry() : biz.home.retry())} /> : null}
        {!home && !failed ? (
          <View style={box('.now10')}>
            <Loading rows={3} />
          </View>
        ) : null}
        {home && ready ? (
          <>
            {biz.onHold ? (
              <View style={[box('.now10'), { gap: 10 }]}>
                <Txt v="b">{say(biz.onHold)}</Txt>
                <Btn label="Message us" to={help.to} />
              </View>
            ) : null}
            {todo ? (
              <View style={[box('.now10'), { borderWidth: 2, borderColor: C.royal, gap: 12 }]}>
                <Row gap={13}>
                  <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon n={todo.icon} size={28} color={C.royal} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt style={{ fontSize: 12.5, fontWeight: '700', color: C.royal }}>To do</Txt>
                    <Txt raw v="h2" style={{ fontSize: 18, lineHeight: 1.22 }}>
                      {todo.title}
                    </Txt>
                    {todo.sub ? (
                      <Txt raw v="small">
                        {todo.sub}
                      </Txt>
                    ) : null}
                  </View>
                </Row>
                <Btn label={todo.button} onPress={todo.go} testID="b10-todo" />
              </View>
            ) : null}
            {biz.vacancies.length === 0 && !biz.onHold ? (
              <View style={[box('.now10'), { gap: 12 }]}>
                <Row gap={13}>
                  <View style={{ width: 56, height: 56, borderRadius: 18, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon n="bag" size={28} color={C.royal} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt style={{ fontSize: 12.5, fontWeight: '700', color: C.royal }}>Free</Txt>
                    <Txt v="h2" style={{ fontSize: 18 }}>
                      Post your first vacancy
                    </Txt>
                    <Txt v="small">People near you can see it and apply.</Txt>
                  </View>
                </Row>
                <Btn label="Post a vacancy" kind={todo ? 'soft' : 'primary'} to="B11-PostJob" testID="b10-first" />
              </View>
            ) : null}

            <View style={[box('.now10'), { gap: 12 }, meet.button ? { borderWidth: 2, borderColor: C.royal } : null]}>
              <Tap onPress={meet.open} style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }} testID="b10-meet">
                <View style={box('.leaf10')}>
                  <View style={{ width: '100%', height: 20, backgroundColor: leafNow ? C.royal : '#C5D4EF', alignItems: 'center', justifyContent: 'center' }}>
                    <Txt raw style={{ fontSize: 12, fontWeight: '700', color: C.white }}>
                      {leafNow?.mon ?? ''}
                    </Txt>
                  </View>
                  <Txt raw style={[all('.leaf10 b'), { color: leafNow ? C.navy : '#9AAACB' }, leafNow ? null : { marginTop: 5 }]}>
                    {leafNow?.date ?? '–'}
                  </Txt>
                  {leafNow ? (
                    <Txt raw style={{ fontSize: 12, fontWeight: '700', color: C.soft }}>
                      {leafNow.week}
                    </Txt>
                  ) : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Txt style={{ fontSize: 12.5, fontWeight: '700', color: C.royal }}>{meet.tag}</Txt>
                  <Txt raw style={{ fontSize: 18, lineHeight: 1.22, fontWeight: '800' }}>
                    {meet.title}
                  </Txt>
                  <Txt raw v="small">
                    {meet.sub}
                  </Txt>
                </View>
                <Icon n="chev" size={20} color={C.arrow} />
              </Tap>
              {meet.button ? <Btn label={meet.button} onPress={meet.open} testID="b10-meet-button" /> : null}
            </View>

            {biz.vacancies.length > 0 ? (
              <View style={[box('.now10'), { gap: 12 }]}>
                <Row gap={0} style={{ alignItems: 'stretch' }}>
                  {[
                    { n: live.length, label: 'Open vacancies', to: 'B14-Jobs' as const },
                    ...(counts.data ? [{ n: counts.applied, label: 'People applied', to: 'B17-Applicants' as const }] : []),
                    { n: interviews, label: 'Interviews', to: 'B24-Interviews' as const },
                  ].map((x) => (
                    <Tap key={x.label} to={x.to} style={{ flex: 1, alignItems: 'center', minHeight: 56, justifyContent: 'center' }}>
                      <Txt raw style={{ fontSize: 24, fontWeight: '800', color: C.deep }}>
                        {x.n}
                      </Txt>
                      <Txt v="small" center>
                        {x.label}
                      </Txt>
                    </Tap>
                  ))}
                </Row>
                <Btn label="Post a vacancy, free" icon="plus" kind="soft" to="B11-PostJob" testID="b10-post" />
              </View>
            ) : null}

            {top && shown.length > 0 ? (
              <Stack gap={10}>
                <Row between>
                  <Txt v="h2" style={{ fontSize: 20, flexShrink: 1 }}>
                    {applied > 0 ? 'People who applied' : 'People who suit your vacancy'}
                  </Txt>
                  <TextBtn label="See all" to={applied > 0 ? 'B17-Applicants' : 'B17b-PeopleWhoSuit'} params={{ vacancy: top.id }} />
                </Row>
                {shown.map((p) => (
                  <Card key={p.ref} row gap={12} onPress={() => go('B19-Person', { vacancy: top.id, ref: p.ref })} testID={`b10-person-${p.ref}`}>
                    <Face name={p.firstName} blurred={p.photoBlurredUrl} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Row gap={8} wrap>
                        <Txt raw v="b">
                          {personTitle(p)}
                        </Txt>
                        {p.verified ? <Gold /> : null}
                      </Row>
                      <Txt raw v="small">
                        {[t(p.trade), yearsWords(p.yearsExperience)].filter(Boolean).join(', ')}
                      </Txt>
                      {p.distanceKm !== null ? (
                        <Txt raw v="small">
                          {kmWords(p.distanceKm)}
                        </Txt>
                      ) : null}
                    </View>
                    <Icon n="chev" size={20} color={C.arrow} />
                  </Card>
                ))}
              </Stack>
            ) : null}

            {days !== null ? (
              <View style={[box('.now10'), { gap: 10 }]}>
                <Tap to={kept.length ? 'B30-MyStaff' : 'B38-Agreement'} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 }}>
                  <View style={[box('.num10'), { flexShrink: 1 }]}>
                    <Txt raw style={all('.num10 b')}>
                      {days}
                    </Txt>
                    <Txt style={all('.num10 span')}>days free replacement</Txt>
                  </View>
                  <Icon n="chev" size={20} color={C.arrow} />
                </Tap>
                {kept.map((s) => {
                  const left = Math.max(0, (s.guarantee?.of ?? 0) - (s.guarantee?.day ?? 0));
                  return (
                    <Tap key={s.placementId} to="B31-Worker" params={{ placement: s.placementId }} style={{ gap: 5, minHeight: 48 }}>
                      <Row between>
                        <Txt raw v="b">
                          {s.firstName}
                        </Txt>
                        <Txt v="small">{t('{n} days left', { n: left })}</Txt>
                      </Row>
                      <View style={{ height: 8, borderRadius: 4, backgroundColor: '#DCE5F5', overflow: 'hidden' }}>
                        <View style={{ height: 8, width: `${Math.round((left / (s.guarantee?.of || 1)) * 100)}%`, backgroundColor: C.royal }} />
                      </View>
                      <Txt raw v="small">
                        {[t(s.trade), s.guarantee?.endsOn ? t('until {day}', { day: day(`${s.guarantee.endsOn}T06:00:00Z`) }) : null].filter(Boolean).join(', ')}
                      </Txt>
                    </Tap>
                  );
                })}
                {kept.length === 0 ? <Txt v="small">{t('With replacement, if a worker leaves in {days} days, we look for another.', { days })}</Txt> : null}
              </View>
            ) : null}

            {live.length > 0 ? (
              <Stack gap={10}>
                <Row between>
                  <Txt v="h2" style={{ fontSize: 20, flexShrink: 1 }}>
                    My open vacancies
                  </Txt>
                  <TextBtn label="See all" to="B14-Jobs" />
                </Row>
                {live.slice(0, 2).map((v) => (
                  <Card key={v.id} row gap={12} onPress={() => go('B15-OneJob', { vacancy: v.id })} testID={`b10-vacancy-${v.id}`}>
                    <Photo work={v.trade} width={72} height={72} />
                    <View style={{ flex: 1, gap: 2 }}>
                      <Txt v="b">{v.role || v.trade}</Txt>
                      <Txt raw style={{ fontSize: 14, fontWeight: '800', color: C.royal }}>
                        {payWords(v) ?? ''}
                      </Txt>
                      <Txt v="small">{t('{k} of {n} filled', { k: v.filled, n: v.openings })}</Txt>
                    </View>
                    <Icon n="chev" size={20} color={C.arrow} />
                  </Card>
                ))}
              </Stack>
            ) : null}

            <Line />
            <Row gap={4} style={{ alignItems: 'stretch' }}>
              {[
                { n: 'users' as const, label: 'My staff', to: 'B30-MyStaff' as const, count: staff.data?.length },
                { n: 'cal' as const, label: 'Interviews', to: 'B24-Interviews' as const },
                ...(me.owner ? [{ n: 'rupee' as const, label: 'Payments', to: 'B36-Payments' as const }] : []),
                { n: 'chat' as const, label: 'Help', to: 'H01-Help' as const },
              ].map((x) => (
                <Tap key={x.label} to={x.to} style={{ flex: 1, alignItems: 'center', gap: 6, minHeight: 72 }}>
                  <View style={{ width: 52, height: 52, borderRadius: 18, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon n={x.n} size={25} color={C.royal} />
                    {'count' in x && x.count ? (
                      <View style={{ position: 'absolute', top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: C.deep, alignItems: 'center', justifyContent: 'center' }}>
                        <Txt raw style={{ fontSize: 11.5, fontWeight: '800', color: C.white }}>
                          {x.count}
                        </Txt>
                      </View>
                    ) : null}
                  </View>
                  <Txt center style={{ fontSize: 13, fontWeight: '700', lineHeight: 1.25 }}>
                    {x.label}
                  </Txt>
                </Tap>
              ))}
            </Row>
            <Safety />
          </>
        ) : home && biz.hiring.error ? (
          <ErrorBox words={say(biz.hiring.error)} onRetry={biz.hiring.retry} />
        ) : home ? (
          <Loading rows={3} />
        ) : null}
      </View>
    </Screen>
  );
}
