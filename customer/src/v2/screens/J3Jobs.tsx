import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { fonts } from '@/theme';
import { isV2Connected } from '../connected';
import LiveJ3Jobs from '../live/LiveJ3Jobs';
import { useNav } from '../nav';
import { B, Between, Btn, C, Card, Chip, Col, Header, Icon, Note, Pill, Row, Screen, Seg, Stepper, Tabs, Tag, Tile, Txt, ic, soon, tileFg, type Tone } from '../ui';

interface Job {
  role: string;
  kind: string;
  area: string;
  km: string;
  d: number;
  min: number;
  top: number;
  shift: string;
  food: string;
  badge: string;
  tone: Tone;
  posted: string;
  why: string;
  save: boolean;
}

const JOBS: readonly Job[] = [
  { role: 'Cook', kind: 'Restaurant', area: 'JP Nagar', km: '2.1 km', d: 2.1, min: 15000, top: 18000, shift: 'Day 9am–9pm', food: 'Food given', badge: 'Best match', tone: 'green', posted: 'Today', why: 'Same trade · fits your salary · 2.1 km', save: true },
  { role: 'Cook', kind: 'Mess', area: 'Puttenahalli', km: '3.4 km', d: 3.4, min: 16000, top: 20000, shift: 'Day', food: 'Food + stay', badge: 'New', tone: 'blue', posted: '2 h ago', why: 'Pays up to ₹20,000 · stay given', save: false },
  { role: 'Cook (South Indian)', kind: 'Hotel', area: 'Jayanagar', km: '5.0 km', d: 5.0, min: 14000, top: 16000, shift: 'Morning 6am–3pm', food: 'Food given', badge: 'Good match', tone: 'grey', posted: 'Yesterday', why: 'South Indian cooking · morning shift', save: false },
  { role: 'Tandoor cook', kind: 'Restaurant', area: 'BTM Layout', km: '6.2 km', d: 6.2, min: 18000, top: 22000, shift: 'Evening', food: 'Food given', badge: 'Higher pay', tone: 'amber', posted: '3 days ago', why: 'Highest pay near you', save: true },
  { role: 'Cook', kind: 'Canteen', area: 'Bannerghatta Rd', km: '4.4 km', d: 4.4, min: 13000, top: 15000, shift: 'Day', food: 'Food given', badge: 'Good match', tone: 'grey', posted: '2 days ago', why: 'Close to home', save: false },
  { role: 'Cook helper', kind: 'Cloud kitchen', area: 'JP Nagar', km: '1.2 km', d: 1.2, min: 12000, top: 14000, shift: 'Day', food: 'Food given', badge: 'Nearest', tone: 'grey', posted: 'Today', why: '1.2 km from you', save: false },
];

const FILTERS = ['Cook', 'Within 5 km', 'Day shift', 'Food given', 'Stay given'] as const;
const SORTS = ['Best match', 'Nearest', 'Top pay'] as const;

const OUTSIDE: readonly { place: string; pay: string; km: string; tag: string }[] = [
  { place: 'Hotel · Whitefield, Bengaluru', pay: '₹20,000–24,000', km: '22 km', tag: 'Stay given' },
  { place: 'Resort · Mysuru, Karnataka', pay: '₹22,000–26,000', km: '145 km', tag: 'Food + stay' },
];

const BOOKMARK = 'M6 3h12v18l-6-4-6 4z';

function inr(n: number): string {
  const digits = String(Math.round(n));
  if (digits.length <= 3) return `₹${digits}`;
  const head = digits.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `₹${head},${digits.slice(-3)}`;
}

/** `.tag` on the green salary band: the design gives it a white background (the kit's tag is always grey). */
function WhiteTag({ label }: { label: string }) {
  return (
    <View style={styles.whiteTag}>
      <Text numberOfLines={1} style={styles.whiteTagText}>
        {label}
      </Text>
    </View>
  );
}

