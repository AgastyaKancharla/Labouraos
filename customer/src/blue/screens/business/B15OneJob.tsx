/** B15: one vacancy. B16: close it, with a reason. */
import { useState } from 'react';
import { View } from 'react-native';
import type { CloseReason, VacancyView } from '@/api/v3b';
import { isOver, notLive, useBusiness, VACANCY_WORDS } from '../../data/useBusiness';
import { firstName, stateOf, useMeetings } from '../../data/useMeetings';
import { usePeopleCounts } from '../../data/usePeople';
import { useTeamMessage } from '../../data/useTeamMessage';
import { belowMinimum, useVacancy, useVacancyForm } from '../../data/useVacancyForm';
import { extraWords, payWords } from '../../data/words';
import { t } from '../../i18n';
import { clock, day, dayTime, money } from '../../i18n/format';
import { go, replace, useScreenName } from '../../nav';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { C } from '../../theme';
import { Body, Btn, Card, Foot, Grid, Li, Note, Photo, Row, Screen, Stack, Tag, TextBtn, Tick, Top, Txt, toast, type IconName, Icon } from '../../ui';
import { Choice, Loaded, Problems, useBizMe, useHelp, useParam } from './parts';

const at = (key: string) => `${key.slice(0, 10)}T06:00:00Z`;

export default function B15OneJob() {
  const name = useScreenName();
  const me = useBizMe();
  const pid = me.profileId;
  const id = useParam('vacancy');
  const vacancy = useVacancy(pid, id);
  const biz = useBusiness(pid);
  const row = biz.vacancies.find((v) => v.id === id) ?? null;
  // A saved one that nobody confirmed is only in the list.
  if (row?.status === 'draft' || row?.status === 'awaiting_otp') {
    if (!vacancy.data || vacancy.data.status === 'awaiting_otp') return <NotLive id={id} trade={row.trade} pay={payWords(row)} edited={Boolean(vacancy.data)} />;
  }
  if (name === 'B16-CloseJob' && vacancy.data) return <Close v={vacancy.data} />;
  return (
    <Screen top={<Top title="Your vacancy" back="B14-Jobs" />} foot={vacancy.data && !isOver(vacancy.data) ? <See profileId={pid} id={id} /> : undefined}>
      <Body gap={16}>
        {!id ? <Btn label="See my vacancies" to="B14-Jobs" /> : <Loaded load={vacancy}>{(v) => <One v={v} profileId={pid} area={typeof biz.details.data?.values.locality === 'string' ? biz.details.data.values.locality : null} />}</Loaded>}
      </Body>
    </Screen>
  );
}

function See({ profileId, id }: { profileId: string; id: string }) {
  const count = usePeopleCounts(profileId).of(id);
  const applied = count ? count.theyInterested + count.both : 0;
  const n = applied || (count?.suit ?? 0);
  return (
    <Foot>
      <Btn raw label={n === 1 ? t('See 1 person') : n > 1 ? t('See {n} people', { n }) : t('See people')} to={applied > 0 ? 'B17-Applicants' : 'B17b-PeopleWhoSuit'} params={{ vacancy: id }} testID="b15-see" />
    </Foot>
  );
}

