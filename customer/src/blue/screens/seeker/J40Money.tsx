import { useEffect, useState } from 'react';
import { View } from 'react-native';
import type { HitReason } from '@/api/types';
import { secureStorage } from '@/lib/storage';
import { say } from '../../data/core';
import { useMoneyBack, usePayments } from '../../data/usePayments';
import { useJourney } from '../../data/useApplications';
import { useTeamMessage } from '../../data/useTeamMessage';
import { amount } from '../../data/words';
import { t, tIn } from '../../i18n';
import { day } from '../../i18n/format';
import { go, replace, useParams, useScreenName } from '../../nav';
import { C, G } from '../../theme';
import { Body, Btn, Card, ErrorBox, Foot, Hero, Icon, Input, Lift, Li, Note, Radio, Row, Screen, Tag, Tap, TextBtn, Tile, Timeline, toast, Top, Txt, type TimeStep } from '../../ui';
import { HELP, Waits, useMine } from './common';

const WHY: Record<HitReason, string> = {
  no_pickup: 'Calls not answered all day',
  offer_declined: 'Said no to a suitable offer',
  offer_no_reply: 'Did not reply to an offer in time',
  interview_no_show: 'Did not go to an interview',
};
const WRONG = ['I did reply or call back', 'My phone or network was not working', 'I was sick or had an emergency', 'I did not get the call or message', 'Something else'];
const ASKED = 'laboura_money_back_asked';

/** J40 and J41 the money back, J42 my hits, J43 "this hit is wrong". */
export default function J40Money() {
  const name = useScreenName() ?? 'J40-MoneyBack';
  return name === 'J42-Hits' || name === 'J43-QuestionHit' ? <Hits /> : <MoneyBack />;
}