/** Jobs tab: filters, the salary wanted, sort, and the jobs that pay it (design J3Jobs). */
function SampleJ3Jobs() {
  const nav = useNav();
  const [want, setWant] = useState(16000);
  const [sort, setSort] = useState<string>('Best match');
  const [f, setF] = useState<readonly string[]>(['Cook', 'Within 5 km']);
  const [q, setQ] = useState('');

  let fits = JOBS.filter((j) => j.top >= want);
  if (sort === 'Nearest') fits = fits.slice().sort((a, b) => a.d - b.d);
  if (sort === 'Top pay') fits = fits.slice().sort((a, b) => b.top - a.top);
  const lower = want - 2000;
  const more = JOBS.filter((j) => j.top >= lower).length - fits.length;
  const count = fits.length;
  const empty = count === 0;
  const hasNudge = more > 0;
  const nudge = `Lower to ${inr(lower)} to see ${more} more ${more === 1 ? 'job' : 'jobs'}`;
  const applyNudge = () => setWant(lower);
  const openJob = () => nav.open('J4Job');

  return (
    <Screen
      testID="j3-jobs"
      header={
        <Header title="Jobs" right={<Pill tone="white">{`${count} match you`}</Pill>}>
          <View style={styles.search}>
            <Icon d={ic.search} size={20} color={C.grey} sw={2.2} />
            <TextInput
              testID="j3-search"
              accessibilityLabel="Search jobs"
              value={q}
              onChangeText={setQ}
              placeholder="Search: cook, waiter, area…"
              placeholderTextColor="#6B7CA0"
              style={styles.searchInput}
            />
          </View>
        </Header>
      }
      tabs={<Tabs kind="js" active="jobs" />}
    >
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
        {FILTERS.map((name) => {
          const on = f.includes(name);
          return <Chip key={name} label={on ? `✓ ${name}` : name} on={on} onPress={() => setF(on ? f.filter((x) => x !== name) : f.concat(name))} />;
        })}
      </ScrollView>

      <Card>
        <Between>
          <Txt v="small" muted w={600}>
            Salary you want
          </Txt>
          <Txt v="tiny" muted>
            per month
          </Txt>
        </Between>
        <Stepper value={inr(want)} downLabel="Lower salary" upLabel="Raise salary" onDown={() => setWant(Math.max(8000, want - 1000))} onUp={() => setWant(want + 1000)} />
        <Txt v="small" center testID="j3-count">
          <B>{count}</B> jobs pay this or more
        </Txt>
        {hasNudge ? (
          <Note tone="warn" onPress={applyNudge}>
            {nudge}
          </Note>
        ) : null}
      </Card>

      <Between>
        <Txt v="small" muted w={600}>
          Sort by
        </Txt>
        <View style={{ flex: 1 }}>
          <Seg options={SORTS} value={sort} onChange={setSort} />
        </View>
      </Between>

      {empty ? (
        <Card style={{ alignItems: 'center', paddingVertical: 28, paddingHorizontal: 20 }}>
          <Tile tone="blue" size={64}>
            <Icon d={ic.search} size={30} color={tileFg('blue')} sw={2} />
          </Tile>
          <Txt v="h2" center>
            No jobs at this salary yet
          </Txt>
          <Txt v="note" center>
            {"New jobs come in every day. We'll WhatsApp you the moment one fits."}
          </Txt>
          <Btn label="Lower salary to see more jobs" onPress={applyNudge} testID="j3-lower" />
          <Btn variant="line" label="Tell me on WhatsApp" onPress={soon} testID="j3-whatsapp" />
        </Card>
      ) : null}

      <Between style={styles.sec}>
        <Txt v="h2">In your areas</Txt>
        <Txt v="tiny" muted>
          nearest first
        </Txt>
      </Between>
      {fits.map((j) => (
        <Card key={`${j.role}-${j.kind}-${j.area}`} onPress={openJob} gap={0} style={[styles.job, { borderLeftColor: C.blue }]}>
          <Col gap={6} style={{ paddingTop: 12, paddingHorizontal: 14, paddingBottom: 10 }}>
            <Between>
              <Row gap={6} style={{ flexShrink: 1 }}>
                <Pill tone={j.tone}>{j.badge}</Pill>
                <Txt v="tiny" muted>
                  {j.posted}
                </Txt>
              </Row>
              <Pressable onPress={soon} accessibilityRole="button" accessibilityLabel="Save job" hitSlop={10}>
                <Icon d={BOOKMARK} size={22} color={C.blue} sw={2} fill={j.save} />
              </Pressable>
            </Between>
            <Between align="flex-end">
              <Col grow gap={4}>
                <Txt color={C.navy} size={21} style={{ fontFamily: fonts.display700 }}>
                  {j.role}
                </Txt>
                <Txt v="small" muted>{`${j.kind} · ${j.area}`}</Txt>
              </Col>
              <View style={[styles.km, { backgroundColor: C.blue100 }]}>
                <Text style={[styles.kmText, { color: C.blue }]}>{j.km}</Text>
              </View>
            </Between>
          </Col>
          <Between style={{ backgroundColor: C.green100, paddingVertical: 10, paddingHorizontal: 14 }}>
            <Col grow>
              <Text style={styles.salaryLabel}>SALARY / MONTH</Text>
              <Txt color="#0B5F42" size={21} style={{ fontFamily: fonts.display700 }}>
                {`${inr(j.min)}–${inr(j.top).slice(1)}`}
              </Txt>
            </Col>
            <Col gap={4} style={{ alignItems: 'flex-end' }}>
              <WhiteTag label={j.shift} />
              <WhiteTag label={j.food} />
            </Col>
          </Between>
          <Between style={{ paddingVertical: 9, paddingHorizontal: 14 }}>
            <Txt v="tiny" w={700} color={C.greenText} style={{ flex: 1 }}>{`✓ Verified business · ${j.why}`}</Txt>
            <Txt v="link" onPress={openJob}>See job ›</Txt>
          </Between>
        </Card>
      ))}

      <Between style={styles.sec}>
        <Txt v="h2">Outside your areas</Txt>
        <Txt v="tiny" muted>
          same work, further away
        </Txt>
      </Between>
      {OUTSIDE.map((o) => (
        <Card key={o.place} onPress={openJob} gap={0} style={[styles.job, { borderLeftColor: '#9AAAC8' }]}>
          <Between style={{ paddingVertical: 12, paddingHorizontal: 14 }}>
            <Col grow gap={4}>
              <Txt color={C.navy} size={18} style={{ fontFamily: fonts.display700 }}>
                Cook
              </Txt>
              <Txt v="small" muted>
                {o.place}
              </Txt>
              <Txt v="small" w={700} color="#0B5F42">
                {o.pay}
              </Txt>
            </Col>
            <Col gap={6} style={{ alignItems: 'flex-end' }}>
              <View style={[styles.km, { backgroundColor: '#EEF1F6' }]}>
                <Text style={[styles.kmText, { color: '#55678C' }]}>{o.km}</Text>
              </View>
              <Tag>{o.tag}</Tag>
            </Col>
          </Between>
        </Card>
      ))}
      <Btn variant="line" size="sm" label="Add Whitefield or Mysuru to my places" onPress={soon} testID="j3-add-places" />
      <Txt v="note" center>
        You see the shop name and address after you both say yes and Laboura fixes the interview.
      </Txt>
    </Screen>
  );
}

