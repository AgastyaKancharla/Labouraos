import { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import Constants from 'expo-constants';
import { say } from '../../data/core';
import { useJourney } from '../../data/useApplications';
import { useNewTerms } from '../../data/useLegal';
import { useHome } from '../../data/useSeeker';
import { amount } from '../../data/words';
import { t } from '../../i18n';
import { day } from '../../i18n/format';
import { back, go, reset, useScreenName } from '../../nav';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { useProfile, useSession } from '../../state';
import { C, G } from '../../theme';
import { Body, Btn, Card, ErrorBox, Foot, Icon, Li, Loading, Logo, Note, Screen, TextBtn, Tick, Tile, Txt, useRoom } from '../../ui';

/** X01 to X06: no internet, something went wrong, loading, update, switched off, new terms. */
export default function X01Special() {
  const name = useScreenName() ?? 'X01-NoInternet';
  if (name === 'X05-OnHold') return <OnHold />;
  if (name === 'X06-NewTerms') return <NewTerms />;
  if (name === 'X04-UpdateApp') return <Update />;
  if (name === 'X03-Loading') return <Waiting />;
  return <Problem offline={name === 'X01-NoInternet'} />;
}

function Problem({ offline }: { offline: boolean }) {
  const { status } = useSession();
  return (
    <Screen
      dark
      foot={
        <Foot plain>
          <Btn label="Try again" icon="refresh" onPress={() => back('Main')} testID="x-again" />
          {offline ? status === 'signed_in' ? <TextBtn label="See saved jobs" to="J14-Jobs" /> : null : <TextBtn icon="chat" label="Message us" to={status === 'signed_in' ? 'H04-Chat' : 'H03-Contact'} />}
        </Foot>
      }
    >
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 24 }}>
        <Tile n={offline ? 'globe' : 'warn'} shape="big" size={140} />
        <Txt v="h1" center>
          {offline ? 'No internet' : 'Something went wrong'}
        </Txt>
        <Txt v="sub" center>
          {offline ? 'Check mobile data or Wi-Fi, then try again' : 'This is our problem, not yours. Please try again.'}
        </Txt>
        {offline ? null : (
          <Note tone="good" icon="shield">
            Nothing is lost. Your details are safe.
          </Note>
        )}
      </View>
    </Screen>
  );
}

function Waiting() {
  const room = useRoom();
  return (
    <Screen tabs={['js', 'jobs']}>
      <View style={{ height: room.top + 130, backgroundImage: G.blue, borderBottomLeftRadius: 28, borderBottomRightRadius: 28 }} />
      <Body>
        <Loading kind="card" rows={4} />
      </Body>
    </Screen>
  );
}

function Update() {
  const room = useRoom();
  const id = Constants.expoConfig?.android?.package;
  const open = () => {
    if (!id) return;
    void Linking.openURL(`market://details?id=${id}`).catch(() => Linking.openURL(`https://play.google.com/store/apps/details?id=${id}`).catch(() => undefined));
  };
  return (
    <Screen foot={Platform.OS === 'ios' ? null : <Foot><Btn label="Update now" onPress={open} testID="x04-update" /></Foot>}>
      <View style={{ paddingTop: room.top + 30, paddingBottom: 34, alignItems: 'center', gap: 12, backgroundImage: G.blue, borderBottomLeftRadius: 32, borderBottomRightRadius: 32 }}>
        <Logo width={110} />
        <Txt v="h1" center style={{ color: C.white }}>
          Update the app
        </Txt>
        <Txt center style={{ color: C.onBlue }}>
          You need the new one to go on
        </Txt>
      </View>
      <Body center>
        <Txt v="sub" center>
          {Platform.OS === 'ios' ? 'Open the App Store and update Laboura.' : 'It takes a minute. Nothing is lost.'}
        </Txt>
      </Body>
    </Screen>
  );
}

