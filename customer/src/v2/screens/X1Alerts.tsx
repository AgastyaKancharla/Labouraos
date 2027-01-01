import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { isV2Connected } from '../connected';
import LiveX1Alerts from '../live/LiveX1Alerts';
import { useNav, useParams } from '../nav';
import { Between, C, Chip, Col, Header, Icon, List, Note, Row, Screen, Tile, Txt, tileFg, type Tone } from '../ui';

const I = {
  call: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z',
  cal: 'M4 6h16v14H4zM4 10h16M9 3v4M15 3v4',
  rs: 'M12 2v20M17 6H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6',
  star: 'M12 3l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.4 6.8 19l1-5.8L3.5 9.2l5.9-.8z',
  warn: 'M12 8v5M12 16h.01M12 3l9 16H3z',
  user: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c1-4 4-6 7-6s6 2 7 6',
} as const;

interface Alert {
  h: string;
  s: string;
  time: string;
  tone: Tone;
  i: string;
  /** The artboard of the design this alert opens. */
  to: string;
  /** Not read yet. */
  u: boolean;
  k: 'Action' | 'Jobs' | 'People' | 'Payments';
}

interface Group {
  day: string;
  items: Alert[];
}

const JS: readonly Group[] = [
  {
    day: 'TODAY',
    items: [
      { h: 'A business is interested in you', s: 'Cook at a restaurant, JP Nagar · ₹15,000–18,000 · reply within 23 hours', time: '9:12 am', tone: 'green', i: I.call, to: 'J5Requests', u: true, k: 'Action' },
      { h: 'Interview tomorrow 11:00 am', s: 'Reach by 10:50 am. Tap for directions.', time: '8:00 am', tone: 'blue', i: I.cal, to: 'J6Interview', u: true, k: 'Action' },
    ],
  },
  {
    day: 'YESTERDAY',
    items: [
      { h: '3 new cook jobs near you', s: 'Up to ₹20,000 · within 5 km', time: '6:30 pm', tone: 'blue', i: I.star, to: 'J3Jobs', u: false, k: 'Jobs' },
      { h: 'Payment received', s: 'Placement service fee ₹499 · receipt LB-R-2612-00123', time: '11:04 am', tone: 'blue', i: I.rs, to: 'J8Me', u: false, k: 'Payments' },
    ],
  },
];

const BZ: readonly Group[] = [
  {
    day: 'TODAY',
    items: [
      { h: 'Rahul said yes', s: 'Laboura is calling you both to fix the interview.', time: '9:40 am', tone: 'green', i: I.call, to: 'B5Hiring', u: true, k: 'Action' },
      { h: 'How did the interview with Sunil go?', s: 'Tell us so we can show the next person', time: '9:00 am', tone: 'blue', i: I.warn, to: 'B5Hiring', u: true, k: 'Action' },
      { h: 'Ravi confirmed the interview', s: 'Mon 21 Dec, 11:00 am · cooking trial', time: '8:15 am', tone: 'blue', i: I.cal, to: 'B5Hiring', u: true, k: 'Action' },
    ],
  },
  {
    day: 'YESTERDAY',
    items: [
      { h: '2 new cooks near you', s: 'Asking ₹15,000 – 17,000', time: '7:10 pm', tone: 'blue', i: I.user, to: 'B3People', u: false, k: 'People' },
      { h: 'Invoice ready', s: 'Cook · 15% option · ₹3,540 incl. GST', time: '11:20 am', tone: 'blue', i: I.rs, to: 'B7Account', u: false, k: 'Payments' },
    ],
  },
];

const FILTERS = ['All', 'Needs reply', 'Payments'] as const;

/** Alerts: the sample page, or in the connected build the person's real inbox. */
export default function X1Alerts() {
  return isV2Connected() ? <LiveX1Alerts /> : <SampleX1Alerts />;
}

/** Design artboard X1Alerts: notifications of a job seeker or a business. */
function SampleX1Alerts() {
  const nav = useNav();
  const p = useParams();
  const biz = p.side === 'Business';
  const [f, setF] = useState<string>('All');
  const [read, setRead] = useState(false);

  const src = biz ? BZ : JS;
  const groups = src
    .map((g) => ({
      day: g.day,
      items: g.items.filter((a) => f === 'All' || (f === 'Needs reply' && a.k === 'Action') || (f === 'Payments' && a.k === 'Payments')),
    }))
    .filter((g) => g.items.length > 0);

  return (
    <Screen
      testID="x1-alerts"
      header={
        <Header
          back
          backTo={biz ? 'B2Home' : 'J2Home'}
          title="Alerts"
          right={
            <Txt v="small" w={600} color={C.white} onPress={() => setRead(true)} style={styles.readAll} testID="x1-read-all">
              Mark all read
            </Txt>
          }
        />
      }
    >
      <Row wrap gap={8}>
        {FILTERS.map((n) => (
          <Chip key={n} label={n} on={f === n} onPress={() => setF(n)} />
        ))}
      </Row>
      {groups.map((g) => (
        <Col key={g.day} gap={14}>
          <Txt v="tiny" muted w={700} style={styles.day}>{g.day}</Txt>
          <List>
            {g.items.map((a, i) => {
              const unread = a.u && !read;
              return (
                <Pressable
                  key={a.h}
                  onPress={() => nav.open(a.to)}
                  accessibilityRole="button"
                  accessibilityLabel={`${a.h}. ${a.s}. ${a.time}${unread ? '. Not read' : ''}`}
                  style={[styles.row, { backgroundColor: unread ? C.soft : C.white }, i === g.items.length - 1 ? { borderBottomWidth: 0 } : null]}
                >
                  <Tile small tone={a.tone}>
                    <Icon d={a.i} size={19} color={tileFg(a.tone)} sw={2.2} />
                  </Tile>
                  <Col grow gap={4}>
                    <Between align="flex-start">
                      <Txt v="small" w={700} style={{ flex: 1 }}>{a.h}</Txt>
                      <Txt v="tiny" muted>{a.time}</Txt>
                    </Between>
                    <Txt v="tiny" muted>{a.s}</Txt>
                  </Col>
                  {unread ? <View style={styles.dot} testID="x1-unread-dot" /> : null}
                </Pressable>
              );
            })}
          </List>
        </Col>
      ))}
      <Note tone="info">{"The same alerts also come on WhatsApp, so you don't miss a 24-hour reply."}</Note>
    </Screen>
  );
}

const styles = StyleSheet.create({
  readAll: { paddingVertical: 11, paddingHorizontal: 4 },
  day: { letterSpacing: 0.6, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 13, paddingHorizontal: 16, borderBottomWidth: 1, borderBottomColor: C.lineSoft, minHeight: 58 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: C.badge, marginTop: 6 },
});
