import { StyleSheet, View } from 'react-native';
import { useParams } from '../nav';
import { B, Between, Btn, C, Card, Col, Header, Li, List, NOTE_FG, Note, Pill, Row, Screen, Sec, Txt, soon } from '../ui';
import { isV2Connected } from '../connected';
import LiveQ6Vacancy from '../live/LiveQ6Vacancy';

/** Design "Q6Vacancy": edit a vacancy, the "ends in 3 days" notice, and the people who can log in. */

const ROWS: readonly { k: string; v: string }[] = [
  { k: 'Timings', v: '9am – 9pm' },
  { k: 'Food / stay', v: 'Food given' },
  { k: 'Language', v: 'Kannada or Hindi' },
  { k: 'Branch', v: 'JP Nagar · add another branch' },
];

function SampleQ6Vacancy() {
  const p = useParams();
  const expiring = p.expiring === '1' || p.expiring === 'true';

  return (
    <Screen testID="q6-vacancy" header={<Header back backTo="B7Account" title="Cook · 1 person" sub="Edit vacancy" />}>
      {expiring ? (
        <Note tone="warn">
          <Col gap={8}>
            <Txt v="note" color={NOTE_FG.warn}>
              <B>This vacancy ends in 3 days</B> (posted 30 days ago). Still need someone?
            </Txt>
            <Btn label="Keep it open 30 more days · free" size="sm" variant="line" block onPress={soon} testID="q6-keep" />
          </Col>
        </Note>
      ) : null}

      <Card gap={10}>
        <Between>
          <Txt v="small" muted w={600}>Salary</Txt>
          <Pill tone="amber">Can only go up</Pill>
        </Between>
        <Row gap={10}>
          <View style={[st.inp, { backgroundColor: C.soft }]}>
            <Txt v="small" w={500} size={16}>₹15,000</Txt>
          </View>
          <Txt muted>to</Txt>
          <View style={st.inp}>
            <Txt v="small" w={700} size={16}>₹22,000</Txt>
          </View>
        </Row>
        <Note tone="info">
          <Txt v="note" color={NOTE_FG.info}>
            You already contacted people at ₹20,000. Raising the top by ₹2,000 adds a fee of <B>₹354</B> (15% + GST).
          </Txt>
        </Note>
      </Card>

      <List>
        {ROWS.map((r, i) => (
          <Li key={r.k} last={i === ROWS.length - 1} right={<Txt v="link">Change</Txt>} onPress={soon}>
            <Txt v="tiny" muted>{r.k}</Txt>
            <Txt v="small" w={700}>{r.v}</Txt>
          </Li>
        ))}
      </List>

      <Btn label="Save changes" onPress={soon} testID="q6-save" />
      <Row gap={8}>
        <Btn label="Pause" size="sm" variant="line" flex onPress={soon} />
        <Btn label="Close vacancy" size="sm" variant="lineDanger" flex onPress={soon} />
      </Row>

      <Sec title="People who can log in" />
      <List>
        <Li title="Suresh (Owner)" sub="Everything, including payments" />
        <Li title="Add a manager" sub="Their WhatsApp number · can see people, say Interested and set interview times. Cannot pay or see invoices." right={<Txt v="link">+ Add</Txt>} last onPress={soon} testID="q6-add-manager" />
      </List>
    </Screen>
  );
}

const st = StyleSheet.create({
  inp: { flex: 1, height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: C.inputLine, backgroundColor: C.white, paddingHorizontal: 14, justifyContent: 'center' },
});

/** The connected build draws the screen that works with Laboura's server; every other build draws the sample. */
export default function Q6Vacancy() {
  return isV2Connected() ? <LiveQ6Vacancy /> : <SampleQ6Vacancy />;
}
