import { useEffect, useState } from 'react';
import { Animated, Easing, Image, useWindowDimensions, View } from 'react-native';
import { say } from '../../data/core';
import { usePermissions } from '../../data/usePermissions';
import { useDetails, useHome } from '../../data/useSeeker';
import { useSeekerPay } from '../../data/useSeekerPay';
import { useFlags } from '../../data/useFlags';
import { t } from '../../i18n';
import { money } from '../../i18n/format';
import { images } from '../../images';
import { reset, useScreenName } from '../../nav';
import { isBuilt } from '../../registry';
import { useProfile } from '../../state/session';
import { C, G } from '../../theme';
import { Btn, ErrorBox, Foot, IdCard, Loading, Otp, Screen, Sheet, Tap, Tick, Txt, useRoom, useStill, Wrong } from '../../ui';
import { workLook } from '../../work';
import { Ticks } from './parts';

/** Nobody pulled it: the sun rises by itself, so that no person is stuck here. */
const AUTO_MS = 9000;
const NAME_MS = 3000;

type Stage = 'night' | 'name' | 'morning';

/** The server's six lines and the terms, on the person's link (a server that does not ask in stages). Nothing ticked. */
function PermissionSheet({ profileId, open, onClose, done }: { profileId: string; open: boolean; onClose: () => void; done: () => void }) {
  const pay = useSeekerPay(profileId, { wanted: open });
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [tried, setTried] = useState(false);
  const [code, setCode] = useState('');
  const needed = pay.toTick.filter((tick) => tick.required);
  const all = needed.every((tick) => on[tick.purpose]);
  const ready = pay.terms.data !== null;
  const give = async () => {
    setTried(true);
    if (!all || !ready) return;
    if ((await pay.agree.run(Object.keys(on).filter((key) => on[key]))).ok) done();
  };
  const codeFirst = pay.stage === 'code';

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Your permission"
      foot={
        <>
          {codeFirst ? (
            <Btn
              label={pay.code.asked ? 'Confirm' : 'Send code'}
              busy={pay.code.send.pending || pay.code.verify.pending}
              onPress={() => void (pay.code.asked ? pay.code.verify.run(code) : pay.code.send.run())}
              testID="j07-code"
            />
          ) : (
            <Btn label="I agree" kind={all && ready ? 'primary' : 'wait'} busy={pay.agree.pending || pay.loading} onPress={() => void give()} testID="j07-agree" />
          )}
          <Btn kind="ghost" label="Not now" onPress={done} testID="j07-later" />
        </>
      }
    >
      {pay.error ? <ErrorBox words={say(pay.error)} onRetry={pay.retry} /> : null}
      {pay.loading ? <Loading rows={3} /> : null}
      {codeFirst ? <Txt v="sub">First we send a code on WhatsApp to confirm it is you.</Txt> : null}
      {codeFirst && pay.code.asked ? <Otp value={code} onChange={setCode} /> : null}
      {!codeFirst && ready ? <Ticks ticks={pay.toTick} on={on} set={(purpose, yes) => setOn((old) => ({ ...old, [purpose]: yes }))} tried={tried} /> : null}
      {!codeFirst && ready ? <Btn kind="soft" sm icon="doc" label="Job seeker terms" to="L02-JobTerms" /> : null}
      {pay.agree.error ? <Wrong raw>{say(pay.agree.error)}</Wrong> : null}
      {pay.code.send.error ?? pay.code.verify.error ? <Wrong raw>{say(pay.code.send.error ?? pay.code.verify.error)}</Wrong> : null}
    </Sheet>
  );
}

