import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { fonts } from '@/theme';
import { isV2Connected } from '../connected';
import LiveB3People from '../live/LiveB3People';
import { useNav } from '../nav';
import { Avatar, Between, Btn, C, Card, Chip, Col, Header, Icon, Note, Pill, Row, Screen, Seg, Stepper, Tabs, Tag, Tile, Txt, ic, soon, tileFg, type Tone } from '../ui';

/** Design "B3People": the People tab of a business (filters, top salary, sort, people cards, empty state). */

interface Person {
  id: string;
  role: string;
  ask: number;
  exp: string;
  area: string;
  lang: string;
  tags: readonly string[];
  why: string;
  c1: string;
  c2: string;
  status: string;
  tone: Tone;
  food: boolean;
  blur: boolean;
  ready: boolean;
}

const ALL: readonly Person[] = [
  { id: 'p1', role: 'Cook', ask: 15500, exp: '3 yrs', area: '1.8 km', lang: 'Kannada, Tamil', tags: ['South Indian', 'Day shift'], why: 'Paid and ID-checked · ready to meet today', c1: '#F2B8C6', c2: '#C46B86', status: 'New', tone: 'green', food: true, blur: false, ready: true },
  { id: 'p2', role: 'Cook', ask: 16000, exp: '4 yrs', area: '2.1 km', lang: 'Kannada, Hindi', tags: ['South Indian', 'North Indian', 'Day shift'], why: 'Same cuisines, same shift, lives close', c1: '#9DBDE8', c2: '#5E87C4', status: 'In talks', tone: 'blue', food: true, blur: false, ready: true },
  { id: 'p3', role: 'Cook', ask: 18000, exp: '6 yrs', area: '3.4 km', lang: 'Kannada, Tamil', tags: ['South Indian', 'Tandoor', 'Day shift'], why: 'Hotel experience, 80+ plates a day', c1: '#E8C29D', c2: '#C4875E', status: 'New', tone: 'green', food: true, blur: false, ready: false },
  { id: 'p4', role: 'Cook', ask: 15000, exp: '2 yrs', area: '1.2 km', lang: 'Hindi', tags: ['North Indian', 'Chinese'], why: 'Closest to your shop', c1: '#A9D8BF', c2: '#5EA584', status: 'New', tone: 'green', food: false, blur: false, ready: false },
  { id: 'p5', role: 'Cook', ask: 20000, exp: '8 yrs', area: '4.8 km', lang: 'Kannada, Hindi, Telugu', tags: ['South Indian', 'Head cook'], why: 'Most experienced in your area', c1: '#C9B5E6', c2: '#8A6CC0', status: 'Not available', tone: 'grey', food: true, blur: false, ready: false },
  { id: 'p6', role: 'Cook', ask: 22000, exp: '10 yrs', area: '5.0 km', lang: 'Hindi', tags: ['North Indian'], why: '', c1: '#EAB0B0', c2: '#C46B6B', status: 'New', tone: 'green', food: false, blur: false, ready: false },
];

const FILTERS: readonly string[] = ['All', 'Near me', '5+ years', 'Needs food', 'Kannada'];
const SORTS: readonly string[] = ['Best fit', 'Lowest salary'];

/** ₹ with Indian commas (20000 is ₹20,000), as the design's `toLocaleString('en-IN')`. */
function inr(n: number): string {
  const whole = String(Math.round(n));
  const last3 = whole.slice(-3);
  const rest = whole.slice(0, -3);
  return '₹' + (rest ? rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last3 : last3);
}

/** The green round tick on a person's photo. */
function VerifiedBadge() {
  return (
    <View accessibilityLabel="Verified" style={st.badge}>
      <Icon d="M7 12.5l3.2 3.2L17 9" size={16} color={C.white} sw={2.4} />
    </View>
  );
}

