import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { C, Card, Col, Grid, Header, Icon, Li, List, Note, Screen, Sec, Step, Tabs, Tile, Txt, ic, soon, tileFg, type Tone } from '../ui';
import { isV2Connected } from '../connected';
import LiveR4Payouts from '../live/LiveR4Payouts';

const ROWS: readonly { n: string; s: string; st: string; tone: Tone; paid: boolean }[] = [
  { n: 'Kiran joined', s: 'Joined 20 Dec · waiting for approval', st: 'Coming', tone: 'blue', paid: false },
  { n: 'Suresh joined', s: 'Paid 13 Dec · ref 434512', st: 'Paid', tone: 'green', paid: true },
  { n: 'Manju joined', s: 'Paid 9 Dec · ref 431190', st: 'Paid', tone: 'green', paid: true },
  { n: 'Ramesh K. joined', s: 'Paid 2 Dec · ref 428007', st: 'Paid', tone: 'green', paid: true },
];

/** Partner: the money Laboura sent, what is coming, and where it is paid. */
function SampleR4Payouts() {
  const [change, setChange] = useState(false);

  return (
    <Screen testID="r4-payouts" header={<Header back backTo="R2Home" title="Payouts" sub="Money Laboura sent you" />} tabs={<Tabs kind="ref" active="payouts" />}>
      <Grid cols={2} gap={8}>
        <View style={[styles.box, { backgroundColor: C.green100 }]}>
          <Txt v="tiny" w={700} color={C.greenText}>PAID THIS YEAR</Txt>
          <Txt v="big" size={28} color={C.greenText}>₹450</Txt>
        </View>
        <View style={[styles.box, { backgroundColor: C.orange100 }]}>
          <Txt v="tiny" w={700} color={C.orangeText}>COMING TO YOU</Txt>
          <Txt v="big" size={28} color={C.orangeText}>₹150</Txt>
        </View>
      </Grid>

      <Card gap={0} style={{ borderLeftWidth: 6, borderLeftColor: C.orange }}>
        <Txt v="title" size={18} style={{ marginBottom: 10 }}>{"Kiran's ₹150"}</Txt>
        <Step color={C.green} title="Kiran joined the job" sub={'20 Dec · the business marked Hired and Kiran tapped "I joined"'} />
        <Step color={C.green} title="Laboura confirmed the joining" sub="20 Dec · our team called Kiran and the business" />
        <Step color={C.orange} title="Waiting for approval" sub="Laboura finance checks and approves" />
        <Step color={C.inputLine} title="Paid to ram•••@ybl" sub="You get a WhatsApp with the payment reference" last />
      </Card>

      <Sec title="Statement" />
      <List>
        {ROWS.map((r, i) => (
          <Li
            key={r.n}
            left={<Tile tone={r.tone} size={38}>{r.paid ? <Icon d={ic.check} size={18} color={tileFg(r.tone)} sw={3} /> : '…'}</Tile>}
            title={r.n}
            sub={r.s}
            right={
              <Col style={{ alignItems: 'flex-end' }}>
                <Txt v="small" w={700}>₹150</Txt>
                <Txt v="tiny" muted>{r.st}</Txt>
              </Col>
            }
            last={i === ROWS.length - 1}
          />
        ))}
      </List>

      <Sec title="Where we pay you" />
      <List>
        <Li title="UPI · ram•••@ybl" sub="Name checked: RAMESH REDDY" right={<Txt v="link" onPress={() => setChange(!change)} testID="r4-change">Change</Txt>} last />
      </List>
      {change ? (
        <Note tone="warn">
          {"To change it we send a code to your WhatsApp. After changing, the next payout waits 48 hours, and Laboura's finance team is told. This protects your money."}
        </Note>
      ) : null}

      <Card variant="soft" gap={6}>
        <Txt v="small" w={700}>Tax</Txt>
        <Txt v="tiny" muted>If your total for the year crosses the income-tax limit, Laboura deducts TDS and asks for your PAN. You get the certificate from us.</Txt>
        <Txt v="link" onPress={soon} testID="r4-pan">Add PAN now (optional)</Txt>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14 },
});

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function R4Payouts() {
  return isV2Connected() ? <LiveR4Payouts /> : <SampleR4Payouts />;
}