/** J07, J07b, J07c: the person pulls up their own sun, reads their name, and the new morning shows their card. */
export default function Ready() {
  const screen = useScreenName();
  const still = useStill();
  const room = useRoom();
  const { width, height } = useWindowDimensions();
  const { id } = useProfile('job_seeker');
  const profileId = id ?? '';
  const home = useHome(profileId, 'job_seeker');
  const details = useDetails(profileId);
  const { flags } = useFlags();
  const permissions = usePermissions(profileId, 'job_seeker');
  const [stage, setStage] = useState<Stage>(screen === 'J07b-YourName' ? 'name' : screen === 'J07c-Morning' ? 'morning' : 'night');
  const [shown, setShown] = useState<Record<string, boolean>>({});
  const [sheet, setSheet] = useState(false);
  const sun = useState(() => new Animated.Value(0))[0];

  const rise = () => {
    if (still) return setStage('morning');
    Animated.timing(sun, { toValue: 1, duration: 1100, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start(() => setStage('name'));
  };
  useEffect(() => {
    if (stage === 'night') {
      const timer = setTimeout(rise, AUTO_MS);
      return () => clearTimeout(timer);
    }
    if (stage === 'name' && screen !== 'J07b-YourName') {
      const timer = setTimeout(() => setStage('morning'), NAME_MS);
      return () => clearTimeout(timer);
    }
    return undefined;
    // `rise` only moves the one animated value.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, screen, still]);

  const values = details.data?.values ?? {};
  const trade = (values.trades as unknown as { trade: string; years: number }[] | undefined)?.[0];
  const area = typeof values.locality === 'string' ? values.locality : null;
  const pay = typeof values.minSalary === 'number' ? values.minSalary : null;
  const first = home.data?.firstName ?? '';
  const full = typeof values.name === 'string' && values.name ? values.name : first;
  const asks = flags.stagedPermissions ? permissions.ask('profile_ready') : [];
  const consented = home.data?.steps.consent === 'done';
  const onward = () => reset(isBuilt('S10-AllowAlerts') ? 'S10-AllowAlerts' : 'J10-Home');

  const seeJobs = async () => {
    if (flags.stagedPermissions) {
      for (const p of asks) {
        if (shown[p.id] && !(await permissions.set.run(p.id, true)).ok) return;
      }
      onward();
    } else if (consented) onward();
    else setSheet(true);
  };

  const morning = stage === 'morning';
  const ink = stage === 'night' ? C.white : C.navy;

  return (
    <Screen
      dark={stage !== 'night'}
      bg={stage === 'night' ? G.hero : 'linear-gradient(180deg, #DCEBFF 0%, #FFF8EA 55%, #E4EFFF 100%)'}
      behind={<Image source={images.pics[stage === 'night' ? 'land-night' : 'land-day']} resizeMode="cover" style={{ position: 'absolute', left: 0, bottom: 0, width, height: Math.min(height * 0.42, (width * 870) / 585) }} />}
      foot={
        morning ? (
          <Foot clear>
            {asks.map((p) => (
              <View key={p.id} style={{ borderRadius: 16, backgroundColor: C.white, paddingHorizontal: 12 }}>
                <Tick title={p.title} sub={p.what} on={shown[p.id] === true} onChange={(yes) => setShown((old) => ({ ...old, [p.id]: yes }))} testID={`tick-${p.id}`} />
              </View>
            ))}
            {permissions.set.error ? <Wrong raw>{say(permissions.set.error)}</Wrong> : null}
            <Btn label="See jobs" busy={permissions.set.pending} onPress={() => void seeJobs()} testID="j07-see-jobs" />
          </Foot>
        ) : null
      }
      over={<PermissionSheet profileId={profileId} open={sheet} onClose={() => setSheet(false)} done={() => { setSheet(false); onward(); }} />}
    >
      <View style={{ alignItems: 'center', gap: 14, paddingTop: room.top + 14, paddingHorizontal: 20, paddingBottom: 16 }}>
        {home.error ? <ErrorBox words={say(home.error)} onRetry={home.retry} /> : null}
        {stage === 'night' ? (
          <>
            <Txt raw style={{ color: '#9CC3FF', fontSize: 19, fontWeight: '800' }}>
              {first}
            </Txt>
            <Txt v="h1" center style={{ color: ink }}>
              Your new day is ready
            </Txt>
            <View style={{ flexDirection: 'row', alignSelf: 'stretch', justifyContent: 'space-around', marginTop: 8 }}>
              {([['tools', trade?.trade ? t(trade.trade) : ''], ['spot', area ?? ''], ['rupee', pay === null ? '' : money(pay)]] as const).map(([shape, words]) =>
                words ? (
                  <View key={shape} style={{ alignItems: 'center', gap: 6, flex: 1 }}>
                    <Image source={images.dots[shape]} style={{ width: 82, height: 82 }} resizeMode="contain" />
                    <Txt raw center style={{ color: ink, fontWeight: '800', fontSize: 15 }}>
                      {words}
                    </Txt>
                  </View>
                ) : null,
              )}
            </View>
            <Tap onPress={rise} label="Pull the sun up" testID="j07-sun" style={{ alignItems: 'center', gap: 12, marginTop: 24, minHeight: 150 }}>
              <Txt style={{ color: ink, fontSize: 18, fontWeight: '800' }}>Pull the sun up</Txt>
              <Animated.View style={{ width: 96, height: 96, borderRadius: 48, backgroundColor: '#FFE7AE', boxShadow: '0px 0px 60px 18px rgba(255,200,90,.5)', transform: [{ translateY: sun.interpolate({ inputRange: [0, 1], outputRange: [20, -170] }) }] }} />
            </Tap>
          </>
        ) : (
          <>
            <Txt v="h1" center accessibilityRole="header" style={{ fontSize: 36, lineHeight: 1.2 }}>
              You are in!
            </Txt>
            <Txt v="sub" center>
              Your new start begins today
            </Txt>
            {stage === 'name' ? (
              <Tap onPress={() => setStage('morning')} label={first} testID="j07-name" style={{ minHeight: 200, justifyContent: 'center', alignSelf: 'stretch' }}>
                <Txt raw center lines={2} style={{ fontSize: 60, lineHeight: 1.3, fontWeight: '800', color: C.royal }}>
                  {first}
                </Txt>
              </Tap>
            ) : home.data ? (
              <>
                <View style={{ alignSelf: 'stretch' }}>
                  <IdCard name={full} work={trade?.trade ? t(trade.trade) : ''} chip={trade ? (trade.years === 1 ? '1 year' : trade.years ? t('{n} years', { n: trade.years }) : null) : null} area={area} code={home.data.code} verified={false} photoUri={home.data.photoUrl} shape={workLook(trade?.trade).shape} to="J45-Profile" />
                </View>
                <View style={{ flexDirection: 'row', alignSelf: 'stretch', padding: 8, borderRadius: 18, backgroundColor: 'rgba(255,255,255,.92)' }}>
                  {['Pick a job', 'Meet the business', 'Start work'].map((step, i) => (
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
              </>
            ) : home.loading ? (
              <Loading kind="card" rows={1} />
            ) : null}
          </>
        )}
      </View>
    </Screen>
  );
}
