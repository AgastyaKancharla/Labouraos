import { useEffect, useState } from 'react';
import { useIsFocused } from 'expo-router';
import { say } from '../../data/core';
import { useSignIn, type Next } from '../../data/useSignIn';
import { back, go, replace, reset } from '../../nav';
import { Btn, Note, Otp, TextBtn } from '../../ui';
import { Wiz } from './parts';

/** S05p, S05q, S05r (a server in PIN mode): make a PIN, type it, or too many wrong ones. The step decides what shows. */
export default function Pin() {
  const signIn = useSignIn();
  const front = useIsFocused();
  const [pin, setPin] = useState('');
  const { step, typePin, forgotPin } = signIn;

  useEffect(() => {
    if (front && step === 'number' && !typePin.pending) replace('S04-Mobile');
  }, [front, step, typePin.pending]);

  const follow = (next: Next) => {
    if (next.to) reset(next.to);
    else if (next.step === 'code') go('S05-Code');
  };
  const send = async (typed: string) => {
    const out = await typePin.run(typed);
    setPin('');
    if (out.ok) follow(out.value);
  };
  const forgot = async () => {
    const out = await forgotPin.run();
    if (out.ok) follow(out.value);
  };
  const stuck = step === 'locked' || step === 'needs_help';
  const make = step === 'create_pin' || step === 'repeat_pin';
  const title = step === 'locked' ? 'Too many wrong PINs' : step === 'needs_help' ? 'We have to check that it is you' : step === 'repeat_pin' ? 'Type the same PIN again' : make ? 'Make a 4-digit PIN' : 'Type your PIN';
  const wrong = typePin.error ?? forgotPin.error;

  return (
    <Wiz
      few
      head={{ mid: true, shape: 'lock', back: 'S04-Mobile', title, sub: make ? 'You use it to log in next time' : stuck ? undefined : signIn.phoneShown }}
      foot={
        stuck ? (
          <>
            <Btn icon="chat" label="Message us" to="H03-Contact" />
            {step === 'locked' && signIn.canReset ? <TextBtn label="Forgot PIN" onPress={() => void forgot()} /> : null}
            <TextBtn label="Change number" onPress={() => back('S04-Mobile')} />
          </>
        ) : (
          <>
            <Btn label="Continue" kind={pin.length === 4 ? 'primary' : 'wait'} busy={typePin.pending || forgotPin.pending} onPress={() => (pin.length === 4 ? void send(pin) : undefined)} testID="pin-continue" />
            {step === 'enter_pin' ? <TextBtn label="Forgot PIN" onPress={() => void forgot()} testID="pin-forgot" /> : <TextBtn label="Change number" onPress={() => back('S04-Mobile')} />}
          </>
        )
      }
    >
      {stuck ? (
        <Note tone="warn" icon="lock">
          {step === 'locked' ? 'Too many wrong PINs. Try again later.' : 'Message us and we will help you in.'}
        </Note>
      ) : (
        <Otp key={step} length={4} secret label="Your PIN" value={pin} error={Boolean(typePin.error)} onChange={(next) => { setPin(next); typePin.clear(); }} onFull={(full) => void send(full)} testID="pin" />
      )}
      {wrong ? (
        <Note tone="bad" raw>
          {say(wrong)}
        </Note>
      ) : null}
    </Wiz>
  );
}
