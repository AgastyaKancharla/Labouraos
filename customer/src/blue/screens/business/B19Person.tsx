/** B19: one applicant, next to what the vacancy needs. No full name and no clear photo before payment. */
import { View } from 'react-native';
import { useBusiness, usePlans } from '../../data/useBusiness';
import { stateOf, useMeetings } from '../../data/useMeetings';
import { usePeople, usePeopleCounts } from '../../data/usePeople';
import type { Person } from '../../data/interest';
import { useFlags } from '../../data/useFlags';
import { amount, kmWords, matchPercent, noteWords, payWords, shiftWords, yearsWords } from '../../data/words';
import { t } from '../../i18n';
import { day } from '../../i18n/format';
import { back, go, replace } from '../../nav';
import { C } from '../../theme';
import { Body, Btn, Card, Empty, Foot, Gold, Note, Row, Screen, Stack, TextBtn, Top, Txt } from '../../ui';
import { Face, Loaded, Point, Problems, useBizMe, useParam } from './parts';

export default function B19Person() {
  const me = useBizMe();
  const pid = me.profileId;
  const vacancyId = useParam('vacancy');
  const ref = useParam('ref');
  const counts = usePeopleCounts(pid);
  const count = counts.of(vacancyId);
  const people = usePeople(pid, vacancyId, { applicants: count ? count.theyInterested + count.both : 0 });
  const p = people.people.find((x) => x.ref === ref) ?? people.applied.find((x) => x.ref === ref) ?? null;
  const searching = !p && people.data !== null && (people.looking || people.more.loading);
  return (
    <Screen top={<Top title="One applicant" back="B17-Applicants" />} foot={p ? <Actions p={p} profileId={pid} vacancyId={vacancyId} people={people} /> : undefined}>
      <Body gap={16}>
        <Loaded load={people}>
          {() =>
            p ? (
              <One p={p} profileId={pid} vacancyId={vacancyId} />
            ) : searching ? null : (
              <Empty
                shape="paper"
                title="This person is not on the list now"
                action={
                  <Stack gap={8}>
                    {people.more.has ? <Btn label="Look further" busy={people.more.loading} onPress={people.more.load} /> : null}
                    <Btn kind="ghost" label="See people" to="B17-Applicants" params={{ vacancy: vacancyId }} />
                  </Stack>
                }
              />
            )
          }
        </Loaded>
        {!vacancyId ? <Btn label="See people" to="B17-Applicants" /> : null}
      </Body>
    </Screen>
  );
}

