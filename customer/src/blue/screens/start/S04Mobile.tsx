import { useState } from 'react';
import { View } from 'react-native';
import { LANGUAGES } from '@/i18n';
import { secureStorage } from '@/lib/storage';
import { mobileOf, useSignIn, type Next } from '../../data/useSignIn';
import { say } from '../../data/core';
import { go } from '../../nav';
import { useLanguage } from '../../state/session';
import { C } from '../../theme';
import { Btn, ErrorBox, Field, Foot, Icon, Input, Note, Panel, Screen, Tap, TextBtn, Tick, Txt, useRoom, WizTop, Wrong } from '../../ui';

export const ACCOUNT_TICK_KEY = 'blue.tick.account';

/** Where the sign-in goes after the number. */
export const pageOfStep = (step: Next['step']) =>
  step === 'code' ? 'S05-Code' : step === 'enter_pin' ? 'S05q-TypePin' : step === 'create_pin' ? 'S05p-MakePin' : step === 'locked' || step === 'needs_help' ? 'S05r-Locked' : null;

/** S04: the number, and the yes to using the details. The tick starts empty and the button waits for it. */
export default function S04Mobile() {
  const signIn = useSignIn();
  const { language } = useLanguage();
  const room = useRoom();
  const [typed, setTyped] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const number = mobileOf(typed);
  const codeFirst = signIn.way !== 'pin';

  const send = async () => {
    setTried(true);
    if (!number || !agreed) return;
    // Kept on the phone: when, in which language and under which words the yes was given.
    void secureStorage.setItem(ACCOUNT_TICK_KEY, JSON.stringify({ at: new Date().toISOString(), language, words: 'Use my details to run my account' })).catch(() => undefined);
    const out = await signIn.start.run(number);
    if (!out.ok) return;
    const page = pageOfStep(out.value.step);
    if (page) go(page);
  };

  return (
    <Screen
      fit
      bg={C.page}
      foot={
        <Foot wiz>
          <Btn label={codeFirst ? 'Send code' : 'Continue'} kind={number && agreed ? 'primary' : 'wait'} busy={signIn.start.pending || (!signIn.ready && !signIn.error)} disabled={!signIn.ready} onPress={() => void send()} testID="s04-send" />
          <TextBtn label="No WhatsApp on this number?" to="H03-Contact" />
        </Foot>
      }
      over={
        <Tap to="S02-Language" params={{ from: 'mobile' }} testID="s04-language" style={{ position: 'absolute', right: 12, top: room.top - 4, minHeight: 44, paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', gap: 7 }}>
          <Icon n="globe" size={19} color={C.white} />
          <Txt raw exact style={{ color: C.white, fontSize: 15, fontWeight: '700' }}>
            {LANGUAGES.find((l) => l.code === language)?.name}
          </Txt>
        </Tap>
      }
    >
      <WizTop mid shape="logo" back="S02-Language" title="Welcome to Laboura" sub="Find your dream job, or the right staff" />
      <Panel few>
        <Field label="Mobile number" error={tried && !number && 'Enter a 10-digit mobile number.'}>
          <View style={{ flexDirection: 'row', gap: 10 }}>
            <View style={{ width: 70, borderRadius: 14, backgroundColor: C.sky, alignItems: 'center', justifyContent: 'center' }}>
              <Txt raw exact style={{ fontWeight: '800' }}>
                +91
              </Txt>
            </View>
            <Input style={{ flex: 1 }} label="Mobile number" placeholder="10 digit number" keyboard="number-pad" fill="tel" max={14} value={typed} onChange={setTyped} onDone={() => void send()} error={tried && !number} testID="s04-number" />
          </View>
        </Field>
        {codeFirst ? (
          <Note tone="good" icon="chat">
            {'We send a 6-digit code on <b>WhatsApp</b>'}
          </Note>
        ) : null}
        {signIn.start.error ? <Wrong raw>{say(signIn.start.error)}</Wrong> : null}
        {signIn.error ? <ErrorBox words={say(signIn.error)} onRetry={signIn.retry} /> : null}
      </Panel>
      <View style={{ marginHorizontal: 12, marginTop: 12, paddingHorizontal: 14, paddingTop: 2, borderRadius: 18, borderWidth: 1.5, borderColor: tried && !agreed ? C.bad : '#D3DEF2', backgroundColor: C.white }}>
        <Tick title="Use my details to run my account" sub="Businesses never see your number" on={agreed} onChange={setAgreed} miss={tried && !agreed} testID="s04-tick" />
        <TextBtn label="See what we take" to="S04b-YourData" style={{ alignSelf: 'flex-start', marginLeft: 43 }} size={15} />
      </View>
    </Screen>
  );
}
