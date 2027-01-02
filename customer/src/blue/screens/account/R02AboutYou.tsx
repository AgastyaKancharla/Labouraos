import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import { usePartnerSignUp, useFormOptions } from '../../data/useRegister';
import { useDetails } from '../../data/useSeeker';
import { ConfirmYou } from '../../shared/ConfirmYou';
import { useSignUpDraft } from '../../state/drafts';
import { useRole } from '../../state/session';
import { t } from '../../i18n';
import { money } from '../../i18n/format';
import { back, replace } from '../../nav';
import { C } from '../../theme';
import { Body, Btn, Card, Chip, Chips, Field, Foot, Icon, Input, Note, Row, Screen, Select, Tick, Top, Txt, Wrong, toast, type IconName } from '../../ui';
import { Loaded, useMessageUs, useRewardPaise } from './parts';

/** The chips of the design; "Student" has no word of its own on the server. */
const ROLES = [
  { value: 'auto_driver', label: 'Auto driver' },
  { value: 'shop_owner', label: 'Shop owner' },
  { value: 'shop_staff', label: 'Shop staff' },
  { value: 'existing_worker', label: 'Working' },
  { value: 'other', label: 'Other' },
] as const;

function Fields({ name, setName, area, setArea, role, setRole, tried, nameLocked }: { name: string; setName: (v: string) => void; area: string; setArea: (v: string) => void; role: string | null; setRole: (v: string) => void; tried: boolean; nameLocked?: string | null }) {
  const options = useFormOptions();
  return (
    <Loaded of={[options]}>
      <Field label="Your name" error={tried && name.trim().length < 2 && 'Please add your full name.'}>
        <Input icon="id" label="Your name" value={name} onChange={setName} editable={!nameLocked} caps="words" max={80} testID="r02-name" />
      </Field>
      <Field label="Your area" error={tried && !area && 'Pick your area from the list.'}>
        <Select label="Your area" icon="pin" value={area || null} options={(options.data?.areas ?? []).map((a) => ({ value: a.name, label: a.name }))} onChange={setArea} testID="r02-area" />
      </Field>
      <Field label="What do you do?" error={tried && !role && 'Pick what you do.'}>
        <Chips>
          {ROLES.map((r) => (
            <Chip key={r.value} on={role === r.value} onPress={() => setRole(r.value)} testID={`role-${r.value}`}>
              {r.label}
            </Chip>
          ))}
        </Chips>
      </Field>
    </Loaded>
  );
}

function SignUp() {
  const { draft, patch, ready } = useSignUpDraft('referral_partner');
  const signUp = usePartnerSignUp();
  const reward = useRewardPaise();
  // Never ticked beforehand, never saved.
  const [agreed, setAgreed] = useState(false);
  const [tried, setTried] = useState(false);
  const [code, setCode] = useState(false);
  const missing = signUp.missing();
  const done = () => {
    setCode(false);
    replace('R03-Ready');
  };
  const send = async () => {
    setTried(true);
    if (missing || !agreed) return;
    if (signUp.needsCode) return setCode(true);
    if ((await signUp.send.run()).ok) done();
  };
  const rules: [IconName, string][] = [
    ['rupee', reward ? t('You get {amount} only when the person joins a job.', { amount: money(reward) }) : 'You get your reward only when the person joins a job.'],
    ['phone', 'Send a number only if the person agrees.'],
    ['shield', 'Never take money from anyone for a job.'],
    ['info', 'Never promise anyone a job.'],
  ];
  return (
    <Screen
      fit
      top={<Top title="About you" back="R01-HowYouEarn" />}
      foot={
        <Foot>
          <Btn label="I agree" kind={agreed && !missing ? 'primary' : 'wait'} busy={!ready || signUp.send.pending} onPress={() => void send()} testID="r02-agree" />
        </Foot>
      }
    >
      <Body gap={12}>
        <Fields name={draft.name} setName={(name) => patch({ name })} area={draft.area} setArea={(area) => patch({ area, pin: null })} role={draft.role} setRole={(role) => patch({ role })} tried={tried} />
        <Card kind="tint" gap={6} style={{ padding: 12 }}>
          <Txt v="h3">Rules in short</Txt>
          {rules.map(([icon, text]) => (
            <Row key={icon} style={{ alignItems: 'flex-start' }}>
              <Icon n={icon} size={18} color={C.royal} />
              <Txt style={{ flex: 1, fontSize: 13.5, lineHeight: 1.35 }}>{text}</Txt>
            </Row>
          ))}
        </Card>
        <Tick on={agreed} onChange={setAgreed} title="I am 18 or older and I agree to these rules" miss={tried && !agreed} testID="r02-tick" />
        {signUp.send.error ? <Wrong raw>{say(signUp.send.error)}</Wrong> : null}
      </Body>
      <ConfirmYou open={code} onClose={() => setCode(false)} purpose="register" run={signUp.send.run} onDone={done} />
    </Screen>
  );
}

/** "My details" of a partner who has signed up: the same three questions, saved. */
function Mine({ profileId }: { profileId: string }) {
  const details = useDetails(profileId);
  const message = useMessageUs();
  const [typed, setTyped] = useState<{ name?: string; area?: string; role?: string }>({});
  const options = useFormOptions();
  const values = details.data?.values ?? {};
  const text = (v: unknown) => (typeof v === 'string' ? v : '');
  const name = typed.name ?? text(values.name);
  const area = typed.area ?? text(values.locality);
  const role = typed.role ?? (text(values.individualRole) || null);
  const lock = details.lockOf('name');
  const pincode = options.data?.areas.find((a) => a.name === area)?.pincode;
  const save = async () => {
    const done = await details.save.run({
      ...(typed.name !== undefined && !lock ? { name: typed.name.trim() } : {}),
      ...(typed.area !== undefined ? { locality: typed.area, ...(pincode ? { pincode } : {}), latitude: null, longitude: null } : {}),
      ...(typed.role !== undefined ? { individualRole: typed.role } : {}),
    });
    if (!done.ok) return;
    toast('Saved');
    back('R17-Profile');
  };
  return (
    <Screen
      top={<Top title="My details" back="R17-Profile" />}
      foot={
        <Foot>
          <Btn label="Save" busy={details.save.pending} disabled={Object.keys(typed).length === 0 || name.trim().length < 2 || !area} onPress={() => void save()} testID="r02-save" />
        </Foot>
      }
    >
      <Body>
        <Loaded of={[details]}>
          <View style={{ gap: 16 }}>
            <Fields name={name} setName={(v) => setTyped((now) => ({ ...now, name: v }))} area={area} setArea={(v) => setTyped((now) => ({ ...now, area: v }))} role={role} setRole={(v) => setTyped((now) => ({ ...now, role: v }))} tried={false} nameLocked={lock} />
            {lock ? (
              <>
                <Note icon="lock">{lock}</Note>
                <Btn label="Message us" kind="ghost" onPress={() => message('details')} />
              </>
            ) : null}
            {details.save.error ? <Wrong raw>{say(details.save.error)}</Wrong> : null}
          </View>
        </Loaded>
      </Body>
    </Screen>
  );
}

/** R02: the partner's sign-up; for a partner who is signed up, their details. */
export default function R02AboutYou() {
  const { all } = useRole();
  const mine = all.find((p) => p.kind === 'referral_partner');
  // Kept as it was when the page opened: sending the form must not turn the page into "My details".
  const [first] = useState(mine?.id ?? null);
  return first ? <Mine profileId={first} /> : <SignUp />;
}
