import { useNav } from '../nav';
import { useV2 } from '../store';
import { Avatar, Between, Btn, C, Card, Header, Li, List, Pill, Row, Screen, Sec, Tabs, Tile, Txt, soon } from '../ui';
import { isV2Connected } from '../connected';
import LiveR6Me from '../live/LiveR6Me';

const DETAILS: readonly { k: string; v: string }[] = [
  { k: 'Name', v: 'Ramesh Reddy' },
  { k: 'Date of birth', v: '4 Aug 1988' },
  { k: 'You are a', v: 'Auto or cab driver' },
  { k: 'Area', v: 'JP Nagar 8th Phase' },
];

const CHECKS: readonly { i: string; n: string; s: string }[] = [
  { i: '1', n: 'ID check', s: 'Not done' },
  { i: '2', n: 'Live selfie', s: 'Not done' },
  { i: '3', n: 'UPI ID', s: 'Not added' },
];

/** Partner: the Me tab. */
function SampleR6Me() {
  const nav = useNav();
  const { s, reset } = useV2();
  // Logging out forgets the sample state, then shows the first screen.
  const logOut = () => {
    reset();
    nav.go('S1Welcome');
  };

  return (
    <Screen testID="r6-me" header={<Header title="Me" />} tabs={<Tabs kind="ref" active="me" />}>
      <Card variant="lift" gap={6} style={{ alignItems: 'center' }}>
        <Avatar w={80} h={80} radius={40} ring={C.white} />
        <Txt v="big" center>Ramesh Reddy</Txt>
        <Txt v="small" muted center>Referral partner · code RF-00482</Txt>
        <Row style={{ justifyContent: 'center' }}>
          <Pill tone={s.refReady ? 'green' : 'amber'}>{s.refReady ? 'You can be paid' : 'Finish your checks to be paid'}</Pill>
        </Row>
      </Card>

      <Between style={{ marginTop: 8, minHeight: 28 }}>
        <Txt v="h2">My details</Txt>
        <Txt v="tiny" muted>Change any time</Txt>
      </Between>
      <List>
        {DETAILS.map((d, i) => (
          <Li key={d.k} right={<Txt v="link">Change</Txt>} last={i === DETAILS.length - 1} onPress={soon}>
            <Txt v="tiny" muted>{d.k}</Txt>
            <Txt v="small" w={700}>{d.v}</Txt>
          </Li>
        ))}
      </List>

      <Sec title="Get paid" />
      <List>
        {CHECKS.map((c, i) => (
          <Li key={c.i} left={<Tile small tone="orange">{c.i}</Tile>} title={c.n} sub={s.refReady ? undefined : c.s} right={<Pill tone={s.refReady ? 'green' : 'grey'}>{s.refReady ? 'Done' : 'To do'}</Pill>} to="R5Ready" last={i === CHECKS.length - 1} testID={`r6-check-${c.i}`} />
        ))}
      </List>

      <Sec title="More" />
      <List>
        <Li title="Refer someone" sub="Share your code or QR" chevron to="R3Refer" testID="r6-refer" />
        <Li title="Help and talk to Laboura" sub="Mon–Sat 9 am – 7 pm" chevron to="X2Help" testID="r6-help" />
        <Li title="App language" sub="English" chevron onPress={soon} testID="r6-language" />
        <Li title="Privacy, terms and my data" chevron to="X4Privacy" last testID="r6-privacy" />
      </List>

      <Txt v="link" center color={C.redText} onPress={() => nav.go('X3Delete', { who: 'Referral partner' })} testID="r6-delete">
        Delete my account
      </Txt>
      <Btn label="Log out" variant="line" onPress={logOut} testID="r6-logout" />
    </Screen>
  );
}

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function R6Me() {
  return isV2Connected() ? <LiveR6Me /> : <SampleR6Me />;
}
