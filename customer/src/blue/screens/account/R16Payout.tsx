import { useState } from 'react';
import { View } from 'react-native';
import { htmlToText } from '@/lib/html';
import { AadhaarScanner } from '@/verify/AadhaarScanner';
import { LiveCapture } from '@/verify/LiveCapture';
import type { OtherIdType, PartnerPayout } from '@/verify/types';
import { say, type Problem } from '../../data/core';
import { useMe } from '../../data/useMe';
import { usePartnerSteps, type PartnerSteps } from '../../data/usePartnerSteps';
import { bankOf, upiOf, usePayoutForm } from '../../data/usePayments';
import { useReferral } from '../../data/useReferral';
import { idNumberOk, OTHER_IDS } from '../../data/useSeekerPay';
import { t } from '../../i18n';
import { money } from '../../i18n/format';
import { back } from '../../nav';
import { Body, Btn, Card, Field, Foot, Input, Note, Otp, PickOne, Row, Screen, Seg, Sheet, Stack, TextBtn, Tick, Tile, Top, Txt, Wrong, toast } from '../../ui';
import { Loaded, useMessageUs, useRewardPaise } from './parts';

const Problems = ({ list }: { list: readonly (Problem | null)[] }) => {
  const first = list.find((x) => x !== null);
  return first ? <Wrong raw>{say(first)}</Wrong> : null;
};

/** The payout address: UPI or bank. */
function usePayoutTyped() {
  const [kind, setKind] = useState<'upi' | 'bank'>('upi');
  const [upi, setUpi] = useState('');
  const [account, setAccount] = useState('');
  const [ifsc, setIfsc] = useState('');
  const details: PartnerPayout | null = kind === 'upi' ? upiOf(upi) : bankOf(account, ifsc);
  const fields = (
    <Stack>
      <Seg pale value={kind} onChange={setKind} options={[{ value: 'upi', label: 'UPI ID' }, { value: 'bank', label: 'Bank account' }]} />
      {kind === 'upi' ? (
        <Field label="Your UPI ID">
          <Input label="Your UPI ID" value={upi} onChange={setUpi} placeholder="name@bank" caps="none" max={100} testID="r16-upi" />
        </Field>
      ) : (
        <>
          <Field label="Account number">
            <Input label="Account number" value={account} onChange={setAccount} keyboard="number-pad" max={18} testID="r16-account" />
          </Field>
          <Field label="IFSC code">
            <Input label="IFSC code" value={ifsc} onChange={setIfsc} caps="characters" max={11} testID="r16-ifsc" />
          </Field>
        </>
      )}
      <Note icon="shield">It must be in your own name, so your money goes only to you.</Note>
      <Note tone="warn" icon="clock">
        A new account starts working after 48 hours.
      </Note>
    </Stack>
  );
  return { details, fields };
}

/** The three ticks of the server, all together. Nothing is ticked beforehand. */
function Terms({ steps }: { steps: PartnerSteps }) {
  const [on, setOn] = useState<Record<string, boolean>>({});
  const [read, setRead] = useState(false);
  const terms = steps.terms.data;
  const all = Boolean(terms) && terms!.ticks.every((x) => on[x.purpose]);
  return (
    <Loaded of={[steps.terms]}>
      <Txt v="h2">The partner rules</Txt>
      {terms?.summary.map((text, i) => (
        <Txt key={i} raw style={{ fontSize: 14.5 }}>
          {`• ${text}`}
        </Txt>
      ))}
      <TextBtn label="Read in full" onPress={() => setRead(true)} testID="r16-read" />
      {terms?.ticks.map((tick) => (
        <Tick key={tick.purpose} framed title={tick.title} sub={tick.description || undefined} on={on[tick.purpose] === true} onChange={(yes) => setOn((now) => ({ ...now, [tick.purpose]: yes }))} testID={`tick-${tick.purpose}`} />
      ))}
      <Problems list={[steps.acceptTerms.error]} />
      <Btn label="I agree" busy={steps.acceptTerms.pending} disabled={!all} onPress={() => void steps.acceptTerms.run()} testID="r16-agree" />
      <Sheet open={read} onClose={() => setRead(false)} title="The partner rules" foot={<Btn label="Close" kind="ghost" onPress={() => setRead(false)} />}>
        <Txt raw style={{ fontSize: 14.5 }}>
          {terms ? htmlToText(terms.html) : ''}
        </Txt>
      </Sheet>
    </Loaded>
  );
}

