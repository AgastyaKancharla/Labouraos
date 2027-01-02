import { useState } from 'react';
import { Image, View } from 'react-native';
import { router } from 'expo-router';
import type { ProfileKind } from '@/api/types';
import { say } from '../../data/core';
import { useAccountPermission } from '../../data/usePermissions';
import { useFormOptions } from '../../data/useRegister';
import { useSignIn } from '../../data/useSignIn';
import { t } from '../../i18n';
import { money } from '../../i18n/format';
import { images, type DotShape } from '../../images';
import { back, go, reset } from '../../nav';
import { C, G } from '../../theme';
import { Btn, Foot, Icon, IconBtn, Logo, Screen, Sheet, Tap, Tick, Txt, useFit, useRoom, Wordmark, Wrong } from '../../ui';

interface CardLook {
  kind: ProfileKind;
  product: string;
  tag: string;
  title: string;
  sub: string;
  shape: DotShape;
  fill: string;
  ink: string;
}

function Cards({ cards, sel, pick }: { cards: readonly CardLook[]; sel: ProfileKind; pick: (kind: ProfileKind) => void }) {
  const fit = useFit();
  const height = [164, 142, 124, 112][fit];
  return (
    <View accessibilityRole="radiogroup" style={{ paddingHorizontal: 16, paddingTop: fit >= 2 ? 10 : 18 }}>
      {cards.map((card, i) => {
        const on = card.kind === sel;
        return (
          <Tap
            key={card.kind}
            role="radio"
            on={on}
            onPress={() => pick(card.kind)}
            testID={`who-${card.kind}`}
            style={{ height, marginTop: i === 0 ? 0 : cards[i - 1]!.kind === sel ? 8 : -12, borderRadius: 22, paddingHorizontal: 16, paddingVertical: fit >= 2 ? 10 : 13, backgroundImage: card.fill, borderWidth: on ? 2.5 : 1, borderColor: on ? '#7FB0FF' : 'rgba(255,255,255,.25)', overflow: 'hidden' }}
          >
            <Image source={images.dots[card.shape]} resizeMode="contain" style={{ position: 'absolute', right: 8, bottom: 10, width: height * 0.52, height: height * 0.52 }} />
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <Wordmark width={72} color={card.ink} />
              <Txt style={{ flex: 1, color: card.ink, fontWeight: '800', fontSize: 14 }}>{card.product}</Txt>
              <Txt style={{ color: card.ink, fontSize: 12.5, fontWeight: '700' }}>{card.tag}</Txt>
              {on ? (
                <View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: C.white, borderWidth: 1, borderColor: C.edge, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon n="check" size={17} color={C.royal} />
                </View>
              ) : null}
            </View>
            <Txt raw style={{ color: card.ink, fontSize: [27, 24, 21, 19][fit], lineHeight: [36, 32, 28, 26][fit], fontWeight: '800', marginTop: fit >= 2 ? 2 : 8, paddingRight: 44 }}>
              {card.title}
            </Txt>
            <Txt style={{ color: card.ink, fontSize: fit >= 2 ? 13 : 15, opacity: 0.88, paddingRight: height * 0.5 }}>{card.sub}</Txt>
          </Tap>
        );
      })}
    </View>
  );
}

/** S08: three Laboura cards. Tap one and Continue. */
export default function S08WhoAreYou() {
  const signIn = useSignIn();
  const options = useFormOptions();
  const room = useRoom();
  const [sel, setSel] = useState<ProfileKind>('job_seeker');
  const [withTeam, setWithTeam] = useState(false);
  const [asking, setAsking] = useState(false);
  const [yes, setYes] = useState(false);
  // A server that asks permissions one by one wants this one before the sign-up, with its own words.
  const permission = useAccountPermission(sel === 'business' ? 'business' : 'job_seeker');
  const reward = options.data?.referral?.rewardPaise;
  const cards: CardLook[] = [
    { kind: 'job_seeker', product: 'Staff', tag: 'Free to join', title: t('I want a job'), sub: 'Find work near you', shape: 'store', fill: 'linear-gradient(135deg, #2466E8 0%, #0B3FB5 100%)', ink: C.white },
    { kind: 'business', product: 'Business', tag: 'Free to post', title: t('I need staff'), sub: 'Post a vacancy for your business', shape: 't2', fill: 'linear-gradient(135deg, #FFFFFF 0%, #DCE8FF 100%)', ink: C.navy },
    { kind: 'referral_partner', product: 'Partner', tag: 'For anyone', title: reward ? t('Refer and earn {amount}', { amount: money(reward) }) : t('Refer and earn'), sub: 'Paid when a person joins a job', shape: 'rupee', fill: G.cardb, ink: C.white },
  ];

  const start = async () => {
    const out = await signIn.begin.run(sel);
    if (!out.ok) return;
    if (out.value.withTeam) setWithTeam(true);
    else if (out.value.to?.endsWith('-Home')) reset(out.value.to);
    else if (out.value.to) go(out.value.to);
  };
  const needsYes = sel !== 'referral_partner' && permission.data !== null && !permission.data.given;

  return (
    <Screen
      fit
      bg={G.hero}
      foot={
        <Foot clear>
          {signIn.begin.error ? <Wrong raw>{say(signIn.begin.error)}</Wrong> : null}
          <Btn kind="white" label="Continue" busy={signIn.begin.pending || permission.set.pending} onPress={() => (needsYes ? setAsking(true) : void start())} testID="s08-continue" />
        </Foot>
      }
      over={
        <>
          <Sheet
            open={asking}
            title="Your permission"
            onClose={() => setAsking(false)}
            foot={
              <Btn
                label="Continue"
                kind={yes ? 'primary' : 'wait'}
                busy={permission.set.pending}
                testID="s08-agree"
                onPress={async () => {
                  if (!yes) return;
                  if ((await permission.set.run(true)).ok) {
                    setAsking(false);
                    void start();
                  }
                }}
              />
            }
          >
            {permission.data ? (
              <>
                <Tick framed title={permission.data.title} sub={permission.data.what} on={yes} onChange={setYes} testID="s08-tick" />
                <Txt raw v="small">
                  {permission.data.why}
                </Txt>
              </>
            ) : null}
            {permission.set.error ? <Wrong raw>{say(permission.set.error)}</Wrong> : null}
          </Sheet>
          <Sheet open={withTeam} title="This number is with our team" onClose={() => setWithTeam(false)} foot={<Btn icon="chat" label="Message us" to="H03-Contact" />}>
            <Txt v="sub">Message us and we will help you go on.</Txt>
          </Sheet>
        </>
      }
    >
      <View style={{ paddingTop: room.top, alignItems: 'center', paddingHorizontal: 20, gap: 4 }}>
        {router.canGoBack() ? <IconBtn n="back" size={24} color={C.white} label="Back" onPress={() => back()} style={{ position: 'absolute', left: 8, top: room.top - 4 }} /> : null}
        <Emblem />
        <Txt v="h1" center accessibilityRole="header" style={{ color: C.white }}>
          What do you want to do?
        </Txt>
        <Txt v="sub" center style={{ color: C.onBlue }}>
          Pick your card. We fill it together.
        </Txt>
      </View>
      <Cards
        cards={cards}
        sel={sel}
        pick={(kind) => {
          setSel(kind);
          setYes(false);
        }}
      />
    </Screen>
  );
}

function Emblem() {
  const fit = useFit();
  return <Logo width={[132, 104, 72, 60][fit]!} />;
}
