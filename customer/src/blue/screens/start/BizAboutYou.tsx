import { useState } from 'react';
import { useBusinessSignUp } from '../../data/useRegister';
import { say } from '../../data/core';
import { go } from '../../nav';
import { useSignUpDraft } from '../../state/drafts';
import { Btn, Field, Grid, Input, Note, TileBtn } from '../../ui';
import { Wiz } from './parts';

/** B01: who will use the account. */
export default function BizAboutYou() {
  const { draft, patch, ready } = useSignUpDraft('business');
  const signUp = useBusinessSignUp();
  const [tried, setTried] = useState(false);
  const missing = signUp.missing('you');

  return (
    <Wiz
      few
      head={{ step: 1, name: 'About you', title: 'Who will use this account?', sub: 'The owner, a manager or HR', shape: 'boss', back: 'S08-WhoAreYou' }}
      foot={
        <Btn
          label="Continue"
          busy={!ready}
          testID="b01-continue"
          onPress={() => {
            setTried(true);
            if (!missing) go('B02-YourBusiness');
          }}
        />
      }
    >
      <Field label="Your full name" error={tried && draft.ownerName.trim().length < 2 && 'Please add your full name.'}>
        <Input icon="user" label="Your full name" fill="name" caps="words" max={40} value={draft.ownerName} onChange={(ownerName) => patch({ ownerName })} testID="b01-name" />
      </Field>
      <Field label="You are the" error={tried && draft.ownerName.trim().length >= 2 && say(missing)}>
        <Grid cols={2} gap={10}>
          <TileBtn big icon="shop" title="Owner" sub="It is my business" on={draft.ownerRole === 'owner'} onPress={() => patch({ ownerRole: 'owner' })} testID="b01-owner" />
          <TileBtn big icon="users" title="Manager or HR" sub="I look after the staff" on={draft.ownerRole === 'manager'} onPress={() => patch({ ownerRole: 'manager' })} testID="b01-manager" />
        </Grid>
      </Field>
      {signUp.managerNote ? <Note tone="info">{say(signUp.managerNote)}</Note> : null}
    </Wiz>
  );
}