function One({ v, profileId, area }: { v: VacancyView; profileId: string; area: string | null }) {
  const counts = usePeopleCounts(profileId);
  const meetings = useMeetings(profileId);
  const [asking, setAsking] = useState(false);
  const [knows, setKnows] = useState(false);
  const act = useVacancy(profileId, v.id);
  const count = counts.of(v.id);
  const applied = count ? count.theyInterested + count.both : 0;
  const mine = meetings.matches.filter((m) => m.vacancyId === v.id);
  const booked = mine.filter((m) => stateOf(m) === 'booked' && m.meeting?.startsAt);
  const left = Math.max(0, v.openings - v.filled);
  const status = VACANCY_WORDS[v.status];
  const pay = payWords(v);
  const details: { n: IconName; label: string; value: string }[] = [
    ...(v.shiftStart && v.shiftEnd ? [{ n: 'sun' as const, label: 'Shift', value: t('{from} to {to}', { from: clock(v.shiftStart), to: clock(v.shiftEnd) }) }] : []),
    ...(v.startDate ? [{ n: 'cal' as const, label: 'Start date', value: day(at(v.startDate)) }] : []),
    ...(v.experienceYears !== null ? [{ n: 'star' as const, label: 'Experience', value: v.experienceYears === 0 ? t('New is okay') : t(v.experienceYears === 1 ? '1 year or more' : '{n} years or more', { n: v.experienceYears }) }] : []),
    ...(v.extras?.length ? [{ n: 'food' as const, label: 'You give', value: v.extras.map(extraWords).join(', ') }] : []),
    ...(area ? [{ n: 'pin' as const, label: 'Area', value: area }] : []),
  ];
  return (
    <>
      <Photo work={v.trade} height={170} radius={20} />
      <Stack gap={4}>
        <Row between>
          <Txt v="h1" style={{ flexShrink: 1 }}>
            {v.role || v.trade}
          </Txt>
          <Tag tone={status.tone === 'good' ? 'good' : status.tone === 'warn' ? 'warn' : 'sky'}>{status.word}</Tag>
        </Row>
        {pay ? (
          <Txt raw v="pay" style={{ fontSize: 22 }}>
            {pay}
          </Txt>
        ) : null}
      </Stack>
      {v.status === 'being_checked' ? <Note icon="clock">Our team looks at this vacancy first. People show here after that.</Note> : null}
      {v.status === 'waiting_for_visit' ? <Note icon="clock">It is saved. Our team looks at your business first, then it goes live.</Note> : null}
      <Card kind="tint" gap={8}>
        <Row between>
          <Txt v="h3">{t('Filled {k} of {n}', { k: v.filled, n: v.openings })}</Txt>
          <Txt v="small">{left > 0 && !isOver(v) ? t(left === 1 ? '1 more needed' : '{n} more needed', { n: left }) : ''}</Txt>
        </Row>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {Array.from({ length: Math.min(v.openings, 20) }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i < v.filled ? C.royal : C.white }} />
          ))}
        </View>
      </Card>
      {!isOver(v) ? (
        <View>
          <Li icon="users" title={counts.data ? t(applied === 1 ? '1 person applied' : '{n} people applied', { n: applied }) : t('People who applied')} raw sub={count && count.suit > 0 ? t(count.suit === 1 ? '1 person suits this vacancy' : '{n} people suit this vacancy', { n: count.suit }) : undefined} to="B17-Applicants" params={{ vacancy: v.id }} />
          <Li icon="cal" title={t(booked.length === 1 ? '1 interview fixed' : '{n} interviews fixed', { n: booked.length })} raw sub={booked[0] ? `${firstName(booked[0])}, ${dayTime(booked[0].meeting!.startsAt!)}` : undefined} to="B24-Interviews" last />
        </View>
      ) : null}
      <Row between>
        <Txt v="h2">Details</Txt>
        {v.canEdit && !isOver(v) ? <TextBtn icon="edit" label="Edit" size={15} to="B11-PostJob" params={{ vacancy: v.id }} testID="b15-edit" /> : null}
      </Row>
      <Grid cols={2} gap={12}>
        {details.map((d) => (
          <Row key={d.label} gap={10} style={{ alignItems: 'flex-start' }}>
            <Icon n={d.n} size={21} color={C.royal} />
            <View style={{ flex: 1 }}>
              <Txt v="small">{d.label}</Txt>
              <Txt raw v="h3">
                {d.value}
              </Txt>
            </View>
          </Row>
        ))}
      </Grid>
      {v.description ? <Txt raw v="sub">{v.description}</Txt> : null}
      {v.canConfirm && v.status === 'awaiting_otp' ? <Btn label="Make it live" onPress={() => setAsking(true)} /> : null}
      <Problems problem={act.confirm.error} />
      {act.confirm.error?.code === 'BELOW_MINIMUM_WAGE_TICK_REQUIRED' ? <Tick on={knows} onChange={setKnows} title="I know this is below the legal minimum" framed /> : null}
      {v.canClose && !isOver(v) ? <TextBtn tone="red" label="Close vacancy" to="B16-CloseJob" params={{ vacancy: v.id }} testID="b15-close" /> : null}
      {!v.canEdit && !isOver(v) ? <Txt v="small">Only the owner can change or close this vacancy.</Txt> : null}
      <ConfirmYou open={asking} onClose={() => setAsking(false)} purpose="confirm_vacancy" title="Post vacancy" yes="Post vacancy" run={(proof) => act.confirm.run(proof, knows)} onDone={() => { setAsking(false); toast('Saved'); }} />
    </>
  );
}

