import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Avatar, Between, Btn, C, Card, Chip, Col, Header, Icon, Input, Note, Panel, Pill, Row, Screen, Sheet, Stat, Step, Tabs, Tile, Txt, ic, tileFg, type Tone } from '../ui';
import { isV2Connected } from '../connected';
import LiveB6Staff from '../live/LiveB6Staff';

/** Design "B6Staff": the people a business hired through Laboura, the replacement claim and the "They left" sheet. */

interface Staff {
  name: string;
  role: string;
  dates: string;
  status: string;
  tone: Tone;
  /** The colour of the ring round the photo (how much of the 60 days has passed). */
  rc: string;
  c1: string;
  c2: string;
  ok: boolean;
  claim: boolean;
  chips: readonly { k: string; v: string }[];
}

const STAFF: readonly Staff[] = [
  { name: 'Ravi Kumar', role: 'Cook · ₹16,000', dates: 'Joined 12 Dec · cover till 10 Feb', status: 'Covered', tone: 'green', rc: C.green, c1: '#9DBDE8', c2: '#5E87C4', ok: true, claim: false, chips: [{ k: 'days', v: '9 / 60' }, { k: 'replacements', v: '2 left' }, { k: 'option', v: '15%' }] },
  { name: 'Imran K.', role: 'Waiter · ₹13,000', dates: 'Joined 1 Dec · left 16 Dec', status: 'Claim open', tone: 'amber', rc: C.orange, c1: '#E8C29D', c2: '#C4875E', ok: false, claim: true, chips: [{ k: 'days', v: '15 / 60' }, { k: 'replacements', v: '1 left' }, { k: 'option', v: '15%' }] },
];

const STEPS: readonly { h: string; s: string; c: string }[] = [
  { h: 'You told us Imran left', s: '16 Dec, 6:10 pm', c: C.green },
  { h: 'Laboura checked with both of you', s: '17 Dec · confirmed', c: C.green },
  { h: 'New people ready, free', s: '3 waiters you can see now', c: C.orange },
  { h: 'Replacement joins', s: 'Waiting', c: C.inputLine },
];

const WHY: readonly string[] = ['They quit', 'I let them go', 'Stopped coming', 'Not working well', 'Other'];

function SampleB6Staff() {
  const [left, setLeft] = useState(false);
  const [why, setWhy] = useState('They quit');
  const [lastDay, setLastDay] = useState('Sat 19 Dec');
  const close = () => setLeft(false);

  return (
    <Screen
      testID="b6-staff"
      header={<Header title="Your staff" sub="People you hired through Laboura" />}
      tabs={<Tabs kind="biz" active="" />}
      sheet={
        <Sheet visible={left} title="Ravi left?" onClose={close} actions={<Btn label="Ask for a replacement" onPress={close} testID="b6-ask" />}>
          <Txt v="note">Day 9 of 60 · you have 2 free replacements.</Txt>
          <Txt v="lbl">What happened</Txt>
          <Row wrap gap={8}>
            {WHY.map((n) => (
              <Chip key={n} label={n} on={why === n} onPress={() => setWhy(n)} />
            ))}
          </Row>
          <Input label="Last working day" value={lastDay} onChangeText={setLastDay} />
          <Note tone="info">Our team calls you and Ravi to check, usually the same day. Then you see new matching people free.</Note>
        </Sheet>
      }
    >
      <Row gap={10}>
        <Stat value="2" label="hired" />
        <Stat value="1" label="covered" />
        <Stat value="1" label="claim open" />
      </Row>

      {STAFF.map((m) => (
        <Card key={m.name} gap={14}>
          <Row gap={14}>
            <View style={[st.ring, { borderColor: m.rc }]}>
              <Avatar w={60} h={60} radius={30} bg={m.c1} fg="rgba(255,255,255,0.8)" />
            </View>
            <Col gap={4} grow>
              <Between>
                <Txt v="h2" style={{ flexShrink: 1 }}>{m.name}</Txt>
                <Pill tone={m.tone}>{m.status}</Pill>
              </Between>
              <Txt v="small" muted>{m.role}</Txt>
              <Txt v="tiny" muted>{m.dates}</Txt>
            </Col>
          </Row>
          <Row gap={8}>
            {m.chips.map((c) => (
              <Panel key={c.k} style={st.chip}>
                <Txt v="small" w={700} center>{c.v}</Txt>
                <Txt v="tiny" muted center>{c.k}</Txt>
              </Panel>
            ))}
          </Row>
          {m.claim ? (
            <>
              <Panel style={{ gap: 10 }}>
                <Txt v="small" w={700}>Replacement 1 of 2</Txt>
                <View>
                  {STEPS.map((t, i) => (
                    <Step key={t.h} color={t.c} title={t.h} sub={t.s} last={i === STEPS.length - 1} />
                  ))}
                </View>
              </Panel>
              <Btn label="See replacement people · free" to="B3People" testID="b6-replacement" />
            </>
          ) : null}
          {m.ok ? (
            <Row gap={8}>
              <Btn label="Call Laboura" size="sm" variant="green" flex d={ic.phone} to="X2Help" testID="b6-call" />
              <Btn label="They left" size="sm" variant="lineDanger" flex onPress={() => setLeft(true)} testID="b6-left" />
            </Row>
          ) : null}
        </Card>
      ))}

      <Card variant="soft" row style={{ alignItems: 'flex-start' }}>
        <Tile tone="blue">
          <Icon d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z" size={22} color={tileFg('blue')} sw={2} />
        </Tile>
        <Col gap={4} grow>
          <Txt v="small" w={700}>How the 60-day cover works</Txt>
          <Txt v="tiny" muted>On the 15% option, if someone leaves or is let go within 60 days of joining, you get a replacement free, up to 2 times. The ₹499 option has no replacement.</Txt>
        </Col>
      </Card>
    </Screen>
  );
}

const st = StyleSheet.create({
  ring: { width: 74, height: 74, borderRadius: 37, borderWidth: 5, alignItems: 'center', justifyContent: 'center', backgroundColor: C.white },
  chip: { flex: 1, alignItems: 'center', gap: 2, paddingVertical: 8, paddingHorizontal: 4 },
});

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function B6Staff() {
  return isV2Connected() ? <LiveB6Staff /> : <SampleB6Staff />;
}
