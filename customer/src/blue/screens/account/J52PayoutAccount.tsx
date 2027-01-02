import { useState } from 'react';
import { View } from 'react-native';
import { useNow } from '@/lib/useNow';
import { say } from '../../data/core';
import { useMe } from '../../data/useMe';
import { bankOf, upiOf, usePayments, usePayoutForm } from '../../data/usePayments';
import { useTeamMessage } from '../../data/useTeamMessage';
import { back } from '../../nav';
import { t } from '../../i18n';
import { day, time } from '../../i18n/format';
import { C } from '../../theme';
import { Btn, Card, Field, Foot, Hero, Icon, Input, Lift, Note, Otp, Row, Screen, Seg, TextBtn, Txt, Wrong, toast } from '../../ui';
import { Loaded, useMessageUs } from './parts';

/** J52: where the money is sent: a UPI ID or a bank account in the person's own name, proven by a WhatsApp code. */
export default function J52PayoutAccount() {
  const me = useMe('job_seeker');
  const payments = usePayments(me.profileId);
  const form = usePayoutForm(me.profileId);
  const team = useTeamMessage(me.profileId);
  const message = useMessageUs();
  const [kind, setKind] = useState<'upi' | 'bank'>('upi');
  const [upi, setUpi] = useState('');
  const [account, setAccount] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [code, setCode] = useState('');
  const details = kind === 'upi' ? upiOf(upi) : bankOf(account, ifsc);
  const saved = payments.data?.payoutDetails ?? null;
  const now = useNow(60_000);
  const problem = form.sendCode.error ?? form.save.error;
  const save = async () => {
    if (!details) return;
    const done = await form.save.run(code, details);
    if (!done.ok) {
      setCode('');
      return;
    }
    toast('Saved');
    back('J50-Payments');
  };
  return (
    <Screen
      foot={
        <Foot>
          {form.asked ? (
            <Btn label="Save" busy={form.save.pending} disabled={!details || code.length !== 6} onPress={() => void save()} testID="j52-save" />
          ) : (
            <Btn label="Save with a code" busy={form.sendCode.pending} disabled={!details} onPress={() => void form.sendCode.run()} testID="j52-code" />
          )}
        </Foot>
      }
    >
      <Hero title="Money back account" back="J50-Payments" />
      <Lift>
        <Loaded of={[me, payments]}>
          <View style={{ borderRadius: 24, padding: 20, gap: 22, minHeight: 150, justifyContent: 'space-between', backgroundImage: 'linear-gradient(135deg, #0B4FD8, #2F74F5)' }}>
            <Row between>
              <Txt style={{ fontWeight: '700', color: C.white }}>{saved ? 'Saved now' : kind === 'upi' ? 'UPI ID' : 'Bank account'}</Txt>
              <Icon n="bank" size={28} color={C.white} />
            </Row>
            <View>
              <Txt raw lines={1} style={{ fontSize: 21, fontWeight: '800', color: C.white }}>
                {saved?.masked ?? (kind === 'upi' ? upi || 'name@bank' : account || '••••')}
              </Txt>
              <Txt raw style={{ color: C.onBlue }}>
                {saved?.activeFrom && Date.parse(saved.activeFrom) > now ? t('Used from {day}', { day: `${day(saved.activeFrom)}, ${time(saved.activeFrom)}` }) : (me.profile?.displayName ?? '')}
              </Txt>
            </View>
          </View>
          <Seg pale value={kind} onChange={setKind} options={[{ value: 'upi', label: 'UPI ID' }, { value: 'bank', label: 'Bank account', icon: 'bank' }]} />
          {kind === 'upi' ? (
            <Field label="Your UPI ID">
              <Input label="Your UPI ID" value={upi} onChange={setUpi} placeholder="name@bank" caps="none" max={100} testID="j52-upi" />
            </Field>
          ) : (
            <>
              <Field label="Account number">
                <Input label="Account number" value={account} onChange={setAccount} keyboard="number-pad" max={18} placeholder="Number on your passbook" testID="j52-account" />
              </Field>
              <Field label="IFSC code">
                <Input label="IFSC code" value={ifsc} onChange={setIfsc} caps="characters" max={11} placeholder="11 letters and numbers" testID="j52-ifsc" />
              </Field>
            </>
          )}
          {form.asked ? (
            <Field label="Type the code we sent you on WhatsApp">
              <Otp value={code} onChange={setCode} testID="j52-otp" />
              <TextBtn label="Send a new code" disabled={form.sendCode.pending} onPress={() => void form.sendCode.run()} />
            </Field>
          ) : null}
          {problem ? <Wrong raw>{say(problem)}</Wrong> : null}
          {problem?.help && team.available ? <TextBtn label="Message us" onPress={() => message('payment')} /> : null}
          <Card kind="tint" gap={12}>
            <Row style={{ alignItems: 'flex-start' }}>
              <Icon n="user" size={20} color={C.royal} />
              <Txt style={{ flex: 1, fontSize: 14.5 }}>Use your own account, so the money reaches only you.</Txt>
            </Row>
            <Row style={{ alignItems: 'flex-start' }}>
              <Icon n="clock" size={20} color={C.royal} />
              <Txt style={{ flex: 1, fontSize: 14.5 }}>A new account works after 48 hours.</Txt>
            </Row>
          </Card>
          <Note icon="shield">Never pay anyone outside this app.</Note>
        </Loaded>
      </Lift>
    </Screen>
  );
}
