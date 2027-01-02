import { useState } from 'react';
import { Animated, Easing, View } from 'react-native';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { say } from '../../data/core';
import { useLegal } from '../../data/useLegal';
import { useBusinessSignUp, useFormOptions, type RegisterProblem, type Registered } from '../../data/useRegister';
import { useShopCheck } from '../../data/useShopCheck';
import { useDetails, useHome } from '../../data/useSeeker';
import { t } from '../../i18n';
import { go, replace, reset, useScreenName } from '../../nav';
import { useSignUpDraft } from '../../state/drafts';
import { useProfile } from '../../state/session';
import { C, G } from '../../theme';
import { Btn, ErrorBox, Foot, IdCard, Loading, Screen, TextBtn, Txt, useFit, useRoom, useStill, Wrong } from '../../ui';
import { Ticks } from './parts';
import { keepShopPhoto, shopPhoto } from './shopPhoto';

/** The server's two permissions of a business sign-up, when its text does not name them. */
const FALLBACK = [
  { purpose: 'business_matching', required: true, title: 'Use my details to run my account', description: '' },
  { purpose: 'business_profile_sharing', required: true, title: 'Show my business to job seekers', description: '' },
];
const NEXT = [
  ['Post a vacancy', 'Free'],
  ['See people near you', 'Free'],
] as const;

/** The name board and the shutter, which goes up when the business opens. */
function Shop({ name, lift }: { name: string; lift: Animated.Value }) {
  const fit = useFit();
  const height = [170, 130, 100, 80][fit]!;
  return (
    <View style={{ alignSelf: 'stretch', gap: 8 }}>
      <View style={{ borderRadius: 14, borderWidth: 2, borderColor: '#9DBBEF', backgroundColor: '#08246E', paddingVertical: 10, paddingHorizontal: 12 }}>
        <Txt raw center lines={2} style={{ color: C.white, fontSize: 24, lineHeight: 1.3, fontWeight: '800' }}>
          {name}
        </Txt>
      </View>
      <View style={{ height, marginHorizontal: 14, overflow: 'hidden', backgroundColor: '#FFE3A8', borderRadius: 6 }}>
        <Animated.View style={{ height, backgroundImage: 'repeating-linear-gradient(180deg, #2B4A8C 0px, #2B4A8C 9px, #1C3468 9px, #1C3468 13px)', transform: [{ translateY: lift.interpolate({ inputRange: [0, 1], outputRange: [0, -height] }) }] }} />
      </View>
    </View>
  );
}

