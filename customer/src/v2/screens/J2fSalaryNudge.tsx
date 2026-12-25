import { useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { fonts } from '@/theme';
import { isV2Connected } from '../connected';
import LiveJ2fSalaryNudge from '../live/LiveJ2fSalaryNudge';
import { useNav } from '../nav';
import { Between, Btn, C, Card, Col, Icon, Logo, NOTE_FG, Note, Row, Stepper, Tile, Txt, ic, tileFg } from '../ui';

function inr(n: number): string {
  const digits = String(Math.round(n));
  if (digits.length <= 3) return `₹${digits}`;
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${head},${digits.slice(-3)}`;
}

function jobsAt(sal: number): number {
  if (sal > 22000) return 0;
  if (sal > 20000) return 2;
  if (sal > 18000) return 5;
  if (sal > 16000) return 9;
  if (sal > 14000) return 14;
  return 18;
}

const ASKED = '₹40,000';

/** The design's green to amber to red bar, as flat pieces (the kit has no gradient bar). */
const SCALE: readonly { color: string; flex: number }[] = [
  { color: '#1C9A6C', flex: 45 },
  { color: '#86A74A', flex: 10 },
  { color: '#F0B429', flex: 10 },
  { color: '#E37D37', flex: 10 },
  { color: '#D64545', flex: 25 },
];

/** The connected build opens "Edit my details"; every other build draws the design J2f_SalaryNudge (the salary asked is far above what businesses pay). No hook here. */
export default function J2fSalaryNudge() {
  return isV2Connected() ? <LiveJ2fSalaryNudge /> : <SampleJ2fSalaryNudge />;
}

export function SampleJ2fSalaryNudge() {
  const nav = useNav();
  const [sal, setSal] = useState(40000);
  const n = jobsAt(sal);
  const dotX = Math.max(2, Math.min(98, Math.round(((sal - 12000) / 28000) * 100)));
  const dotLeft = `${dotX}%` as const;
  const tone = n ? 'ok' : 'warn';
  const line = n ? `${n} jobs available at ${inr(sal)}` : `0 jobs at ${inr(sal)}. Tap − to see jobs appear.`;
  const cta = n ? `Save and show ${n} jobs` : 'Save';

  return (
    <View style={styles.page} testID="j2f-nudge">
      <ScrollView style={styles.scrim} contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <View style={styles.panel}>
          <View style={styles.grab} />
          <Row gap={8}>
            <Logo size={32} />
            <Txt color={C.navy} size={15} style={{ fontFamily: fonts.display700 }}>
              Laboura
            </Txt>
          </Row>
          <Row gap={12} align="flex-start">
            <Tile tone="orange">
              <Icon d={ic.warn} size={22} color={tileFg('orange')} sw={2} />
            </Tile>
            <Col grow gap={4}>
              <Txt v="big" size={21}>{`No business is paying ${ASKED} for a cleaner`}</Txt>
              <Txt v="small" muted>
                5 days and no job matched you. Most cleaner jobs near you pay ₹12,000 to ₹22,000.
              </Txt>
            </Col>
          </Row>
          <Card gap={10}>
            <Txt v="small" muted w={600}>
              Lowest salary you will take
            </Txt>
            <Stepper
              value={inr(sal)}
              unit="per month"
              downLabel="Lower"
              upLabel="Raise"
              onDown={() => setSal((old) => Math.max(10000, old - 2000))}
              onUp={() => setSal((old) => Math.min(60000, old + 2000))}
            />
            <View style={styles.scaleWrap}>
              <View style={styles.scale}>
                {SCALE.map((piece) => (
                  <View key={piece.color} style={{ flex: piece.flex, backgroundColor: piece.color }} />
                ))}
              </View>
              <View style={[styles.dot, { left: dotLeft }]} />
            </View>
            <Between>
              <Txt v="tiny" muted w={600}>
                ₹12,000
              </Txt>
              <Txt v="tiny" muted w={600}>
                businesses pay
              </Txt>
              <Txt v="tiny" muted w={600}>
                ₹22,000
              </Txt>
              <Txt v="tiny" muted w={600}>
                ₹40,000
              </Txt>
            </Between>
          </Card>
          <Note tone={tone}>
            <Txt v="note" w={700} size={17} color={NOTE_FG[tone]} testID="j2f-line">
              {line}
            </Txt>
          </Note>
          <Btn label={cta} to="J3Jobs" testID="j2f-save" />
          <Btn variant="line" label={`Keep ${ASKED} and wait`} to="J2Home" />
          <Txt v="link" center onPress={() => nav.open('X2Help')}>
            Not sure? We will call you
          </Txt>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#DFE6F3' },
  scrim: { flex: 1, backgroundColor: 'rgba(3,20,60,0.55)' },
  scroll: { flexGrow: 1, justifyContent: 'flex-end' },
  panel: { backgroundColor: '#F4F7FC', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingTop: 14, paddingHorizontal: 18, paddingBottom: 34, gap: 14 },
  grab: { width: 44, height: 5, borderRadius: 3, backgroundColor: C.inputLine, alignSelf: 'center' },
  scaleWrap: { height: 24, justifyContent: 'center' },
  scale: { height: 14, borderRadius: 7, overflow: 'hidden', flexDirection: 'row' },
  dot: { position: 'absolute', top: 0, width: 24, height: 24, borderRadius: 12, backgroundColor: C.white, borderWidth: 4, borderColor: C.navy, marginLeft: -12 },
});