function Selfie({ steps }: { steps: PartnerSteps }) {
  return (
    <>
      <Txt v="h2">Take your photo</Txt>
      <LiveCapture kind="selfie" tips={t('Look at the camera, in good light.')} takeLabel={t('Take photo')} savingLabel={t('Saving')} testID="r16-selfie" onCapture={async (photo) => ((await steps.selfie.run(photo)).ok ? 'done' : 'retry')} />
      <Problems list={[steps.selfie.error]} />
    </>
  );
}

function IdCheck({ steps }: { steps: PartnerSteps }) {
  const [way, setWay] = useState<'choose' | 'scan' | 'other'>('choose');
  const [type, setType] = useState<OtherIdType>('pan');
  const [number, setNumber] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const scan = async (text: string) => {
    setWay('choose');
    setResult(null);
    const done = await steps.scan.run(text);
    if (done.ok && !done.value.ok) setResult(say(done.value.words));
  };
  const picked = OTHER_IDS.find((x) => x.type === type);
  return (
    <>
      <Txt v="h2">Check your ID</Txt>
      {way === 'scan' ? (
        <AadhaarScanner onText={(text) => void scan(text)} onCancel={() => setWay('choose')} />
      ) : way === 'other' ? (
        <>
          <PickOne options={OTHER_IDS.map((x) => ({ value: x.type, label: x.label }))} value={type} onChange={setType} cols={2} />
          <Field label={picked?.numberLabel ?? 'ID number'}>
            <Input label={picked?.numberLabel ?? 'ID number'} value={number} onChange={setNumber} caps="characters" max={20} testID="r16-id-number" />
          </Field>
          {idNumberOk(type, number) ? (
            <LiveCapture kind="card" tips={t('Take a photo of the front of the card.')} takeLabel={t('Take photo')} savingLabel={t('Saving')} testID="r16-card" onCapture={async (photo) => ((await steps.otherId.run({ type, number, photo })).ok ? 'done' : 'retry')} />
          ) : (
            <Txt v="sub">Type the number on the card, then take its photo.</Txt>
          )}
          <TextBtn label="Use Aadhaar" onPress={() => setWay('choose')} />
        </>
      ) : (
        <>
          <Txt v="sub">Scan the square code on your Aadhaar card. We never keep your full Aadhaar number.</Txt>
          <Btn label="Scan my Aadhaar" icon="camera" busy={steps.scan.pending} onPress={() => setWay('scan')} testID="r16-scan" />
          <Btn label="Use another ID" kind="ghost" onPress={() => setWay('other')} testID="r16-other" />
        </>
      )}
      {result ? <Wrong raw>{result}</Wrong> : null}
      <Problems list={[steps.scan.error, steps.otherId.error]} />
    </>
  );
}

function Code({ steps }: { steps: PartnerSteps }) {
  const [code, setCode] = useState('');
  return (
    <>
      <Txt v="sub">To go on, we send a code to your WhatsApp.</Txt>
      {steps.code.asked ? (
        <>
          <Otp value={code} onChange={setCode} onFull={(typed) => void steps.code.verify.run(typed).then((x) => !x.ok && setCode(''))} />
          <TextBtn label="Send a new code" onPress={() => void steps.code.send.run()} />
        </>
      ) : (
        <Btn label="Send code" busy={steps.code.send.pending} onPress={() => void steps.code.send.run()} testID="r16-send-code" />
      )}
      <Problems list={[steps.code.send.error, steps.code.verify.error]} />
    </>
  );
}

function FirstPayout({ steps }: { steps: PartnerSteps }) {
  const typed = usePayoutTyped();
  return (
    <>
      {typed.fields}
      <Problems list={[steps.payout.error]} />
      <Btn label="Save" busy={steps.payout.pending} disabled={!typed.details} onPress={() => typed.details && void steps.payout.run(typed.details).then((x) => x.ok && toast('Saved'))} testID="r16-save" />
    </>
  );
}