function MoneyBack() {
  const name = useScreenName() ?? 'J40-MoneyBack';
  const { profileId, home } = useMine();
  const back = useMoneyBack(profileId, home.data);
  const payments = usePayments(profileId);
  const teamChat = useTeamMessage(profileId);
  const [toldAt, setToldAt] = useState<string | null>(null);
  useEffect(() => {
    void secureStorage.getItem(`${ASKED}_${profileId}`).then(setToldAt, () => undefined);
  }, [profileId]);
  const m = back.data;
  const sentTo = back.sentTo?.masked ?? payments.data?.payoutDetails?.masked ?? null;

  if (!m) {
    if (back.loading || home.loading) return <Waits title="Money back" load={back} />;
    return (
      <Screen top={<Top title="Money back" back="J10-Home" />} foot={<Foot><Btn label="Go to Home" to="J10-Home" /></Foot>}>
        <Body center>
          {back.error ? <ErrorBox words={say(back.error)} onRetry={back.retry} /> : <Txt v="sub" center>There is no money to send back now.</Txt>}
          <TextBtn icon="chat" label="Message us" to="H04-Chat" />
        </Body>
      </Screen>
    );
  }

  const fee = m.state === 'not_owed' ? '' : amount(m.amountPaise);
  // Asked by chat (a server without its own place for it): remembered on this phone.
  const asked = m.state === 'asked' || m.state === 'being_sent' || (m.state === 'due' && !back.canAsk && toldAt !== null);
  const give = async () => {
    if (!sentTo) {
      go('J52-MoneyBackAccount');
      return;
    }
    if (back.canAsk) {
      const out = await back.ask.run();
      if (out.ok) replace('J41-MoneyBackStatus');
      else if (out.problem) toast(say(out.problem), true);
    } else {
      const out = await teamChat.send.run(`I want my money back (${fee}).`);
      if (!out.ok) {
        if (out.problem) toast(say(out.problem), true);
        return;
      }
      const today = new Date().toISOString();
      await secureStorage.setItem(`${ASKED}_${profileId}`, today).catch(() => undefined);
      setToldAt(today);
      replace('J41-MoneyBackStatus');
    }
  };

  if (name === 'J40-MoneyBack' && m.state === 'due' && !asked) {
    return (
      <Screen
        top={<Top title="30 days are over" back="J10-Home" right={HELP} />}
        foot={
          <Foot>
            {back.idFirst ? <Btn label="Check my ID" to="J26-IdCard" /> : <Btn label={t('Give my {fee} back', { fee })} raw busy={back.ask.pending || teamChat.send.pending} onPress={() => void give()} testID="j40-give" />}
            <Btn kind="ghost" label="Keep looking for me" to="J14-Jobs" />
          </Foot>
        }
      >
        <Body gap={14}>
          <View style={{ borderRadius: 20, padding: 20, alignItems: 'center', gap: 8, backgroundImage: G.blue }}>
            <Icon n="refresh" size={36} color={C.white} />
            <Txt style={{ color: C.onBlue, fontWeight: '800' }}>Your money back</Txt>
            <Txt raw style={{ color: C.white, fontSize: 44, fontWeight: '800', lineHeight: 1.25 }}>
              {fee}
            </Txt>
          </View>
          <Txt v="h1" center>
            No suitable offer in 30 days
          </Txt>
          <Txt v="sub" center>
            {t('You can take {fee} back or keep looking.', { fee })}
          </Txt>
          {sentTo ? <Li icon="bank" title={sentTo} raw sub="It will be sent to" rawSub={false} to="J52-MoneyBackAccount" last /> : <Note icon="bank">First give your UPI ID or bank account, in your own name.</Note>}
          <Note icon="phone">We call you once before we send it.</Note>
          {back.error ? <ErrorBox words={say(back.error)} onRetry={back.retry} /> : null}
        </Body>
      </Screen>
    );
  }

  const paid = m.state === 'paid';
  const word = paid ? 'Sent' : m.state === 'not_owed' ? 'The money back does not apply' : asked ? 'Team is checking' : 'Not asked yet';
  const steps: TimeStep[] = [
    { title: 'You asked', sub: toldAt && !paid ? day(toldAt) : undefined, rawSub: true, state: asked || paid ? 'done' : 'now' },
    { title: 'Team checks', sub: 'We call you once before we send it.', state: paid ? 'done' : asked ? 'now' : 'todo' },
    { title: 'Sent to your UPI or bank', sub: sentTo ?? undefined, rawSub: true, state: paid ? 'done' : 'todo' },
    { title: 'UPI number', sub: paid && m.last4 ? `•••• ${m.last4}` : 'Shows here after we send it', rawSub: Boolean(paid && m.last4), state: paid ? 'done' : 'todo' },
  ];
  return (
    <Screen foot={<Foot>{m.state === 'due' && !asked ? <Btn label="Ask for it" to="J40-MoneyBack" /> : <Btn icon="chat" label="Message us" to="H04-Chat" />}</Foot>}>
      <Hero title="Money back" back="J10-Home" />
      <Lift>
        <Card kind="up" center gap={8}>
          <Icon n={paid ? 'check' : m.state === 'not_owed' ? 'info' : 'clock'} size={36} color={paid ? C.good : C.royal} />
          <Txt raw style={{ fontSize: 34, fontWeight: '800', color: C.deep }}>
            {fee}
          </Txt>
          <Tag tone={paid ? 'good' : 'warn'}>{word}</Tag>
          {paid && m.on ? <Txt raw v="small">{day(m.on)}</Txt> : null}
        </Card>
        {m.state === 'not_owed' ? null : (
          <Card>
            <Timeline steps={steps} />
          </Card>
        )}
        {paid || m.state === 'not_owed' ? null : <Note icon="bell">You do not need to do anything. We will tell you when it is sent.</Note>}
        <TextBtn icon="doc" label="See receipt" to="J51-Receipt" />
      </Lift>
    </Screen>
  );
}