function SampleB3People() {
  const nav = useNav();
  const [top, setTop] = useState(20000);
  const [f, setF] = useState('All');
  const [sort, setSort] = useState('Best fit');

  let list = ALL.filter((p) => p.ask <= top);
  if (f === 'Near me') list = list.filter((p) => parseFloat(p.area) <= 3);
  if (f === 'Needs food') list = list.filter((p) => p.food);
  if (f === '5+ years') list = list.filter((p) => parseInt(p.exp, 10) >= 5);
  // Not in the design's script, where this chip changed nothing: show the people who speak Kannada.
  if (f === 'Kannada') list = list.filter((p) => p.lang.includes('Kannada'));
  if (sort === 'Lowest salary') list = list.slice().sort((a, b) => a.ask - b.ask);
  const hidden = ALL.filter((p) => p.ask > top).length;

  const down = () => setTop((t) => Math.max(12000, t - 1000));
  const up = () => setTop((t) => Math.min(30000, t + 1000));
  const nudge = hidden ? hidden + ' more cook' + (hidden > 1 ? 's' : '') + ' ask up to ' + inr(top + 2000) + '. Raise your top to see them.' : 'You can see every cook near you.';
  const count = list.length;
  const empty = count === 0;

  return (
    <Screen
      testID="b3-people"
      header={
        <Header title="People for you" sub="Verified, near JP Nagar 8th Phase">
          <Pressable onPress={soon} accessibilityRole="button" style={st.search} testID="b3-change">
            <Icon d={ic.search} size={18} color="#5B6B8C" sw={2} />
            <Txt v="small" muted style={{ flex: 1 }}>Cook · for your vacancy</Txt>
            <Pill tone="blue">Change</Pill>
          </Pressable>
        </Header>
      }
      tabs={<Tabs kind="biz" active="people" />}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
        {FILTERS.map((n) => (
          <Chip key={n} label={n} on={f === n} onPress={() => setF(n)} />
        ))}
      </ScrollView>

      <Card gap={10}>
        <Between>
          <Txt v="small" muted w={600}>Your top salary</Txt>
          <Txt v="tiny" muted>per month</Txt>
        </Between>
        <Stepper value={inr(top)} onDown={down} onUp={up} downLabel="Lower" upLabel="Raise" />
        <Note tone={hidden ? 'warn' : 'ok'}>{nudge}</Note>
      </Card>

      <Between>
        <Txt v="small" w={700} testID="b3-count">{`${count} people`}</Txt>
        <View style={{ width: 236 }}>
          <Seg options={SORTS} value={sort} onChange={setSort} />
        </View>
      </Between>

      {list.map((p) => (
        <Card key={p.id} gap={12} onPress={() => nav.open('B4Candidate')} testID={`b3-person-${p.id}`}>
          <Row gap={14} align="flex-start">
            <View>
              <Avatar w={76} h={88} radius={16} bg={p.c1} fg="rgba(255,255,255,0.8)" />
              {p.blur ? (
                <View style={st.blur}>
                  <Text style={st.blurText}>Photo after you pay</Text>
                </View>
              ) : null}
              <VerifiedBadge />
            </View>
            <Col gap={4} grow>
              <Between>
                <Txt v="h2" style={{ flexShrink: 1 }}>{p.role}</Txt>
                <Pill tone={p.tone}>{p.status}</Pill>
              </Between>
              <Txt v="small" muted>{`${p.exp} · ${p.area}`}</Txt>
              <Row gap={6} align="baseline">
                <Txt v="money" size={18}>{inr(p.ask)}</Txt>
                <Txt v="tiny" muted>asks / month</Txt>
              </Row>
              <Txt v="tiny" muted>{p.lang}</Txt>
            </Col>
          </Row>
          <Row wrap gap={6}>
            {p.ready ? <Pill tone="green">● Ready to talk</Pill> : null}
            {p.tags.map((t) => (
              <Tag key={t}>{t}</Tag>
            ))}
          </Row>
          <Between style={st.cardFoot}>
            <Row gap={6} style={{ flex: 1 }}>
              <Icon d={ic.check} size={16} color={C.blue} sw={2.4} />
              <Txt v="tiny" color={C.greenText} w={600} style={{ flex: 1 }}>{p.why || 'Matches your salary and timings'}</Txt>
            </Row>
            <Txt v="link">See profile ›</Txt>
          </Between>
        </Card>
      ))}

      {empty ? (
        <Card gap={10} style={{ alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20 }}>
          <Tile tone="blue" size={64}>
            <Icon d={ic.search} size={26} color={tileFg('blue')} sw={2} />
          </Tile>
          <Txt v="h2" center>Nobody at this salary yet</Txt>
          <Txt v="small" muted center>Cooks near you ask ₹14,000 – 22,000. Raise your top salary, or we tell you on WhatsApp when someone new registers.</Txt>
          <Btn label="Raise my top salary" onPress={up} testID="b3-raise" />
        </Card>
      ) : null}

      <Note tone="info">You see the photo, work and salary for free. The name shows after you both say yes. Then Laboura fixes the interview.</Note>
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function B3People() {
  return isV2Connected() ? <LiveB3People /> : <SampleB3People />;
}

const st = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 14, backgroundColor: C.white, borderRadius: 14, paddingHorizontal: 14, height: 48 },
  badge: { position: 'absolute', right: -6, bottom: -6, width: 24, height: 24, borderRadius: 12, backgroundColor: '#1C9A6C', borderWidth: 2, borderColor: C.white, alignItems: 'center', justifyContent: 'center' },
  blur: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 16, backgroundColor: 'rgba(3,43,115,0.45)', alignItems: 'center', justifyContent: 'center', padding: 4 },
  blurText: { fontFamily: fonts.body700, fontSize: 12.5, lineHeight: 15, color: C.white, textAlign: 'center' },
  cardFoot: { borderTopWidth: 1, borderTopColor: C.lineSoft, paddingTop: 10 },
});
