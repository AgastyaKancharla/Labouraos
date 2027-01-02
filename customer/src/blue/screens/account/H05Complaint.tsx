import { useState } from 'react';
import { View } from 'react-native';
import { say } from '../../data/core';
import { useSupport } from '../../data/useSupport';
import { useFlags } from '../../data/useFlags';
import { useTeamMessage } from '../../data/useTeamMessage';
import { replace, useParams } from '../../nav';
import { C } from '../../theme';
import { Body, Btn, Chip, Chips, Field, Foot, Input, Note, Screen, Tap, TickBox, Top, Txt, Wrong } from '../../ui';
import { useWho } from './parts';

const TOPICS = [
  { key: 'job', label: 'Job' },
  { key: 'payment', label: 'Payment' },
  { key: 'interview', label: 'Interview' },
  { key: 'business', label: 'A business' },
  { key: 'person', label: 'A person' },
  { key: 'app', label: 'The app' },
  { key: 'data', label: 'My data' },
] as const;

/** H05: a complaint goes to our team as a chat message. `?about=payment`, `?money=1` come in already picked. */
export default function H05Complaint() {
  const { profileId } = useWho();
  const params = useParams();
  const team = useTeamMessage(profileId);
  const { ready } = useFlags();
  const support = useSupport();
  const [money, setMoney] = useState(params.money === '1');
  const [topic, setTopic] = useState<string | null>(TOPICS.find((x) => x.key === params.about)?.key ?? null);
  const [words, setWords] = useState('');
  const off = ready && !team.available;
  const can = (money || topic !== null) && (money || words.trim().length > 2);
  const send = async () => {
    const about = TOPICS.find((x) => x.key === topic)?.label ?? 'Other';
    const done = await team.send.run(`Complaint: ${about}${money ? ' - URGENT: someone asked me for money' : ''}`, words);
    if (done.ok) replace('H04-Chat');
  };
  return (
    <Screen
      top={<Top title="Raise a Complaint" back="H01-Help" />}
      foot={
        <Foot>
          {off ? <Btn label="Contact Us" to="H03-Contact" /> : <Btn label="Send" busy={team.send.pending} disabled={!can} onPress={() => void send()} testID="h05-send" />}
        </Foot>
      }
    >
      <Body gap={18}>
        <Txt v="sub">Tell us what happened. We are here to help.</Txt>
        <Tap role="checkbox" on={money} onPress={() => setMoney(!money)} testID="h05-money" style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 18, borderWidth: 1.5, borderColor: '#F2B8BB', backgroundColor: C.badBg }}>
          <TickBox on={money} size={26} />
          <View style={{ flex: 1 }}>
            <Txt v="b">Someone asked me for money</Txt>
            <Txt v="small">Do not pay. Tell us now.</Txt>
          </View>
        </Tap>
        {money && support.phone ? <Btn label="Call Laboura" icon="phone" kind="ghost" onPress={() => void support.call()} /> : null}
        <Field label="What is it about?">
          <Chips>
            {TOPICS.map((x) => (
              <Chip key={x.key} on={topic === x.key} onPress={() => setTopic(x.key)}>
                {x.label}
              </Chip>
            ))}
          </Chips>
        </Field>
        <Field label="What happened?">
          <Input label="What happened?" placeholder="Write in any language" value={words} onChange={setWords} lines={5} max={900} testID="h05-words" />
        </Field>
        {off ? <Note tone="warn">Messages are not open in the app now. Use Contact Us.</Note> : <Note icon="chat">It goes to our team. The answer comes in the chat.</Note>}
        {team.send.error ? <Wrong raw>{say(team.send.error)}</Wrong> : null}
      </Body>
    </Screen>
  );
}