function Hits() {
  const name = useScreenName() ?? 'J42-Hits';
  const { id } = useParams();
  const { profileId, home } = useMine();
  const journey = useJourney(profileId);
  const teamChat = useTeamMessage(profileId);
  const [reason, setReason] = useState(0);
  const [more, setMore] = useState('');
  const data = journey.data;
  const hits = (data?.hits ?? []).filter((h) => !h.reversed);
  const max = data?.counts.hitsMax ?? home.data?.guarantee.maxHits ?? 3;
  const count = data?.counts.hits ?? hits.length;
  if (journey.loading || journey.error) return <Waits title="My hits" load={journey} />;

  if (name === 'J43-QuestionHit') {
    const hit = hits.find((h) => h.id === id) ?? hits[0];
    const send = async () => {
      const out = await teamChat.send.run(`This hit is wrong: ${hit ? `${tIn('en', WHY[hit.reason])}, ${day(hit.at)}` : ''}. ${tIn('en', WRONG[reason] ?? '')}`, more);
      if (out.ok) {
        toast('Sent. Our team answers in the chat.');
        replace('J42-Hits');
      } else if (out.problem) toast(say(out.problem), true);
    };
    return (
      <Screen top={<Top title="This hit is wrong" back="J42-Hits" />} foot={<Foot>{teamChat.available ? <Btn label="Send" disabled={!hit} busy={teamChat.send.pending} onPress={() => void send()} testID="j43-send" /> : <Btn label="Contact us" to="H03-Contact" />}</Foot>}>
        <Body gap={10}>
          {hit ? <Li icon="flag" tone="bad" title={WHY[hit.reason]} sub={day(hit.at)} rawSub last /> : <Txt v="sub">You have no hits.</Txt>}
          <Txt v="h2">What happened?</Txt>
          {WRONG.map((w, i) => (
            <Tap key={w} role="radio" on={reason === i} onPress={() => setReason(i)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52 }}>
              <Radio on={reason === i} />
              <Txt v="b" style={{ flex: 1 }}>
                {w}
              </Txt>
            </Tap>
          ))}
          <Txt v="b">Write more, if you want</Txt>
          <Input label="Write more, if you want" placeholder="Tell us in your own words" value={more} onChange={setMore} lines={3} max={500} />
          <Note icon="chat">Our team answers in the chat.</Note>
        </Body>
      </Screen>
    );
  }

  return (
    <Screen foot={hits.length ? <Foot><Btn kind="ghost" label="This is wrong" to="J43-QuestionHit" /></Foot> : null}>
      <Hero title="My hits" back="J47-Documents" />
      <Lift>
        <Card kind="up" center gap={12}>
          <Row gap={16}>
            {Array.from({ length: max }, (_, i) => (
              <View key={i} style={{ alignItems: 'center', gap: 4 }}>
                <View style={{ width: 66, height: 66, borderRadius: 33, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderStyle: i < count ? 'solid' : 'dashed', borderColor: i < count ? '#F2B8B8' : '#BDD0F2', backgroundColor: i < count ? C.badBg : C.white }}>
                  <Icon n="flag" size={24} color={i < count ? C.bad : C.soft} />
                </View>
                <Txt v="small">{i < count ? 'Used' : 'Left'}</Txt>
              </View>
            ))}
          </Row>
          <Txt v="h1">{t('{n} of {max} hits', { n: count, max })}</Txt>
          <Txt v="small" center>
            {count === 0 ? 'Reply in time and you are safe.' : t('{n} left. Reply in time and you are safe.', { n: Math.max(0, max - count) })}
          </Txt>
        </Card>
        {hits.map((h) => (
          <Card key={h.id} style={{ paddingVertical: 2 }}>
            <Li icon="flag" tone="bad" title={WHY[h.reason]} sub={day(h.at)} rawSub to="J43-QuestionHit" params={{ id: h.id }} last />
          </Card>
        ))}
        <Txt v="small">How it works</Txt>
        <Card gap={14}>
          {(
            [
              ['flag', 'warn', 'What is a hit', 'Not replying to us for a day. Missing an interview without telling us.'],
              ['check', 'good', 'What is not a hit', 'Saying no to a business. Changing the time. Not being selected.'],
              ['warn', 'bad', 'At 3 hits', 'Your profile is switched off. No money back.'],
            ] as const
          ).map(([icon, tone, title, sub]) => (
            <Row key={title} gap={12} style={{ alignItems: 'flex-start' }}>
              <Tile n={icon} tone={tone} size={40} />
              <View style={{ flex: 1 }}>
                <Txt v="b">{title}</Txt>
                <Txt v="small">{sub}</Txt>
              </View>
            </Row>
          ))}
        </Card>
      </Lift>
    </Screen>
  );
}
