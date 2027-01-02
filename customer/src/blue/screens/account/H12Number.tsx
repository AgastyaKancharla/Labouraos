import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import { useChangeNumber } from '../../data/useAccount';
import { mobileOf } from '../../data/useSignIn';
import { useMe, HOME } from '../../state/session';
import { useFlags } from '../../data/useFlags';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { t } from '../../i18n';
import { back } from '../../nav';
import { Btn, Card, Field, Foot, Hero, Input, Lift, Note, Otp, Screen, TextBtn, Tile, Timeline, Txt, Wrong, toast } from '../../ui';
import { Loaded, useMessageUs, useWho } from './parts';

/** H12: a code for the old number, then the new one and its code. On a PIN server our team does it. */
export default function H12Number() {
  const { me } = useMe();
  const { role } = useWho();
  const change = useChangeNumber();
  const { ready, error, retry } = useFlags();
  const message = useMessageUs();
  const [proving, setProving] = useState(false);
  const [proven, setProven] = useState(false);
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sentOn, setSentOn] = useState(false);
  const good = mobileOf(phone).length === 10;
  const problem = change.send.error ?? change.verify.error;
  const verify = async () => {
    const done = await change.verify.run(code);
    if (!done.ok) return setCode('');
    if (done.value.account) {
      toast('Saved');
      back(role ? HOME[role] : undefined);
    } else setSentOn(true);
  };
  return (
    <Screen
      foot={
        <Foot>
          {!change.available ? (
            <Btn label="Message us" onPress={() => message('number')} testID="h12-message" />
          ) : !proven ? (
            <Btn label="Send code" onPress={() => setProving(true)} testID="h12-start" />
          ) : !change.asked ? (
            <Btn label="Send code" busy={change.send.pending} disabled={!good} onPress={() => void change.send.run(phone)} testID="h12-send" />
          ) : sentOn ? (
            <Btn label="Done" onPress={() => back('J49-Settings')} />
          ) : (
            <Btn label="Confirm" busy={change.verify.pending} disabled={code.length !== 6} onPress={() => void verify()} testID="h12-verify" />
          )}
        </Foot>
      }
    >
      <Hero title="Change number" back="J49-Settings" />
      <Lift gap={18}>
        <Loaded of={[{ loading: !ready && !error, error: ready ? null : error, retry }]}>
          <Card kind="up" center gap={8}>
            <Tile n="phone" shape="big" size={80} />
            <Txt v="h1" center>
              Change your number
            </Txt>
            {change.available ? <Txt v="sub">Two small steps.</Txt> : null}
          </Card>
          {me?.phoneLast4 ? (
            <Card kind="tint" center gap={4}>
              <Txt v="small">Your number now</Txt>
              <Txt v="pay" raw style={{ fontSize: 26 }}>{`+91 ••••••${me.phoneLast4}`}</Txt>
            </Card>
          ) : null}
          {!change.available ? (
            <Note icon="info">Our team changes the number with you. Message us.</Note>
          ) : (
            <>
              <Card>
                <Timeline
                  steps={[
                    { title: 'Code to your old number', sub: 'We send it on WhatsApp', state: proven ? 'done' : 'now' },
                    { title: 'Your new number', sub: 'Type it and check it with a code', state: proven ? 'now' : 'todo' },
                  ]}
                />
              </Card>
              {proven ? (
                <View style={{ gap: 14 }}>
                  <Field label="Your new mobile number">
                    <Input label="Your new mobile number" value={phone} onChange={setPhone} keyboard="number-pad" max={10} placeholder="10-digit number" editable={!change.asked} testID="h12-phone" />
                  </Field>
                  {change.asked && !sentOn ? (
                    <Field label="Type the code we sent you on WhatsApp">
                      <Otp value={code} onChange={setCode} testID="h12-otp" />
                    </Field>
                  ) : null}
                </View>
              ) : (
                <TextBtn label="I do not have my old number" to="H03-Contact" testID="h12-lost" />
              )}
              {sentOn ? <Note tone="good">{t('Our team calls your new number and changes it.')}</Note> : null}
              {problem ? <Wrong raw>{say(problem)}</Wrong> : null}
            </>
          )}
        </Loaded>
      </Lift>
      <ConfirmYou
        open={proving}
        onClose={() => setProving(false)}
        purpose="change_phone"
        run={change.prove.run}
        onDone={() => {
          setProving(false);
          setProven(true);
        }}
      />
    </Screen>
  );
}