function OnHold() {
  const { id } = useProfile('job_seeker');
  const home = useHome(id ?? '', 'job_seeker').data;
  const journey = useJourney(id ?? '');
  const hits = (journey.data?.hits ?? []).filter((h) => !h.reversed);
  const fee = home ? amount(home.payment.amountPaise) : null;
  const WHY = { no_pickup: 'Calls not answered all day', offer_declined: 'Said no to a suitable offer', offer_no_reply: 'Did not reply to an offer in time', interview_no_show: 'Did not go to an interview' } as const;
  return (
    <Screen
      dark
      foot={
        <Foot>
          <Btn label="Start again" onPress={() => go('J20-Pay499')} testID="x05-again" />
          <TextBtn label="This is wrong" to="J43-QuestionHit" />
        </Foot>
      }
    >
      <Body gap={14} style={{ paddingTop: 48 }}>
        <Tile n="lock" tone="warn" shape="big" />
        <Txt v="h1" center>
          Your profile is switched off
        </Txt>
        <Txt v="sub" center>
          {journey.data ? t('You reached {n} hits. You cannot apply now.', { n: journey.data.counts.hitsMax }) : 'You cannot apply now.'}
        </Txt>
        {journey.error ? <ErrorBox words={say(journey.error)} onRetry={journey.retry} /> : null}
        {journey.loading ? <Loading rows={3} /> : null}
        {hits.length ? (
          <Card>
            {hits.map((h, i) => (
              <Li key={h.id} icon="flag" tone="warn" title={WHY[h.reason]} sub={day(h.at)} rawSub last={i === hits.length - 1} />
            ))}
          </Card>
        ) : null}
        {fee ? <Note tone="warn" icon="rupee">{t('The {fee} you paid does not come back.', { fee })}</Note> : null}
        <Card kind="tint" gap={6}>
          <Txt v="b">How to come back</Txt>
          <Txt v="small">{fee ? t('Pay {fee} again. Your profile opens and you can apply.', { fee }) : 'Pay the fee again. Your profile opens and you can apply.'}</Txt>
        </Card>
      </Body>
    </Screen>
  );
}

function NewTerms() {
  const { id } = useProfile('job_seeker');
  const terms = useNewTerms(id ?? '', true);
  const [read, setRead] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const doc = terms.document.data;
  const purposes = doc?.consents.filter((c) => c.required).map((c) => c.purpose) ?? [];
  return (
    <Screen
      dark
      foot={
        <Foot>
          <Tick on={read} onChange={setRead} title="I have read the new terms" testID="x06-tick" />
          <Btn label="I agree" kind={read && doc ? 'primary' : 'wait'} disabled={!doc} onPress={() => (read ? setConfirm(true) : undefined)} testID="x06-agree" />
        </Foot>
      }
      over={<ConfirmYou open={confirm} onClose={() => setConfirm(false)} purpose="accept_terms" yes="I agree" run={(proof) => terms.accept.run(purposes, proof)} onDone={() => reset('J10-Home')} />}
    >
      <Body gap={14} style={{ paddingTop: 48 }}>
        <Tile n="doc" tone="navy" size={72} />
        <Txt v="h1">Terms have changed</Txt>
        <Txt v="sub">Please read what is new before you go on</Txt>
        {terms.document.error ? <ErrorBox words={say(terms.document.error)} onRetry={terms.document.retry} /> : null}
        {terms.document.loading ? <Loading rows={3} /> : null}
        {doc?.summary.length ? (
          <Card gap={10}>
            {doc.summary.map((line) => (
              <View key={line} style={{ flexDirection: 'row', gap: 10 }}>
                <Icon n="check" size={16} color={C.royal} />
                <Txt raw style={{ flex: 1, fontSize: 14.5 }}>
                  {line}
                </Txt>
              </View>
            ))}
          </Card>
        ) : null}
        <TextBtn label="Read in full" to="H07-Terms" style={{ alignSelf: 'flex-start' }} />
      </Body>
    </Screen>
  );
}
