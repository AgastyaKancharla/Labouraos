import { useState } from 'react';
import { say } from '../../data/core';
import { useSeekerSignUp } from '../../data/useRegister';
import { go } from '../../nav';
import { useSignUpDraft } from '../../state/drafts';
import { Btn, DateField, Field, Input, PickOne, Wrong } from '../../ui';
import { Wiz } from './parts';

const GENDERS = [
  { value: 'male', label: 'Male' },
  { value: 'female', label: 'Female' },
  { value: 'other', label: 'Other' },
] as const;

/** J01: name, date of birth, gender. */
export default function AboutYou() {
  const { draft, patch, ready } = useSignUpDraft('job_seeker');
  const signUp = useSeekerSignUp();
  const [tried, setTried] = useState(false);
  const missing = signUp.missing('you');
  const wrongBirth = tried && missing !== null && /date/i.test(missing.text);

  const next = async () => {
    setTried(true);
    if (missing) return;
    const out = await signUp.checkAge.run();
    if (out.ok) go(out.value.adult ? 'J03-Work' : 'J02-Under18');
  };

  return (
    <Wiz
      few
      head={{ step: 1, name: 'About you', title: 'Tell us about you', sub: 'Write it the same as on your ID', shape: 'me', back: 'S08-WhoAreYou' }}
      foot={<Btn label="Continue" busy={!ready || signUp.checkAge.pending} onPress={() => void next()} testID="j01-continue" />}
    >
      <Field label="Full name, as on your ID" error={tried && draft.name.trim().length < 2 && 'Please add your full name.'}>
        <Input icon="id" label="Full name, as on your ID" fill="name" caps="words" max={40} value={draft.name} onChange={(name) => patch({ name })} testID="j01-name" />
      </Field>
      <Field label="Date of birth" hint="(18 or older)" error={wrongBirth && say(missing)}>
        <DateField label="Date of birth" value={draft.birth} onChange={(birth) => patch({ birth })} error={wrongBirth} testID="j01-birth" />
      </Field>
      <Field label="Gender" error={tried && !draft.gender && 'Please pick your gender.'}>
        <PickOne options={GENDERS} value={draft.gender} onChange={(gender) => patch({ gender })} cols={3} />
      </Field>
      {signUp.checkAge.error ? <Wrong raw>{say(signUp.checkAge.error)}</Wrong> : null}
    </Wiz>
  );
}