/** B06: the two ticks, and pulling up the shutter sends the sign-up. */
function Open() {
  const fit = useFit();
  const room = useRoom();
  const still = useStill();
  const { draft, ready } = useSignUpDraft('business');
  const signUp = useBusinessSignUp();
  const legal = useLegal('business_agreement', { page: true });
  const ticks = legal.data?.signupTicks.length ? legal.data.signupTicks : FALLBACK;
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [tried, setTried] = useState(false);
  const [code, setCode] = useState(false);
  const lift = useState(() => new Animated.Value(0))[0];
  const needed = ticks.filter((tick) => tick.required).map((tick) => tick.purpose);
  const missing = signUp.missing('permissions', on, needed);
  const given = Object.keys(on).filter((key) => on[key]);
  const error = signUp.send.error;

  const opened = (result: Registered) => {
    const go06b = () => replace('B06b-Open', { sent: result.profile.id });
    if (still) return go06b();
    Animated.timing(lift, { toValue: 1, duration: 900, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(go06b);
  };
  const refused = (why: RegisterProblem | null) => {
    if (why?.at === 'exists') reset('B10-Home');
  };
  const pull = async () => {
    setTried(true);
    if (missing) return;
    if (signUp.needsCode) return setCode(true);
    const out = await signUp.send.run(given);
    if (out.ok) opened(out.value);
    else refused(out.problem as RegisterProblem | null);
  };
  // Opened with nothing typed (the profile is sent already, or the app was started here): back to the first page.
  const empty = ready && !draft.name && !signUp.send.pending && !signUp.send.done;

  return (
    <Screen
      fit
      bg={G.hero}
      foot={
        <Foot clear style={{ backgroundColor: C.white, paddingTop: 12 }}>
          {empty ? (
            <Btn label="Tell us about your business" onPress={() => replace('B01-AboutYou')} />
          ) : (
            <>
              {legal.error ? <ErrorBox words={say(legal.error)} onRetry={legal.retry} /> : null}
              <Ticks ticks={ticks} on={on} set={(purpose, yes) => setOn((old) => ({ ...old, [purpose]: yes }))} tried={tried} />
              {error ? <Wrong raw>{say(error)}</Wrong> : null}
              {error?.at === 'with_team' ? <TextBtn icon="chat" label="Message us" to="H03-Contact" /> : null}
              <Btn label="Pull the shutter up" kind={missing ? 'wait' : 'primary'} busy={signUp.send.pending} disabled={!ready || legal.loading} onPress={() => void pull()} testID="b06-open" />
            </>
          )}
        </Foot>
      }
      over={<ConfirmYou open={code} onClose={() => setCode(false)} purpose="register" run={(proof) => signUp.send.run(given, null, proof)} onDone={opened} />}
    >
      <View style={{ paddingTop: room.top + (fit >= 2 ? 0 : 10), paddingHorizontal: 20, paddingBottom: 12, gap: fit >= 2 ? 8 : 14, alignItems: 'center' }}>
        <Txt raw style={{ color: '#9CC3FF', fontSize: 18, fontWeight: '800' }}>
          {t('Well done, {name}', { name: draft.ownerName.trim().split(' ')[0] ?? '' })}
        </Txt>
        <Txt v="h1" center style={{ color: C.white, fontSize: fit >= 2 ? 22 : 28 }}>
          Your business is ready to open
        </Txt>
        <View style={{ flexDirection: 'row', alignSelf: 'stretch', gap: 10 }}>
          {NEXT.map(([what, price]) => (
            <View key={what} style={{ flex: 1, alignItems: 'center' }}>
              <Txt center style={{ color: C.white, fontWeight: '800', fontSize: 14.5 }}>
                {what}
              </Txt>
              <Txt style={{ color: C.orange, fontWeight: '700', fontSize: 13 }}>{price}</Txt>
            </View>
          ))}
        </View>
        <Shop name={draft.name} lift={lift} />
      </View>
    </Screen>
  );
}

/** B06b: the shop is open, with its Laboura card. The photo taken in the sign-up goes now. */
function Opened() {
  const { id } = useProfile('business');
  const profileId = id ?? '';
  const home = useHome(profileId, 'business');
  const details = useDetails(profileId);
  const options = useFormOptions();
  const shop = useShopCheck(profileId);
  const room = useRoom();
  const [sent, setSent] = useState(false);
  const values = details.data?.values ?? {};
  const kind = options.data?.business?.businessTypeGroups?.flatMap((g) => g.types).find((x) => x.value === values.businessType)?.label;
  const area = typeof values.locality === 'string' ? values.locality : null;
  const photo = shopPhoto();
  // Only where the server takes a shop photo; else the step is left out.
  const due = !sent && photo !== null && shop.data !== null && shop.next === 'photo';

  const send = async () => {
    if (!photo) return;
    if ((await shop.sendPhoto.run(photo, { noPlace: true })).ok) {
      keepShopPhoto(null);
      setSent(true);
    }
  };

  return (
    <Screen
      dark
      bg="linear-gradient(180deg, #DCEBFF 0%, #FFF8EA 55%, #E4EFFF 100%)"
      foot={
        <Foot clear>
          <Btn label="Post my first vacancy" onPress={() => go('B11-PostJob')} testID="b06b-post" />
          <TextBtn label="Go to Home" onPress={() => reset('B10-Home')} testID="b06b-home" />
        </Foot>
      }
    >
      <View style={{ paddingTop: room.top + 20, paddingHorizontal: 20, paddingBottom: 16, gap: 16 }}>
        <View>
          <Txt v="h1" center accessibilityRole="header" style={{ fontSize: 36, lineHeight: 1.2 }}>
            You are open!
          </Txt>
          <Txt v="sub" center>
            Welcome to Laboura
          </Txt>
        </View>
        {home.loading ? <Loading kind="card" rows={1} /> : null}
        {home.error ? <ErrorBox words={say(home.error)} onRetry={home.retry} /> : null}
        {home.data ? <IdCard name={home.data.name} work={kind ? t(kind) : ''} workIcon="shop" area={area} code={home.data.code} verified={false} shape="store" to="B34-Profile" /> : null}
        {due ? (
          <View style={{ gap: 8 }}>
            {shop.sendPhoto.error ? <Wrong raw>{say(shop.sendPhoto.error)}</Wrong> : null}
            <Btn kind="white" icon="send" label="Send my shop photo" busy={shop.sendPhoto.pending} onPress={() => void send()} testID="b06b-photo" />
          </View>
        ) : null}
        <View style={{ flexDirection: 'row' }}>
          {['Post a vacancy', 'See people near you', 'Call for interview'].map((step, i) => (
            <View key={step} style={{ flex: 1, alignItems: 'center', gap: 5 }}>
              <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: i ? C.white : C.royal, borderWidth: 2, borderColor: i ? C.sky2 : C.royal, alignItems: 'center', justifyContent: 'center' }}>
                <Txt raw exact style={{ color: i ? C.royal : C.white, fontWeight: '800' }}>
                  {String(i + 1)}
                </Txt>
              </View>
              <Txt center style={{ fontSize: 13.5, fontWeight: '700' }}>
                {step}
              </Txt>
            </View>
          ))}
        </View>
      </View>
    </Screen>
  );
}

/** B06 and B06b. */
export default function BizReady() {
  return useScreenName() === 'B06b-Open' ? <Opened /> : <Open />;
}