/** Saved, and not seen by anyone until it is confirmed. */
function NotLive({ id, trade, pay, edited }: { id: string; trade: string; pay: string | null; edited: boolean }) {
  const me = useBizMe();
  const form = useVacancyForm(me.profile);
  const old = useVacancy(me.profileId, id);
  const [asking, setAsking] = useState(false);
  const [knows, setKnows] = useState(false);
  const v = old.data;
  const below = v ? belowMinimum({ work: v.trade, payMin: (v.salaryMinPaise ?? 0) / 100 }, form.options.data, me.profile?.minimumWageZone ?? null) : null;
  const asked = form.saved?.tickForPaise ?? (old.confirm.error?.code === 'BELOW_MINIMUM_WAGE_TICK_REQUIRED' || form.confirm.error?.code === 'BELOW_MINIMUM_WAGE_TICK_REQUIRED' ? (below ?? 0) : below);
  return (
    <Screen top={<Top title="Your vacancy" back="B14-Jobs" />} foot={<Foot><Btn label="Make it live" disabled={asked !== null && !knows} onPress={() => setAsking(true)} testID="b15-live" /></Foot>}>
      <Body gap={16}>
        <Photo work={trade} height={170} radius={20} />
        <Stack gap={4}>
          <Row between>
            <Txt v="h1">{trade}</Txt>
            <Tag tone="warn">Not live yet</Tag>
          </Row>
          {pay ? (
            <Txt raw v="pay">
              {pay}
            </Txt>
          ) : null}
        </Stack>
        <Note icon="clock">No one can see it yet. Confirm it is you, and it goes live. Only the owner or the contact person can do this.</Note>
        {asked !== null ? (
          <>
            {asked > 0 ? <Note tone="warn">{t('This pay is below the legal minimum wage, {pay} a month.', { pay: money(asked) })}</Note> : null}
            <Tick on={knows} onChange={setKnows} title="I know this is below the legal minimum" framed />
          </>
        ) : null}
        <Problems problem={edited ? old.confirm.error : form.confirm.error} />
      </Body>
      <ConfirmYou
        open={asking}
        onClose={() => setAsking(false)}
        purpose="confirm_vacancy"
        title="Post vacancy"
        yes="Post vacancy"
        run={(proof) => (edited ? old.confirm.run(proof, knows) : form.confirm.run(id, proof, knows))}
        onDone={() => {
          setAsking(false);
          replace('B13-JobPosted', { vacancy: id });
        }}
      />
    </Screen>
  );
}

const REASONS: { key: string; title: string; reason: CloseReason; note?: string }[] = [
  { key: 'found', title: 'I found enough people', reason: 'filled_elsewhere' },
  { key: 'none', title: 'I do not need staff now', reason: 'not_needed' },
  { key: 'changed', title: 'Pay or work has changed', reason: 'other', note: 'Pay or work has changed' },
  { key: 'other', title: 'Other reason', reason: 'other' },
];

function Close({ v }: { v: VacancyView }) {
  const me = useBizMe();
  const act = useVacancy(me.profileId, v.id);
  const meetings = useMeetings(me.profileId);
  const help = useHelp();
  const team = useTeamMessage(me.profileId);
  const [picked, setPicked] = useState<string | null>(null);
  const mine = meetings.matches.filter((m) => m.vacancyId === v.id);
  const booked = mine.filter((m) => stateOf(m) === 'booked');
  const paid = mine.some((m) => m.meeting?.position?.paid && !['selected', 'cancelled'].includes(stateOf(m)));
  const back = () => replace('B15-OneJob', { vacancy: v.id });
  const close = async () => {
    const choice = REASONS.find((r) => r.key === picked);
    if (!choice) return;
    const out = await act.close.run(choice.reason, choice.note);
    if (out.ok) replace('B14-Jobs');
  };
  return (
    <Screen
      top={<Top title="Your vacancy" back="B15-OneJob" />}
      foot={
        <Foot>
          <Btn kind="red" label="Close vacancy" disabled={!picked} busy={act.close.pending} onPress={() => void close()} testID="b16-close" />
          <Btn kind="ghost" label="Keep it open" onPress={back} />
        </Foot>
      }
    >
      <Body gap={10}>
        <Stack gap={4}>
          <Txt v="h2">Close this vacancy?</Txt>
          <Txt v="sub">No new people can apply. Why are you closing it?</Txt>
        </Stack>
        {REASONS.map((r) => (
          <Choice key={r.key} on={picked === r.key} title={r.title} onPress={() => setPicked(r.key)} testID={`b16-${r.key}`} />
        ))}
        {booked.map((m) => (
          <Note key={m.key} tone="warn" icon="cal">
            {m.meeting?.startsAt ? t('An interview is booked with {name}, {when}. Closing cancels it. We tell {name}.', { name: firstName(m), when: dayTime(m.meeting.startsAt) }) : t('An interview is booked. Closing cancels it.')}
          </Note>
        ))}
        {paid ? (
          <Stack gap={8}>
            <Note tone="warn">You paid for this vacancy. Closing does not give the money back by itself. Message us about your payment.</Note>
            {team.available ? <Btn kind="ghost" sm icon="chat" label="Message us" to={help.to} /> : null}
          </Stack>
        ) : null}
        <Problems problem={act.close.error} />
      </Body>
    </Screen>
  );
}
