import { useState } from 'react';
import { View } from 'react-native';
import type { CallbackTopic } from '@/api/types';
import { say } from '../../data/core';
import { CALL_WINDOWS, useCallBack, useSupport } from '../../data/useSupport';
import { useFlags } from '../../data/useFlags';
import { useSession } from '../../state/session';
import { t } from '../../i18n';
import { clock } from '../../i18n/format';
import { C } from '../../theme';
import { Body, Btn, Card, Chip, Chips, Field, Foot, Grid, Icon, Note, PickOne, Screen, Stack, Top, Txt, Wrong, type IconName } from '../../ui';
import { Loaded, useWho } from './parts';

const TOPICS: readonly { label: string; value: CallbackTopic }[] = [
  { label: 'Job', value: 'registration' },
  { label: 'Payment', value: 'payment' },
  { label: 'Interview', value: 'interview' },
  { label: 'Staff', value: 'business' },
  { label: 'Other', value: 'other' },
];
const WINDOW_NAMES = ['Morning', 'Afternoon', 'Evening'];

function Way({ icon, title, sub, deep, to, onPress, testID }: { icon: IconName; title: string; sub: string; deep?: boolean; to?: 'H04-Chat'; onPress?: () => void; testID: string }) {
  return (
    <Card kind={deep ? 'deep' : 'tint'} center gap={6} to={to} onPress={onPress} label={title} style={{ flexGrow: 1 }} testID={testID}>
      <Icon n={icon} size={30} color={deep ? C.white : C.royal} />
      <Txt v="h3" center style={{ color: deep ? C.white : C.navy }}>
        {title}
      </Txt>
      <Txt v="small" center raw={sub.includes('@') || sub.startsWith('+')} style={{ color: deep ? C.onBlue : C.soft }}>
        {sub}
      </Txt>
    </Card>
  );
}

/** "Ask us to call you back": only a signed-in person, and one request at a time. */
function CallMe({ profileId }: { profileId: string }) {
  const calls = useCallBack(profileId);
  const [topic, setTopic] = useState<CallbackTopic>('registration');
  const [at, setAt] = useState('1');
  const window = CALL_WINDOWS[Number(at)] ?? null;
  const open = calls.open;
  return (
    <Loaded of={[calls]} rows={2}>
      <Stack gap={4}>
        <Txt v="h2">Ask us to call you back</Txt>
      </Stack>
      {open || calls.ask.done ? (
        <Note tone="good" icon="check">
          {open?.preferredFrom && open.preferredTo ? t('We have your request. We will call you between {from} and {to}.', { from: clock(open.preferredFrom), to: clock(open.preferredTo) }) : 'We have your request. Our team will call you.'}
        </Note>
      ) : (
        <>
          <Field label="What is it about?">
            <Chips>
              {TOPICS.map((x) => (
                <Chip key={x.value} on={topic === x.value} onPress={() => setTopic(x.value)}>
                  {x.label}
                </Chip>
              ))}
            </Chips>
          </Field>
          <Field label="Good time to call">
            <PickOne options={WINDOW_NAMES.map((label, i) => ({ value: String(i), label }))} value={at} onChange={setAt} />
          </Field>
          {window ? <Txt v="small">{t('{from} to {to}', { from: clock(window.from), to: clock(window.to) })}</Txt> : null}
          {calls.ask.error ? <Wrong raw>{say(calls.ask.error)}</Wrong> : null}
          <Btn label="Send" busy={calls.ask.pending} onPress={() => void calls.ask.run(topic, window)} testID="h03-send" />
        </>
      )}
    </Loaded>
  );
}

/** H03: chat, email, phone and a call back. Before signing in: only Laboura's own email and phone from the server. */
export default function H03Contact() {
  const { status } = useSession();
  const { profileId } = useWho();
  const { flags, ready, error, retry } = useFlags();
  const support = useSupport();
  const inside = status === 'signed_in';
  const chat = inside && flags.chat;
  const ways = [
    chat ? <Way key="chat" icon="chat" title="Message us" sub="Chat in the app" deep to="H04-Chat" testID="h03-chat" /> : null,
    support.email ? <Way key="mail" icon="mail" title="Email" sub={support.email} onPress={() => void support.mail('Laboura')} testID="h03-email" /> : null,
    support.phone ? <Way key="phone" icon="phone" title="Call Laboura" sub={support.phone} onPress={() => void support.call()} testID="h03-call" /> : null,
  ].filter((x) => x !== null);
  return (
    <Screen top={<Top title="Contact Us" back={inside ? 'H01-Help' : null} />} foot={inside ? null : <Foot plain><Btn label="Log in" to="S04-Mobile" /></Foot>}>
      <Body gap={18}>
        <Loaded of={[{ loading: !ready && !error, error: ready ? null : error, retry }]}>
          {ways.length ? <Grid cols={Math.min(2, ways.length)}>{ways}</Grid> : null}
          {inside ? (
            <CallMe profileId={profileId} />
          ) : (
            <View style={{ gap: 12 }}>
              <Txt v="sub">Log in to ask us for a call or to chat with us.</Txt>
              {ways.length ? null : <Note tone="warn">We cannot show a phone number or email here yet.</Note>}
            </View>
          )}
        </Loaded>
      </Body>
    </Screen>
  );
}
