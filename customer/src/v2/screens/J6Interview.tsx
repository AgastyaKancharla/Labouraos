import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { isV2Connected } from '../connected';
import LiveJ6Interview from '../live/LiveJ6Interview';
import { useNav, useParams } from '../nav';
import { B, Btn, C, Card, Chip, Col, Glass, Grid, Header, Hero, Icon, Input, Pill, Row, Screen, Sheet, Txt, ic, soon } from '../ui';

const BRING = ['Aadhaar card', 'Phone, fully charged', 'Clean clothes for the kitchen', 'Your last job’s owner’s number (optional)'] as const;
const TIMES = ['Mon 21 · 3:00 pm', 'Tue 22 · 11:00 am', 'Tue 22 · 3:00 pm', 'Wed 23 · 11:00 am'] as const;

/** The map pin of the design: a filled drop with a round hole. */
const PIN = 'M12 22s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.800-7 12-7 12zM12 7.400a2.600 2.600 0 1 0 0 5.200 2.600 2.600 0 0 0 0-5.200z';

/** Design artboard J6Interview: the interview day (before, checked in, result). */
function SampleJ6Interview() {
  const nav = useNav();
  const p = useParams();
  const [stage, setStage] = useState<string>(p.stage ?? 'Before');
  const [sheet, setSheet] = useState(false);
  const [time, setTime] = useState(0);
  const [bring, setBring] = useState<boolean[]>([true, true, false, false]);
  const [joined, setJoined] = useState(false);
  const [why, setWhy] = useState('Family function in the morning');

  const before = stage === 'Before';
  const arrived = stage === 'Arrived';
  const after = stage === 'Result';

  const toggleBring = (i: number) => setBring((old) => old.map((on, at) => (at === i ? !on : on)));
  const closeChange = () => setSheet(false);

  return (
    <Screen
      testID="j6-interview"
      header={<Header back backTo="J7MyJobs" kicker="Interview · cooking trial" title="Cook · [Shop name]" />}
      footer={before ? <Btn label={"I've reached the shop"} size="lg" onPress={() => setStage('Arrived')} testID="j6-checkin" /> : undefined}
      sheet={
        <Sheet
          visible={sheet}
          title="Ask for another time"
          onClose={closeChange}
          actions={
            <>
              <Btn label="Send request" onPress={closeChange} testID="j6-send-request" />
              <Btn label="Keep 11:00 am" variant="ghost" onPress={closeChange} />
            </>
          }
        >
          <Txt v="note">Laboura tells the shop and confirms. Your current time stays until they reply.</Txt>
          <Grid cols={2} gap={8}>
            {TIMES.map((n, i) => (
              <Chip key={n} label={n} on={time === i} onPress={() => setTime(i)} block center />
            ))}
          </Grid>
          <Input label="Reason" value={why} onChangeText={setWhy} />
        </Sheet>
      }
    >
      {before ? (
        <Hero gap={14} style={styles.heroRow}>
          <View style={styles.date}>
            <Txt v="cap" w={700} color={C.onHero}>MON</Txt>
            <Txt v="big" size={28} color={C.white}>21</Txt>
            <Txt v="cap" w={600} color={C.onHero}>Dec</Txt>
          </View>
          <Col grow gap={4}>
            <Txt v="big" size={24} color={C.white}>11:00 am</Txt>
            <Txt v="hs">In 21 hours · reach by 10:50</Txt>
            <View style={{ marginTop: 4 }}>
              <Pill tone="white">Walk-in at the shop</Pill>
            </View>
          </Col>
        </Hero>
      ) : null}
      {arrived ? (
        <Hero tone="good" gap={8}>
          <Pill tone="white">{"You're here"}</Pill>
          <Txt v="big" color={C.white}>Checked in at 10:46 am</Txt>
          <Txt v="hs">All the best, Ravi. The shop tells us the result by 8 pm today.</Txt>
        </Hero>
      ) : null}
      {after ? (
        <Hero tone="good" gap={12}>
          <Pill tone="white">Result</Pill>
          <Txt v="big" size={24} color={C.white}>{"You're selected"}</Txt>
          <Row gap={10} align="stretch">
            <Glass label="Joining" value="Tue, 22 Dec · 9 am" />
            <Glass label="Salary" value="₹16,000 / month" />
          </Row>
          <Btn label={joined ? 'Joined · thank you!' : 'I joined'} variant="white" onPress={() => setJoined(true)} testID="j6-joined" />
          <Txt v="hs">Tap after your first day. If the job ends within 60 days, your next job through Laboura is free.</Txt>
        </Hero>
      ) : null}

      <Card gap={0} style={styles.mapCard}>
        <View style={styles.map}>
          <View style={[styles.road, { left: 60, top: 120, width: 120, height: 5 }]} />
          <View style={[styles.road, { left: 176, top: 58, width: 5, height: 67 }]} />
          <View style={[styles.road, { left: 176, top: 58, width: 110, height: 5 }]} />
          <View style={styles.from} />
          <View style={styles.pin}>
            <Icon d={PIN} size={40} color={C.orange} fill />
          </View>
          <View style={styles.mapPill}>
            <Txt v="cap" w={700}>2.1 km · 9 min by bike · 25 min by bus</Txt>
          </View>
        </View>
        <Col gap={8} style={styles.mapText}>
          <Txt v="h2">[Shop name]</Txt>
          <Txt v="small" muted>[Shop address], 14th Cross, JP Nagar 8th Phase · near [landmark]</Txt>
          <Row gap={8}>
            <Btn label="Directions" variant="sec2" size="sm" d={ic.pin} flex onPress={soon} testID="j6-directions" />
            <Btn label="Call Laboura" variant="green" size="sm" d={ic.phone} flex onPress={() => nav.go('X2Help')} testID="j6-call" />
          </Row>
          <Txt v="tiny" muted>Ask for: Ramesh (owner). Need to reach the shop? Call Laboura and we connect you.</Txt>
        </Col>
      </Card>

      {before ? (
        <>
          <Card gap={2}>
            <Txt v="h2" style={{ marginBottom: 4 }}>Take with you</Txt>
            {BRING.map((t, i) => {
              const on = bring[i] === true;
              return (
                <Pressable key={t} onPress={() => toggleBring(i)} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={styles.bringRow} testID={`j6-bring-${i}`}>
                  <View style={[styles.tick, on ? styles.tickOn : null]}>{on ? <Icon d={ic.check} size={16} color={C.white} sw={3.2} /> : null}</View>
                  <Txt v="small" w={500} style={{ flex: 1 }}>{t}</Txt>
                </Pressable>
              );
            })}
          </Card>
          <Card variant="soft">
            <Txt v="h2">Good to know</Txt>
            <Txt v="small" style={{ lineHeight: 24 }}>
              The shop asked for a <B>cooking trial</B>: one South Indian breakfast dish and one curry. It takes about 1 hour.
            </Txt>
          </Card>
          <Btn label={"Can't go? Change the time"} variant="line" onPress={() => setSheet(true)} testID="j6-change" />
          <Txt v="tiny" muted center>
            Change before the interview starts and you get no warning. Missing it without telling us gives 1 warning. 3 warnings end your plan.
          </Txt>
          <Btn label="I have a problem or feel unsafe" variant="lineDanger" d={ic.warn} to="Q3InterviewIssues" testID="j6-problem" />
        </>
      ) : null}
      {arrived ? (
        <Card>
          <Txt v="h2">After the interview</Txt>
          <Txt v="small" muted>
            {"You'll get a WhatsApp and a notification when the shop gives the result. If you're not selected, you can go for another interview."}
          </Txt>
          <Btn label="See the result (demo)" variant="sec2" onPress={() => setStage('Result')} testID="j6-result" />
        </Card>
      ) : null}
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function J6Interview() {
  return isV2Connected() ? <LiveJ6Interview /> : <SampleJ6Interview />;
}

const styles = StyleSheet.create({
  heroRow: { flexDirection: 'row', alignItems: 'center' },
  date: { width: 78, height: 82, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center' },
  mapCard: { padding: 0, overflow: 'hidden' },
  map: { height: 160, backgroundColor: C.soft, borderBottomWidth: 1, borderBottomColor: C.blue100, overflow: 'hidden' },
  road: { position: 'absolute', backgroundColor: C.blue, borderRadius: 3 },
  from: { position: 'absolute', left: 50, top: 112, width: 20, height: 20, borderRadius: 10, backgroundColor: C.white, borderWidth: 5, borderColor: C.blue },
  pin: { position: 'absolute', left: 272, top: 22 },
  mapPill: {
    position: 'absolute',
    left: 12,
    top: 12,
    backgroundColor: C.white,
    borderRadius: 13,
    paddingVertical: 4,
    paddingHorizontal: 10,
    shadowColor: C.navy,
    shadowOpacity: 0.15,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  mapText: { paddingTop: 14, paddingHorizontal: 16, paddingBottom: 16 },
  bringRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44 },
  tick: { width: 24, height: 24, borderRadius: 7, borderWidth: 2, borderColor: '#7385A8', backgroundColor: C.white, alignItems: 'center', justifyContent: 'center' },
  tickOn: { borderColor: C.blue, backgroundColor: C.blue },
});