/** A later change: proven by a code, used 48 hours later. */
function Change({ profileId, masked }: { profileId: string; masked: string | null }) {
  const form = usePayoutForm(profileId);
  const typed = usePayoutTyped();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  return (
    <>
      <Note tone="good">All four checks are done.</Note>
      {masked ? (
        <Card>
          <Txt v="small">Your money goes to</Txt>
          <Txt v="h2" raw>
            {masked}
          </Txt>
        </Card>
      ) : null}
      {!open ? (
        <Btn label="Change the account" kind="ghost" onPress={() => setOpen(true)} testID="r16-change" />
      ) : (
        <>
          {typed.fields}
          {form.asked ? (
            <Field label="Type the code we sent you on WhatsApp">
              <Otp value={code} onChange={setCode} />
            </Field>
          ) : null}
          <Problems list={[form.sendCode.error, form.save.error]} />
          {form.asked ? (
            <Btn
              label="Save"
              busy={form.save.pending}
              disabled={!typed.details || code.length !== 6}
              onPress={() =>
                typed.details &&
                void form.save.run(code, typed.details).then((x) => {
                  setCode('');
                  if (!x.ok) return;
                  toast('Saved');
                  setOpen(false);
                })
              }
              testID="r16-change-save"
            />
          ) : (
            <Btn label="Save with a code" busy={form.sendCode.pending} disabled={!typed.details} onPress={() => void form.sendCode.run()} testID="r16-change-code" />
          )}
        </>
      )}
    </>
  );
}

const ORDER = ['terms', 'selfie', 'id_check', 'payout'] as const;
const NAMES = ['The partner rules', 'Your photo', 'ID check', 'Your UPI ID'];

/** R16: the partner's four checks in the server's order, and where the money goes. */
export default function R16Payout() {
  const me = useMe('referral_partner');
  const steps = usePartnerSteps(me.profileId);
  const ref = useReferral(me.profileId);
  const reward = useRewardPaise();
  const message = useMessageUs();
  const stage = steps.stage;
  const at = stage === 'done' ? 4 : stage === 'id_with_team' ? 2 : ORDER.indexOf(stage as (typeof ORDER)[number]);
  return (
    <Screen
      top={<Top title="Payout account" back="R15-Earnings" />}
      foot={
        stage === 'done' ? (
          <Foot>
            <Btn label="Done" onPress={() => back('R15-Earnings')} />
          </Foot>
        ) : null
      }
    >
      <Body gap={14}>
        <Tile n="bank" shape="big" />
        <Txt v="sub" center>
          {reward ? t('Your {amount} comes to your own UPI ID.', { amount: money(reward) }) : 'Your money comes to your own UPI ID.'}
        </Txt>
        <Loaded of={[me, steps]}>
          {at >= 0 ? (
            <Card gap={8}>
              {NAMES.map((name, i) => (
                <Row key={name} gap={10}>
                  <Tile n={i < at ? 'check' : i === at ? 'edit' : 'clock'} tone={i < at ? 'good' : i === at ? 'sky' : 'warn'} shape="round" size={32} />
                  <Txt v="b" style={{ flex: 1, opacity: i > at ? 0.6 : 1 }}>
                    {name}
                  </Txt>
                </Row>
              ))}
            </Card>
          ) : null}
          <View style={{ gap: 12 }}>
            {stage === 'code' ? <Code steps={steps} /> : null}
            {stage === 'terms' ? <Terms steps={steps} /> : null}
            {stage === 'selfie' ? <Selfie steps={steps} /> : null}
            {stage === 'id_check' ? <IdCheck steps={steps} /> : null}
            {stage === 'id_with_team' ? <Note tone="warn" icon="clock">Our team is checking your ID. Nothing more to do now.</Note> : null}
            {stage === 'under_18' ? <Note tone="bad">Laboura is for people of 18 years or older.</Note> : null}
            {stage === 'payout' ? <FirstPayout steps={steps} /> : null}
            {stage === 'done' ? <Change profileId={me.profileId} masked={ref.earnings.data?.payoutDetails?.masked ?? null} /> : null}
          </View>
          {stage === 'id_with_team' || stage === 'under_18' ? <Btn label="Message us" kind="ghost" onPress={() => message()} /> : null}
        </Loaded>
      </Body>
    </Screen>
  );
}
