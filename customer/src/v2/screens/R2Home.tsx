import { StyleSheet, View } from 'react-native';
import { useNav } from '../nav';
import { useV2 } from '../store';
import { Between, Btn, C, Card, Col, Grid, Header, Hero, IdCard, Li, List, Note, Pill, Row, Screen, Stat, Tabs, Tile, Txt, type Tone } from '../ui';
import { isV2Connected } from '../connected';
import LiveR2Home from '../live/LiveR2Home';

const FUNNEL: readonly { v: string; k: string }[] = [
  { v: '5', k: 'referred' },
  { v: '1', k: 'still looking' },
  { v: '4', k: 'joined a job' },
];

const PEOPLE: readonly { n: string; s: string; tone: Tone; st: string }[] = [
  { n: 'Kiran', s: 'Joined a job today · linked to you till 2 Jun 2027', tone: 'amber', st: '₹150 coming' },
  { n: 'Suresh', s: 'Joined 12 Dec · linked till 20 May 2027', tone: 'green', st: '₹150 paid' },
  { n: 'Manju', s: 'Joined 8 Dec · linked till 14 May 2027', tone: 'green', st: '₹150 paid' },
  { n: 'Ramesh K.', s: 'Joined 1 Dec · linked till 3 May 2027', tone: 'green', st: '₹150 paid' },
  { n: 'Anil', s: 'Registered · looking for work · linked till 18 Jun 2027', tone: 'grey', st: 'No job yet' },
];

/** Partner Home: the Partner ID on top, what to do first, the money and the people referred. */
function SampleR2Home() {
  const nav = useNav();
  const { s } = useV2();

  return (
    <Screen
      testID="r2-home"
      header={
        <Header kicker="Good morning, Ramesh · tap your card to change details">
          <IdCard
            kind="PARTNER ID"
            verified={s.refReady}
            name="Ramesh Reddy"
            line1="Auto or cab driver"
            line2="JP Nagar 8th Phase, Bengaluru"
            chips={['RF-00482', '₹150 per joining']}
            foot={['5 referred', s.refReady ? 'Can be paid' : '₹150 waiting', 'Edit ›']}
            onPress={() => nav.open('R6Me')}
          />
        </Header>
      }
      tabs={<Tabs kind="ref" active="home" />}
    >
      {s.refReady ? (
        <Note tone="ok">You can be paid. ₹150 for Kiran reaches your UPI after approval.</Note>
      ) : (
        <Card variant="lift" gap={10} style={{ borderWidth: 2, borderColor: C.green }}>
          <Row gap={8}>
            <Pill tone="orange">Do this first</Pill>
            <Txt v="tiny" muted>Today</Txt>
          </Row>
          <Txt v="title">Kiran joined a job. ₹150 is waiting for you.</Txt>
          <Txt v="small" muted>Laboura confirmed it today. To receive it, finish your ID, selfie and UPI. It takes 3 minutes.</Txt>
          <Btn label="Get ready to be paid" to="R5Ready" testID="r2-ready" />
        </Card>
      )}

      <Hero gap={12}>
        <Grid cols={2} gap={8}>
          <View style={[styles.box, { backgroundColor: 'rgba(255,255,255,0.14)' }]}>
            <Txt v="hs">Earned so far</Txt>
            <Txt v="big" size={28} color={C.white}>₹450</Txt>
          </View>
          <View style={[styles.box, { backgroundColor: C.gold }]}>
            <Txt v="cap" w={700} size={13} color={C.navy}>Waiting for you</Txt>
            <Txt v="big" size={28} color={C.navy}>₹150</Txt>
          </View>
        </Grid>
        <Btn label="Refer someone now" variant="white" to="R3Refer" testID="r2-refer" />
      </Hero>

      <Between style={{ marginTop: 8, minHeight: 28 }}>
        <Txt v="h2">Your people</Txt>
        <Txt v="tiny" muted>5 referred</Txt>
      </Between>
      <Row gap={8} align="stretch">
        {FUNNEL.map((f) => (
          <Stat key={f.k} value={f.v} label={f.k} />
        ))}
      </Row>
      <List>
        {PEOPLE.map((person, i) => (
          <Li key={person.n} title={person.n} sub={person.s} right={<Pill tone={person.tone}>{person.st}</Pill>} last={i === PEOPLE.length - 1} />
        ))}
      </List>
      <Txt v="note">
        {"You earn ₹150 for each new paid job a person you referred joins within 6 months of registering. Free replacements and free next jobs don't count. You see only first names, never their number or details."}
      </Txt>
      <Card row style={{ alignItems: 'flex-start', backgroundColor: C.red100, borderColor: C.redLine }}>
        <Tile tone="red" style={{ backgroundColor: C.white }}>!</Tile>
        <Col grow gap={4}>
          <Txt v="small" w={700}>Never take money from anyone</Txt>
          <Txt v="tiny" muted>{"Laboura's fee is paid only inside the app. If someone asks you to collect money, report it in Help."}</Txt>
        </Col>
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  box: { borderRadius: 16, paddingVertical: 10, paddingHorizontal: 12 },
});

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function R2Home() {
  return isV2Connected() ? <LiveR2Home /> : <SampleR2Home />;
}
