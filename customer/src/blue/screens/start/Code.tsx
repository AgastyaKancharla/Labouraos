import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { useNow } from '@/lib/useNow';
import { say } from '../../data/core';
import { useSignIn } from '../../data/useSignIn';
import { t } from '../../i18n';
import { back, go, replace, reset } from '../../nav';
import { C } from '../../theme';
import { Btn, Icon, IconBtn, Note, Otp, TextBtn, Txt } from '../../ui';
import { Wiz } from './parts';
import { pageOfStep } from './S04Mobile';
import { Welcome } from './welcome';

const mmss = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor((ms % 60_000) / 1000)).padStart(2, '0')}`;

/** S05 and S06: the 6 digits from WhatsApp. A wrong one turns the boxes red on the same page. */
export default function Code() {
  const signIn = useSignIn();
  const front = useIsFocused();
  const now = useNow(1000);
  const [code, setCode] = useState('');
  const { step, checkCode, resend } = signIn;

  // Opened with no number asked (the app was closed): back to the number page. Another step has its own page.
  useEffect(() => {
    if (!front || checkCode.pending) return;
    if (step === 'number') replace('S04-Mobile');
    else if (step !== 'code' && step !== 'found' && step !== 'done') {
      const page = pageOfStep(step);
      if (page) go(page);
    }
  }, [front, step, checkCode.pending]);

  if (step === 'found' && signIn.found[0]) return <Welcome found={signIn.found[0]} />;

  const check = async (typed: string) => {
    const out = await checkCode.run(typed);
    if (out.ok && out.value.to) reset(out.value.to);
  };
  const again = async () => {
    setCode('');
    checkCode.clear();
    await resend.run();
  };
  const wrong = checkCode.error ?? resend.error;
  const wait = signIn.code.resendAt === null ? 0 : Math.max(0, Math.ceil((signIn.code.resendAt - now) / 1000));
  const left = signIn.code.endsAt === null ? 0 : Math.max(0, signIn.code.endsAt - now);
  const phone = signIn.phoneShown.replace(/^(\+91 \d\d)\d{3} \d\d/, '$1••• ••');

  return (
    <Wiz
      few
      head={{
        mid: true,
        shape: 'lock',
        back: 'S04-Mobile',
        title: 'Type the code',
        sub: 'We sent it on WhatsApp to',
        children: (
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Txt raw style={{ color: C.white, fontSize: 17, fontWeight: '800' }}>
              {phone}
            </Txt>
            <IconBtn n="edit" size={20} color={C.white} label="Change number" onPress={() => back('S04-Mobile')} testID="s05-change" />
          </View>
        ),
      }}
      foot={
        wrong ? (
          <>
            <Btn label="Send a new code" busy={resend.pending} kind={wait ? 'wait' : 'primary'} onPress={() => (wait ? undefined : void again())} testID="s05-new" />
            <TextBtn icon="chat" label="Message us" to="H03-Contact" />
          </>
        ) : (
          <>
            <Btn label="Continue" kind={code.length === 6 ? 'primary' : 'wait'} busy={checkCode.pending} onPress={() => (code.length === 6 ? void check(code) : undefined)} testID="s05-continue" />
            <TextBtn label="Change number" onPress={() => back('S04-Mobile')} />
          </>
        )
      }
    >
      <Otp
        value={code}
        error={Boolean(checkCode.error)}
        onChange={(next) => {
          setCode(next);
          checkCode.clear();
        }}
        onFull={(full) => void check(full)}
      />
      {wrong ? (
        <Note tone="bad" raw>
          {say(wrong)}
        </Note>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: C.sky }}>
            <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' }}>
              <Icon n="clock" size={22} color={C.royal} />
            </View>
            <View style={{ flex: 1 }}>
              <Txt v="b">{left ? t('Code works for {time}', { time: mmss(left) }) : 'This code is too old now. Ask for a new code.'}</Txt>
              <Txt v="small">Do not share it with anyone</Txt>
            </View>
          </View>
          <TextBtn label={wait ? t('Send again in {n} seconds', { n: wait }) : 'Send again'} disabled={wait > 0 || resend.pending} onPress={() => void again()} testID="s05-again" />
        </>
      )}
      {signIn.code.testCode ? (
        <Txt raw v="small" center>
          {signIn.code.testCode}
        </Txt>
      ) : null}
    </Wiz>
  );
}
