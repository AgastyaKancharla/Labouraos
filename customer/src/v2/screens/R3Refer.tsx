import { useState } from 'react';
import { View } from 'react-native';
import { Btn, C, Card, Header, Icon, Input, Li, List, Note, Screen, Sec, Seg, Tabs, Tile, Txt, soon, tileFg } from '../ui';
import { isV2Connected } from '../connected';
import LiveR3Refer from '../live/LiveR3Refer';

const KINDS = ['A job', 'Staff (business)'] as const;

/** A drawing that stands for the QR (the sample build has no QR library). */
const QR = 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM18 18h3v3h-3zM14 20h2M20 14v2';
const POSTER = 'M4 4h16v12H4zM8 20h8M12 16v4';
const BANNER = 'M3 7h18v10H3zM7 17v4M17 17v4';

/** Partner: refer someone with the code, the QR, or by adding their number. */
function SampleR3Refer() {
  const [name, setName] = useState('Naveen');
  const [phone, setPhone] = useState('98450 12345');
  const [k, setK] = useState<string>(KINDS[0]);
  const [sent, setSent] = useState(false);

  const isBiz = k !== 'A job';
  const who = name.trim() || 'Naveen';

  return (
    <Screen testID="r3-refer" header={<Header back backTo="R2Home" title="Refer someone" sub="₹150 when they join a job" />} tabs={<Tabs kind="ref" active="" />}>
      <Card gap={10} style={{ alignItems: 'center', backgroundColor: C.green, borderWidth: 0 }}>
        <Txt v="small" color={C.white} style={{ opacity: 0.9 }}>Your code</Txt>
        <Txt v="title" size={30} color={C.white} style={{ letterSpacing: 2.4 }}>RF-00482</Txt>
        <View
          accessible
          accessibilityRole="image"
          accessibilityLabel="Your QR"
          style={{ width: 160, height: 160, borderRadius: 14, backgroundColor: C.white, borderWidth: 1.5, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}
        >
          <Icon d={QR} size={112} color={C.navy} sw={1.5} />
        </View>
        <Txt v="tiny" color={C.white} center style={{ opacity: 0.9 }}>Let them scan this with their phone camera</Txt>
      </Card>
      <Btn label="Share on WhatsApp" variant="green" onPress={soon} testID="r3-share" />

      <Sec title="Or add their number" />
      <Card gap={10}>
        <Input label="Their name" value={name} onChangeText={setName} testID="r3-name" />
        <Input label="Their WhatsApp number" prefix="+91" value={phone} onChangeText={setPhone} keyboardType="number-pad" testID="r3-phone" />
        <Txt v="lbl">They are looking for</Txt>
        <Seg
          options={KINDS}
          value={k}
          onChange={(next) => {
            setK(next);
            setSent(false);
          }}
        />
        {isBiz ? <Note tone="warn">{"Referring a business is welcome, but it earns nothing for now. We'll tell you if that changes."}</Note> : null}
        <Btn label={sent ? 'Sent ✓' : 'Send invite on WhatsApp'} variant="line" onPress={() => setSent(true)} testID="r3-send" />
        {sent ? <Note tone="ok">{`Invite sent to ${who} on WhatsApp with your code. They are now linked to you.`}</Note> : null}
      </Card>

      <Sec title="Banner or poster" />
      <List>
        <Li
          left={
            <Tile tone="blue" size={38}>
              <Icon d={POSTER} size={18} color={tileFg('blue')} sw={2} />
            </Tile>
          }
          title="Download a poster with your QR"
          sub="For your shop wall or notice board"
          chevron
          onPress={soon}
          testID="r3-poster"
        />
        <Li
          left={
            <Tile tone="blue" size={38}>
              <Icon d={BANNER} size={18} color={tileFg('blue')} sw={2} />
            </Tile>
          }
          title="Ask for a banner"
          sub="Our field team puts it up with your code"
          chevron
          to="X2Help"
          last
          testID="r3-banner"
        />
      </List>
      <Txt v="note">{"The person must register with your code or your link. Laboura's records decide who referred whom."}</Txt>
    </Screen>
  );
}

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function R3Refer() {
  return isV2Connected() ? <LiveR3Refer /> : <SampleR3Refer />;
}