function One({ p, profileId, vacancyId }: { p: Person; profileId: string; vacancyId: string }) {
  const biz = useBusiness(profileId);
  const prices = usePlans(profileId).data;
  const v = biz.vacancies.find((x) => x.id === vacancyId) ?? null;
  const percent = matchPercent(p);
  const off = (code: string) => p.notes.find((n) => n.code === code) ?? null;
  const rows = [
    { label: 'Work', need: v ? v.trade : null, has: yearsWords(p.yearsExperience), bad: false },
    { label: 'Distance', need: null, has: kmWords(p.distanceKm), bad: Boolean(off('distance')) },
    { label: 'Pay', need: v ? payWords(v) : null, has: p.wantedPayPaise ? t('Asks for {pay}', { pay: amount(p.wantedPayPaise) }) : null, bad: Boolean(off('pay')) },
    { label: 'Shift', need: null, has: shiftWords(p.shift), bad: Boolean(off('shift')) },
    { label: 'First day', need: v?.startDate ? day(`${v.startDate.slice(0, 10)}T06:00:00Z`) : null, has: p.availableFrom ? day(`${p.availableFrom.slice(0, 10)}T06:00:00Z`) : null, bad: Boolean(off('start')) },
  ].filter((r) => r.has);
  return (
    <>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Face name={p.firstName} blurred={p.photoBlurredUrl} size={104} square />
        <Txt raw v="h1" center>
          {[p.firstName || t('A person'), p.age].filter(Boolean).join(', ')}
        </Txt>
        {p.verified ? <Gold /> : null}
        {percent !== null ? <Txt raw v="h3" style={{ color: C.royal }}>{t('{n}% match', { n: percent })}</Txt> : null}
      </View>
      <Card gap={10}>
        {rows.map((r) => (
          <Row key={r.label} between style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}>
              <Txt v="small">{r.label}</Txt>
              <Txt raw v="sub">
                {r.need ?? ''}
              </Txt>
            </View>
            <Txt raw v="b" style={{ flex: 1, textAlign: 'right', color: r.bad ? C.warn : C.ink }}>
              {r.has!}
            </Txt>
          </Row>
        ))}
      </Card>
      {p.notes.map((n) => (
        <Note key={n.code} tone="warn">
          {noteWords(n, 'business')}
        </Note>
      ))}
      {p.languages.length ? (
        <View>
          <Txt v="small">Speaks</Txt>
          <Txt raw v="b">
            {p.languages.map((l) => t(l)).join(', ')}
          </Txt>
        </View>
      ) : null}
      <Stack gap={12}>
        <Txt v="h2">Opens after you pay</Txt>
        <Point n="user" title="Full name" />
        {p.photoBlurredUrl ? <Point n="camera" title="Clear photo, once the interview is fixed" /> : null}
        <Point n="cal" title="Interview with this person" />
      </Stack>
      {prices ? (
        <Txt v="small">
          {prices.firstHireFeePaise && prices.laterHireFeePercent
            ? t('{fee} for one person, or {percent}% of a month of pay with replacement. You see the exact amount before you pay.', { fee: amount(prices.firstHireFeePaise), percent: prices.laterHireFeePercent })
            : t('You see the exact amount before you pay.')}
        </Txt>
      ) : null}
    </>
  );
}

function Actions({ p, profileId, vacancyId, people }: { p: Person; profileId: string; vacancyId: string; people: ReturnType<typeof usePeople> }) {
  const meetings = useMeetings(profileId);
  const { flags } = useFlags();
  const match = meetings.find({ vacancyId, ref: p.ref });
  const started = match !== null && stateOf(match) !== 'none';
  const args = { vacancy: vacancyId, ref: p.ref };
  const list = [...people.applied, ...people.suit];
  const next = list[list.findIndex((x) => x.ref === p.ref) + 1] ?? null;
  const invite = p.interest === 'none' && !flags.payToApply && !match?.invited;
  const yes = async () => {
    if (p.interest === 'other_side') {
      const out = await people.sayYes.run(p.ref);
      if (out.ok) go('B20-ChoosePlan', args);
    } else if (invite) await people.sayYes.run(p.ref);
    else go('B20-ChoosePlan', args);
  };
  const no = async () => {
    const out = await people.sayNo.run(p.ref, true);
    if (out.ok) back('B17-Applicants');
  };
  return (
    <Foot>
      <Problems problem={people.sayYes.error ?? people.sayNo.error} />
      {started ? (
        <Btn label="See the interview" to="B25-Interview" params={args} />
      ) : p.picked ? (
        <Btn label="Pick interview times" to="B23-InterviewTime" params={args} />
      ) : p.interest === 'you' && !match?.invited ? (
        <>
          <Note icon="clock">You invited this person. We tell you when there is an answer.</Note>
          <Btn kind="ghost" label="Take the invite back" busy={people.takeBack.pending} onPress={() => void people.takeBack.run(p.ref)} />
        </>
      ) : (
        <Btn label={invite ? 'Invite' : 'Call for interview'} busy={people.sayYes.pending} onPress={() => void yes()} testID="b19-yes" />
      )}
      <Row between>
        {started ? <View /> : <TextBtn tone="red" label="No, not this one" onPress={() => void no()} />}
        {next ? <TextBtn label="Next person" onPress={() => replace('B19-Person', { vacancy: vacancyId, ref: next.ref })} /> : null}
      </Row>
    </Foot>
  );
}