/** The connected build draws the real screen; every other build draws the sample (no hooks here). */
export default function J3Jobs() {
  return isV2Connected() ? <LiveJ3Jobs /> : <SampleJ3Jobs />;
}

const styles = StyleSheet.create({
  search: { marginTop: 14, height: 52, borderRadius: 14, backgroundColor: C.white, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchInput: { flex: 1, fontFamily: fonts.body500, fontSize: 16, color: C.navy, padding: 0 },
  filters: { gap: 8, paddingRight: 4 },
  sec: { marginTop: 8, minHeight: 28 },
  job: { padding: 0, overflow: 'hidden', borderLeftWidth: 6 },
  km: { borderRadius: 999, paddingVertical: 5, paddingHorizontal: 10 },
  kmText: { fontFamily: fonts.body700, fontSize: 13 },
  salaryLabel: { fontFamily: fonts.body700, fontSize: 11.5, letterSpacing: 0.4, color: C.greenText },
  whiteTag: { flexDirection: 'row', alignSelf: 'flex-end', alignItems: 'center', minHeight: 28, paddingVertical: 3, paddingHorizontal: 10, borderRadius: 14, backgroundColor: C.white, maxWidth: '100%' },
  whiteTagText: { fontFamily: fonts.body600, fontSize: 14, color: C.greyDark },
});
